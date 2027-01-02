package policy

import (
	"os"
	"path/filepath"
	"testing"
)

func TestTelemetryIsReadOnlyAndFixedToManagedInterface(t *testing.T) {
	if err := Validate(Request{Action: "telemetry.read", Payload: map[string]any{"engine": "amneziawg"}}); err != nil {
		t.Fatal(err)
	}
	for _, payload := range []map[string]any{{"engine": "xray"}, {"engine": "amneziawg", "interface": "wg0"}, {"engine": "amneziawg", "command": "dump"}} {
		if Validate(Request{Action: "telemetry.read", Payload: payload}) == nil {
			t.Fatal("accepted caller-controlled telemetry command")
		}
	}
}

func TestServiceAllowlist(t *testing.T) {
	good := Request{Action: "service.restart", Payload: map[string]any{"service": "xray"}}
	if err := Validate(good); err != nil {
		t.Fatalf("allowed service rejected: %v", err)
	}
	bad := Request{Action: "service.restart", Payload: map[string]any{"service": "sshd"}}
	if err := Validate(bad); err == nil {
		t.Fatal("unexpected service accepted")
	}
	stop := Request{Action: "service.stop", Payload: map[string]any{"service": "hysteria-server"}}
	if err := Validate(stop); err != nil {
		t.Fatalf("allowed engine service rejected: %v", err)
	}
	protected := Request{Action: "service.stop", Payload: map[string]any{"service": "outpost"}}
	if err := Validate(protected); err == nil {
		t.Fatal("protected service accepted")
	}
}

func TestRejectsPathTraversal(t *testing.T) {
	request := Request{Action: "config.apply", Payload: map[string]any{
		"source": "/var/lib/outpost/rendered/xray.json",
		"target": "/etc/outpost/../../etc/shadow",
		"engine": "xray",
	}}
	if err := Validate(request); err == nil {
		t.Fatal("path traversal accepted")
	}
}

func TestConfigEngineAllowlist(t *testing.T) {
	request := Request{Action: "config.apply", Payload: map[string]any{
		"source": "/var/lib/outpost/runtime/xray.json",
		"target": "/etc/outpost/engines/xray.json",
		"engine": "shell",
	}}
	if err := Validate(request); err == nil {
		t.Fatal("unexpected engine accepted")
	}
	withoutRestart := Request{Action: "config.apply", Payload: map[string]any{
		"source":  "/var/lib/outpost/runtime/xray.json",
		"target":  "/etc/outpost/engines/xray.json",
		"engine":  "xray",
		"restart": false,
	}}
	if err := Validate(withoutRestart); err != nil {
		t.Fatalf("boolean restart flag rejected: %v", err)
	}
	withoutRestart.Payload["restart"] = "false"
	if err := Validate(withoutRestart); err == nil {
		t.Fatal("non-boolean restart flag accepted")
	}
}

func TestBackupPassphraseAndPath(t *testing.T) {
	good := Request{Action: "backup.export", Payload: map[string]any{
		"output":     "/var/lib/outpost/backups/operation.age",
		"passphrase": "correct horse battery staple",
	}}
	if err := Validate(good); err != nil {
		t.Fatalf("valid backup rejected: %v", err)
	}
	bad := Request{Action: "backup.export", Payload: map[string]any{
		"output":     "/var/lib/outpost/backups/operation.age",
		"passphrase": "short",
	}}
	if err := Validate(bad); err == nil {
		t.Fatal("weak passphrase accepted")
	}
	plain := Request{Action: "backup.export", Payload: map[string]any{
		"output": "/var/lib/outpost/backups/operation.tar",
	}}
	if err := Validate(plain); err != nil {
		t.Fatalf("unencrypted backup rejected: %v", err)
	}
	nested := Request{Action: "backup.export", Payload: map[string]any{
		"output":     "/var/lib/outpost/backups/sub/operation.age",
		"passphrase": "correct horse battery staple",
	}}
	if err := Validate(nested); err == nil {
		t.Fatal("nested backup output path accepted")
	}
}

func TestBackupRestoreBindsArchiveToClaimedOperation(t *testing.T) {
	restoreID := "12345678-1234-4234-8234-123456789abc"
	good := Request{Action: "backup.restore", Payload: map[string]any{
		"archive":    "/var/lib/outpost/incoming/restore-" + restoreID + ".age",
		"restoreId":  restoreID,
		"passphrase": "correct horse battery staple",
	}}
	if err := Validate(good); err != nil {
		t.Fatalf("valid restore rejected: %v", err)
	}
	wrongPath := Request{Action: "backup.restore", Payload: map[string]any{
		"archive":    "/var/lib/outpost/incoming/other.age",
		"restoreId":  restoreID,
		"passphrase": "correct horse battery staple",
	}}
	if err := Validate(wrongPath); err == nil {
		t.Fatal("restore archive not bound to id")
	}
	missingPassword := Request{Action: "backup.restore", Payload: map[string]any{
		"archive":   "/var/lib/outpost/incoming/restore-" + restoreID + ".age",
		"restoreId": restoreID,
	}}
	if err := Validate(missingPassword); err == nil {
		t.Fatal("encrypted restore without passphrase accepted")
	}
	plain := Request{Action: "backup.restore", Payload: map[string]any{
		"archive":   "/var/lib/outpost/incoming/restore-" + restoreID + ".tar",
		"restoreId": restoreID,
	}}
	if err := Validate(plain); err != nil {
		t.Fatalf("plain restore rejected: %v", err)
	}
}

func TestEngineUpdatePinsStructuredValues(t *testing.T) {
	good := Request{Action: "engine.update", Payload: map[string]any{
		"engine": "xray", "version": "26.4.1", "checksum": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
	}}
	if err := Validate(good); err != nil {
		t.Fatalf("valid engine update rejected: %v", err)
	}
	bad := Request{Action: "engine.update", Payload: map[string]any{
		"engine": "xray", "version": "../../bin/sh", "checksum": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
	}}
	if err := Validate(bad); err == nil {
		t.Fatal("unsafe engine version accepted")
	}
}

func TestApplicationUpdateRequiresBundleAndSignatureInsideIncoming(t *testing.T) {
	good := Request{Action: "update.apply", Payload: map[string]any{
		"version":     "0.1.1",
		"operationId": "12345678-1234-4234-8234-123456789abc",
		"bundle":      "/var/lib/outpost/incoming/outpost-0.1.1-linux-amd64.tar.gz",
		"signature":   "/var/lib/outpost/incoming/outpost-0.1.1-linux-amd64.tar.gz.minisig",
	}}
	if err := Validate(good); err != nil {
		t.Fatalf("signed application update rejected: %v", err)
	}
	missing := Request{Action: "update.apply", Payload: map[string]any{
		"version":     "0.1.1",
		"operationId": "12345678-1234-4234-8234-123456789abc",
		"bundle":      "/var/lib/outpost/incoming/outpost-0.1.1-linux-amd64.tar.gz",
	}}
	if err := Validate(missing); err == nil {
		t.Fatal("unsigned application update accepted")
	}
	outside := Request{Action: "update.apply", Payload: map[string]any{
		"version":     "0.1.1",
		"operationId": "12345678-1234-4234-8234-123456789abc",
		"bundle":      "/var/lib/outpost/incoming/outpost-0.1.1-linux-amd64.tar.gz",
		"signature":   "/tmp/update.tar.gz.minisig",
	}}
	if err := Validate(outside); err == nil {
		t.Fatal("signature outside incoming directory accepted")
	}
	mismatch := Request{Action: "update.apply", Payload: map[string]any{
		"version":     "0.1.2",
		"operationId": "12345678-1234-4234-8234-123456789abc",
		"bundle":      "/var/lib/outpost/incoming/outpost-0.1.1-linux-amd64.tar.gz",
		"signature":   "/var/lib/outpost/incoming/outpost-0.1.1-linux-amd64.tar.gz.minisig",
	}}
	if err := Validate(mismatch); err == nil {
		t.Fatal("application update version not bound to archive")
	}
	badID := Request{Action: "update.apply", Payload: map[string]any{
		"version":     "0.1.1",
		"operationId": "../../etc/passwd",
		"bundle":      "/var/lib/outpost/incoming/outpost-0.1.1-linux-amd64.tar.gz",
		"signature":   "/var/lib/outpost/incoming/outpost-0.1.1-linux-amd64.tar.gz.minisig",
	}}
	if err := Validate(badID); err == nil {
		t.Fatal("unsafe application update operation id accepted")
	}
}

func TestSetupFinalizeAcceptsOnlyStructuredDomainAndIPv4(t *testing.T) {
	good := Request{Action: "setup.finalize", Payload: map[string]any{
		"domain": "proxy.example.com", "publicIp": "203.0.113.42",
	}}
	if err := Validate(good); err != nil {
		t.Fatalf("valid setup rejected: %v", err)
	}
	badDomain := Request{Action: "setup.finalize", Payload: map[string]any{
		"domain": "proxy.example.com;id", "publicIp": "203.0.113.42",
	}}
	if err := Validate(badDomain); err == nil {
		t.Fatal("unsafe domain accepted")
	}
	badAddress := Request{Action: "setup.finalize", Payload: map[string]any{
		"domain": "proxy.example.com", "publicIp": "203.0.113.999",
	}}
	if err := Validate(badAddress); err == nil {
		t.Fatal("invalid IPv4 accepted")
	}
	numericDomain := Request{Action: "setup.finalize", Payload: map[string]any{
		"domain": "203.0.113.42", "publicIp": "203.0.113.42",
	}}
	if err := Validate(numericDomain); err == nil {
		t.Fatal("IP address accepted as a permanent domain")
	}
}

func TestNoArbitraryAction(t *testing.T) {
	request := Request{Action: "shell", Payload: map[string]any{"command": "id"}}
	if err := Validate(request); err == nil {
		t.Fatal("arbitrary action accepted")
	}
}

func TestOptionalEngineCatalog(t *testing.T) {
	for id, engine := range Engines {
		request := Request{Action: "config.apply", Payload: map[string]any{"engine": id, "source": "/var/lib/outpost/runtime/profile", "target": "/etc/outpost/engines/" + engine.File, "restart": false}}
		if err := Validate(request); err != nil {
			t.Fatalf("catalog engine %s rejected: %v", id, err)
		}
		request.Payload["target"] = "/etc/outpost/engines/wrong.json"
		if Validate(request) == nil {
			t.Fatalf("wrong target accepted for %s", id)
		}
		request = Request{Action: "config.sync", Payload: map[string]any{"engine": id, "source": "/var/lib/outpost/runtime/profile"}}
		if err := Validate(request); err != nil {
			t.Fatalf("sync policy differs from catalog for %s", id)
		}
	}
	outside := Request{Action: "config.sync", Payload: map[string]any{"engine": "amneziawg", "source": "/etc/shadow"}}
	if Validate(outside) == nil {
		t.Fatal("sync accepted a source outside the runtime directory")
	}
}

func TestRequirePathRejectsParentSymlinkEscape(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	secret := filepath.Join(outside, "secret.txt")
	if err := os.WriteFile(secret, []byte("top-secret"), 0600); err != nil {
		t.Fatal(err)
	}
	linkDir := filepath.Join(root, "escape")
	if err := os.Symlink(outside, linkDir); err != nil {
		t.Fatal(err)
	}
	payload := map[string]any{"rendered": filepath.Join(linkDir, "secret.txt")}
	if err := requirePath(payload, "rendered", root); err == nil {
		t.Fatal("requirePath accepted file through symlinked parent directory")
	}
	nestedNonExistent := map[string]any{"output": filepath.Join(linkDir, "newsub", "backup.age")}
	if err := requirePath(nestedNonExistent, "output", root); err == nil {
		t.Fatal("requirePath accepted nested non-existent path through symlinked parent directory")
	}
	symlinkRoot := filepath.Join(t.TempDir(), "runtime")
	if err := os.Symlink(outside, symlinkRoot); err != nil {
		t.Fatal(err)
	}
	rootEscape := map[string]any{"rendered": filepath.Join(symlinkRoot, "secret.txt")}
	if err := requirePath(rootEscape, "rendered", symlinkRoot); err == nil {
		t.Fatal("requirePath accepted path when root itself is a symlink")
	}
}

func TestRejectsExtraPayloadFieldsAndInvalidEmails(t *testing.T) {
	extraCases := []Request{
		{Action: "service.restart", Payload: map[string]any{"service": "xray", "extra": "bad"}},
		{Action: "nginx.reload", Payload: map[string]any{"extra": true}},
		{Action: "setup.finalize", Payload: map[string]any{"domain": "proxy.example.com", "publicIp": "203.0.113.42", "extra": 1}},
		{Action: "setup.finalize", Payload: map[string]any{"domain": "proxy.example.com", "publicIp": "010.0.0.1"}},
		{Action: "backup.export", Payload: map[string]any{"output": "/var/lib/outpost/backups/a.age"}},
		{Action: "backup.export", Payload: map[string]any{"output": "/var/lib/outpost/backups/a.tar", "passphrase": "correct horse battery staple"}},
		{Action: "backup.export", Payload: map[string]any{"output": "/var/lib/outpost/backups/a.txt"}},
		{Action: "xray.user.revoke", Payload: map[string]any{"email": "--server=attacker:1234", "rendered": "/var/lib/outpost/runtime/xray.json"}},
	}
	for _, tc := range extraCases {
		if err := Validate(tc); err == nil {
			t.Fatalf("expected validation error for %+v", tc)
		}
	}
	validRevoke := Request{Action: "xray.user.revoke", Payload: map[string]any{
		"email":    "12345678-1234-4234-8234-123456789abc.2@outpost.local",
		"rendered": "/var/lib/outpost/runtime/xray.json",
	}}
	if err := Validate(validRevoke); err != nil {
		t.Fatalf("valid xray.user.revoke rejected: %v", err)
	}
}
