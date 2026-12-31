package hostops

import (
	"os"
	"path/filepath"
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
