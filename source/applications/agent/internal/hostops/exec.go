package hostops

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/netip"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const (
	OptRoot          = "/opt/outpost"
	StagingDir       = "/opt/outpost/.staging"
	CurrentLink      = "/opt/outpost/current"
	ReleasesDir      = "/opt/outpost/releases"
	EnginesRoot      = "/opt/outpost/engines"
	EtcRoot          = "/etc/outpost"
	EnvFile          = "/etc/outpost/outpost.env"
	EnginesEtcDir    = "/etc/outpost/engines"
	TLSMirrorDir     = "/etc/outpost/tls"
	TLSMirrorCert    = "/etc/outpost/tls/fullchain.pem"
	TLSMirrorKey     = "/etc/outpost/tls/privkey.pem"
	DataDir          = "/var/lib/outpost"
	RuntimeDir       = "/var/lib/outpost/runtime"
	BackupsDir       = "/var/lib/outpost/backups"
	IncomingDir      = "/var/lib/outpost/incoming"
	SnapshotsDir     = "/var/lib/outpost/update-snapshots"
	DatabasePath     = "/var/lib/outpost/outpost.sqlite"
	MasterKeyPath    = "/var/lib/outpost/master.key"
	RunDir           = "/run/outpost"
	RestoreLockPath  = "/run/outpost/restore.lock"
	SystemdDir       = "/etc/systemd/system"
	RenewalHookPath  = "/etc/letsencrypt/renewal-hooks/deploy/outpost"
	NginxSitePath    = "/etc/nginx/sites-available/outpost"
	AcmeWebroot      = "/var/www/outpost-acme"
	ReleasePublicKey = "/opt/outpost/current/infra/release/minisign.pub"
	OutpostctlBin    = "/opt/outpost/current/bin/outpost"
	RunCertbotScript = "/opt/outpost/current/infra/scripts/run-certbot"
	ReadyzURL        = "http://127.0.0.1:8181/readyz"
	DefaultPathEnv   = "PATH=/usr/sbin:/usr/bin:/sbin:/bin"
)

var (
	domainRegex      = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$`)
	versionRegex     = regexp.MustCompile(`^[0-9][0-9A-Za-z.-]{0,39}$`)
	adminPathRegex   = regexp.MustCompile(`^/[a-zA-Z0-9._~-]{1,64}$`)
	sha256Regex      = regexp.MustCompile(`^[a-f0-9]{64}$`)
	uuidRegex        = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
	xhttpPathRegex   = regexp.MustCompile(`^/[a-zA-Z0-9._~-]{8,128}$`)
	grpcServiceRegex = regexp.MustCompile(`^[a-zA-Z0-9._~-]{8,128}$`)
	statsSecretRegex = regexp.MustCompile(`^[a-f0-9]{48}$`)
)

func RequireRoot() error {
	if os.Geteuid() != 0 {
		return errors.New("Run as root")
	}
	return nil
}

func RunCmd(ctx context.Context, name string, args ...string) (string, error) {
	return RunCmdEnv(ctx, nil, "", name, args...)
}

func RunCmdEnv(ctx context.Context, extraEnv []string, stdin string, name string, args ...string) (string, error) {
	return runCmdConfigured(ctx, -1, -1, extraEnv, stdin, "", name, args...)
}

func runCmdConfigured(ctx context.Context, uid, gid int, extraEnv []string, stdin, workDir, name string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	env := []string{DefaultPathEnv, "LANG=C.UTF-8", "LC_ALL=C"}
	env = append(env, extraEnv...)
	cmd.Env = env
	if workDir != "" {
		cmd.Dir = workDir
	}
	if stdin != "" {
		cmd.Stdin = strings.NewReader(stdin)
	}
	applyCommandCredential(cmd, uid, gid)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return string(out), fmt.Errorf("%s failed: %w", name, err)
	}
	return string(out), nil
}

func runCmdStdoutConfigured(ctx context.Context, uid, gid int, extraEnv []string, name string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	env := []string{DefaultPathEnv, "LANG=C.UTF-8", "LC_ALL=C"}
	env = append(env, extraEnv...)
	cmd.Env = env
	applyCommandCredential(cmd, uid, gid)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return stdout.String(), fmt.Errorf("%s failed: %w: %s", name, err, strings.TrimSpace(stderr.String()))
	}
	return stdout.String(), nil
}

func outpostIdentity() (int, int, error) {
	if os.Geteuid() != 0 {
		return -1, -1, nil
	}
	uid, errU := LookupUserUID("outpost")
	gid, errG := LookupGroupGID("outpost")
	if errU != nil || errG != nil {
		return -1, -1, fmt.Errorf("failed to resolve outpost user/group for privilege drop: uidErr=%v gidErr=%v", errU, errG)
	}
	return uid, gid, nil
}

func unprivilegedValidationIdentity() (int, int, error) {
	if os.Geteuid() != 0 {
		return -1, -1, nil
	}
	uid, errU := LookupUserUID("nobody")
	if errU != nil {
		return -1, -1, fmt.Errorf("failed to resolve nobody user for unprivileged validation: %w", errU)
	}
	if gid, err := LookupGroupGID("nogroup"); err == nil {
		return uid, gid, nil
	}
	if gid, err := LookupGroupGID("nobody"); err == nil {
		return uid, gid, nil
	}
	return -1, -1, errors.New("failed to resolve nogroup/nobody group for unprivileged validation")
}

func RunCmdStdout(ctx context.Context, name string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Env = []string{DefaultPathEnv, "LANG=C.UTF-8", "LC_ALL=C"}
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return stdout.String(), fmt.Errorf("%s failed: %w: %s", name, err, strings.TrimSpace(stderr.String()))
	}
	return stdout.String(), nil
}

func Systemctl(ctx context.Context, args ...string) (string, error) {
	return RunCmd(ctx, "systemctl", args...)
}

func IsServiceActive(ctx context.Context, service string) bool {
	_, err := RunCmd(ctx, "systemctl", "is-active", "--quiet", service)
	return err == nil
}

func IsServiceEnabled(ctx context.Context, service string) bool {
	_, err := RunCmd(ctx, "systemctl", "is-enabled", "--quiet", service)
	return err == nil
}

func Outpostctl(ctx context.Context, binary string, extraEnv []string, args ...string) (string, error) {
	if binary == "" {
		binary = OutpostctlBin
	}
	return runCmdStdoutConfigured(ctx, -1, -1, extraEnv, binary, args...)
}

func OutpostctlAsOutpost(ctx context.Context, binary string, extraEnv []string, args ...string) (string, error) {
	if binary == "" {
		binary = OutpostctlBin
	}
	uid, gid, err := outpostIdentity()
	if err != nil {
		return "", err
	}
	return runCmdStdoutConfigured(ctx, uid, gid, extraEnv, binary, args...)
}

type EngineInfo struct {
	ID          string
	Service     string
	ConfigFile  string
	ArchiveType string
	Binary      string
	Version     string
	Checksum    string
	DefaultURL  string
	PublicPorts string
	HealthPorts string
}

func GetEngineInfo(ctx context.Context, outpostctlBin, engine string) (EngineInfo, error) {
	out, err := Outpostctl(ctx, outpostctlBin, nil, "engine-info", engine)
	if err != nil {
		return EngineInfo{}, errors.New("Unknown engine")
	}
	lines := splitFixedLines(out)
	if len(lines) != 9 {
		return EngineInfo{}, errors.New("Unknown engine")
	}
	return EngineInfo{
		ID:          engine,
		Service:     lines[0],
		ConfigFile:  lines[1],
		ArchiveType: lines[2],
		Binary:      lines[3],
		Version:     lines[4],
		Checksum:    lines[5],
		DefaultURL:  lines[6],
		PublicPorts: lines[7],
		HealthPorts: lines[8],
	}, nil
}

func ListEngines(ctx context.Context, outpostctlBin, flag string) ([]string, error) {
	args := []string{"engine-list"}
	if flag != "" {
		args = append(args, flag)
	}
	out, err := Outpostctl(ctx, outpostctlBin, nil, args...)
	if err != nil {
		return nil, err
	}
	return splitNonEmptyLines(out), nil
}

type EngineReleaseInfo struct {
	Checksum     string
	URL          string
	ArchiveType  string
	SignatureURL string
}

func GetEngineReleaseInfo(ctx context.Context, outpostctlBin, engine, version, checksum string) (EngineReleaseInfo, error) {
	args := []string{"engine-release-info", engine, version}
	if checksum != "" {
		args = append(args, checksum)
	}
	out, err := Outpostctl(ctx, outpostctlBin, nil, args...)
	if err != nil {
		return EngineReleaseInfo{}, errors.New("Official engine release could not be verified")
	}
	lines := splitFixedLines(out)
	if len(lines) != 4 {
		return EngineReleaseInfo{}, errors.New("Official engine release could not be verified")
	}
	return EngineReleaseInfo{
		Checksum:     lines[0],
		URL:          lines[1],
		ArchiveType:  lines[2],
		SignatureURL: lines[3],
	}, nil
}

func SQLiteExec(ctx context.Context, dbPath, query string) (string, error) {
	return RunCmdStdout(ctx, "sqlite3", "-cmd", ".timeout 5000", dbPath, query)
}

func SQLiteExecAsOutpost(ctx context.Context, dbPath, query string) (string, error) {
	uid, gid, err := outpostIdentity()
	if err != nil {
		return "", err
	}
	return runCmdStdoutConfigured(ctx, uid, gid, nil, "sqlite3", "-cmd", ".timeout 5000", dbPath, query)
}

func SQLiteBackup(ctx context.Context, dbPath, dest string) error {
	if strings.ContainsRune(dest, '\'') {
		return errors.New("invalid backup destination path")
	}
	_, err := SQLiteExec(ctx, dbPath, fmt.Sprintf(".backup '%s'", dest))
	return err
}

func SQLiteBackupAsOutpost(ctx context.Context, dbPath, dest string) error {
	if strings.ContainsRune(dest, '\'') {
		return errors.New("invalid backup destination path")
	}
	_, err := SQLiteExecAsOutpost(ctx, dbPath, fmt.Sprintf(".backup '%s'", dest))
	return err
}

func SQLiteQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "''") + "'"
}

func ReadEnvValue(path, key string) (string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	prefix := key + "="
	count := 0
	value := ""
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSuffix(line, "\r")
		if strings.HasPrefix(line, prefix) {
			count++
			value = strings.TrimPrefix(line, prefix)
		}
	}
	if count != 1 {
		return "", fmt.Errorf("Environment key %s is missing or duplicated", key)
	}
	return value, nil
}

func ValidDomain(value string) bool {
	if len(value) > 253 || ValidIPv4(value) || !domainRegex.MatchString(value) {
		return false
	}
	idx := strings.LastIndexByte(value, '.')
	if idx < 0 {
		return false
	}
	for _, c := range value[idx+1:] {
		if c >= 'a' && c <= 'z' {
			return true
		}
	}
	return false
}

func ValidIPv4(value string) bool {
	addr, err := netip.ParseAddr(value)
	return err == nil && addr.Is4()
}

func ValidVersion(value string) bool     { return versionRegex.MatchString(value) }
func ValidAdminPath(value string) bool   { return adminPathRegex.MatchString(value) }
func ValidSHA256(value string) bool      { return sha256Regex.MatchString(value) }
func ValidOperationID(value string) bool { return uuidRegex.MatchString(value) }
func ValidXHTTPPath(value string) bool   { return xhttpPathRegex.MatchString(value) }
func ValidGRPCService(value string) bool { return grpcServiceRegex.MatchString(value) }
func ValidStatsSecret(value string) bool { return statsSecretRegex.MatchString(value) }

func EnsureRootStagingDir() error {
	return EnsureDir(StagingDir, 0700, "root", "root")
}

func CreateRootTempDir(prefix string) (string, error) {
	if err := EnsureRootStagingDir(); err != nil {
		return "", err
	}
	dir, err := os.MkdirTemp(StagingDir, prefix)
	if err != nil {
		return "", err
	}
	if err := os.Chmod(dir, 0700); err != nil {
		_ = os.RemoveAll(dir)
		return "", err
	}
	return dir, nil
}

func ProdOutpostEnv() []string {
	return []string{
		"OUTPOST_ENV=production",
		"OUTPOST_DATA_DIR=" + DataDir,
		"OUTPOST_DATABASE=" + DatabasePath,
	}
}

func IsInsideDir(root, candidate string) bool {
	cleanRoot := filepath.Clean(root)
	if rootInfo, rootStatErr := os.Lstat(cleanRoot); rootStatErr == nil && rootInfo.Mode()&os.ModeSymlink != 0 {
		return false
	}
	clean := filepath.Clean(candidate)
	lexicalRel, err := filepath.Rel(cleanRoot, clean)
	if err != nil || lexicalRel == "." || lexicalRel == ".." || filepath.IsAbs(lexicalRel) || strings.HasPrefix(lexicalRel, ".."+string(filepath.Separator)) {
		return false
	}
	// Reject any symlink component below root, even if deeper descendants do not exist yet.
	prefix := cleanRoot
	for _, segment := range strings.Split(lexicalRel, string(filepath.Separator)) {
		prefix = filepath.Join(prefix, segment)
		info, statErr := os.Lstat(prefix)
		if statErr != nil {
			if errors.Is(statErr, os.ErrNotExist) {
				break
			}
			return false
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return false
		}
	}
	resolvedRoot := cleanRoot
	if resolved, err := filepath.EvalSymlinks(cleanRoot); err == nil {
		resolvedRoot = resolved
	}
	// Walk upward to nearest existing ancestor and verify real containment.
	ancestor := clean
	var tail []string
	for {
		if resolved, err := filepath.EvalSymlinks(ancestor); err == nil {
			parts := append([]string{resolved}, tail...)
			resolvedCandidate := filepath.Join(parts...)
			rel, relErr := filepath.Rel(resolvedRoot, resolvedCandidate)
			if relErr != nil || rel == "." || rel == ".." || filepath.IsAbs(rel) {
				return false
			}
			return !strings.HasPrefix(rel, ".."+string(filepath.Separator))
		}
		parent := filepath.Dir(ancestor)
		if parent == ancestor {
			return false
		}
		tail = append([]string{filepath.Base(ancestor)}, tail...)
		ancestor = parent
	}
}

func RequireRegularFile(path string) error {
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return fmt.Errorf("source must be a regular file: %s", path)
	}
	return nil
}

func LookupGroupGID(name string) (int, error) {
	group, err := user.LookupGroup(name)
	if err != nil {
		return -1, err
	}
	return strconv.Atoi(group.Gid)
}

func LookupUserUID(name string) (int, error) {
	u, err := user.Lookup(name)
	if err != nil {
		return -1, err
	}
	return strconv.Atoi(u.Uid)
}

func AtomicWriteBytes(target string, data []byte, mode fs.FileMode, ownerUser, ownerGroup string) error {
	dir := filepath.Dir(target)
	tmp, err := os.CreateTemp(dir, ".outpost-tmp-*")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	cleanup := func() {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
	}
	if _, err := tmp.Write(data); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Chmod(mode); err != nil {
		cleanup()
		return err
	}
	if ownerUser != "" || ownerGroup != "" {
		uid, gid := -1, -1
		if ownerUser != "" {
			if ownerUser == "root" {
				uid = 0
			} else if uid, err = LookupUserUID(ownerUser); err != nil {
				cleanup()
				return err
			}
		}
		if ownerGroup != "" {
			if ownerGroup == "root" {
				gid = 0
			} else if gid, err = LookupGroupGID(ownerGroup); err != nil {
				cleanup()
				return err
			}
		}
		if err := tmp.Chown(uid, gid); err != nil {
			cleanup()
			return err
		}
	}
	if err := tmp.Sync(); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	if err := os.Rename(tmpPath, target); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
}

const maxCopiedFileBytes = 4 << 30

func AtomicCopyFile(src, dst string, mode fs.FileMode, ownerUser, ownerGroup string) error {
	in, err := os.OpenFile(src, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return err
	}
	defer in.Close()
	info, err := in.Stat()
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("source must be a regular file: %s", src)
	}
	dir := filepath.Dir(dst)
	tmp, err := os.CreateTemp(dir, ".outpost-tmp-*")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	cleanup := func() {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
	}
	copied, err := io.Copy(tmp, io.LimitReader(in, maxCopiedFileBytes+1))
	if err != nil {
		cleanup()
		return err
	}
	if copied > maxCopiedFileBytes {
		cleanup()
		return fmt.Errorf("source exceeds maximum allowed size: %s", src)
	}
	if err := tmp.Chmod(mode); err != nil {
		cleanup()
		return err
	}
	if ownerUser != "" || ownerGroup != "" {
		uid, gid := -1, -1
		if ownerUser != "" {
			if ownerUser == "root" {
				uid = 0
			} else if uid, err = LookupUserUID(ownerUser); err != nil {
				cleanup()
				return err
			}
		}
		if ownerGroup != "" {
			if ownerGroup == "root" {
				gid = 0
			} else if gid, err = LookupGroupGID(ownerGroup); err != nil {
				cleanup()
				return err
			}
		}
		if err := tmp.Chown(uid, gid); err != nil {
			cleanup()
			return err
		}
	}
	if err := tmp.Sync(); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	if err := os.Rename(tmpPath, dst); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
}

func CopyDir(src, dst string) error {
	return filepath.WalkDir(src, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dst, rel)
		info, err := os.Lstat(path)
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return os.MkdirAll(target, info.Mode().Perm())
		}
		if info.Mode()&os.ModeSymlink != 0 {
			linkTarget, err := os.Readlink(path)
			if err != nil {
				return err
			}
			_ = os.Remove(target)
			return os.Symlink(linkTarget, target)
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("unsupported file type in copy: %s", path)
		}
		if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
			return err
		}
		return copyFileRaw(path, target, info.Mode().Perm())
	})
}

func copyFileRaw(src, dst string, mode fs.FileMode) error {
	in, err := os.OpenFile(src, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return err
	}
	defer in.Close()
	info, err := in.Stat()
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("source must be a regular file: %s", src)
	}
	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, mode)
	if err != nil {
		return err
	}
	copied, err := io.Copy(out, io.LimitReader(in, maxCopiedFileBytes+1))
	if err != nil {
		_ = out.Close()
		_ = os.Remove(dst)
		return err
	}
	if copied > maxCopiedFileBytes {
		_ = out.Close()
		_ = os.Remove(dst)
		return fmt.Errorf("source exceeds maximum allowed size: %s", src)
	}
	return out.Close()
}

func EnsureDir(path string, mode fs.FileMode, ownerUser, ownerGroup string) error {
	if err := os.MkdirAll(path, mode); err != nil {
		return err
	}
	dirFile, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return err
	}
	defer dirFile.Close()
	info, err := dirFile.Stat()
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("expected directory: %s", path)
	}
	if err := dirFile.Chmod(mode); err != nil {
		return err
	}
	if ownerUser != "" || ownerGroup != "" {
		uid, gid := -1, -1
		if ownerUser != "" {
			if ownerUser == "root" {
				uid = 0
			} else if uid, err = LookupUserUID(ownerUser); err != nil {
				return err
			}
		}
		if ownerGroup != "" {
			if ownerGroup == "root" {
				gid = 0
			} else if gid, err = LookupGroupGID(ownerGroup); err != nil {
				return err
			}
		}
		if err := dirFile.Chown(uid, gid); err != nil {
			return err
		}
	}
	return nil
}

func FilesEqual(a, b string) bool {
	infoA, errA := os.Stat(a)
	infoB, errB := os.Stat(b)
	if errA != nil || errB != nil || infoA.Size() != infoB.Size() {
		return false
	}
	bytesA, errA := os.ReadFile(a)
	bytesB, errB := os.ReadFile(b)
	if errA != nil || errB != nil {
		return false
	}
	return bytes.Equal(bytesA, bytesB)
}

func FileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func IsExecutable(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir() && info.Mode().Perm()&0111 != 0
}

func DirExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

func ReplaceSymlink(target, linkPath string) error {
	tmp := linkPath + ".tmp"
	_ = os.Remove(tmp)
	if err := os.Symlink(target, tmp); err != nil {
		return err
	}
	if err := os.Rename(tmp, linkPath); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func WaitReadyz(ctx context.Context, timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	for {
		if err := probeReadyz(ctx); err == nil {
			return nil
		}
		if time.Now().After(deadline) {
			return errors.New("application did not become ready in time")
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(1 * time.Second):
		}
	}
}

func probeReadyz(ctx context.Context) error {
	reqCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, ReadyzURL, nil)
	if err != nil {
		return err
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("readyz returned HTTP %d", resp.StatusCode)
	}
	return nil
}

func WaitAgentSocket(ctx context.Context, socketPath string, timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		conn, err := net.DialTimeout("unix", socketPath, 250*time.Millisecond)
		if err == nil {
			_ = conn.Close()
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("agent socket did not become ready in time: %s", socketPath)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
}

var (
	ErrLockHeld                = errors.New("lock is already held")
	allowedExtraOutpostEnvKeys = map[string]bool{
		"OUTPOST_RULESET_INDEX":      true,
		"OUTPOST_RULESET_PUBLIC_KEY": true,
		"OUTPOST_RULESET_DIR":        true,
		"OUTPOST_AGENT_SOCKET":       true,
	}
)

func MergeOutpostEnv(existing []byte, rendered string) string {
	managed := make(map[string]bool)
	var out []string
	for _, line := range strings.Split(strings.ReplaceAll(rendered, "\r\n", "\n"), "\n") {
		trimmed := strings.TrimSuffix(line, "\r")
		if trimmed == "" {
			continue
		}
		if key, _, ok := strings.Cut(trimmed, "="); ok && key != "" && !strings.HasPrefix(key, "#") {
			managed[key] = true
		}
		out = append(out, trimmed)
	}
	seenExtra := make(map[string]bool)
	for _, line := range strings.Split(strings.ReplaceAll(string(existing), "\r\n", "\n"), "\n") {
		trimmed := strings.TrimSuffix(line, "\r")
		if trimmed == "" || strings.HasPrefix(strings.TrimSpace(trimmed), "#") {
			continue
		}
		key, _, ok := strings.Cut(trimmed, "=")
		if !ok || key == "" || !allowedExtraOutpostEnvKeys[key] || managed[key] || seenExtra[key] {
			continue
		}
		seenExtra[key] = true
		out = append(out, trimmed)
	}
	if len(out) == 0 {
		return ""
	}
	return strings.Join(out, "\n") + "\n"
}

func AcquireFlock(lockPath string) (func(), error) {
	dir := filepath.Dir(lockPath)
	if !DirExists(dir) {
		if err := EnsureDir(dir, 0750, "root", "outpost"); err != nil {
			return nil, err
		}
	}
	file, err := os.OpenFile(lockPath, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err := syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		_ = file.Close()
		return nil, ErrLockHeld
	}
	return func() {
		_ = syscall.Flock(int(file.Fd()), syscall.LOCK_UN)
		_ = file.Close()
	}, nil
}

func splitFixedLines(text string) []string {
	trimmed := strings.TrimSuffix(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	if trimmed == "" {
		return nil
	}
	return strings.Split(trimmed, "\n")
}

func splitNonEmptyLines(text string) []string {
	var result []string
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSuffix(line, "\r")
		if line != "" {
			result = append(result, line)
		}
	}
	return result
}
