package hostops

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	maxEngineArchiveBytes   = 512 << 20 // 512 MiB
	maxEngineSignatureBytes = 64 << 10  // 64 KiB
	maxExtractFileBytes     = 512 << 20 // 512 MiB
	bundledAmneziaDir       = "/opt/outpost/current/infra/engines/amneziawg"
)

func UpdateEngine(ctx context.Context, engine, version, checksum, mode string) (string, error) {
	if err := RequireRoot(); err != nil {
		return "", err
	}
	if mode == "" {
		mode = "update"
	}
	if mode != "update" && mode != "install-only" {
		return "", errors.New("unsupported engine update mode")
	}
	if !ValidVersion(version) {
		return "", errors.New("valid engine version is required")
	}
	if !ValidSHA256(checksum) {
		return "", errors.New("valid sha256 checksum is required")
	}

	info, err := GetEngineInfo(ctx, OutpostctlBin, engine)
	if err != nil {
		return "", err
	}
	release, err := GetEngineReleaseInfo(ctx, OutpostctlBin, engine, version, checksum)
	if err != nil {
		return "", err
	}
	if checksum != release.Checksum {
		return "", errors.New("Official engine release checksum mismatch")
	}

	root := filepath.Join(EnginesRoot, engine)
	target := filepath.Join(root, version)
	current := filepath.Join(root, "current")
	if _, err := os.Lstat(target); err == nil {
		return "", fmt.Errorf("%s %s is already installed", engine, version)
	}
	if err := EnsureDir(EnginesRoot, 0755, "root", "root"); err != nil {
		return "", err
	}
	if err := EnsureDir(root, 0755, "root", "root"); err != nil {
		return "", err
	}

	previous, _ := filepath.EvalSymlinks(current)
	wasActive := IsServiceActive(ctx, info.Service)

	tmpDir, err := os.MkdirTemp(root, ".update-*")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(tmpDir)

	archivePath := filepath.Join(tmpDir, "archive")
	if release.ArchiveType != "bundled" {
		if err := downloadHTTPSAndVerifySHA256(ctx, release.URL, archivePath, checksum, 60*time.Second); err != nil {
			return "", err
		}
		if release.SignatureURL != "-" {
			sigPath := archivePath + ".minisig"
			if err := downloadHTTPS(ctx, release.SignatureURL, sigPath, 20*time.Second, maxEngineSignatureBytes); err != nil {
				return "", err
			}
			if _, err := RunCmd(ctx, "minisign", "-Vm", archivePath, "-x", sigPath, "-p", ReleasePublicKey); err != nil {
				return "", errors.New("engine archive signature verification failed")
			}
		}
	}

	stage := filepath.Join(tmpDir, "stage")
	if err := os.Mkdir(stage, 0755); err != nil {
		return "", err
	}

	if err := extractEngineStage(engine, version, checksum, release.ArchiveType, archivePath, stage); err != nil {
		return "", err
	}

	binaryPath := filepath.Join(stage, info.Binary)
	if !FileExists(binaryPath) {
		return "", fmt.Errorf("extracted engine binary missing: %s", info.Binary)
	}
	if err := os.Chmod(binaryPath, 0755); err != nil {
		return "", err
	}
	if engine == "amneziawg" {
		if err := os.Chmod(filepath.Join(stage, "awg"), 0755); err != nil {
			return "", err
		}
	}

	if err := normalizeRelease(stage, 0, 0); err != nil {
		return "", err
	}
	if err := os.Rename(stage, target); err != nil {
		return "", err
	}

	armed := true
	defer func() {
		if !armed {
			return
		}
		if previous != "" && DirExists(previous) {
			_ = ReplaceSymlink(filepath.Base(previous), current)
			if mode == "update" && wasActive {
				_, _ = Systemctl(ctx, "restart", info.Service)
				_ = ApplyEngineFirewall(ctx, engine)
			}
		} else {
			_, _ = Systemctl(ctx, "disable", "--now", info.Service)
			_ = os.Remove(current)
		}
		_ = os.RemoveAll(target)
	}()

	if err := ReplaceSymlink(version, current); err != nil {
		return "", err
	}
	if mode == "update" {
		configPath := filepath.Join(EnginesEtcDir, info.ConfigFile)
		if _, err := ApplyConfig(ctx, configPath, configPath, engine, "validate-only"); err != nil {
			return "", errors.New("Engine installation failed; previous state restored")
		}
		if wasActive || !DirExists(previous) {
			if _, err := Systemctl(ctx, "restart", info.Service); err != nil {
				return "", errors.New("Engine installation failed; previous state restored")
			}
			if err := CheckEngineHealth(ctx, engine); err != nil {
				return "", errors.New("Engine installation failed; previous state restored")
			}
		}
		if engine == "mihomo" || engine == "sing-box" || engine == "amneziawg" {
			if err := ApplyEngineFirewall(ctx, engine); err != nil {
				return "", errors.New("Engine installation failed; previous state restored")
			}
			if _, err := Systemctl(ctx, "enable", info.Service); err != nil {
				return "", errors.New("Engine installation failed; previous state restored")
			}
		}
	}
	armed = false
	return fmt.Sprintf("%s %s %s", engine, version, checksum), nil
}

func extractEngineStage(engine, version, checksum, archiveType, archivePath, stage string) error {
	switch archiveType {
	case "bundled":
		if engine != "amneziawg" {
			return errors.New("only amneziawg supports bundled archive")
		}
		sourceHash, err := os.ReadFile(filepath.Join(bundledAmneziaDir, "SOURCE_SHA256"))
		if err != nil || strings.TrimSpace(string(sourceHash)) != checksum {
			return errors.New("bundled amneziawg SOURCE_SHA256 mismatch")
		}
		if err := VerifySHA256Sums(bundledAmneziaDir, filepath.Join(bundledAmneziaDir, "SHA256SUMS")); err != nil {
			return err
		}
		return CopyDir(bundledAmneziaDir, stage)
	case "binary":
		return copyFileRaw(archivePath, filepath.Join(stage, engineBinaryFallback(engine)), 0755)
	case "gzip":
		return extractGzipFile(archivePath, filepath.Join(stage, engineBinaryFallback(engine)))
	case "zip":
		return extractXrayZip(archivePath, stage)
	case "tar.gz":
		if engine == "amneziawg" {
			allowed := map[string]string{
				"amneziawg-go":            "amneziawg-go",
				"awg":                     "awg",
				"SHA256SUMS":              "SHA256SUMS",
				"SOURCE_SHA256":           "SOURCE_SHA256",
				"sources.json":            "sources.json",
				"amneziawg-go.LICENSE":    "amneziawg-go.LICENSE",
				"amneziawg-tools.LICENSE": "amneziawg-tools.LICENSE",
			}
			if err := extractTarGzSelected(archivePath, stage, allowed); err != nil {
				return err
			}
			return VerifySHA256Sums(stage, filepath.Join(stage, "SHA256SUMS"))
		}
		expected := fmt.Sprintf("sing-box-%s-linux-amd64/sing-box", version)
		return extractTarGzSelected(archivePath, stage, map[string]string{expected: "sing-box"})
	default:
		return errors.New("Unsupported engine archive")
	}
}

func engineBinaryFallback(engine string) string {
	switch engine {
	case "hysteria":
		return "hysteria"
	case "mihomo":
		return "mihomo"
	case "sing-box":
		return "sing-box"
	case "xray":
		return "xray"
	case "amneziawg":
		return "amneziawg-go"
	default:
		return engine
	}
}

func newHTTPSClient(timeout time.Duration) *http.Client {
	return &http.Client{
		Timeout: timeout,
		Transport: &http.Transport{
			TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12},
		},
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return errors.New("too many redirects")
			}
			if req.URL.Scheme != "https" {
				return errors.New("redirect to non-HTTPS URL rejected")
			}
			return nil
		},
	}
}

func downloadHTTPS(ctx context.Context, url, dest string, timeout time.Duration, maxBytes int64) error {
	_, err := downloadHTTPSInternal(ctx, url, dest, timeout, maxBytes)
	return err
}

func downloadHTTPSAndVerifySHA256(ctx context.Context, url, dest, expected string, timeout time.Duration) error {
	actual, err := downloadHTTPSInternal(ctx, url, dest, timeout, maxEngineArchiveBytes)
	if err != nil {
		return err
	}
	if actual != expected {
		return fmt.Errorf("sha256 mismatch: got %s, want %s", actual, expected)
	}
	return nil
}

func downloadHTTPSInternal(ctx context.Context, url, dest string, timeout time.Duration, maxBytes int64) (string, error) {
	if !strings.HasPrefix(url, "https://") {
		return "", errors.New("only HTTPS downloads are allowed")
	}
	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, url, nil)
	if err != nil {
		return "", err
	}
	client := newHTTPSClient(timeout)
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("download failed: HTTP %d", resp.StatusCode)
	}
	out, err := os.OpenFile(dest, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0600)
	if err != nil {
		return "", err
	}
	hasher := sha256.New()
	limited := io.LimitReader(resp.Body, maxBytes+1)
	written, err := io.Copy(io.MultiWriter(out, hasher), limited)
	if err != nil {
		_ = out.Close()
		_ = os.Remove(dest)
		return "", err
	}
	if written > maxBytes {
		_ = out.Close()
		_ = os.Remove(dest)
		return "", errors.New("downloaded file exceeds size limit")
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(dest)
		return "", err
	}
	return hex.EncodeToString(hasher.Sum(nil)), nil
}

func extractGzipFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	gz, err := gzip.NewReader(in)
	if err != nil {
		return err
	}
	defer gz.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0755)
	if err != nil {
		return err
	}
	written, err := io.Copy(out, io.LimitReader(gz, maxExtractFileBytes+1))
	if err != nil {
		_ = out.Close()
		return err
	}
	if written > maxExtractFileBytes {
		_ = out.Close()
		return errors.New("decompressed file exceeds size limit")
	}
	return out.Close()
}

func extractXrayZip(src, stage string) error {
	reader, err := zip.OpenReader(src)
	if err != nil {
		return err
	}
	defer reader.Close()
	allowed := map[string]bool{
		"xray":        true,
		"geoip.dat":   true,
		"geosite.dat": true,
		"LICENSE":     true,
	}
	for _, f := range reader.File {
		if !allowed[f.Name] || f.Mode()&os.ModeSymlink != 0 || f.FileInfo().IsDir() {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return err
		}
		dst := filepath.Join(stage, f.Name)
		out, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0644)
		if err != nil {
			_ = rc.Close()
			return err
		}
		written, err := io.Copy(out, io.LimitReader(rc, maxExtractFileBytes+1))
		_ = rc.Close()
		if err != nil {
			_ = out.Close()
			return err
		}
		if written > maxExtractFileBytes {
			_ = out.Close()
			return errors.New("zip entry exceeds size limit")
		}
		if err := out.Close(); err != nil {
			return err
		}
	}
	return nil
}

func extractTarGzSelected(src, stage string, wanted map[string]string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	gz, err := gzip.NewReader(in)
	if err != nil {
		return err
	}
	defer gz.Close()
	tr := tar.NewReader(gz)
	found := map[string]bool{}
	for {
		hdr, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return err
		}
		name := strings.TrimPrefix(hdr.Name, "./")
		targetName, ok := wanted[name]
		if !ok {
			if targetName, ok = wanted[hdr.Name]; !ok {
				continue
			}
		}
		if hdr.Typeflag != tar.TypeReg {
			return fmt.Errorf("unexpected non-regular tar entry: %s", hdr.Name)
		}
		dst := filepath.Join(stage, targetName)
		out, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0644)
		if err != nil {
			return err
		}
		written, err := io.Copy(out, io.LimitReader(tr, maxExtractFileBytes+1))
		if err != nil {
			_ = out.Close()
			return err
		}
		if written > maxExtractFileBytes {
			_ = out.Close()
			return errors.New("tar entry exceeds size limit")
		}
		if err := out.Close(); err != nil {
			return err
		}
		found[targetName] = true
	}
	for _, targetName := range wanted {
		if !found[targetName] {
			return fmt.Errorf("missing expected file in archive: %s", targetName)
		}
	}
	return nil
}

func VerifySHA256Sums(dir, sumsPath string) error {
	data, err := os.ReadFile(sumsPath)
	if err != nil {
		return err
	}
	lines := splitNonEmptyLines(string(data))
	if len(lines) == 0 {
		return errors.New("SHA256SUMS is empty")
	}
	for _, line := range lines {
		var hash, rel string
		if idx := strings.Index(line, "  "); idx >= 0 {
			hash = line[:idx]
			rel = line[idx+2:]
		} else if idx := strings.Index(line, " *"); idx >= 0 {
			hash = line[:idx]
			rel = line[idx+2:]
		} else {
			return fmt.Errorf("invalid SHA256SUMS line: %s", line)
		}
		rel = strings.TrimPrefix(rel, "./")
		if filepath.IsAbs(rel) || strings.HasPrefix(rel, "..") || strings.Contains(rel, "/../") || !ValidSHA256(hash) {
			return fmt.Errorf("invalid SHA256SUMS entry: %s", rel)
		}
		full := filepath.Join(dir, rel)
		actual, err := FileSHA256(full)
		if err != nil {
			return err
		}
		if actual != hash {
			return fmt.Errorf("checksum mismatch for %s", rel)
		}
	}
	return nil
}

func FileSHA256(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// Older installers inherited the agent's restrictive umask. Repair only
// published engine paths, not temporary downloads or credentials.
func repairEngineAccess(root string) error {
	if _, err := os.Lstat(root); os.IsNotExist(err) {
		return nil
	} else if err != nil {
		return err
	}
	if err := EnsureDir(root, 0755, "", ""); err != nil {
		return err
	}
	for _, engine := range []string{"hysteria", "xray", "mihomo", "sing-box"} {
		base := filepath.Join(root, engine)
		if _, err := os.Lstat(base); os.IsNotExist(err) {
			continue
		} else if err != nil {
			return err
		}
		if err := EnsureDir(base, 0755, "", ""); err != nil {
			return err
		}
		link := filepath.Join(base, "current")
		if _, err := os.Lstat(link); os.IsNotExist(err) {
			continue
		} else if err != nil {
			return err
		}
		dir, err := currentVersionDir(base, link)
		if err != nil {
			return err
		}
		if err := EnsureDir(dir, 0755, "", ""); err != nil {
			return err
		}
	}
	return nil
}

// PrepareEngineAccess also runs before the first start under a legacy updater.
func PrepareEngineAccess() error {
	return repairEngineAccess(EnginesRoot)
}
