package hostops

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

func EnsureTLSMirrorFromEnv(ctx context.Context) error {
	_ = ctx
	return ensureTLSMirrorFromEnv(EnvFile, "/etc/letsencrypt/live", TLSMirrorDir, true)
}

func ensureTLSMirrorFromEnv(envFile, liveRoot, targetDir string, setOwner bool) error {
	if !FileExists(envFile) {
		return nil
	}
	domain, err := ReadEnvValue(envFile, "OUTPOST_DOMAIN")
	if err != nil {
		return nil
	}
	if domain == "" || (!ValidDomain(domain) && !ValidIPv4(domain)) {
		return nil
	}
	sourceDir := filepath.Join(liveRoot, domain)
	if !FileExists(filepath.Join(sourceDir, "fullchain.pem")) || !FileExists(filepath.Join(sourceDir, "privkey.pem")) {
		return nil
	}
	return syncTLSMirrorDir(sourceDir, targetDir, setOwner)
}

func SyncTLSMirror(ctx context.Context, domain string) error {
	_ = ctx
	if domain == "" || (!ValidDomain(domain) && !ValidIPv4(domain)) {
		return errors.New("Invalid TLS domain")
	}
	sourceDir := filepath.Join("/etc/letsencrypt/live", domain)
	if !FileExists(filepath.Join(sourceDir, "fullchain.pem")) || !FileExists(filepath.Join(sourceDir, "privkey.pem")) {
		return fmt.Errorf("TLS certificate files missing for %s", domain)
	}
	return syncTLSMirrorDir(sourceDir, TLSMirrorDir, true)
}

func syncTLSMirrorDir(sourceDir, targetDir string, setOwner bool) error {
	certData, err := os.ReadFile(filepath.Join(sourceDir, "fullchain.pem"))
	if err != nil {
		return fmt.Errorf("read fullchain.pem: %w", err)
	}
	if len(bytes.TrimSpace(certData)) == 0 {
		return errors.New("TLS fullchain.pem is empty")
	}
	keyData, err := os.ReadFile(filepath.Join(sourceDir, "privkey.pem"))
	if err != nil {
		return fmt.Errorf("read privkey.pem: %w", err)
	}
	if len(bytes.TrimSpace(keyData)) == 0 {
		return errors.New("TLS privkey.pem is empty")
	}

	ownerUser := ""
	ownerGroup := ""
	if setOwner {
		ownerUser = "root"
		ownerGroup = "root"
	}
	if err := EnsureDir(targetDir, 0700, ownerUser, ownerGroup); err != nil {
		return err
	}
	if err := AtomicWriteBytes(filepath.Join(targetDir, "fullchain.pem"), certData, 0600, ownerUser, ownerGroup); err != nil {
		return err
	}
	if err := AtomicWriteBytes(filepath.Join(targetDir, "privkey.pem"), keyData, 0600, ownerUser, ownerGroup); err != nil {
		return err
	}
	return nil
}

func SnapshotTLSMirror(dir string) (cert, key []byte, had bool, err error) {
	cert, err = os.ReadFile(filepath.Join(dir, "fullchain.pem"))
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			return nil, nil, false, err
		}
		cert = nil
	}
	key, err = os.ReadFile(filepath.Join(dir, "privkey.pem"))
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			return nil, nil, false, err
		}
		key = nil
	}
	had = cert != nil || key != nil
	return cert, key, had, nil
}

func RestoreTLSMirror(ctx context.Context, cert, key []byte, had bool) error {
	_ = ctx
	return restoreTLSMirrorDir(TLSMirrorDir, cert, key, had, true)
}

func restoreTLSMirrorDir(targetDir string, cert, key []byte, had bool, setOwner bool) error {
	certPath := filepath.Join(targetDir, "fullchain.pem")
	keyPath := filepath.Join(targetDir, "privkey.pem")
	if !had {
		_ = os.Remove(certPath)
		_ = os.Remove(keyPath)
		_ = os.Remove(targetDir)
		return nil
	}
	ownerUser := ""
	ownerGroup := ""
	if setOwner {
		ownerUser = "root"
		ownerGroup = "root"
	}
	if err := EnsureDir(targetDir, 0700, ownerUser, ownerGroup); err != nil {
		return err
	}
	if cert != nil {
		if err := AtomicWriteBytes(certPath, cert, 0600, ownerUser, ownerGroup); err != nil {
			return err
		}
	} else {
		_ = os.Remove(certPath)
	}
	if key != nil {
		if err := AtomicWriteBytes(keyPath, key, 0600, ownerUser, ownerGroup); err != nil {
			return err
		}
	} else {
		_ = os.Remove(keyPath)
	}
	return nil
}
