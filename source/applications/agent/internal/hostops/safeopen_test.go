package hostops

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestOpenRegularAndRemoveBeneathRejectSymlinks(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	secret := filepath.Join(outside, "privkey.pem")
	if err := os.WriteFile(secret, []byte("secret-key"), 0600); err != nil {
		t.Fatal(err)
	}

	// Valid regular file inside root succeeds.
	sub := filepath.Join(root, "sub")
	if err := os.Mkdir(sub, 0700); err != nil {
		t.Fatal(err)
	}
	good := filepath.Join(sub, "config.json")
	if err := os.WriteFile(good, []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	f, err := OpenRegularBeneath(root, good)
	if err != nil {
		t.Fatalf("OpenRegularBeneath failed on clean regular file: %v", err)
	}
	_ = f.Close()

	// Parent-directory symlink escape MUST be rejected even though leaf is regular.
	linkDir := filepath.Join(root, "swap")
	if err := os.Symlink(outside, linkDir); err != nil {
		t.Fatal(err)
	}
	if _, err := OpenRegularBeneath(root, filepath.Join(linkDir, "privkey.pem")); err == nil {
		t.Fatal("OpenRegularBeneath traversed parent directory symlink")
	}
	if err := RemoveBeneath(root, filepath.Join(linkDir, "privkey.pem")); err == nil {
		t.Fatal("RemoveBeneath traversed parent directory symlink")
	}
	if _, err := os.Stat(secret); err != nil {
		t.Fatalf("outside secret was touched: %v", err)
	}

	// Leaf symlink MUST be rejected.
	leafLink := filepath.Join(root, "leaf.pem")
	if err := os.Symlink(secret, leafLink); err != nil {
		t.Fatal(err)
	}
	if _, err := OpenRegularBeneath(root, leafLink); err == nil {
		t.Fatal("OpenRegularBeneath followed leaf symlink")
	}

	// RemoveBeneath removes clean file safely.
	if err := RemoveBeneath(root, good); err != nil {
		t.Fatalf("RemoveBeneath failed on clean file: %v", err)
	}
	if _, err := os.Stat(good); !os.IsNotExist(err) {
		t.Fatal("clean file was not removed")
	}
}

func TestAtomicWriteFileBeneathStaysInRoot(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	target := filepath.Join(root, "outpost-backup.age")
	if err := AtomicWriteFileBeneath(root, target, 0600, "", "", func(f *os.File) error {
		_, err := f.WriteString("payload")
		return err
	}); err != nil {
		t.Fatalf("AtomicWriteFileBeneath failed: %v", err)
	}
	got, err := os.ReadFile(target)
	if err != nil || string(got) != "payload" {
		t.Fatalf("unexpected written content: %q, err=%v", string(got), err)
	}

	// Nested subdirectories are strictly rejected.
	nested := filepath.Join(root, "sub", "outpost-backup.age")
	if err := AtomicWriteFileBeneath(root, nested, 0600, "", "", func(f *os.File) error {
		return nil
	}); err == nil {
		t.Fatal("AtomicWriteFileBeneath accepted nested path")
	}

	// Root symlink is rejected.
	symlinkRoot := filepath.Join(t.TempDir(), "backups")
	if err := os.Symlink(outside, symlinkRoot); err != nil {
		t.Fatal(err)
	}
	if err := AtomicWriteFileBeneath(symlinkRoot, filepath.Join(symlinkRoot, "a.age"), 0600, "", "", func(f *os.File) error {
		return nil
	}); err == nil {
		t.Fatal("AtomicWriteFileBeneath accepted symlinked root")
	}
}

func TestWriteEphemeralValidationTLS(t *testing.T) {
	dir := t.TempDir()
	if err := writeEphemeralValidationTLS(dir, -1, -1); err != nil {
		t.Fatalf("writeEphemeralValidationTLS failed: %v", err)
	}
	for _, name := range []string{"fullchain.pem", "privkey.pem"} {
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil || len(data) == 0 {
			t.Fatalf("missing generated %s: %v", name, err)
		}
	}
}

func TestPruneFilesBeneathRejectsSymlinksAndKeepsNewest(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	outsideSecret := filepath.Join(outside, "keep.sqlite")
	if err := os.WriteFile(outsideSecret, []byte("outside"), 0600); err != nil {
		t.Fatal(err)
	}

	// Create 4 regular .sqlite files with staggered mtimes plus a symlink and non-matching file.
	base := time.Now().Add(-10 * time.Minute)
	names := []string{"old1.sqlite", "old2.sqlite", "new1.sqlite", "new2.sqlite"}
	for i, name := range names {
		p := filepath.Join(root, name)
		if err := os.WriteFile(p, []byte(name), 0600); err != nil {
			t.Fatal(err)
		}
		mt := base.Add(time.Duration(i) * time.Minute)
		if err := os.Chtimes(p, mt, mt); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(root, "notes.txt"), []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outsideSecret, filepath.Join(root, "link.sqlite")); err != nil {
		t.Fatal(err)
	}

	if err := PruneFilesBeneath(root, ".sqlite", 2); err != nil {
		t.Fatalf("PruneFilesBeneath failed: %v", err)
	}
	for _, removed := range []string{"old1.sqlite", "old2.sqlite"} {
		if _, err := os.Stat(filepath.Join(root, removed)); !os.IsNotExist(err) {
			t.Fatalf("expected %s to be pruned", removed)
		}
	}
	for _, kept := range []string{"new1.sqlite", "new2.sqlite", "notes.txt"} {
		if _, err := os.Stat(filepath.Join(root, kept)); err != nil {
			t.Fatalf("expected %s to remain: %v", kept, err)
		}
	}
	if _, err := os.Stat(outsideSecret); err != nil {
		t.Fatalf("outside secret was touched: %v", err)
	}

	// Symlinked root directory MUST be rejected without touching target files.
	symRoot := filepath.Join(t.TempDir(), "snapshots")
	if err := os.Symlink(outside, symRoot); err != nil {
		t.Fatal(err)
	}
	if err := PruneFilesBeneath(symRoot, ".sqlite", 0); err == nil {
		t.Fatal("PruneFilesBeneath accepted symlinked root")
	}
	if _, err := os.Stat(outsideSecret); err != nil {
		t.Fatalf("outside secret was deleted via symlinked root: %v", err)
	}
}
