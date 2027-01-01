package hostops

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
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
