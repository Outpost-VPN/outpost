package hostops

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestSyncTLSMirrorDirAndPermissions(t *testing.T) {
	src := t.TempDir()
	archive := t.TempDir()
	target := filepath.Join(t.TempDir(), "tls")

	certContent := []byte("-----BEGIN CERTIFICATE-----\ntest-cert\n-----END CERTIFICATE-----\n")
	keyContent := []byte("-----BEGIN PRIVATE KEY-----\ntest-key\n-----END PRIVATE KEY-----\n")

	// Simulate Let's Encrypt live/ symlinks pointing into archive/.
	realCert := filepath.Join(archive, "fullchain1.pem")
	realKey := filepath.Join(archive, "privkey1.pem")
	if err := os.WriteFile(realCert, certContent, 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(realKey, keyContent, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(realCert, filepath.Join(src, "fullchain.pem")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(realKey, filepath.Join(src, "privkey.pem")); err != nil {
		t.Fatal(err)
	}

	if err := syncTLSMirrorDir(src, target, false); err != nil {
		t.Fatalf("syncTLSMirrorDir failed: %v", err)
	}

	dirInfo, err := os.Stat(target)
	if err != nil {
		t.Fatal(err)
	}
	if perm := dirInfo.Mode().Perm(); perm != 0700 {
		t.Fatalf("expected target dir perm 0700, got %04o", perm)
	}

	certPath := filepath.Join(target, "fullchain.pem")
	keyPath := filepath.Join(target, "privkey.pem")
	gotCert, err := os.ReadFile(certPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(gotCert, certContent) {
		t.Fatalf("unexpected cert content: %q", gotCert)
	}
	certInfo, err := os.Stat(certPath)
	if err != nil {
		t.Fatal(err)
	}
	if perm := certInfo.Mode().Perm(); perm != 0600 {
		t.Fatalf("expected fullchain.pem perm 0600, got %04o", perm)
	}

	gotKey, err := os.ReadFile(keyPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(gotKey, keyContent) {
		t.Fatalf("unexpected key content: %q", gotKey)
	}
	keyInfo, err := os.Stat(keyPath)
	if err != nil {
		t.Fatal(err)
	}
	if perm := keyInfo.Mode().Perm(); perm != 0600 {
		t.Fatalf("expected privkey.pem perm 0600, got %04o", perm)
	}

	// Verify overwrite/update works cleanly.
	updatedCert := []byte("-----BEGIN CERTIFICATE-----\nupdated-cert\n-----END CERTIFICATE-----\n")
	if err := os.WriteFile(realCert, updatedCert, 0644); err != nil {
		t.Fatal(err)
	}
	if err := syncTLSMirrorDir(src, target, false); err != nil {
		t.Fatalf("second syncTLSMirrorDir failed: %v", err)
	}
	gotCert, err = os.ReadFile(certPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(gotCert, updatedCert) {
		t.Fatalf("expected updated cert content, got %q", gotCert)
	}
}

func TestSyncTLSMirrorDirRejectsMissingOrEmptyFiles(t *testing.T) {
	cases := []struct {
		name string
		cert *string
		key  *string
	}{
		{name: "missing cert", cert: nil, key: ptr("key-data")},
		{name: "missing key", cert: ptr("cert-data"), key: nil},
		{name: "empty cert", cert: ptr(""), key: ptr("key-data")},
		{name: "empty key", cert: ptr("cert-data"), key: ptr("")},
		{name: "whitespace cert", cert: ptr("  \n\t "), key: ptr("key-data")},
		{name: "whitespace key", cert: ptr("cert-data"), key: ptr("\n")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			src := t.TempDir()
			target := filepath.Join(t.TempDir(), "tls")
			if tc.cert != nil {
				if err := os.WriteFile(filepath.Join(src, "fullchain.pem"), []byte(*tc.cert), 0644); err != nil {
					t.Fatal(err)
				}
			}
			if tc.key != nil {
				if err := os.WriteFile(filepath.Join(src, "privkey.pem"), []byte(*tc.key), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if err := syncTLSMirrorDir(src, target, false); err == nil {
				t.Fatalf("expected error for %s", tc.name)
			}
			if _, err := os.Stat(target); err == nil {
				t.Fatalf("target dir should not be created on error for %s", tc.name)
			}
		})
	}
}

func TestSyncTLSMirrorRejectsInvalidDomain(t *testing.T) {
	invalid := []string{
		"",
		"../example.com",
		"../../etc",
		"example.com/../other",
		"example.com/sub",
		"example..com",
		"localhost",
		"bad domain.com",
		"EXAMPLE.COM",
		"010.0.0.1",
		"example.com\x00",
	}
	ctx := context.Background()
	for _, domain := range invalid {
		if err := SyncTLSMirror(ctx, domain); err == nil {
			t.Fatalf("expected SyncTLSMirror to reject %q", domain)
		}
	}
}

func TestEnsureTLSMirrorFromEnv(t *testing.T) {
	root := t.TempDir()
	envFile := filepath.Join(root, "outpost.env")
	liveRoot := filepath.Join(root, "live")
	target := filepath.Join(root, "tls")

	// Missing env file is a no-op.
	if err := ensureTLSMirrorFromEnv(envFile, liveRoot, target, false); err != nil {
		t.Fatalf("missing env should return nil, got: %v", err)
	}

	// Empty or invalid domain is a no-op.
	for _, content := range []string{"", "OUTPOST_DOMAIN=\n", "OUTPOST_DOMAIN=../bad\n", "OUTPOST_DOMAIN=localhost\n"} {
		if err := os.WriteFile(envFile, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
		if err := ensureTLSMirrorFromEnv(envFile, liveRoot, target, false); err != nil {
			t.Fatalf("invalid env %q should return nil, got: %v", content, err)
		}
		if _, err := os.Stat(target); !os.IsNotExist(err) {
			t.Fatalf("target should not exist for env %q", content)
		}
	}

	// Valid domain with missing cert files is a no-op.
	if err := os.WriteFile(envFile, []byte("OUTPOST_DOMAIN=vpn.example.com\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := ensureTLSMirrorFromEnv(envFile, liveRoot, target, false); err != nil {
		t.Fatalf("missing live certs should return nil, got: %v", err)
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatalf("target should not exist when live certs are missing")
	}

	// Valid domain with live certs syncs with 0700/0600/0600.
	domainDir := filepath.Join(liveRoot, "vpn.example.com")
	if err := os.MkdirAll(domainDir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(domainDir, "fullchain.pem"), []byte("cert-pem"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(domainDir, "privkey.pem"), []byte("key-pem"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := ensureTLSMirrorFromEnv(envFile, liveRoot, target, false); err != nil {
		t.Fatalf("expected sync to succeed, got: %v", err)
	}
	if info, err := os.Stat(target); err != nil || info.Mode().Perm() != 0700 {
		t.Fatalf("expected target dir perm 0700, err=%v info=%v", err, info)
	}
	if info, err := os.Stat(filepath.Join(target, "fullchain.pem")); err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("expected fullchain.pem perm 0600, err=%v info=%v", err, info)
	}
	if info, err := os.Stat(filepath.Join(target, "privkey.pem")); err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("expected privkey.pem perm 0600, err=%v info=%v", err, info)
	}
}

func TestSnapshotAndRestoreTLSMirrorDir(t *testing.T) {
	target := filepath.Join(t.TempDir(), "tls")

	// Missing directory returns had == false.
	cert, key, had, err := SnapshotTLSMirror(target)
	if err != nil {
		t.Fatalf("snapshot missing dir failed: %v", err)
	}
	if had || cert != nil || key != nil {
		t.Fatalf("expected empty snapshot, got had=%v cert=%v key=%v", had, cert, key)
	}

	// Populate and snapshot.
	origCert := []byte("orig-cert")
	origKey := []byte("orig-key")
	if err := os.MkdirAll(target, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "fullchain.pem"), origCert, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "privkey.pem"), origKey, 0600); err != nil {
		t.Fatal(err)
	}
	cert, key, had, err = SnapshotTLSMirror(target)
	if err != nil {
		t.Fatalf("snapshot existing dir failed: %v", err)
	}
	if !had || !bytes.Equal(cert, origCert) || !bytes.Equal(key, origKey) {
		t.Fatalf("unexpected snapshot: had=%v cert=%q key=%q", had, cert, key)
	}

	// Mutate then restore.
	if err := os.WriteFile(filepath.Join(target, "fullchain.pem"), []byte("new-cert"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "privkey.pem"), []byte("new-key"), 0640); err != nil {
		t.Fatal(err)
	}
	if err := restoreTLSMirrorDir(target, cert, key, had, false); err != nil {
		t.Fatalf("restore failed: %v", err)
	}
	gotCert, _ := os.ReadFile(filepath.Join(target, "fullchain.pem"))
	gotKey, _ := os.ReadFile(filepath.Join(target, "privkey.pem"))
	if !bytes.Equal(gotCert, origCert) || !bytes.Equal(gotKey, origKey) {
		t.Fatalf("restored mismatch: cert=%q key=%q", gotCert, gotKey)
	}
	if info, err := os.Stat(target); err != nil || info.Mode().Perm() != 0700 {
		t.Fatalf("unexpected restored dir mode: err=%v mode=%v", err, info)
	}
	if info, err := os.Stat(filepath.Join(target, "fullchain.pem")); err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("unexpected restored cert mode: err=%v mode=%v", err, info)
	}
	if info, err := os.Stat(filepath.Join(target, "privkey.pem")); err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("unexpected restored key mode: err=%v mode=%v", err, info)
	}

	// Restore with had == false removes files and empty directory.
	if err := restoreTLSMirrorDir(target, nil, nil, false, false); err != nil {
		t.Fatalf("restore empty failed: %v", err)
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatalf("expected target dir to be removed, stat err=%v", err)
	}
}

func TestRewriteTLSCredentialPathsAndValidationCopy(t *testing.T) {
	dir := t.TempDir()
	mihomoSrc := filepath.Join(dir, "mihomo.yaml")
	mihomoOrig := "certificate: /run/credentials/outpost-mihomo.service/tls-fullchain.pem\nprivate-key: /run/credentials/outpost-mihomo.service/tls-privkey.pem\n"
	if err := os.WriteFile(mihomoSrc, []byte(mihomoOrig), 0600); err != nil {
		t.Fatal(err)
	}

	rewrittenPath, cleanup, err := writeValidationConfigCopy(mihomoSrc, "outpost-mihomo.service")
	if err != nil {
		t.Fatalf("writeValidationConfigCopy mihomo failed: %v", err)
	}
	defer cleanup()
	if rewrittenPath == mihomoSrc {
		t.Fatalf("expected temporary copy for mihomo credential paths")
	}
	rewrittenBytes, err := os.ReadFile(rewrittenPath)
	if err != nil {
		t.Fatal(err)
	}
	wantMihomo := "certificate: /etc/outpost/tls/fullchain.pem\nprivate-key: /etc/outpost/tls/privkey.pem\n"
	if string(rewrittenBytes) != wantMihomo {
		t.Fatalf("unexpected rewritten mihomo config:\ngot:  %q\nwant: %q", string(rewrittenBytes), wantMihomo)
	}
	origAfter, err := os.ReadFile(mihomoSrc)
	if err != nil {
		t.Fatal(err)
	}
	if string(origAfter) != mihomoOrig {
		t.Fatalf("source file must not be modified")
	}
	cleanup()
	if _, err := os.Stat(rewrittenPath); !os.IsNotExist(err) {
		t.Fatalf("expected temp validation copy to be removed on cleanup")
	}

	singboxSrc := filepath.Join(dir, "sing-box.json")
	singboxOrig := `{"tls":{"certificate_path":"/run/credentials/outpost-sing-box.service/tls-fullchain.pem","key_path":"/run/credentials/outpost-sing-box.service/tls-privkey.pem"}}`
	if err := os.WriteFile(singboxSrc, []byte(singboxOrig), 0600); err != nil {
		t.Fatal(err)
	}
	sbPath, sbCleanup, err := writeValidationConfigCopy(singboxSrc, "outpost-sing-box.service")
	if err != nil {
		t.Fatalf("writeValidationConfigCopy sing-box failed: %v", err)
	}
	defer sbCleanup()
	sbGot, err := os.ReadFile(sbPath)
	if err != nil {
		t.Fatal(err)
	}
	wantSB := `{"tls":{"certificate_path":"/etc/outpost/tls/fullchain.pem","key_path":"/etc/outpost/tls/privkey.pem"}}`
	if string(sbGot) != wantSB {
		t.Fatalf("unexpected rewritten sing-box config:\ngot:  %q\nwant: %q", string(sbGot), wantSB)
	}

	// Unrelated service unit prefix is not rewritten and returns sourcePath directly.
	plainPath, plainCleanup, err := writeValidationConfigCopy(singboxSrc, "outpost-mihomo.service")
	if err != nil {
		t.Fatalf("writeValidationConfigCopy non-matching failed: %v", err)
	}
	defer plainCleanup()
	if plainPath != singboxSrc {
		t.Fatalf("expected original path when credential prefix is absent, got %q", plainPath)
	}
}

func ptr(s string) *string { return &s }
