//go:build !linux

package hostops

import (
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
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

func walkParentFD(rootFD int, rel string) (int, string, func(), error) {
	parts := strings.Split(filepath.Clean(rel), string(filepath.Separator))
	if len(parts) == 0 {
		return -1, "", func() {}, fmt.Errorf("empty relative path")
	}
	cur := rootFD
	closeCur := false
	for i := 0; i < len(parts)-1; i++ {
		part := parts[i]
		if part == "" || part == "." || part == ".." {
			if closeCur {
				_ = unix.Close(cur)
			}
			return -1, "", func() {}, fmt.Errorf("invalid path segment: %s", rel)
		}
		next, err := unix.Openat(cur, part, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
		if closeCur {
			_ = unix.Close(cur)
		}
		if err != nil {
			return -1, "", func() {}, err
		}
		cur = next
		closeCur = true
	}
	base := parts[len(parts)-1]
	if base == "" || base == "." || base == ".." {
		if closeCur {
			_ = unix.Close(cur)
		}
		return -1, "", func() {}, fmt.Errorf("invalid final path segment: %s", rel)
	}
	cleanup := func() {
		if closeCur {
			_ = unix.Close(cur)
		}
	}
	return cur, base, cleanup, nil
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

	parentFD, base, closeParent, err := walkParentFD(rootFD, rel)
	if err != nil {
		return nil, err
	}
	defer closeParent()

	fd, err := unix.Openat(parentFD, base, unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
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

	parentFD, base, closeParent, err := walkParentFD(rootFD, rel)
	if err != nil {
		return err
	}
	defer closeParent()

	return unix.Unlinkat(parentFD, base, 0)
}

// AtomicWriteFileBeneath atomically creates and renames a flat file directly
// inside rootDir using an opened directory descriptor.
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
	fd, err := unix.Openat(rootFD, tmpName, unix.O_WRONLY|unix.O_CREAT|unix.O_EXCL|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0600)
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
			Uid:         uint32(uid),
			Gid:         uint32(gid),
			NoSetGroups: true,
		},
	}
}
