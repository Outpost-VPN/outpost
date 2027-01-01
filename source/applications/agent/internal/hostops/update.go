package hostops

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// OutpostctlPath is the installed host wrapper updated during application upgrades.
var OutpostctlPath = "/usr/local/bin/outpostctl"

type releaseManifest struct {
	Version string `json:"version"`
}

func ApplyUpdate(ctx context.Context, archive, signature, expectedVersion, operationID string) (string, error) {
	if err := RequireRoot(); err != nil {
		return "", err
	}
	if archive == "" {
		return "", errors.New("Release archive not found")
	}
	if signature == "" {
		signature = archive + ".minisig"
	}
	if operationID != "" && !ValidOperationID(operationID) {
		return "", errors.New("Invalid operation ID")
	}
	if !FileExists(archive) {
		return "", errors.New("Release archive not found")
	}
	if !FileExists(signature) {
		return "", errors.New("Release signature not found")
	}
	if !FileExists(ReleasePublicKey) {
		return "", errors.New("Trusted release public key not found")
	}

	// Stage untrusted archive and signature into a root-owned 0700 directory
	// using O_NOFOLLOW before verifying the signature, preventing TOCTOU swaps.
	updateTmp, err := CreateRootTempDir("update.")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(updateTmp)

	stagedArchive := filepath.Join(updateTmp, "release.tar.gz")
	stagedSignature := filepath.Join(updateTmp, "release.tar.gz.minisig")
	archiveInIncoming := IsInsideDir(IncomingDir, archive)
	signatureInIncoming := IsInsideDir(IncomingDir, signature)
	if archiveInIncoming {
		if err := CopyRegularBeneath(IncomingDir, archive, stagedArchive, 0600); err != nil {
			return "", errors.New("Release archive not found")
		}
	} else if err := copyFileRaw(archive, stagedArchive, 0600); err != nil {
		return "", errors.New("Release archive not found")
	}
	if signatureInIncoming {
		if err := CopyRegularBeneath(IncomingDir, signature, stagedSignature, 0600); err != nil {
			return "", errors.New("Release signature not found")
		}
	} else if err := copyFileRaw(signature, stagedSignature, 0600); err != nil {
		return "", errors.New("Release signature not found")
	}

	// The detached signature is verified against the key from the already trusted
	// installed release before any archive entry is parsed or extracted.
	if out, err := RunCmd(ctx, "minisign", "-Vm", stagedArchive, "-x", stagedSignature, "-p", ReleasePublicKey); err != nil {
		return out, errors.New("release archive signature verification failed")
	}

	markProgress := func(progress int, message string) {
		if operationID == "" {
			return
		}
		query := fmt.Sprintf(
			"UPDATE operations SET status='running', progress=%d, message=%s, error=NULL, updated_at=strftime('%%Y-%%m-%%dT%%H:%%M:%%fZ','now') WHERE id=%s AND kind='update.apply';",
			progress, SQLiteQuote(message), SQLiteQuote(operationID),
		)
		var lastErr error
		for attempt := 0; attempt < 2; attempt++ {
			if _, err := SQLiteExecAsOutpost(ctx, DatabasePath, query); err == nil {
				return
			} else {
				lastErr = err
			}
			if attempt < 1 {
				select {
				case <-ctx.Done():
					fmt.Fprintf(os.Stderr, "outpost-agent: failed to mark update progress (%d, %s) for %s: %v\n", progress, message, operationID, lastErr)
					return
				case <-time.After(250 * time.Millisecond):
				}
			}
		}
		fmt.Fprintf(os.Stderr, "outpost-agent: failed to mark update progress (%d, %s) for %s: %v\n", progress, message, operationID, lastErr)
	}
	rollbackReason := "Update failed and was rolled back"
	markOperation := func(status, resolvedVersion string) {
		if operationID == "" {
			return
		}
		var query string
		if status == "completed" {
			resultJSON := fmt.Sprintf(`{"ok":true,"version":"%s"}`, resolvedVersion)
			query = fmt.Sprintf(
				"UPDATE operations SET status='completed', progress=100, message='operation.completed', result_json=%s, error=NULL, updated_at=strftime('%%Y-%%m-%%dT%%H:%%M:%%fZ','now') WHERE id=%s AND kind='update.apply';",
				SQLiteQuote(resultJSON), SQLiteQuote(operationID),
			)
		} else {
			query = fmt.Sprintf(
				"UPDATE operations SET status='failed', error=%s, updated_at=strftime('%%Y-%%m-%%dT%%H:%%M:%%fZ','now') WHERE id=%s AND kind='update.apply';",
				SQLiteQuote(rollbackReason), SQLiteQuote(operationID),
			)
		}
		var lastErr error
		for attempt := 0; attempt < 8; attempt++ {
			if _, err := SQLiteExecAsOutpost(ctx, DatabasePath, query); err == nil {
				return
			} else {
				lastErr = err
			}
			if attempt < 7 {
				select {
				case <-ctx.Done():
					fmt.Fprintf(os.Stderr, "outpost-agent: failed to mark update operation (%s) for %s: %v\n", status, operationID, lastErr)
					return
				case <-time.After(250 * time.Millisecond):
				}
			}
		}
		fmt.Fprintf(os.Stderr, "outpost-agent: failed to mark update operation (%s) for %s: %v\n", status, operationID, lastErr)
	}

	if !FileExists(EnvFile) {
		return "", errors.New("Outpost environment not found")
	}
	markProgress(15, "operation.update_verifying")

	extractDir := filepath.Join(updateTmp, "extracted")
	if err := os.Mkdir(extractDir, 0700); err != nil {
		return "", err
	}

	unlock, err := AcquireFlock(filepath.Join(ReleasesDir, ".update.lock"))
	if err != nil {
		return "", fmt.Errorf("cannot lock application update: %w", err)
	}
	defer unlock()
	previous, err := currentVersionDir(ReleasesDir, CurrentLink)
	if err != nil {
		return "", err
	}
	envPrevious := filepath.Join(updateTmp, "outpost.env.previous")
	hysteriaPrevious := filepath.Join(updateTmp, "hysteria.yaml.previous")
	xrayPrevious := filepath.Join(updateTmp, "xray.json.previous")
	if err := copyFileRaw(EnvFile, envPrevious, 0640); err != nil {
		return "", err
	}
	if err := copyFileRaw(hysteriaConfigPath, hysteriaPrevious, 0640); err != nil {
		return "", err
	}
	if err := copyFileRaw(xrayConfigPath, xrayPrevious, 0640); err != nil {
		return "", err
	}
	hysteriaWasActive := IsServiceActive(ctx, "hysteria-server")
	xrayWasActive := IsServiceActive(ctx, "xray")
	currentDomain, domainErr := ReadEnvValue(EnvFile, "OUTPOST_DOMAIN")
	syncTLS := false
	var tlsCertPrev, tlsKeyPrev []byte
	var hadTLSMirror bool
	if domainErr == nil && (ValidDomain(currentDomain) || ValidIPv4(currentDomain)) {
		liveDir := filepath.Join("/etc/letsencrypt/live", currentDomain)
		if FileExists(filepath.Join(liveDir, "fullchain.pem")) && FileExists(filepath.Join(liveDir, "privkey.pem")) {
			tlsCertPrev, tlsKeyPrev, hadTLSMirror, err = SnapshotTLSMirror(TLSMirrorDir)
			if err != nil {
				return "", err
			}
			syncTLS = true
		}
	}

	if err := extractReleaseTarGz(stagedArchive, extractDir); err != nil {
		return "", err
	}
	sourceDir, err := findSingleSubdir(extractDir)
	if err != nil {
		return "", err
	}
	manifestBytes, err := os.ReadFile(filepath.Join(sourceDir, "manifest.json"))
	if err != nil {
		return "", err
	}
	var manifest releaseManifest
	if err := json.Unmarshal(manifestBytes, &manifest); err != nil || !ValidVersion(manifest.Version) {
		return "", errors.New("Invalid release manifest")
	}
	version := manifest.Version
	if expectedVersion != "" && version != expectedVersion {
		return "", errors.New("Release manifest version does not match requested update")
	}
	if err := VerifySHA256Sums(sourceDir, filepath.Join(sourceDir, "SHA256SUMS")); err != nil {
		return "", err
	}
	if err := checkReleaseNotActive(ReleasesDir, previous, version); err != nil {
		return "", err
	}

	// Snapshot only managed optional files after verifying the extracted binary.
	nextCLI := filepath.Join(sourceDir, "bin", "outpost")
	optionalIDs, err := ListEngines(ctx, nextCLI, "--optional")
	if err != nil {
		return "", fmt.Errorf("outpostctl engine-list --optional failed: %w", err)
	}
	type optionalSnap struct {
		configFile string
		service    string
		wasActive  bool
		hadFile    bool
	}
	optionalDir := filepath.Join(updateTmp, "optional-engines")
	if err := os.Mkdir(optionalDir, 0700); err != nil {
		return "", err
	}
	optionals := make([]optionalSnap, 0, len(optionalIDs))
	for _, id := range optionalIDs {
		info, err := GetEngineInfo(ctx, nextCLI, id)
		if err != nil {
			return "", err
		}
		snap := optionalSnap{
			configFile: info.ConfigFile,
			service:    info.Service,
			wasActive:  IsServiceActive(ctx, info.Service),
		}
		src := filepath.Join(EnginesEtcDir, info.ConfigFile)
		if FileExists(src) {
			snap.hadFile = true
			if err := copyFileRaw(src, filepath.Join(optionalDir, info.ConfigFile), 0640); err != nil {
				return "", err
			}
		}
		optionals = append(optionals, snap)
	}

	unitsDir := filepath.Join(updateTmp, "units")
	if err := os.Mkdir(unitsDir, 0700); err != nil {
		return "", err
	}
	unitPaths, err := filepath.Glob(filepath.Join(sourceDir, "infra", "systemd", "*.service"))
	if err != nil {
		return "", err
	}
	type unitSnap struct {
		name    string
		hadFile bool
	}
	managedUnits := make([]unitSnap, 0, len(unitPaths))
	for _, unitPath := range unitPaths {
		name := filepath.Base(unitPath)
		snap := unitSnap{name: name}
		installed := filepath.Join(SystemdDir, name)
		if FileExists(installed) {
			snap.hadFile = true
			if err := copyFileRaw(installed, filepath.Join(unitsDir, name), 0644); err != nil {
				return "", err
			}
		}
		managedUnits = append(managedUnits, snap)
	}

	hadRenewalHook := false
	renewalHookPrevious := filepath.Join(updateTmp, "renewal-hook.previous")
	if FileExists(RenewalHookPath) {
		hadRenewalHook = true
		if err := copyFileRaw(RenewalHookPath, renewalHookPrevious, 0755); err != nil {
			return "", err
		}
	}
	outpostctlPrevious := filepath.Join(updateTmp, "outpostctl.previous")
	hadOutpostctl, err := snapshotOutpostctl(OutpostctlPath, outpostctlPrevious)
	if err != nil {
		return "", err
	}

	markProgress(30, "operation.update_snapshotting")
	nextEnvBytes, err := rewriteUpdateEnv(EnvFile, version)
	if err != nil {
		return "", err
	}

	next := filepath.Join(ReleasesDir, version)
	if err := EnsureDir(ReleasesDir, 0755, "root", "root"); err != nil {
		return "", err
	}
	if err := repairEngineAccess(EnginesRoot); err != nil {
		return "", err
	}
	if err := installRelease(sourceDir, next, CurrentLink, 0, 0); err != nil {
		return "", err
	}
	nextInstalled := true
	defer func() {
		if nextInstalled {
			// A failed rollback or unreadable link must never cost us the active release.
			if active, err := currentVersionDir(ReleasesDir, CurrentLink); err == nil && active == previous {
				_ = os.RemoveAll(next)
			}
		}
	}()
	if err := EnsureDir(SnapshotsDir, 0700, "outpost", "outpost"); err != nil {
		return "", err
	}

	snapshot := filepath.Join(SnapshotsDir, time.Now().UTC().Format("20060102T150405Z")+".sqlite")
	if out, err := Systemctl(ctx, "stop", "outpost"); err != nil {
		return out, err
	}
	if _, err := SQLiteExecAsOutpost(ctx, DatabasePath, "PRAGMA wal_checkpoint(TRUNCATE);"); err != nil {
		rollbackReason = "Database checkpoint failed before update"
		markOperation("failed", "")
		_, _ = Systemctl(ctx, "start", "outpost")
		return "", err
	}
	if err := SQLiteBackupAsOutpost(ctx, DatabasePath, snapshot); err != nil {
		rollbackReason = "Database snapshot failed before update"
		markOperation("failed", "")
		_, _ = Systemctl(ctx, "start", "outpost")
		return "", err
	}
	markProgress(50, "operation.update_installing")

	armed := true
	defer func() {
		if !armed {
			return
		}
		_, _ = Systemctl(ctx, "stop", "outpost")
		_ = os.Remove(DatabasePath + "-wal")
		_ = os.Remove(DatabasePath + "-shm")
		_ = ReplaceSymlink(previous, CurrentLink)
		_ = AtomicCopyFile(snapshot, DatabasePath, 0600, "outpost", "outpost")
		_ = AtomicCopyFile(envPrevious, EnvFile, 0640, "root", "outpost")
		_ = AtomicCopyFile(hysteriaPrevious, hysteriaConfigPath, 0640, "root", "outpost")
		_ = AtomicCopyFile(xrayPrevious, xrayConfigPath, 0640, "root", "outpost")
		for _, snap := range optionals {
			dst := filepath.Join(EnginesEtcDir, snap.configFile)
			if snap.hadFile {
				_ = AtomicCopyFile(filepath.Join(optionalDir, snap.configFile), dst, 0640, "root", "outpost")
			} else {
				_ = os.Remove(dst)
			}
		}
		for _, unit := range managedUnits {
			dst := filepath.Join(SystemdDir, unit.name)
			if unit.hadFile {
				_ = AtomicCopyFile(filepath.Join(unitsDir, unit.name), dst, 0644, "root", "root")
			} else {
				_ = os.Remove(dst)
			}
		}
		if hadRenewalHook {
			_ = AtomicCopyFile(renewalHookPrevious, RenewalHookPath, 0755, "root", "root")
		}
		_ = restoreOutpostctl(outpostctlPrevious, OutpostctlPath, hadOutpostctl, true)
		if syncTLS {
			_ = RestoreTLSMirror(ctx, tlsCertPrev, tlsKeyPrev, hadTLSMirror)
		}
		_, _ = Systemctl(ctx, "daemon-reload")
		_ = ApplyEngineFirewall(ctx, "--all")
		for _, snap := range optionals {
			if snap.wasActive {
				_, _ = Systemctl(ctx, "restart", snap.service)
			}
		}
		_, _ = Systemctl(ctx, "restart", "outpost-agent")
		if hysteriaWasActive {
			_, _ = Systemctl(ctx, "restart", "hysteria-server")
		}
		if xrayWasActive {
			_, _ = Systemctl(ctx, "restart", "xray")
		}
		markOperation("failed", "")
		_, _ = Systemctl(ctx, "restart", "outpost")
	}()

	if _, err := OutpostctlAsOutpost(ctx, filepath.Join(next, "bin", "outpost"), ProdOutpostEnv(), "migrate"); err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}
	if err := ReplaceSymlink(next, CurrentLink); err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}
	if err := AtomicWriteBytes(EnvFile, nextEnvBytes, 0640, "root", "outpost"); err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}
	if syncTLS {
		if err := SyncTLSMirror(ctx, currentDomain); err != nil {
			return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
		}
	}
	nextUnitPaths, err := filepath.Glob(filepath.Join(next, "infra", "systemd", "*.service"))
	if err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}
	for _, unitPath := range nextUnitPaths {
		if err := AtomicCopyFile(unitPath, filepath.Join(SystemdDir, filepath.Base(unitPath)), 0644, "root", "root"); err != nil {
			return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
		}
	}
	nextRenewalHook := filepath.Join(next, "infra", "renewal-hooks", "deploy", "outpost")
	if FileExists(nextRenewalHook) && DirExists(filepath.Dir(RenewalHookPath)) {
		if err := AtomicCopyFile(nextRenewalHook, RenewalHookPath, 0755, "root", "root"); err != nil {
			return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
		}
	}
	nextOutpostctl := filepath.Join(next, "infra", "scripts", "outpostctl")
	if err := updateOutpostctl(nextOutpostctl, OutpostctlPath, true); err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}
	if _, err := Systemctl(ctx, "daemon-reload"); err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}

	markProgress(75, "operation.update_restarting")
	if _, err := Systemctl(ctx, "restart", "outpost-agent"); err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}
	if !IsServiceActive(ctx, "outpost-agent") {
		return "", fmt.Errorf("Update failed and was rolled back to %s: outpost-agent inactive", previous)
	}
	if err := WaitAgentSocket(ctx, "/run/outpost/agent.sock", 10*time.Second); err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}
	rollbackReason = "Engine restart failed; update rolled back"
	restartEnv := []string{
		"OUTPOST_RESTART_HYSTERIA=" + boolDigit(hysteriaWasActive),
		"OUTPOST_RESTART_XRAY=" + boolDigit(xrayWasActive),
	}
	if err := EnsureDir(RuntimeDir, 0700, "outpost", "outpost"); err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}
	if _, err := OutpostctlAsOutpost(ctx, "/opt/outpost/current/infra/scripts/outpostctl", restartEnv, "reconcile-engine-presets"); err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}
	for _, snap := range optionals {
		if snap.wasActive && snap.hadFile && !FilesEqual(filepath.Join(optionalDir, snap.configFile), filepath.Join(EnginesEtcDir, snap.configFile)) {
			if _, err := Systemctl(ctx, "restart", snap.service); err != nil {
				return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
			}
		}
	}
	rollbackReason = "Application failed to start; update rolled back"
	markProgress(90, "operation.update_readiness")
	if _, err := Systemctl(ctx, "start", "outpost"); err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}

	if err := WaitReadyz(ctx, 30*time.Second); err != nil {
		return "", fmt.Errorf("Update failed and was rolled back to %s: %w", previous, err)
	}
	markOperation("completed", version)
	armed = false
	nextInstalled = false

	// Keep current plus two previous immutable releases and five latest DB snapshots.
	pruneOldestDirs(ReleasesDir, 2, next)
	pruneOldestFiles(SnapshotsDir, ".sqlite", 5)
	if archiveInIncoming {
		_ = RemoveBeneath(IncomingDir, archive)
	} else {
		_ = os.Remove(archive)
	}
	if signatureInIncoming {
		_ = RemoveBeneath(IncomingDir, signature)
	} else {
		_ = os.Remove(signature)
	}
	return "Updated to " + version, nil
}

func boolDigit(v bool) string {
	if v {
		return "1"
	}
	return "0"
}

func checkReleaseNotActive(releasesDir, previous, version string) error {
	if filepath.Join(releasesDir, version) == filepath.Clean(previous) {
		return fmt.Errorf("Release %s is already installed", version)
	}
	return nil
}

func snapshotOutpostctl(targetPath, backupPath string) (bool, error) {
	if !FileExists(targetPath) {
		return false, nil
	}
	if err := copyFileRaw(targetPath, backupPath, 0755); err != nil {
		return false, err
	}
	return true, nil
}

func updateOutpostctl(sourcePath, targetPath string, setOwner bool) error {
	if !FileExists(sourcePath) || !DirExists(filepath.Dir(targetPath)) {
		return nil
	}
	ownerUser, ownerGroup := "", ""
	if setOwner {
		ownerUser, ownerGroup = "root", "root"
	}
	return AtomicCopyFile(sourcePath, targetPath, 0755, ownerUser, ownerGroup)
}

func restoreOutpostctl(backupPath, targetPath string, hadFile, setOwner bool) error {
	if !hadFile {
		if err := os.Remove(targetPath); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}
	ownerUser, ownerGroup := "", ""
	if setOwner {
		ownerUser, ownerGroup = "root", "root"
	}
	return AtomicCopyFile(backupPath, targetPath, 0755, ownerUser, ownerGroup)
}

func rewriteUpdateEnv(path, version string) ([]byte, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	lines := strings.Split(string(data), "\n")
	out := make([]string, 0, len(lines)+1)
	foundVersion := false
	for _, line := range lines {
		trimmed := strings.TrimSuffix(line, "\r")
		if strings.HasPrefix(trimmed, "OUTPOST_ENV=") {
			continue
		}
		if strings.HasPrefix(trimmed, "OUTPOST_VERSION=") {
			out = append(out, "OUTPOST_VERSION="+version)
			foundVersion = true
			continue
		}
		if trimmed == "" {
			continue
		}
		out = append(out, trimmed)
	}
	if !foundVersion {
		return nil, errors.New("OUTPOST_VERSION is missing from environment")
	}
	out = append(out, "OUTPOST_ENV=production")
	return []byte(strings.Join(out, "\n") + "\n"), nil
}

func extractReleaseTarGz(archivePath, dest string) error {
	f, err := os.Open(archivePath)
	if err != nil {
		return err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	defer gz.Close()
	tr := tar.NewReader(gz)
	var totalBytes int64
	for {
		hdr, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return err
		}
		clean := filepath.Clean(hdr.Name)
		if clean == "." || filepath.IsAbs(clean) || clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator)) {
			return fmt.Errorf("unsafe release archive entry: %s", hdr.Name)
		}
		target := filepath.Join(dest, clean)
		switch hdr.Typeflag {
		case tar.TypeDir:
			if err := os.MkdirAll(target, fs.FileMode(hdr.Mode).Perm()|0700); err != nil {
				return err
			}
		case tar.TypeReg:
			if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
				return err
			}
			out, err := os.OpenFile(target, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, fs.FileMode(hdr.Mode).Perm())
			if err != nil {
				return err
			}
			n, err := io.Copy(out, io.LimitReader(tr, maxBackupEntryBytes+1))
			if err != nil {
				_ = out.Close()
				return err
			}
			totalBytes += n
			if n > maxBackupEntryBytes || totalBytes > maxBackupTotalBytes {
				_ = out.Close()
				return errors.New("release archive exceeds size limit")
			}
			if err := out.Close(); err != nil {
				return err
			}
		default:
			return fmt.Errorf("unsupported release archive entry type: %s", hdr.Name)
		}
	}
	return nil
}

func findSingleSubdir(root string) (string, error) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return "", err
	}
	for _, entry := range entries {
		if entry.IsDir() {
			return filepath.Join(root, entry.Name()), nil
		}
	}
	return "", errors.New("release archive contains no directory")
}

// Managed current links point directly to a version, never through another
// release. Reject aliases before removing or changing any version directory.
func currentVersionDir(root, link string) (string, error) {
	target, err := os.Readlink(link)
	if err != nil {
		return "", fmt.Errorf("unexpected current link: %w", err)
	}
	version := filepath.Base(target)
	dir := filepath.Join(root, version)
	relative, err := filepath.Rel(filepath.Dir(link), dir)
	if err != nil || !ValidVersion(version) || (target != dir && target != relative) {
		return "", fmt.Errorf("unexpected current link: %s", link)
	}
	info, err := os.Lstat(dir)
	if err != nil {
		return "", fmt.Errorf("invalid current directory: %w", err)
	}
	active, err := os.Stat(link)
	if err != nil || !info.IsDir() || !os.SameFile(info, active) {
		return "", fmt.Errorf("invalid current directory: %s", dir)
	}
	return dir, nil
}

func installRelease(src, next, link string, uid, gid int) error {
	root := filepath.Dir(next)
	stage, err := os.MkdirTemp(root, ".install-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	if err := CopyDir(src, stage); err != nil {
		return err
	}
	if err := normalizeRelease(stage, uid, gid); err != nil {
		return err
	}
	active, err := currentVersionDir(root, link)
	if err != nil {
		return err
	}
	if info, err := os.Lstat(next); err == nil {
		current, err := os.Stat(active)
		if err != nil || !info.IsDir() || os.SameFile(info, current) {
			return fmt.Errorf("cannot replace active or invalid release: %s", next)
		}
		// Rollback can leave a complete or partial inactive copy behind.
		if err := os.RemoveAll(next); err != nil {
			return err
		}
	} else if !os.IsNotExist(err) {
		return err
	}
	return os.Rename(stage, next)
}

// Only for verified distribution trees, never configuration or backups.
func normalizeRelease(root string, uid, gid int) error {
	return filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		if !info.IsDir() && !info.Mode().IsRegular() {
			return fmt.Errorf("unexpected release entry: %s", path)
		}
		mode := fs.FileMode(0644)
		if info.IsDir() || info.Mode()&0111 != 0 {
			mode = 0755
		}
		if err := os.Lchown(path, uid, gid); err != nil {
			return err
		}
		return os.Chmod(path, mode)
	})
}

func pruneOldestDirs(root string, keep int, active string) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return
	}
	type item struct {
		path    string
		modTime time.Time
	}
	var dirs []item
	for _, e := range entries {
		if !e.IsDir() || filepath.Join(root, e.Name()) == active || !ValidVersion(e.Name()) {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		dirs = append(dirs, item{path: filepath.Join(root, e.Name()), modTime: info.ModTime()})
	}
	sort.Slice(dirs, func(i, j int) bool { return dirs[i].modTime.After(dirs[j].modTime) })
	for i := keep; i < len(dirs); i++ {
		_ = os.RemoveAll(dirs[i].path)
	}
}

func pruneOldestFiles(root, suffix string, keep int) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return
	}
	type item struct {
		path    string
		modTime time.Time
	}
	var files []item
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), suffix) {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		files = append(files, item{path: filepath.Join(root, e.Name()), modTime: info.ModTime()})
	}
	sort.Slice(files, func(i, j int) bool { return files[i].modTime.After(files[j].modTime) })
	for i := keep; i < len(files); i++ {
		_ = os.Remove(files[i].path)
	}
}
