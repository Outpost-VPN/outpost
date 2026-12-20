package hostops

import (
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
