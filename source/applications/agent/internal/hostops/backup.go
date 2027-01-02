package hostops

import (
	"archive/tar"
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"filippo.io/age"
	"golang.org/x/sys/unix"
)

const (
	maxBackupEntryBytes            = 2 << 30 // 2 GiB
	maxBackupTotalBytes            = 4 << 30 // 4 GiB
	restoreTransientAuthCleanupSQL = "DELETE FROM sessions; DELETE FROM webauthn_challenges; DELETE FROM confirmations; DELETE FROM owner_invitations; DELETE FROM settings WHERE key IN ('setup_claim', 'owner_recovery');"
)

type backupManifest struct {
	Format    int    `json:"format"`
	CreatedAt string `json:"createdAt"`
}

func ExportBackupPlain(ctx context.Context, output string) (string, error) {
	return ExportBackupPlainWithPerm(ctx, output, 0600, "")
}

func ExportBackupPlainWithPerm(ctx context.Context, output string, mode fs.FileMode, groupName string) (string, error) {
	if err := RequireRoot(); err != nil {
		return "", err
	}
	if output == "" {
		return "", errors.New("output path is required")
	}
	cleanOutput := filepath.Clean(output)
	parentDir := filepath.Dir(cleanOutput)
	if parentDir != BackupsDir && parentDir != DataDir {
		return "", errors.New("Output must be directly inside /var/lib/outpost/backups or /var/lib/outpost")
	}
	if parentDir == BackupsDir && !DirExists(BackupsDir) {
		if err := EnsureDir(BackupsDir, 0700, "outpost", "outpost"); err != nil {
			return "", err
		}
	}
	backupTmp, err := stageBackupSnapshot(ctx)
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(backupTmp)

	if err := AtomicWriteFileBeneath(parentDir, cleanOutput, mode, "root", groupName, func(f *os.File) error {
		return writeBackupTarTo(backupTmp, f)
	}); err != nil {
		return "", err
	}
	return cleanOutput, nil
}

func backupDatabaseAsOutpost(ctx context.Context, destPath string) error {
	if _, err := SQLiteExecAsOutpost(ctx, DatabasePath, "PRAGMA wal_checkpoint(TRUNCATE);"); err != nil {
		return err
	}
	if err := EnsureDir(SnapshotsDir, 0700, "outpost", "outpost"); err != nil {
		return err
	}
	suffix, err := randomHex(8)
	if err != nil {
		return err
	}
	tmpSnap := filepath.Join(SnapshotsDir, ".backup-"+suffix+".sqlite")
	defer func() { _ = RemoveBeneath(SnapshotsDir, tmpSnap) }()
	if err := SQLiteBackupAsOutpost(ctx, DatabasePath, tmpSnap); err != nil {
		return err
	}
	return CopyRegularBeneath(SnapshotsDir, tmpSnap, destPath, 0600)
}

func stageBackupSnapshot(ctx context.Context) (string, error) {
	backupTmp, err := CreateRootTempDir("backup.")
	if err != nil {
		return "", err
	}
	cleanup := func() { _ = os.RemoveAll(backupTmp) }

	sqliteDest := filepath.Join(backupTmp, "outpost.sqlite")
	if err := backupDatabaseAsOutpost(ctx, sqliteDest); err != nil {
		cleanup()
		return "", err
	}

	if err := copyFileRaw(MasterKeyPath, filepath.Join(backupTmp, "master.key"), 0600); err != nil {
		cleanup()
		return "", err
	}
	enginesTmp := filepath.Join(backupTmp, "config", "engines")
	if err := os.MkdirAll(enginesTmp, 0700); err != nil {
		cleanup()
		return "", err
	}
	if err := copyFileRaw(EnvFile, filepath.Join(backupTmp, "config", "outpost.env"), 0600); err != nil {
		cleanup()
		return "", err
	}

	engineIDs, err := ListEngines(ctx, OutpostctlBin, "--all")
	if err != nil {
		cleanup()
		return "", err
	}
	for _, id := range engineIDs {
		info, err := GetEngineInfo(ctx, OutpostctlBin, id)
		if err != nil {
			cleanup()
			return "", err
		}
		src := filepath.Join(EnginesEtcDir, info.ConfigFile)
		if FileExists(src) {
			if err := copyFileRaw(src, filepath.Join(enginesTmp, info.ConfigFile), 0600); err != nil {
				cleanup()
				return "", err
			}
		}
	}

	if err := copyFileRaw(NginxSitePath, filepath.Join(backupTmp, "nginx.conf"), 0600); err != nil {
		cleanup()
		return "", err
	}
	manifestBytes, err := json.Marshal(backupManifest{
		Format:    1,
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
	})
	if err != nil {
		cleanup()
		return "", err
	}
	if err := os.WriteFile(filepath.Join(backupTmp, "manifest.json"), append(manifestBytes, '\n'), 0600); err != nil {
		cleanup()
		return "", err
	}
	return backupTmp, nil
}

func ExportBackup(ctx context.Context, output, passphrase string, mode fs.FileMode, groupName string) (string, error) {
	if err := RequireRoot(); err != nil {
		return "", err
	}
	cleanOutput := filepath.Clean(output)
	parentDir := filepath.Dir(cleanOutput)
	if parentDir != BackupsDir && parentDir != DataDir {
		return "", errors.New("Output must be directly inside /var/lib/outpost/backups or /var/lib/outpost")
	}
	if len(passphrase) < 12 || len(passphrase) > 200 {
		return "", errors.New("passphrase must contain 12 to 200 characters")
	}
	if parentDir == BackupsDir && !DirExists(BackupsDir) {
		if err := EnsureDir(BackupsDir, 0700, "outpost", "outpost"); err != nil {
			return "", err
		}
	}
	backupTmp, err := stageBackupSnapshot(ctx)
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(backupTmp)

	stageDir, err := CreateRootTempDir("backup-enc.")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(stageDir)
	plain := filepath.Join(stageDir, "backup.tar")
	plainFile, err := os.OpenFile(plain, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return "", err
	}
	if err := writeBackupTarTo(backupTmp, plainFile); err != nil {
		_ = plainFile.Close()
		return "", err
	}
	if err := plainFile.Close(); err != nil {
		return "", err
	}

	in, err := os.OpenFile(plain, os.O_RDONLY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return "", err
	}
	defer in.Close()

	recipient, err := age.NewScryptRecipient(passphrase)
	if err != nil {
		return "", err
	}
	recipient.SetWorkFactor(18)

	if err := AtomicWriteFileBeneath(parentDir, cleanOutput, mode, "root", groupName, func(file *os.File) error {
		writer, err := age.Encrypt(file, recipient)
		if err != nil {
			return err
		}
		if _, err := io.Copy(writer, in); err != nil {
			return err
		}
		return writer.Close()
	}); err != nil {
		return "", err
	}
	return cleanOutput, nil
}

func DecryptAgeFile(src, dst, passphrase string) error {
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
		return errors.New("backup archive must be a regular file")
	}
	return decryptAgeReader(in, dst, passphrase)
}

func writeBackupTarTo(root string, out *os.File) error {
	tw := tar.NewWriter(out)
	entries := []string{"manifest.json", "outpost.sqlite", "master.key", "config", "nginx.conf"}
	for _, entry := range entries {
		base := filepath.Join(root, entry)
		err := filepath.WalkDir(base, func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			rel, err := filepath.Rel(root, path)
			if err != nil {
				return err
			}
			info, err := d.Info()
			if err != nil {
				return err
			}
			name := filepath.ToSlash(rel)
			if d.IsDir() {
				return tw.WriteHeader(&tar.Header{
					Name:     name + "/",
					Typeflag: tar.TypeDir,
					Mode:     0700,
					ModTime:  info.ModTime(),
				})
			}
			if !info.Mode().IsRegular() {
				return fmt.Errorf("unexpected file type in backup: %s", name)
			}
			if err := tw.WriteHeader(&tar.Header{
				Name:     name,
				Typeflag: tar.TypeReg,
				Size:     info.Size(),
				Mode:     0600,
				ModTime:  info.ModTime(),
			}); err != nil {
				return err
			}
			f, err := os.Open(path)
			if err != nil {
				return err
			}
			defer f.Close()
			_, err = io.Copy(tw, f)
			return err
		})
		if err != nil {
			_ = tw.Close()
			return err
		}
	}
	return tw.Close()
}

func RestoreBackup(ctx context.Context, archive, mode, passphrase string) (string, error) {
	if err := RequireRoot(); err != nil {
		return "", err
	}
	if mode != "" && mode != "--check" && mode != "--consume" {
		return "", errors.New("Unsupported restore mode")
	}
	if mode == "--consume" && IsInsideDir(StagingDir, archive) {
		defer os.Remove(archive)
	}
	if !FileExists(archive) {
		return "", errors.New("Backup archive not found")
	}
	unlock, err := AcquireFlock(RestoreLockPath)
	if err != nil {
		if errors.Is(err, ErrLockHeld) {
			return "", errors.New("Another restore is already running")
		}
		return "", err
	}
	defer unlock()
	if mode == "--consume" && !IsInsideDir(StagingDir, archive) {
		defer os.Remove(archive)
	}

	if info, err := os.Stat(DatabasePath); err == nil && info.Size() > 0 {
		out, qErr := SQLiteExecAsOutpost(ctx, DatabasePath, "SELECT COUNT(*) FROM owners;")
		owners := strings.TrimSpace(out)
		if qErr != nil || owners != "0" {
			return "", errors.New("Restore is allowed only on an installation without an owner")
		}
	}

	if !FileExists(EnvFile) {
		return "", errors.New("Current Outpost environment not found")
	}
	currentDomain, err := ReadEnvValue(EnvFile, "OUTPOST_DOMAIN")
	if err != nil || !ValidDomain(currentDomain) {
		return "", errors.New("Current domain is invalid")
	}
	currentPublicIP, err := ReadEnvValue(EnvFile, "OUTPOST_PUBLIC_IP")
	if err != nil || !ValidIPv4(currentPublicIP) {
		return "", errors.New("Current public IPv4 is invalid")
	}
	currentVersion, err := ReadEnvValue(EnvFile, "OUTPOST_VERSION")
	if err != nil || !ValidVersion(currentVersion) {
		return "", errors.New("Current Outpost version is invalid")
	}
	currentAdminPath, err := ReadEnvValue(EnvFile, "OUTPOST_ADMIN_PATH")
	if err != nil || !ValidAdminPath(currentAdminPath) {
		return "", errors.New("Current admin path is invalid")
	}

	allIDs, err := ListEngines(ctx, OutpostctlBin, "--all")
	if err != nil {
		return "", err
	}
	allowedMembers := map[string]bool{
		"manifest.json":              true,
		"outpost.sqlite":             true,
		"master.key":                 true,
		"nginx.conf":                 true,
		"config/":                    true,
		"config/outpost.env":         true,
		"config/engines/":            true,
		"config/engines/hysteria.yaml": true,
		"config/engines/xray.json":   true,
	}
	for _, id := range allIDs {
		info, err := GetEngineInfo(ctx, OutpostctlBin, id)
		if err != nil {
			return "", err
		}
		allowedMembers["config/engines/"+info.ConfigFile] = true
	}

	optionalIDs, err := ListEngines(ctx, OutpostctlBin, "--optional")
	if err != nil {
		return "", err
	}
	type optionalState struct {
		info         EngineInfo
		wasActive    bool
		wasEnabled   bool
		newInstall   string
		previousLink string
		hadLink      bool
	}
	optionals := make([]optionalState, 0, len(optionalIDs))
	optionalServices := make([]string, 0, len(optionalIDs))
	for _, id := range optionalIDs {
		info, err := GetEngineInfo(ctx, OutpostctlBin, id)
		if err != nil {
			return "", err
		}
		optionals = append(optionals, optionalState{info: info})
		optionalServices = append(optionalServices, info.Service)
	}

	restoreTmp, err := CreateRootTempDir("restore.")
	if err != nil {
		return "", err
	}
	armed := false
	hadDatabase := false
	syncTLS := false
	var tlsCertPrev, tlsKeyPrev []byte
	var hadTLSMirror bool
	var nginxWasActive, outpostWasActive, xrayWasActive, hysteriaWasActive, firewallWasEnabled bool

	defer func() {
		defer os.RemoveAll(restoreTmp)
		if !armed {
			return
		}
		stopArgs := append([]string{"stop", "outpost", "hysteria-server", "xray", "nginx"}, optionalServices...)
		_, _ = Systemctl(ctx, stopArgs...)
		_ = os.Remove(DatabasePath + "-wal")
		_ = os.Remove(DatabasePath + "-shm")
		if hadDatabase {
			_ = AtomicCopyFile(filepath.Join(restoreTmp, "current.sqlite"), DatabasePath, 0600, "outpost", "outpost")
		} else {
			_ = os.Remove(DatabasePath)
		}
		prevKey := filepath.Join(restoreTmp, "current.master.key")
		if FileExists(prevKey) {
			_ = AtomicCopyFile(prevKey, MasterKeyPath, 0600, "outpost", "outpost")
		} else {
			_ = os.Remove(MasterKeyPath)
		}
		_ = AtomicCopyFile(filepath.Join(restoreTmp, "current.outpost.env"), EnvFile, 0640, "root", "outpost")
		_ = AtomicCopyFile(filepath.Join(restoreTmp, "current.hysteria.yaml"), hysteriaConfigPath, 0640, "root", "outpost")
		_ = AtomicCopyFile(filepath.Join(restoreTmp, "current.xray.json"), xrayConfigPath, 0640, "root", "outpost")
		for _, opt := range optionals {
			saved := filepath.Join(restoreTmp, "current.engines", opt.info.ConfigFile)
			dest := filepath.Join(EnginesEtcDir, opt.info.ConfigFile)
			if FileExists(saved) {
				_ = AtomicCopyFile(saved, dest, 0640, "root", "outpost")
			} else {
				_ = os.Remove(dest)
			}
		}
		for _, opt := range optionals {
			linkPath := filepath.Join(EnginesRoot, opt.info.ID, "current")
			_ = os.Remove(linkPath)
			if opt.hadLink {
				_ = os.Symlink(opt.previousLink, linkPath)
			}
			if opt.newInstall != "" {
				_ = os.RemoveAll(filepath.Join(EnginesRoot, opt.info.ID, opt.newInstall))
			}
			if opt.wasEnabled {
				_, _ = Systemctl(ctx, "enable", opt.info.Service)
			} else {
				_, _ = Systemctl(ctx, "disable", opt.info.Service)
			}
		}
		_ = AtomicCopyFile(filepath.Join(restoreTmp, "current.nginx.conf"), NginxSitePath, 0644, "root", "root")
		if syncTLS {
			_ = RestoreTLSMirror(ctx, tlsCertPrev, tlsKeyPrev, hadTLSMirror)
		}
		_ = ApplyEngineFirewall(ctx, "--all")
		if !firewallWasEnabled {
			_, _ = Systemctl(ctx, "disable", "outpost-firewall")
		}
		_, _ = RunCmd(ctx, "nginx", "-t")
		if nginxWasActive {
			_, _ = Systemctl(ctx, "start", "nginx")
		}
		if outpostWasActive {
			_, _ = Systemctl(ctx, "start", "outpost")
		}
		if xrayWasActive {
			_, _ = Systemctl(ctx, "start", "xray")
		}
		if hysteriaWasActive {
			_, _ = Systemctl(ctx, "start", "hysteria-server")
		}
		for _, opt := range optionals {
			if opt.wasActive {
				_, _ = Systemctl(ctx, "start", opt.info.Service)
			}
		}
	}()

	plainArchive := filepath.Join(restoreTmp, "archive.tar")
	if isPlainTar(archive) {
		if err := copyFileRaw(archive, plainArchive, 0600); err != nil {
			return "", err
		}
	} else {
		if passphrase == "" {
			passphrase, err = ReadPassphrase("Enter backup passphrase: ", false)
			if err != nil {
				return "", err
			}
		}
		if err := DecryptAgeFile(archive, plainArchive, passphrase); err != nil {
			return "", err
		}
	}

	if err := extractStrictBackupTar(plainArchive, restoreTmp, allowedMembers); err != nil {
		return "", err
	}

	requiredFiles := []string{
		"manifest.json",
		"outpost.sqlite",
		"master.key",
		"nginx.conf",
		"config/outpost.env",
		"config/engines/hysteria.yaml",
		"config/engines/xray.json",
	}
	for _, rel := range requiredFiles {
		if !FileExists(filepath.Join(restoreTmp, rel)) {
			return "", fmt.Errorf("Backup is missing required file: %s", rel)
		}
	}
	keyInfo, err := os.Stat(filepath.Join(restoreTmp, "master.key"))
	if err != nil || keyInfo.Size() != 32 {
		return "", errors.New("Invalid master key")
	}
	manifestData, err := os.ReadFile(filepath.Join(restoreTmp, "manifest.json"))
	if err != nil {
		return "", err
	}
	var manifest backupManifest
	if err := json.Unmarshal(manifestData, &manifest); err != nil || manifest.Format != 1 {
		return "", errors.New("Unsupported backup manifest")
	}

	backupDB := filepath.Join(restoreTmp, "outpost.sqlite")
	integrity, err := SQLiteExec(ctx, backupDB, "PRAGMA integrity_check;")
	if err != nil || strings.TrimSpace(integrity) != "ok" {
		return "", errors.New("Backup database integrity check failed")
	}
	ownersType, err := SQLiteExec(ctx, backupDB, "SELECT type FROM sqlite_master WHERE name='owners';")
	if err != nil || strings.TrimSpace(ownersType) != "table" {
		return "", errors.New("Backup database schema is invalid")
	}
	ownersCount, err := SQLiteExec(ctx, backupDB, "SELECT COUNT(*) FROM owners;")
	if err != nil || strings.TrimSpace(ownersCount) != "1" {
		return "", errors.New("Backup must contain exactly one owner")
	}
	passkeysCount, err := SQLiteExec(ctx, backupDB, "SELECT COUNT(*) FROM passkeys;")
	if err != nil || strings.TrimSpace(passkeysCount) == "0" || strings.TrimSpace(passkeysCount) == "" {
		return "", errors.New("Backup does not contain a passkey")
	}

	backupEnv := filepath.Join(restoreTmp, "config", "outpost.env")
	backupDomain, err := ReadEnvValue(backupEnv, "OUTPOST_DOMAIN")
	if err != nil || backupDomain != currentDomain {
		return "", errors.New("Backup domain does not match this server")
	}
	xhttpPath, err := ReadEnvValue(backupEnv, "OUTPOST_XHTTP_PATH")
	if err != nil || !ValidXHTTPPath(xhttpPath) {
		return "", errors.New("Backup XHTTP path is invalid")
	}
	grpcService, err := ReadEnvValue(backupEnv, "OUTPOST_GRPC_SERVICE")
	if err != nil || !ValidGRPCService(grpcService) {
		return "", errors.New("Backup gRPC service is invalid")
	}
	statsSecret, err := ReadEnvValue(backupEnv, "OUTPOST_HYSTERIA_STATS_SECRET")
	if err != nil || !ValidStatsSecret(statsSecret) {
		return "", errors.New("Backup Hysteria stats secret is invalid")
	}

	xrayBytes, err := os.ReadFile(filepath.Join(restoreTmp, "config", "engines", "xray.json"))
	if err != nil {
		return "", err
	}
	if !strings.Contains(string(xrayBytes), xhttpPath) || !strings.Contains(string(xrayBytes), grpcService) {
		return "", errors.New("Backup Xray config does not match environment")
	}
	hysteriaBytes, err := os.ReadFile(filepath.Join(restoreTmp, "config", "engines", "hysteria.yaml"))
	if err != nil {
		return "", err
	}
	hysteriaText := string(hysteriaBytes)
	hasTLSCredential := strings.Contains(hysteriaText, "/run/credentials/hysteria-server.service/tls-")
	hasTLSMirror := strings.Contains(hysteriaText, TLSMirrorDir+"/")
	hasLegacyTLSMirror := strings.Contains(hysteriaText, "/etc/outpost-tls/")
	hasLetsEncrypt := strings.Contains(hysteriaText, "/etc/letsencrypt/live/")
	if !strings.Contains(hysteriaText, statsSecret) || (!hasTLSCredential && !hasTLSMirror && !hasLegacyTLSMirror && !hasLetsEncrypt) {
		return "", errors.New("Backup Hysteria config does not match environment")
	}
	if out, err := ValidateEngineConfig(ctx, "xray", filepath.Join(restoreTmp, "config", "engines", "xray.json")); err != nil {
		return out, err
	}
	mihomoBackupCfg := filepath.Join(restoreTmp, "config", "engines", "mihomo.yaml")
	if FileExists(mihomoBackupCfg) && IsExecutable("/opt/outpost/engines/mihomo/current/mihomo") {
		if out, err := ValidateEngineConfig(ctx, "mihomo", mihomoBackupCfg); err != nil {
			return out, err
		}
	}
	singBoxBackupCfg := filepath.Join(restoreTmp, "config", "engines", "sing-box.json")
	if FileExists(singBoxBackupCfg) && IsExecutable("/opt/outpost/engines/sing-box/current/sing-box") {
		if out, err := ValidateEngineConfig(ctx, "sing-box", singBoxBackupCfg); err != nil {
			return out, err
		}
	}

	// Read the source inventory before migration reconciles it with this host's
	// filesystem. Missing binaries are fetched by the same verified engine updater.
	type engineInstallPlan struct {
		engine   string
		version  string
		checksum string
	}
	installPlans := make([]engineInstallPlan, len(optionals))
	for i, opt := range optionals {
		out, err := SQLiteExec(ctx, backupDB, fmt.Sprintf("SELECT COALESCE(installed_version, '') FROM engine_versions WHERE engine = %s;", SQLiteQuote(opt.info.ID)))
		if err != nil {
			if strings.Contains(err.Error(), "no such table") {
				continue
			}
			return "", fmt.Errorf("Could not read backup engine inventory for %s: %w", opt.info.ID, err)
		}
		version := strings.TrimSpace(out)
		if version == "" || IsExecutable(filepath.Join(EnginesRoot, opt.info.ID, "current", opt.info.Binary)) {
			continue
		}
		if !ValidVersion(version) {
			return "", fmt.Errorf("Invalid backup engine version: %s", opt.info.ID)
		}
		rel, err := GetEngineReleaseInfo(ctx, OutpostctlBin, opt.info.ID, version, "")
		if err != nil {
			return "", fmt.Errorf("Backup engine release could not be verified: %s", opt.info.ID)
		}
		installPlans[i] = engineInstallPlan{engine: opt.info.ID, version: version, checksum: rel.Checksum}
	}

	nginxTemplate, err := os.ReadFile(nginxTemplatePath)
	if err != nil {
		return "", err
	}
	hostEnvBytes, err := os.ReadFile(EnvFile)
	if err != nil {
		return "", err
	}
	renderedEnv := MergeOutpostEnv(hostEnvBytes, RenderOutpostEnv(currentVersion, currentPublicIP, currentDomain, currentAdminPath, xhttpPath, grpcService, statsSecret))
	renderedNginx := RenderNginxConfig(string(nginxTemplate), currentDomain, currentPublicIP, currentAdminPath, xhttpPath, grpcService)

	if mode == "--check" {
		return "Backup is valid for " + currentDomain, nil
	}

	nginxWasActive = IsServiceActive(ctx, "nginx")
	outpostWasActive = IsServiceActive(ctx, "outpost")
	xrayWasActive = IsServiceActive(ctx, "xray")
	hysteriaWasActive = IsServiceActive(ctx, "hysteria-server")
	firewallWasEnabled = IsServiceEnabled(ctx, "outpost-firewall")

	if FileExists(DatabasePath) {
		hadDatabase = true
		if err := backupDatabaseAsOutpost(ctx, filepath.Join(restoreTmp, "current.sqlite")); err != nil {
			return "", err
		}
	}
	if FileExists(MasterKeyPath) {
		if err := copyFileRaw(MasterKeyPath, filepath.Join(restoreTmp, "current.master.key"), 0600); err != nil {
			return "", err
		}
	}
	if err := copyFileRaw(EnvFile, filepath.Join(restoreTmp, "current.outpost.env"), 0640); err != nil {
		return "", err
	}
	if err := copyFileRaw(hysteriaConfigPath, filepath.Join(restoreTmp, "current.hysteria.yaml"), 0640); err != nil {
		return "", err
	}
	if err := copyFileRaw(xrayConfigPath, filepath.Join(restoreTmp, "current.xray.json"), 0640); err != nil {
		return "", err
	}
	if err := CopyDir(EnginesEtcDir, filepath.Join(restoreTmp, "current.engines")); err != nil {
		return "", err
	}
	for i := range optionals {
		opt := &optionals[i]
		opt.wasActive = IsServiceActive(ctx, opt.info.Service)
		opt.wasEnabled = IsServiceEnabled(ctx, opt.info.Service)
		linkPath := filepath.Join(EnginesRoot, opt.info.ID, "current")
		if target, err := os.Readlink(linkPath); err == nil {
			opt.hadLink = true
			opt.previousLink = target
		}
	}
	if err := copyFileRaw(NginxSitePath, filepath.Join(restoreTmp, "current.nginx.conf"), 0644); err != nil {
		return "", err
	}
	liveTLSDir := filepath.Join("/etc/letsencrypt/live", currentDomain)
	syncTLS = FileExists(filepath.Join(liveTLSDir, "fullchain.pem")) && FileExists(filepath.Join(liveTLSDir, "privkey.pem"))
	if syncTLS {
		tlsCertPrev, tlsKeyPrev, hadTLSMirror, err = SnapshotTLSMirror(TLSMirrorDir)
		if err != nil {
			return "", err
		}
	}
	armed = true

	stopArgs := append([]string{"stop", "outpost", "hysteria-server", "xray", "nginx"}, optionalServices...)
	if out, err := Systemctl(ctx, stopArgs...); err != nil {
		return out, err
	}
	for i, plan := range installPlans {
		if plan.version == "" {
			continue
		}
		target := filepath.Join(EnginesRoot, plan.engine, plan.version)
		if _, err := os.Lstat(target); err == nil {
			return "", fmt.Errorf("Engine version directory already exists: %s %s", plan.engine, plan.version)
		}
		optionals[i].newInstall = plan.version
		if _, err := UpdateEngine(ctx, plan.engine, plan.version, plan.checksum, "install-only"); err != nil {
			return "", err
		}
	}

	_ = os.Remove(DatabasePath + "-wal")
	_ = os.Remove(DatabasePath + "-shm")
	if err := AtomicCopyFile(backupDB, DatabasePath, 0600, "outpost", "outpost"); err != nil {
		return "", err
	}
	if err := AtomicCopyFile(filepath.Join(restoreTmp, "master.key"), MasterKeyPath, 0600, "outpost", "outpost"); err != nil {
		return "", err
	}
	if err := AtomicWriteBytes(EnvFile, []byte(renderedEnv), 0640, "root", "outpost"); err != nil {
		return "", err
	}
	if err := AtomicCopyFile(filepath.Join(restoreTmp, "config", "engines", "hysteria.yaml"), hysteriaConfigPath, 0640, "root", "outpost"); err != nil {
		return "", err
	}
	if err := AtomicCopyFile(filepath.Join(restoreTmp, "config", "engines", "xray.json"), xrayConfigPath, 0640, "root", "outpost"); err != nil {
		return "", err
	}
	for _, opt := range optionals {
		src := filepath.Join(restoreTmp, "config", "engines", opt.info.ConfigFile)
		dst := filepath.Join(EnginesEtcDir, opt.info.ConfigFile)
		if FileExists(src) {
			if err := AtomicCopyFile(src, dst, 0640, "root", "outpost"); err != nil {
				return "", err
			}
		} else {
			_ = os.Remove(dst)
		}
	}
	if err := AtomicWriteBytes(NginxSitePath, []byte(renderedNginx), 0644, "root", "root"); err != nil {
		return "", err
	}
	if syncTLS {
		if err := SyncTLSMirror(ctx, currentDomain); err != nil {
			return "", err
		}
	}

	if err := EnsureDir(RuntimeDir, 0700, "outpost", "outpost"); err != nil {
		return "", err
	}
	if _, err := OutpostctlAsOutpost(ctx, OutpostctlBin, ProdOutpostEnv(), "migrate"); err != nil {
		return "", err
	}
	if _, err := SQLiteExecAsOutpost(ctx, DatabasePath, restoreTransientAuthCleanupSQL); err != nil {
		return "", err
	}
	if out, err := RunCmd(ctx, "nginx", "-t"); err != nil {
		return out, err
	}
	if out, err := Systemctl(ctx, "start", "outpost-agent"); err != nil {
		return out, err
	}
	if err := WaitAgentSocket(ctx, "/run/outpost/agent.sock", 10*time.Second); err != nil {
		return "", err
	}
	if _, err := OutpostctlAsOutpost(ctx, "/opt/outpost/current/infra/scripts/outpostctl", nil, "reconcile-runtime"); err != nil {
		return "", err
	}
	// Config application may be a no-op for byte-identical restored files. Rebuild
	// ingress explicitly even when the oneshot firewall unit was already active.
	if err := ApplyEngineFirewall(ctx, "--all"); err != nil {
		return "", err
	}
	if out, err := Systemctl(ctx, "enable", "outpost-firewall"); err != nil {
		return out, err
	}
	coreServices := []string{"nginx", "outpost-agent", "outpost", "xray", "hysteria-server"}
	if out, err := Systemctl(ctx, append([]string{"start"}, coreServices...)...); err != nil {
		return out, err
	}
	for _, service := range coreServices {
		if !IsServiceActive(ctx, service) {
			return "", fmt.Errorf("service did not become active: %s", service)
		}
	}
	if err := WaitReadyz(ctx, 30*time.Second); err != nil {
		return "", err
	}
	for _, coreEngine := range []string{"xray", "hysteria"} {
		if err := CheckEngineHealth(ctx, coreEngine); err != nil {
			return "", fmt.Errorf("core engine health check failed after restore (%s): %w", coreEngine, err)
		}
	}
	for _, opt := range optionals {
		installed, err := SQLiteExecAsOutpost(ctx, DatabasePath, fmt.Sprintf("SELECT COALESCE(installed_version, '') FROM engine_versions WHERE engine = %s;", SQLiteQuote(opt.info.ID)))
		if err != nil {
			if strings.Contains(err.Error(), "no such table") {
				continue
			}
			return "", err
		}
		if strings.TrimSpace(installed) != "" && IsExecutable(filepath.Join(EnginesRoot, opt.info.ID, "current", opt.info.Binary)) {
			if out, err := Systemctl(ctx, "enable", "--now", opt.info.Service); err != nil {
				return out, err
			}
			if err := CheckEngineHealth(ctx, opt.info.ID); err != nil {
				return "", err
			}
		}
	}
	armed = false
	return "Backup restored and services started. Existing clients continue to work when the original domain points to this server.", nil
}

func isPlainTar(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	tr := tar.NewReader(f)
	hdr, err := tr.Next()
	return err == nil && hdr != nil
}

func extractStrictBackupTar(archivePath, dest string, allowed map[string]bool) error {
	f, err := os.Open(archivePath)
	if err != nil {
		return err
	}
	defer f.Close()
	tr := tar.NewReader(f)
	seen := map[string]bool{}
	var totalBytes int64
	for {
		hdr, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return err
		}
		name := hdr.Name
		if !allowed[name] {
			return fmt.Errorf("Unexpected backup entry: %s", name)
		}
		if seen[name] {
			return errors.New("Backup contains duplicate entries")
		}
		seen[name] = true
		if hdr.Typeflag != tar.TypeReg && hdr.Typeflag != tar.TypeDir {
			return errors.New("Backup contains links or special files")
		}
		clean := filepath.Clean(strings.TrimSuffix(name, "/"))
		if filepath.IsAbs(clean) || clean == "." || clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator)) {
			return fmt.Errorf("Unexpected backup entry: %s", name)
		}
		target := filepath.Join(dest, clean)
		if hdr.Typeflag == tar.TypeDir {
			if err := os.MkdirAll(target, 0700); err != nil {
				return err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return err
		}
		out, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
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
			return errors.New("Backup archive exceeds size limit")
		}
		if err := out.Close(); err != nil {
			return err
		}
	}
	return nil
}

func ReadPassphrase(prompt string, confirm bool) (string, error) {
	if value := os.Getenv("OUTPOST_BACKUP_PASSPHRASE"); value != "" {
		return value, nil
	}
	fd := int(os.Stdin.Fd())
	termios, err := unix.IoctlGetTermios(fd, ioctlReadTermios)
	if err != nil {
		// Non-interactive stdin: read one line without echo manipulation.
		reader := bufio.NewReader(os.Stdin)
		line, err := reader.ReadString('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return "", err
		}
		pass := strings.TrimRight(line, "\r\n")
		if pass == "" {
			return "", errors.New("empty passphrase")
		}
		return pass, nil
	}
	readOnce := func(label string) (string, error) {
		fmt.Fprint(os.Stderr, label)
		next := *termios
		next.Lflag &^= unix.ECHO
		if err := unix.IoctlSetTermios(fd, ioctlWriteTermios, &next); err != nil {
			return "", err
		}
		defer func() { _ = unix.IoctlSetTermios(fd, ioctlWriteTermios, termios) }()
		line, err := bufio.NewReader(os.Stdin).ReadString('\n')
		fmt.Fprintln(os.Stderr)
		if err != nil && !errors.Is(err, io.EOF) {
			return "", err
		}
		return strings.TrimRight(line, "\r\n"), nil
	}
	first, err := readOnce(prompt)
	if err != nil {
		return "", err
	}
	if confirm {
		second, err := readOnce("Confirm passphrase: ")
		if err != nil {
			return "", err
		}
		if first != second {
			return "", errors.New("passphrases do not match")
		}
	}
	return first, nil
}
