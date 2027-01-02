package hostops

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

func checkUpdateMode(t *testing.T, path string, want os.FileMode) {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if got := info.Mode().Perm(); got != want {
		t.Fatalf("%s: mode %04o, want %04o", path, got, want)
	}
}

func TestReleaseRetryAfterRollback(t *testing.T) {
	base := t.TempDir()
	root := filepath.Join(base, "releases")
	active := filepath.Join(root, "2.1.3")
	next := filepath.Join(root, "2.1.4")
	link := filepath.Join(base, "current")
	src := filepath.Join(base, "src")
	old := syscall.Umask(0077)
	defer syscall.Umask(old)
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	for _, dir := range []string{active, next, filepath.Join(src, "bin")} {
		must(os.MkdirAll(dir, 0755))
	}
	must(os.Symlink("releases/2.1.3", link))
	must(os.WriteFile(filepath.Join(active, "keep"), []byte("active"), 0600))
	must(os.WriteFile(filepath.Join(next, "stale"), nil, 0600))
	must(os.WriteFile(filepath.Join(src, "bin/outpost"), []byte("new"), 0755))
	must(os.WriteFile(filepath.Join(src, "manifest.json"), nil, 0644))
	install := func(path string) error {
		return installRelease(src, path, link, os.Geteuid(), os.Getegid())
	}
	if install(active) == nil {
		t.Fatal("overwrote active release")
	}
	must(install(next))
	if _, err := os.Stat(filepath.Join(next, "stale")); !os.IsNotExist(err) {
		t.Fatal("stale file survived retry")
	}
	checkUpdateMode(t, next, 0755)
	checkUpdateMode(t, filepath.Join(next, "bin"), 0755)
	checkUpdateMode(t, filepath.Join(next, "bin/outpost"), 0755)
	checkUpdateMode(t, filepath.Join(next, "manifest.json"), 0644)
	checkUpdateMode(t, filepath.Join(active, "keep"), 0600)
	must(os.RemoveAll(next))
	must(os.Symlink(active, next))
	if install(next) == nil {
		t.Fatal("accepted symlink as stale release")
	}
	must(os.Remove(next))
	must(os.Mkdir(next, 0700))
	must(os.Remove(link))
	if install(next) == nil {
		t.Fatal("accepted unknown current")
	}
	checkUpdateMode(t, next, 0700)
	must(os.Chtimes(active, time.Unix(1, 0), time.Unix(1, 0)))
	pruneOldestDirs(root, 0, active)
	checkUpdateMode(t, filepath.Join(active, "keep"), 0600)
}

func TestRepairEngineAccess(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"hysteria", "xray", "mihomo", "sing-box"} {
		base := filepath.Join(root, name)
		target := filepath.Join(base, "1.2.3")
		if err := os.MkdirAll(target, 0700); err != nil {
			t.Fatal(err)
		}
		if name != "hysteria" {
			target = "1.2.3"
		}
		if err := os.Symlink(target, filepath.Join(base, "current")); err != nil {
			t.Fatal(err)
		}
	}
	// The capability-limited root service does not require public traversal.
	private := filepath.Join(root, "amneziawg", "1.2.3")
	if err := os.MkdirAll(private, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("1.2.3", filepath.Join(root, "amneziawg", "current")); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := repairEngineAccess(root); err != nil {
			t.Fatal(err)
		}
	}
	checkUpdateMode(t, private, 0700)
	checkUpdateMode(t, root, 0755)
	for _, name := range []string{"hysteria", "xray", "mihomo", "sing-box"} {
		checkUpdateMode(t, filepath.Join(root, name), 0755)
		checkUpdateMode(t, filepath.Join(root, name, "current"), 0755)
	}
	outside := t.TempDir()
	if err := os.Chmod(outside, 0700); err != nil {
		t.Fatal(err)
	}
	version := filepath.Join(root, "xray", "1.2.3")
	if err := os.Remove(version); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, version); err != nil {
		t.Fatal(err)
	}
	if repairEngineAccess(root) == nil {
		t.Fatal("followed symlink outside engine directory")
	}
	checkUpdateMode(t, outside, 0700)
}

func TestEngineStageModesUnderPrivateUmask(t *testing.T) {
	stage := t.TempDir()
	old := syscall.Umask(0077)
	defer syscall.Umask(old)
	for name, mode := range map[string]os.FileMode{"xray": 0755, "geoip.dat": 0644} {
		if err := os.WriteFile(filepath.Join(stage, name), nil, mode); err != nil {
			t.Fatal(err)
		}
	}
	if err := normalizeRelease(stage, os.Geteuid(), os.Getegid()); err != nil {
		t.Fatal(err)
	}
	checkUpdateMode(t, stage, 0755)
	checkUpdateMode(t, filepath.Join(stage, "xray"), 0755)
	checkUpdateMode(t, filepath.Join(stage, "geoip.dat"), 0644)
}

func TestRestoreTransientAuthCleanupSQL(t *testing.T) {
	if _, err := exec.LookPath("sqlite3"); err != nil {
		t.Skip("sqlite3 binary not installed")
	}
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "outpost.sqlite")
	setupSQL := `
		CREATE TABLE owners (id TEXT PRIMARY KEY);
		CREATE TABLE sessions (id TEXT PRIMARY KEY);
		CREATE TABLE webauthn_challenges (id TEXT PRIMARY KEY);
		CREATE TABLE confirmations (id TEXT PRIMARY KEY);
		CREATE TABLE owner_invitations (id TEXT PRIMARY KEY);
		CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL);
		INSERT INTO owners VALUES ('owner-1');
		INSERT INTO sessions VALUES ('sess-1'), ('sess-2');
		INSERT INTO webauthn_challenges VALUES ('chal-1');
		INSERT INTO confirmations VALUES ('conf-1');
		INSERT INTO owner_invitations VALUES ('inv-1');
		INSERT INTO settings VALUES
			('setup_claim', '{}', '2027-01-01T00:00:00Z'),
			('owner_recovery', '{}', '2027-01-01T00:00:00Z'),
			('network', '{"keep":true}', '2027-01-01T00:00:00Z');
	`
	if _, err := SQLiteExec(ctx, dbPath, setupSQL); err != nil {
		t.Fatalf("failed to seed sqlite db: %v", err)
	}
	if _, err := SQLiteExec(ctx, dbPath, restoreTransientAuthCleanupSQL); err != nil {
		t.Fatalf("restoreTransientAuthCleanupSQL failed: %v", err)
	}
	checks := []struct {
		query string
		want  string
	}{
		{"SELECT COUNT(*) FROM sessions;", "0"},
		{"SELECT COUNT(*) FROM webauthn_challenges;", "0"},
		{"SELECT COUNT(*) FROM confirmations;", "0"},
		{"SELECT COUNT(*) FROM owner_invitations;", "0"},
		{"SELECT COUNT(*) FROM settings WHERE key IN ('setup_claim', 'owner_recovery');", "0"},
		{"SELECT key FROM settings ORDER BY key;", "network"},
		{"SELECT COUNT(*) FROM owners;", "1"},
	}
	for _, tc := range checks {
		got, err := SQLiteExec(ctx, dbPath, tc.query)
		if err != nil {
			t.Fatalf("query %q failed: %v", tc.query, err)
		}
		if strings.TrimSpace(got) != tc.want {
			t.Fatalf("query %q = %q, want %q", tc.query, strings.TrimSpace(got), tc.want)
		}
	}
}

func TestOutpostctlSnapshotUpdateAndRestore(t *testing.T) {
	if OutpostctlPath != "/usr/local/bin/outpostctl" {
		t.Fatalf("default OutpostctlPath = %q, want /usr/local/bin/outpostctl", OutpostctlPath)
	}
	base := t.TempDir()
	binDir := filepath.Join(base, "bin")
	if err := os.MkdirAll(binDir, 0755); err != nil {
		t.Fatal(err)
	}
	source := filepath.Join(base, "outpostctl.next")
	backup := filepath.Join(base, "outpostctl.previous")
	origPath := OutpostctlPath
	OutpostctlPath = filepath.Join(binDir, "outpostctl")
	defer func() { OutpostctlPath = origPath }()

	if err := os.WriteFile(source, []byte("#!/bin/sh\necho new\n"), 0644); err != nil {
		t.Fatal(err)
	}

	// Missing destination file: update installs 0755, rollback removes it.
	had, err := snapshotOutpostctl(OutpostctlPath, backup)
	if err != nil {
		t.Fatalf("snapshot missing file failed: %v", err)
	}
	if had {
		t.Fatal("expected had=false for missing outpostctl")
	}
	if err := updateOutpostctl(source, OutpostctlPath, false); err != nil {
		t.Fatalf("updateOutpostctl failed: %v", err)
	}
	checkUpdateMode(t, OutpostctlPath, 0755)
	got, err := os.ReadFile(OutpostctlPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "#!/bin/sh\necho new\n" {
		t.Fatalf("updated content = %q", string(got))
	}
	if err := restoreOutpostctl(backup, OutpostctlPath, had, false); err != nil {
		t.Fatalf("restore missing file failed: %v", err)
	}
	if _, err := os.Stat(OutpostctlPath); !os.IsNotExist(err) {
		t.Fatalf("expected outpostctl to be removed on rollback, stat err=%v", err)
	}

	// Existing destination file: update replaces atomically, rollback restores it.
	origContent := []byte("#!/bin/sh\necho old\n")
	if err := os.WriteFile(OutpostctlPath, origContent, 0755); err != nil {
		t.Fatal(err)
	}
	had, err = snapshotOutpostctl(OutpostctlPath, backup)
	if err != nil {
		t.Fatalf("snapshot existing file failed: %v", err)
	}
	if !had {
		t.Fatal("expected had=true for existing outpostctl")
	}
	if err := updateOutpostctl(source, OutpostctlPath, false); err != nil {
		t.Fatalf("updateOutpostctl overwrite failed: %v", err)
	}
	got, err = os.ReadFile(OutpostctlPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "#!/bin/sh\necho new\n" {
		t.Fatalf("updated content = %q", string(got))
	}
	if err := restoreOutpostctl(backup, OutpostctlPath, had, false); err != nil {
		t.Fatalf("restore existing file failed: %v", err)
	}
	checkUpdateMode(t, OutpostctlPath, 0755)
	got, err = os.ReadFile(OutpostctlPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(origContent) {
		t.Fatalf("restored content = %q, want %q", string(got), string(origContent))
	}

	// Missing source or missing destination directory is a safe no-op.
	if err := updateOutpostctl(filepath.Join(base, "missing"), OutpostctlPath, false); err != nil {
		t.Fatalf("missing source should be no-op, got: %v", err)
	}
	got, err = os.ReadFile(OutpostctlPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(origContent) {
		t.Fatalf("missing source modified outpostctl: %q", string(got))
	}
	missingDirTarget := filepath.Join(base, "nonexistent", "outpostctl")
	if err := updateOutpostctl(source, missingDirTarget, false); err != nil {
		t.Fatalf("missing target dir should be no-op, got: %v", err)
	}
	if _, err := os.Stat(missingDirTarget); !os.IsNotExist(err) {
		t.Fatalf("expected target in missing dir not to exist, err=%v", err)
	}
}

func TestCheckReleaseNotActive(t *testing.T) {
	releases := "/opt/outpost/releases"
	active := filepath.Join(releases, "2.1.3")
	if err := checkReleaseNotActive(releases, active, "2.1.3"); err == nil || err.Error() != "Release 2.1.3 is already installed" {
		t.Fatalf("active version error = %v, want 'Release 2.1.3 is already installed'", err)
	}
	if err := checkReleaseNotActive(releases, active, "2.1.4"); err != nil {
		t.Fatalf("newer version rejected: %v", err)
	}
}
