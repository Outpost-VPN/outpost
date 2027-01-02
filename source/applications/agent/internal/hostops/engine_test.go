package hostops

import (
	"context"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestParseNatRedirect(t *testing.T) {
	start, end, target, err := parseNatRedirect("20000-29999/udp->443")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if start != 20000 || end != 29999 || target != 443 {
		t.Fatalf("unexpected values: %d-%d -> %d", start, end, target)
	}

	invalid := []string{
		"80-443/udp->443",
		"29999-20000/udp->443",
		"20000-40000/udp->443",
		"20000-20010/tcp->443",
		"20000-20010/udp->22",
		"20000-20010/udp->70000",
	}
	for _, value := range invalid {
		if _, _, _, err := parseNatRedirect(value); err == nil {
			t.Fatalf("expected error for %q", value)
		}
	}
}

func TestBuildFirewallAndNatRules(t *testing.T) {
	filter, err := buildFirewallRules("OUTPOST_IN_HYSTERIA", []string{"443/udp", "20000:29999/udp", "1443/tcp"})
	if err != nil {
		t.Fatalf("unexpected filter error: %v", err)
	}
	if !strings.Contains(filter, "-A OUTPOST_IN_HYSTERIA -p udp --dport 20000:29999 -j ACCEPT") {
		t.Fatalf("missing udp range rule in:\n%s", filter)
	}
	if _, err := buildFirewallRules("OUTPOST_IN_HYSTERIA", []string{"20000:29999/tcp"}); err == nil {
		t.Fatal("expected tcp port range to be rejected")
	}

	nat, err := buildNatRules("OUTPOST_NAT_HYSTERIA", []string{"20000-29999/udp->443"})
	if err != nil {
		t.Fatalf("unexpected nat error: %v", err)
	}
	if !strings.Contains(nat, "-A OUTPOST_NAT_HYSTERIA -p udp --dport 20000:29999 -j REDIRECT --to-ports 443") {
		t.Fatalf("missing redirect rule in:\n%s", nat)
	}
}

func TestIsInsideDirRejectsParentSymlinkAndNonExistentNested(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	escape := filepath.Join(root, "escape")
	if err := os.Symlink(outside, escape); err != nil {
		t.Fatal(err)
	}
	if IsInsideDir(root, filepath.Join(escape, "newsub", "out.age")) {
		t.Fatal("IsInsideDir accepted non-existent nested path through parent symlink")
	}
	symlinkRoot := filepath.Join(t.TempDir(), "runtime")
	if err := os.Symlink(outside, symlinkRoot); err != nil {
		t.Fatal(err)
	}
	if IsInsideDir(symlinkRoot, filepath.Join(symlinkRoot, "secret.txt")) {
		t.Fatal("IsInsideDir accepted path when root itself is a symlink")
	}
	if !IsInsideDir(root, filepath.Join(root, "normal", "out.age")) {
		t.Fatal("IsInsideDir rejected clean nested path")
	}
	if ValidIPv4("010.0.0.1") {
		t.Fatal("ValidIPv4 accepted leading zero octet")
	}
	if ValidDomain("203.0.113.42") {
		t.Fatal("ValidDomain accepted IPv4")
	}
}

func TestRenderNginxConfigSubstitutesAdminPath(t *testing.T) {
	tmpl := "host=__DOMAIN__ ip=__PUBLIC_IP__ loc=^/(__ADMIN_PATH_SEGMENT__|app\\.js) x=__XHTTP_PATH__ g=__GRPC_SERVICE__"
	got := RenderNginxConfig(tmpl, "vpn.example.com", "203.0.113.10", "/panel.v2", "/xhttp-secret", "grpc-secret")
	want := "host=vpn.example.com ip=203.0.113.10 loc=^/(panel\\.v2|app\\.js) x=/xhttp-secret g=grpc-secret"
	if got != want {
		t.Fatalf("RenderNginxConfig() = %q, want %q", got, want)
	}
	def := RenderNginxConfig(tmpl, "vpn.example.com", "203.0.113.10", "", "/xhttp-secret", "grpc-secret")
	if !strings.Contains(def, "loc=^/(admin|app\\.js)") {
		t.Fatalf("default admin segment missing: %q", def)
	}
}

func TestMergeOutpostEnv(t *testing.T) {
	rendered := strings.Join([]string{
		"NODE_ENV=production",
		"OUTPOST_DOMAIN=vpn.example.com",
		"OUTPOST_VERSION=2.2.0",
		"",
	}, "\n")
	existing := strings.Join([]string{
		"# custom comment",
		"OUTPOST_DOMAIN=old.example.com",
		"",
		"LD_PRELOAD=/evil.so",
		"NODE_OPTIONS=--require=/evil.js",
		"OUTPOST_DEMO=1",
		"OUTPOST_RULESET_INDEX=https://rulesets.example.com/rulesets.json",
		"OUTPOST_RULESET_PUBLIC_KEY=RWTestKey",
		"OUTPOST_RULESET_INDEX=https://duplicate.example.com/rulesets.json",
		"OUTPOST_VERSION=2.1.0",
		"   ",
		"BAD KEY=ignored",
		"TRAILING_ONLY",
		"",
	}, "\r\n")

	got := MergeOutpostEnv([]byte(existing), rendered)
	want := strings.Join([]string{
		"NODE_ENV=production",
		"OUTPOST_DOMAIN=vpn.example.com",
		"OUTPOST_VERSION=2.2.0",
		"OUTPOST_RULESET_INDEX=https://rulesets.example.com/rulesets.json",
		"OUTPOST_RULESET_PUBLIC_KEY=RWTestKey",
		"",
	}, "\n")
	if got != want {
		t.Fatalf("MergeOutpostEnv() =\n%q\nwant:\n%q", got, want)
	}
}

func TestWaitAgentSocket(t *testing.T) {
	dir, err := os.MkdirTemp("/tmp", "outpost-sock-*")
	if err != nil {
		t.Fatal(err)
	}
	defer os.RemoveAll(dir)

	t.Run("delayed listener", func(t *testing.T) {
		sock := filepath.Join(dir, "delayed.sock")
		errCh := make(chan error, 1)
		go func() {
			time.Sleep(150 * time.Millisecond)
			ln, err := net.Listen("unix", sock)
			if err != nil {
				errCh <- err
				return
			}
			defer ln.Close()
			conn, _ := ln.Accept()
			if conn != nil {
				_ = conn.Close()
			}
			errCh <- nil
		}()

		if err := WaitAgentSocket(context.Background(), sock, 2*time.Second); err != nil {
			t.Fatalf("WaitAgentSocket delayed listener failed: %v", err)
		}
		if err := <-errCh; err != nil {
			t.Fatalf("listener failed: %v", err)
		}
	})

	t.Run("timeout", func(t *testing.T) {
		sock := filepath.Join(dir, "missing.sock")
		start := time.Now()
		err := WaitAgentSocket(context.Background(), sock, 250*time.Millisecond)
		if err == nil {
			t.Fatal("expected timeout error for missing socket")
		}
		if time.Since(start) < 200*time.Millisecond {
			t.Fatalf("returned too early: %v", time.Since(start))
		}
	})

	t.Run("cancelled context", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		if err := WaitAgentSocket(ctx, filepath.Join(dir, "cancel.sock"), 2*time.Second); err != context.Canceled {
			t.Fatalf("got %v, want context.Canceled", err)
		}
	})
}

func TestAcquireFlock(t *testing.T) {
	lockPath := filepath.Join(t.TempDir(), "test.lock")
	unlock, err := AcquireFlock(lockPath)
	if err != nil {
		t.Fatalf("first AcquireFlock failed: %v", err)
	}
	if _, err := AcquireFlock(lockPath); err == nil || err.Error() != "lock is already held" {
		t.Fatalf("second AcquireFlock error = %v, want 'lock is already held'", err)
	}
	unlock()

	unlock2, err := AcquireFlock(lockPath)
	if err != nil {
		t.Fatalf("AcquireFlock after unlock failed: %v", err)
	}
	unlock2()
}

func TestRewriteValidationTLSPathsLegacy(t *testing.T) {
	dir := t.TempDir()

	mihomoSrc := filepath.Join(dir, "mihomo.yaml")
	mihomoOrig := "certificate: /etc/letsencrypt/live/example.com/fullchain.pem\nprivate-key: /etc/outpost-tls/privkey.pem\n"
	if err := os.WriteFile(mihomoSrc, []byte(mihomoOrig), 0600); err != nil {
		t.Fatal(err)
	}
	mihomoValDir, mihomoPath, _, _, err := prepareValidationDir("mihomo", mihomoSrc)
	if err != nil {
		t.Fatalf("prepareValidationDir mihomo failed: %v", err)
	}
	defer os.RemoveAll(mihomoValDir)
	mihomoGot, err := os.ReadFile(mihomoPath)
	if err != nil {
		t.Fatal(err)
	}
	wantMihomo := "certificate: " + mihomoValDir + "/fullchain.pem\nprivate-key: " + mihomoValDir + "/privkey.pem\n"
	if string(mihomoGot) != wantMihomo {
		t.Fatalf("mihomo rewrite mismatch:\ngot:  %q\nwant: %q", string(mihomoGot), wantMihomo)
	}

	singboxSrc := filepath.Join(dir, "sing-box.json")
	singboxOrig := `{"tls":{"certificate_path":"/etc/letsencrypt/live/example.com/fullchain.pem","key_path":"/etc/outpost-tls/privkey.pem"}}`
	if err := os.WriteFile(singboxSrc, []byte(singboxOrig), 0600); err != nil {
		t.Fatal(err)
	}
	sbValDir, sbPath, _, _, err := prepareValidationDir("sing-box", singboxSrc)
	if err != nil {
		t.Fatalf("prepareValidationDir sing-box failed: %v", err)
	}
	defer os.RemoveAll(sbValDir)
	sbGot, err := os.ReadFile(sbPath)
	if err != nil {
		t.Fatal(err)
	}
	wantSB := `{"tls":{"certificate_path":"` + sbValDir + `/fullchain.pem","key_path":"` + sbValDir + `/privkey.pem"}}`
	if string(sbGot) != wantSB {
		t.Fatalf("sing-box rewrite mismatch:\ngot:  %q\nwant: %q", string(sbGot), wantSB)
	}

	// rewriteTLSCredentialPaths maps legacy paths into TLSMirrorDir.
	gotMirror := string(rewriteTLSCredentialPaths([]byte(singboxOrig), "outpost-sing-box.service"))
	wantMirror := `{"tls":{"certificate_path":"` + TLSMirrorDir + `/fullchain.pem","key_path":"` + TLSMirrorDir + `/privkey.pem"}}`
	if gotMirror != wantMirror {
		t.Fatalf("rewriteTLSCredentialPaths legacy mismatch:\ngot:  %q\nwant: %q", gotMirror, wantMirror)
	}

	// Traversal or malformed domain segments must not be rewritten.
	for _, untouched := range []string{
		"/etc/letsencrypt/live/../secret/privkey.pem",
		"/etc/letsencrypt/live/bad..example/fullchain.pem",
		"/etc/letsencrypt/live/./fullchain.pem",
	} {
		got := string(rewriteValidationTLSPaths([]byte(untouched), "outpost-mihomo.service", "/tmp/val"))
		if got != untouched {
			t.Fatalf("expected %q to stay untouched, got %q", untouched, got)
		}
	}
}
