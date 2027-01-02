package hostops

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var (
	ssPIDRegex          = regexp.MustCompile(`pid=([0-9]+)`)
	portNumberRe        = regexp.MustCompile(`^[0-9]+$`)
	natRedirectRe       = regexp.MustCompile(`^([0-9]{1,5})-([0-9]{1,5})/udp->([0-9]{1,5})$`)
	legacyLetsEncryptRe = regexp.MustCompile(`/etc/letsencrypt/live/([A-Za-z0-9._-]+)/`)
)

func CheckEngineHealth(ctx context.Context, engine string) error {
	info, err := GetEngineInfo(ctx, OutpostctlBin, engine)
	if err != nil {
		return err
	}
	portsOut, err := Outpostctl(ctx, OutpostctlBin, nil, "engine-health-ports", engine)
	if err != nil {
		return err
	}
	ports := splitNonEmptyLines(portsOut)
	for attempt := 0; attempt < 50; attempt++ {
		ready := IsServiceActive(ctx, info.Service)
		if ready {
			for _, endpoint := range ports {
				port, protocol, ok := strings.Cut(endpoint, "/")
				if !ok {
					ready = false
					break
				}
				flags := "-Hlnpu"
				if protocol == "tcp" {
					flags = "-Hlnpt"
				}
				sockets, err := RunCmdStdout(ctx, "ss", flags, "sport = :"+port)
				if err != nil || !socketOwnedByService(sockets, info.Service) {
					ready = false
					break
				}
			}
		}
		if ready {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
	return errors.New("Engine listener health check failed")
}

func socketOwnedByService(sockets, service string) bool {
	needle := "/" + service + ".service"
	for _, match := range ssPIDRegex.FindAllStringSubmatch(sockets, -1) {
		cgroup, err := os.ReadFile("/proc/" + match[1] + "/cgroup")
		if err == nil && strings.Contains(string(cgroup), needle) {
			return true
		}
	}
	return false
}

func ApplyEngineFirewall(ctx context.Context, args ...string) error {
	if len(args) == 0 || args[0] == "" {
		return errors.New("engine is required")
	}
	engine := args[0]
	if engine == "--all" || engine == "--clear" {
		ids, err := ListEngines(ctx, OutpostctlBin, "--all")
		if err != nil {
			return err
		}
		for _, id := range ids {
			if engine == "--clear" {
				if err := clearEngineFirewall(ctx, id); err != nil {
					return err
				}
				continue
			}
			info, err := GetEngineInfo(ctx, OutpostctlBin, id)
			if err != nil {
				return err
			}
			if FileExists(filepath.Join(EnginesEtcDir, info.ConfigFile)) {
				if err := setEngineFirewall(ctx, id); err != nil {
					return err
				}
			} else {
				if err := clearEngineFirewall(ctx, id); err != nil {
					return err
				}
			}
		}
		return nil
	}
	if len(args) >= 2 && args[1] == "--clear" {
		return clearEngineFirewall(ctx, engine)
	}
	return setEngineFirewall(ctx, engine)
}

func firewallChain(engine string) string {
	return "OUTPOST_IN_" + strings.ReplaceAll(strings.ToUpper(engine), "-", "_")
}

func natChain(engine string) string {
	return "OUTPOST_NAT_" + strings.ReplaceAll(strings.ToUpper(engine), "-", "_")
}

func clearEngineFirewall(ctx context.Context, engine string) error {
	if _, err := GetEngineInfo(ctx, OutpostctlBin, engine); err != nil {
		return err
	}
	chain := firewallChain(engine)
	nat := natChain(engine)
	clearFirewallFamily(ctx, "iptables", "ufw-user-input", chain, nat)
	clearFirewallFamily(ctx, "ip6tables", "ufw6-user-input", chain, nat)
	return nil
}

func clearFirewallFamily(ctx context.Context, bin, ufwChain, chain, nat string) {
	_, _ = RunCmd(ctx, bin, "-D", ufwChain, "-j", chain)
	_, _ = RunCmd(ctx, bin, "-F", chain)
	_, _ = RunCmd(ctx, bin, "-X", chain)
	_, _ = RunCmd(ctx, bin, "-t", "nat", "-D", "PREROUTING", "-j", nat)
	_, _ = RunCmd(ctx, bin, "-t", "nat", "-F", nat)
	_, _ = RunCmd(ctx, bin, "-t", "nat", "-X", nat)
}

func setEngineFirewall(ctx context.Context, engine string) error {
	if _, err := GetEngineInfo(ctx, OutpostctlBin, engine); err != nil {
		return err
	}
	chain := firewallChain(engine)
	portsOut, err := Outpostctl(ctx, OutpostctlBin, nil, "engine-public-ports", engine)
	if err != nil {
		return err
	}
	var redirects []string
	if FileExists(DatabasePath) {
		redirectsOut, err := OutpostctlAsOutpost(ctx, OutpostctlBin, ProdOutpostEnv(), "engine-nat-redirects", engine)
		if err != nil {
			return err
		}
		redirects = splitNonEmptyLines(redirectsOut)
	}
	filterEndpoints := append([]string{}, splitNonEmptyLines(portsOut)...)
	for _, redirect := range redirects {
		start, end, _, err := parseNatRedirect(redirect)
		if err != nil {
			return err
		}
		filterEndpoints = append(filterEndpoints, fmt.Sprintf("%d:%d/udp", start, end))
	}
	if err := applyFirewallFamily(ctx, "iptables", "iptables-restore", "ufw-user-input", chain, filterEndpoints); err != nil {
		return err
	}
	if err := setEngineNatRulesFamily(ctx, "iptables", "iptables-restore", engine, redirects); err != nil {
		return err
	}
	// Mirror rules for IPv6 whenever UFW's IPv6 chain is active on the host.
	if _, err := RunCmd(ctx, "ip6tables", "-S", "ufw6-user-input"); err == nil {
		if err := applyFirewallFamily(ctx, "ip6tables", "ip6tables-restore", "ufw6-user-input", chain, filterEndpoints); err != nil {
			return err
		}
		if err := setEngineNatRulesFamily(ctx, "ip6tables", "ip6tables-restore", engine, redirects); err != nil {
			return err
		}
	}
	return nil
}

func applyFirewallFamily(ctx context.Context, bin, restoreBin, ufwChain, chain string, filterEndpoints []string) error {
	if _, err := RunCmd(ctx, bin, "-S", ufwChain); err != nil {
		return err
	}
	if _, err := RunCmd(ctx, bin, "-N", chain); err != nil {
		if _, checkErr := RunCmd(ctx, bin, "-S", chain); checkErr != nil {
			return checkErr
		}
	}
	if _, err := RunCmd(ctx, bin, "-C", ufwChain, "-j", chain); err != nil {
		if _, insertErr := RunCmd(ctx, bin, "-I", ufwChain, "1", "-j", chain); insertErr != nil {
			return insertErr
		}
	}
	rules, err := buildFirewallRules(chain, filterEndpoints)
	if err != nil {
		return err
	}
	// Replace only our chain atomically; preserve all UFW and other service rules.
	_, err = RunCmdEnv(ctx, nil, rules, restoreBin, "--noflush")
	return err
}

func setEngineNatRulesFamily(ctx context.Context, bin, restoreBin, engine string, redirects []string) error {
	nat := natChain(engine)
	if len(redirects) == 0 {
		_, _ = RunCmd(ctx, bin, "-t", "nat", "-D", "PREROUTING", "-j", nat)
		_, _ = RunCmd(ctx, bin, "-t", "nat", "-F", nat)
		_, _ = RunCmd(ctx, bin, "-t", "nat", "-X", nat)
		return nil
	}
	if _, err := RunCmd(ctx, bin, "-t", "nat", "-N", nat); err != nil {
		if _, checkErr := RunCmd(ctx, bin, "-t", "nat", "-S", nat); checkErr != nil {
			return checkErr
		}
	}
	if _, err := RunCmd(ctx, bin, "-t", "nat", "-C", "PREROUTING", "-j", nat); err != nil {
		if _, insertErr := RunCmd(ctx, bin, "-t", "nat", "-I", "PREROUTING", "1", "-j", nat); insertErr != nil {
			return insertErr
		}
	}
	rules, err := buildNatRules(nat, redirects)
	if err != nil {
		return err
	}
	_, err = RunCmdEnv(ctx, nil, rules, restoreBin, "--noflush")
	return err
}

func parseNatRedirect(value string) (int, int, int, error) {
	match := natRedirectRe.FindStringSubmatch(strings.TrimSpace(value))
	if match == nil {
		return 0, 0, 0, fmt.Errorf("invalid nat redirect: %s", value)
	}
	var start, end, target int
	if _, err := fmt.Sscanf(match[1], "%d", &start); err != nil {
		return 0, 0, 0, fmt.Errorf("invalid nat redirect start: %s", value)
	}
	if _, err := fmt.Sscanf(match[2], "%d", &end); err != nil {
		return 0, 0, 0, fmt.Errorf("invalid nat redirect end: %s", value)
	}
	if _, err := fmt.Sscanf(match[3], "%d", &target); err != nil {
		return 0, 0, 0, fmt.Errorf("invalid nat redirect target: %s", value)
	}
	if start < 1024 || end > 65535 || start >= end || end-start > 10000 || (target != 443 && (target < 1024 || target > 65535)) {
		return 0, 0, 0, fmt.Errorf("nat redirect out of bounds: %s", value)
	}
	return start, end, target, nil
}

func buildFirewallRules(chain string, endpoints []string) (string, error) {
	var b strings.Builder
	fmt.Fprintf(&b, "*filter\n-F %s\n", chain)
	for _, endpoint := range endpoints {
		port, protocol, ok := strings.Cut(endpoint, "/")
		if !ok || (protocol != "tcp" && protocol != "udp") {
			return "", fmt.Errorf("invalid firewall endpoint: %s", endpoint)
		}
		if strings.Contains(port, ":") {
			start, end, ok := strings.Cut(port, ":")
			if !ok || !portNumberRe.MatchString(start) || !portNumberRe.MatchString(end) || protocol != "udp" {
				return "", fmt.Errorf("invalid firewall port range: %s", endpoint)
			}
			fmt.Fprintf(&b, "-A %s -p udp --dport %s:%s -j ACCEPT\n", chain, start, end)
			continue
		}
		if !portNumberRe.MatchString(port) {
			return "", fmt.Errorf("invalid firewall endpoint: %s", endpoint)
		}
		fmt.Fprintf(&b, "-A %s -p %s --dport %s -j ACCEPT\n", chain, protocol, port)
	}
	b.WriteString("COMMIT\n")
	return b.String(), nil
}

func buildNatRules(chain string, redirects []string) (string, error) {
	var b strings.Builder
	fmt.Fprintf(&b, "*nat\n-F %s\n", chain)
	for _, redirect := range redirects {
		start, end, target, err := parseNatRedirect(redirect)
		if err != nil {
			return "", err
		}
		fmt.Fprintf(&b, "-A %s -p udp --dport %d:%d -j REDIRECT --to-ports %d\n", chain, start, end, target)
	}
	b.WriteString("COMMIT\n")
	return b.String(), nil
}

func ApplyConfig(ctx context.Context, sourcePath, targetPath, engine, restart string) (string, error) {
	switch restart {
	case "0", "1", "validate-only", "sync":
	default:
		return "", errors.New("Restart flag is not allowed")
	}
	effectiveSource := sourcePath
	var stageDir string
	defer func() {
		if stageDir != "" {
			_ = os.RemoveAll(stageDir)
		}
	}()
	if restart == "validate-only" {
		if sourcePath != targetPath {
			return "", errors.New("Config path is not allowed")
		}
	} else {
		if !IsInsideDir(RuntimeDir, sourcePath) || !IsInsideDir(EnginesEtcDir, targetPath) {
			return "", errors.New("Config path is not allowed")
		}
		if err := RequireRegularFile(sourcePath); err != nil {
			return "", err
		}
		var err error
		stageDir, err = CreateRootTempDir("config.")
		if err != nil {
			return "", err
		}
		effectiveSource = filepath.Join(stageDir, filepath.Base(targetPath))
		if err := CopyRegularBeneath(RuntimeDir, sourcePath, effectiveSource, 0600); err != nil {
			return "", err
		}
	}

	var service string
	var awgNativePath string
	defer func() {
		if awgNativePath != "" {
			_ = os.Remove(awgNativePath)
		}
	}()

	if restart != "validate-only" && (engine == "hysteria" || engine == "mihomo" || engine == "sing-box") {
		_ = EnsureTLSMirrorFromEnv(ctx)
	}

	switch engine + ":" + targetPath {
	case "xray:/etc/outpost/engines/xray.json":
		service = "xray"
		if out, err := ValidateEngineConfig(ctx, "xray", effectiveSource); err != nil {
			return out, err
		}
	case "hysteria:/etc/outpost/engines/hysteria.yaml":
		service = "hysteria-server"
		// Hysteria has no validate-only command. The application performs a strict
		// YAML/protected-block check; systemd health decides whether to rollback.
	case "amneziawg:/etc/outpost/engines/amneziawg.json":
		service = "outpost-amneziawg"
		native, err := Outpostctl(ctx, OutpostctlBin, nil, "awg-native", effectiveSource)
		if err != nil {
			return native, err
		}
		if stageDir != "" {
			awgNativePath = filepath.Join(stageDir, "amneziawg.conf")
			if err := os.WriteFile(awgNativePath, []byte(native), 0600); err != nil {
				return "", err
			}
		} else {
			tmp, err := os.CreateTemp("", "outpost-awg-*")
			if err != nil {
				return "", err
			}
			awgNativePath = tmp.Name()
			if _, err := tmp.WriteString(native); err != nil {
				_ = tmp.Close()
				return "", err
			}
			if err := tmp.Close(); err != nil {
				return "", err
			}
		}
	case "mihomo:/etc/outpost/engines/mihomo.yaml":
		service = "outpost-mihomo"
		if IsExecutable("/opt/outpost/engines/mihomo/current/mihomo") {
			if out, err := ValidateEngineConfig(ctx, "mihomo", effectiveSource); err != nil {
				return out, err
			}
		} else if restart != "0" {
			return "", errors.New("mihomo binary is not installed")
		}
	case "sing-box:/etc/outpost/engines/sing-box.json":
		service = "outpost-sing-box"
		if IsExecutable("/opt/outpost/engines/sing-box/current/sing-box") {
			if out, err := ValidateEngineConfig(ctx, "sing-box", effectiveSource); err != nil {
				return out, err
			}
		} else if restart != "0" {
			return "", errors.New("sing-box binary is not installed")
		}
	default:
		return "", errors.New("Engine target is not allowed")
	}

	if restart == "validate-only" {
		return "", nil
	}
	if FilesEqual(effectiveSource, targetPath) {
		if DirExists(filepath.Join(EnginesRoot, engine, "current")) {
			if err := ApplyEngineFirewall(ctx, engine); err != nil {
				return "", err
			}
		}
		return "", nil
	}

	backupPath := filepath.Join(stageDir, "previous")
	hadTarget := false
	if FileExists(targetPath) {
		hadTarget = true
		if err := copyFileRaw(targetPath, backupPath, 0600); err != nil {
			return "", err
		}
	}
	wasActive := IsServiceActive(ctx, service)

	restore := func() {
		if hadTarget {
			_ = AtomicCopyFile(backupPath, targetPath, 0640, "root", "outpost")
			if wasActive {
				_, _ = Systemctl(ctx, "restart", service)
			} else if restart != "0" {
				_, _ = Systemctl(ctx, "stop", service)
			}
			_ = ApplyEngineFirewall(ctx, engine)
		} else {
			if restart != "0" {
				_, _ = Systemctl(ctx, "stop", service)
			}
			_ = os.Remove(targetPath)
			_ = ApplyEngineFirewall(ctx, engine, "--clear")
		}
	}

	if err := AtomicCopyFile(effectiveSource, targetPath, 0640, "root", "outpost"); err != nil {
		return "", err
	}
	if DirExists(filepath.Join(EnginesRoot, engine, "current")) {
		if err := ApplyEngineFirewall(ctx, engine); err != nil {
			restore()
			return "", err
		}
	}
	if restart == "0" {
		return "Configuration validated and installed; inactive engine was not started", nil
	}
	if engine == "amneziawg" && restart == "sync" {
		if out, err := RunCmd(ctx, "/opt/outpost/engines/amneziawg/current/awg", "syncconf", "outpost-awg", awgNativePath); err != nil {
			restore()
			return out, errors.New("AmneziaWG peer synchronization failed")
		}
		return "", nil
	}
	if out, err := Systemctl(ctx, "restart", service); err != nil {
		restore()
		return out, errors.New("Engine rejected the configuration; previous revision restored")
	}
	if err := CheckEngineHealth(ctx, engine); err != nil {
		restore()
		return "", errors.New("Engine did not become active; previous revision restored")
	}
	return "", nil
}

func credentialPrefixForService(serviceUnit string) string {
	return "/run/credentials/" + serviceUnit + "/tls-"
}

func rewriteTLSCredentialPaths(config []byte, serviceUnit string) []byte {
	return rewriteValidationTLSPaths(config, serviceUnit, TLSMirrorDir)
}

func rewriteValidationTLSPaths(config []byte, serviceUnit, tlsDir string) []byte {
	replacement := []byte(tlsDir + "/")
	out := bytes.ReplaceAll(config, []byte(credentialPrefixForService(serviceUnit)), replacement)
	out = bytes.ReplaceAll(out, []byte(TLSMirrorDir+"/"), replacement)
	out = bytes.ReplaceAll(out, []byte("/etc/outpost-tls/"), replacement)
	return legacyLetsEncryptRe.ReplaceAllFunc(out, func(match []byte) []byte {
		sub := legacyLetsEncryptRe.FindSubmatch(match)
		if len(sub) != 2 {
			return match
		}
		domain := string(sub[1])
		if domain == "." || strings.Contains(domain, "..") {
			return match
		}
		return replacement
	})
}

func prepareValidationDir(engine, sourcePath string) (string, string, int, int, error) {
	data, err := os.ReadFile(sourcePath)
	if err != nil {
		return "", "", -1, -1, err
	}
	dir, err := os.MkdirTemp("", "outpost-validate-*")
	if err != nil {
		return "", "", -1, -1, err
	}
	cleanup := func() { _ = os.RemoveAll(dir) }

	uid, gid, err := unprivilegedValidationIdentity()
	if err != nil {
		cleanup()
		return "", "", -1, -1, err
	}
	if err := os.Chmod(dir, 0700); err != nil {
		cleanup()
		return "", "", -1, -1, err
	}
	if uid >= 0 && gid >= 0 && os.Geteuid() == 0 {
		if err := os.Chown(dir, uid, gid); err != nil {
			cleanup()
			return "", "", -1, -1, err
		}
	}

	var serviceUnit string
	switch engine {
	case "xray":
		serviceUnit = "xray.service"
	case "mihomo":
		serviceUnit = "outpost-mihomo.service"
	case "sing-box":
		serviceUnit = "outpost-sing-box.service"
	default:
		cleanup()
		return "", "", -1, -1, fmt.Errorf("unsupported validation engine: %s", engine)
	}

	if engine == "mihomo" || engine == "sing-box" {
		if err := writeEphemeralValidationTLS(dir, uid, gid); err != nil {
			cleanup()
			return "", "", -1, -1, err
		}
		data = rewriteValidationTLSPaths(data, serviceUnit, dir)
	}

	cfgPath := filepath.Join(dir, filepath.Base(sourcePath))
	if err := os.WriteFile(cfgPath, data, 0400); err != nil {
		cleanup()
		return "", "", -1, -1, err
	}
	if uid >= 0 && gid >= 0 && os.Geteuid() == 0 {
		if err := os.Chown(cfgPath, uid, gid); err != nil {
			cleanup()
			return "", "", -1, -1, err
		}
	}
	return dir, cfgPath, uid, gid, nil
}

// ValidateEngineConfig runs engine config validation as an unprivileged user
// inside an isolated temporary directory with ephemeral self-signed TLS files
// so untrusted configs never run as root or touch real private keys.
func ValidateEngineConfig(ctx context.Context, engine, sourcePath string) (string, error) {
	dir, cfgPath, uid, gid, err := prepareValidationDir(engine, sourcePath)
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(dir)

	env := []string{"HOME=" + dir, "TMPDIR=" + dir}
	switch engine {
	case "xray":
		return runCmdConfigured(ctx, uid, gid, env, "", dir, "/opt/outpost/engines/xray/current/xray", "run", "-test", "-config", cfgPath)
	case "mihomo":
		homeDir := filepath.Join(dir, "home")
		if err := os.Mkdir(homeDir, 0700); err != nil {
			return "", err
		}
		if uid >= 0 && gid >= 0 && os.Geteuid() == 0 {
			if err := os.Chown(homeDir, uid, gid); err != nil {
				return "", err
			}
		}
		env = append(env, "SAFE_PATHS="+dir)
		return runCmdConfigured(ctx, uid, gid, env, "", dir, "/opt/outpost/engines/mihomo/current/mihomo", "-t", "-f", cfgPath, "-d", homeDir)
	case "sing-box":
		return runCmdConfigured(ctx, uid, gid, env, "", dir, "/opt/outpost/engines/sing-box/current/sing-box", "check", "-c", cfgPath)
	default:
		return "", fmt.Errorf("unsupported validation engine: %s", engine)
	}
}
