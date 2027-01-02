//go:build linux

package hostops

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"syscall"

	"golang.org/x/sys/unix"
)

func openRootDirNoFollow(rootDir string) (int, error) {
	cleanRoot := filepath.Clean(rootDir)
	info, err := os.Lstat(cleanRoot)
	if err != nil {
		return -1, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return -1, fmt.Errorf("root must be a real directory: %s", cleanRoot)
	}
	return unix.Open(cleanRoot, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
}

func openatBeneath(dirfd int, rel string, flags uint64, mode uint64) (int, error) {
	fd, err := unix.Openat2(dirfd, rel, &unix.OpenHow{
		Flags:   flags,
		Mode:    mode,
		Resolve: unix.RESOLVE_BENEATH | unix.RESOLVE_NO_SYMLINKS,
	})
	if err == nil || !errors.Is(err, unix.ENOSYS) {
		return fd, err
	}
	// Fallback for kernels < 5.6: walk every component with O_DIRECTORY|O_NOFOLLOW.
	parts := strings.Split(filepath.Clean(rel), string(filepath.Separator))
	cur := dirfd
	closeCur := false
	for i, part := range parts {
		if part == "" || part == "." || part == ".." {
			if closeCur {
				_ = unix.Close(cur)
			}
			return -1, fmt.Errorf("invalid relative path segment: %s", rel)
		}
		if i < len(parts)-1 {
			next, stepErr := unix.Openat(cur, part, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
			if closeCur {
				_ = unix.Close(cur)
			}
			if stepErr != nil {
				return -1, stepErr
			}
			cur = next
			closeCur = true
			continue
		}
		finalFD, stepErr := unix.Openat(cur, part, int(flags)|unix.O_NOFOLLOW|unix.O_CLOEXEC, uint32(mode))
		if closeCur {
			_ = unix.Close(cur)
		}
		return finalFD, stepErr
	}
	return -1, fmt.Errorf("empty relative path")
}

// OpenRegularBeneath opens fullPath strictly beneath rootDir without following
// any symlink component along the relative path, verifying the result is a
// regular file.
func OpenRegularBeneath(rootDir, fullPath string) (*os.File, error) {
	rel, err := relWithinRoot(rootDir, fullPath)
	if err != nil {
		return nil, err
	}
	rootFD, err := openRootDirNoFollow(rootDir)
	if err != nil {
		return nil, err
	}
	defer unix.Close(rootFD)

	fd, err := openatBeneath(rootFD, rel, unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	file := os.NewFile(uintptr(fd), fullPath)
	info, err := file.Stat()
	if err != nil {
		_ = file.Close()
		return nil, err
	}
	if !info.Mode().IsRegular() {
		_ = file.Close()
		return nil, fmt.Errorf("source must be a regular file: %s", fullPath)
	}
	return file, nil
}

// RemoveBeneath unlinks fullPath relative to rootDir without following symlinks
// in any parent component.
func RemoveBeneath(rootDir, fullPath string) error {
	rel, err := relWithinRoot(rootDir, fullPath)
	if err != nil {
		return err
	}
	rootFD, err := openRootDirNoFollow(rootDir)
	if err != nil {
		return err
	}
	defer unix.Close(rootFD)

	parentRel := filepath.Dir(rel)
	base := filepath.Base(rel)
	parentFD := rootFD
	if parentRel != "." {
		parentFD, err = openatBeneath(rootFD, parentRel, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
		if err != nil {
			return err
		}
		defer unix.Close(parentFD)
	}
	return unix.Unlinkat(parentFD, base, 0)
}

// PruneFilesBeneath keeps at most keep newest regular files matching suffix
// directly inside rootDir, operating strictly through an O_NOFOLLOW directory
// descriptor to prevent symlink-swap deletion outside rootDir.
func PruneFilesBeneath(rootDir, suffix string, keep int) error {
	if keep < 0 {
		keep = 0
	}
	cleanRoot := filepath.Clean(rootDir)
	rootFD, err := openRootDirNoFollow(cleanRoot)
	if err != nil {
		return err
	}
	dir := os.NewFile(uintptr(rootFD), cleanRoot)
	defer dir.Close()

	entries, err := dir.ReadDir(-1)
	if err != nil {
		return err
	}
	type item struct {
		name string
		sec  int64
		nsec int64
	}
	var files []item
	for _, e := range entries {
		name := e.Name()
		if name == "." || name == ".." || strings.ContainsRune(name, filepath.Separator) || !strings.HasSuffix(name, suffix) {
			continue
		}
		var st unix.Stat_t
		if err := unix.Fstatat(int(dir.Fd()), name, &st, unix.AT_SYMLINK_NOFOLLOW); err != nil {
			continue
		}
		if st.Mode&unix.S_IFMT != unix.S_IFREG {
			continue
		}
		files = append(files, item{name: name, sec: int64(st.Mtim.Sec), nsec: int64(st.Mtim.Nsec)})
	}
	sort.Slice(files, func(i, j int) bool {
		if files[i].sec != files[j].sec {
			return files[i].sec > files[j].sec
		}
		if files[i].nsec != files[j].nsec {
			return files[i].nsec > files[j].nsec
		}
		return files[i].name > files[j].name
	})
	for i := keep; i < len(files); i++ {
		_ = unix.Unlinkat(int(dir.Fd()), files[i].name, 0)
	}
	return nil
}

// AtomicWriteFileBeneath atomically creates and renames a flat file directly
// inside rootDir using an opened directory descriptor, preventing parent
// directory symlink swaps during long writes.
func AtomicWriteFileBeneath(rootDir, fullPath string, mode fs.FileMode, ownerUser, ownerGroup string, writeFn func(f *os.File) error) error {
	cleanRoot := filepath.Clean(rootDir)
	cleanPath := filepath.Clean(fullPath)
	if filepath.Dir(cleanPath) != cleanRoot {
		return fmt.Errorf("target must be directly inside %s", cleanRoot)
	}
	base := filepath.Base(cleanPath)
	if base == "" || base == "." || base == ".." || strings.ContainsRune(base, filepath.Separator) {
		return fmt.Errorf("invalid target filename: %s", base)
	}
	rootFD, err := openRootDirNoFollow(cleanRoot)
	if err != nil {
		return err
	}
	defer unix.Close(rootFD)

	suffix, err := randomHex(8)
	if err != nil {
		return err
	}
	tmpName := ".outpost-tmp-" + suffix
	fd, err := openatBeneath(rootFD, tmpName, unix.O_WRONLY|unix.O_CREAT|unix.O_EXCL|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0600)
	if err != nil {
		return err
	}
	file := os.NewFile(uintptr(fd), filepath.Join(cleanRoot, tmpName))
	cleanup := func() {
		_ = file.Close()
		_ = unix.Unlinkat(rootFD, tmpName, 0)
	}
	if err := writeFn(file); err != nil {
		cleanup()
		return err
	}
	uid, gid, err := lookupUserGroup(ownerUser, ownerGroup)
	if err != nil {
		cleanup()
		return err
	}
	if uid >= 0 || gid >= 0 {
		if err := file.Chown(uid, gid); err != nil {
			cleanup()
			return err
		}
	}
	if err := file.Chmod(mode); err != nil {
		cleanup()
		return err
	}
	if err := file.Sync(); err != nil {
		cleanup()
		return err
	}
	if err := file.Close(); err != nil {
		_ = unix.Unlinkat(rootFD, tmpName, 0)
		return err
	}
	if err := unix.Renameat(rootFD, tmpName, rootFD, base); err != nil {
		_ = unix.Unlinkat(rootFD, tmpName, 0)
		return err
	}
	return nil
}

func applyCommandCredential(cmd *exec.Cmd, uid, gid int) {
	if os.Geteuid() != 0 || uid < 0 || gid < 0 {
		return
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Credential: &syscall.Credential{
			Uid: uint32(uid),
			Gid: uint32(gid),
		},
	}
}
