package hostops

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const (
	nginxTemplatePath    = "/opt/outpost/current/infra/nginx/outpost.conf.template"
	hysteriaTemplatePath = "/opt/outpost/current/infra/config/hysteria.yaml.template"
	xrayTemplatePath     = "/opt/outpost/current/infra/config/xray.json.template"
	hysteriaConfigPath   = "/etc/outpost/engines/hysteria.yaml"
	xrayConfigPath       = "/etc/outpost/engines/xray.json"
)

func FinalizeDomain(ctx context.Context, domain, publicIP string) (string, error) {
	if err := RequireRoot(); err != nil {
		return "", err
	}
	if !ValidDomain(domain) {
		return "", errors.New("Invalid domain")
	}
	if !ValidIPv4(publicIP) {
		return "", errors.New("Invalid public IPv4")
	}
	if domain == publicIP {
		return "", errors.New("A permanent domain is required")
	}
	if !IsExecutable("/snap/bin/certbot") {
		return "", errors.New("Modern Certbot is not installed")
	}
	if !FileExists(EnvFile) {
		return "", errors.New("Outpost environment is missing")
	}

	installedIP, err := ReadEnvValue(EnvFile, "OUTPOST_PUBLIC_IP")
	if err != nil || installedIP != publicIP {
		return "", errors.New("Public IPv4 does not match the installed server")
	}
	setupMode, err := ReadEnvValue(EnvFile, "OUTPOST_SETUP")
	if err != nil || setupMode != "1" {
		return "", errors.New("Initial setup is already complete")
	}
	if !domainResolvesToIPv4(ctx, domain, publicIP) {
		return "", fmt.Errorf("DNS %s does not point to %s", domain, publicIP)
	}

	if out, err := RunCmd(
		ctx,
		RunCertbotScript,
		"certonly",
		"--non-interactive",
		"--agree-tos",
		"--register-unsafely-without-email",
		"--keep-until-expiring",
		"--webroot",
		"--webroot-path", AcmeWebroot,
		"--cert-name", domain,
		"-d", domain,
	); err != nil {
		if strings.TrimSpace(out) != "" {
			return "", fmt.Errorf("certbot failed: %w: %s", err, strings.TrimSpace(out))
		}
		return "", err
	}

	xhttpPath, err := ReadEnvValue(EnvFile, "OUTPOST_XHTTP_PATH")
	if err != nil || xhttpPath == "" {
		return "", errors.New("missing OUTPOST_XHTTP_PATH")
	}
	grpcService, err := ReadEnvValue(EnvFile, "OUTPOST_GRPC_SERVICE")
	if err != nil || grpcService == "" {
		return "", errors.New("missing OUTPOST_GRPC_SERVICE")
	}
	statsSecret, err := ReadEnvValue(EnvFile, "OUTPOST_HYSTERIA_STATS_SECRET")
	if err != nil || statsSecret == "" {
		return "", errors.New("missing OUTPOST_HYSTERIA_STATS_SECRET")
	}
	version, err := ReadEnvValue(EnvFile, "OUTPOST_VERSION")
	if err != nil || version == "" {
		return "", errors.New("missing OUTPOST_VERSION")
	}
	adminPath, err := ReadEnvValue(EnvFile, "OUTPOST_ADMIN_PATH")
	if err != nil || adminPath == "" {
		return "", errors.New("missing OUTPOST_ADMIN_PATH")
	}

	nginxTemplate, err := os.ReadFile(nginxTemplatePath)
	if err != nil {
		return "", err
	}
	hysteriaTemplate, err := os.ReadFile(hysteriaTemplatePath)
	if err != nil {
		return "", err
	}
	xrayTemplate, err := os.ReadFile(xrayTemplatePath)
	if err != nil {
		return "", err
	}

	stage, err := os.MkdirTemp("", "outpost-finalize-*")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(stage)

	if err := copyFileRaw(NginxSitePath, filepath.Join(stage, "nginx.previous"), 0644); err != nil {
		return "", err
	}
	if err := copyFileRaw(EnvFile, filepath.Join(stage, "env.previous"), 0640); err != nil {
		return "", err
	}
	if err := copyFileRaw(hysteriaConfigPath, filepath.Join(stage, "hysteria.previous"), 0640); err != nil {
		return "", err
	}
	if err := copyFileRaw(xrayConfigPath, filepath.Join(stage, "xray.previous"), 0640); err != nil {
		return "", err
	}
	tlsCertPrev, tlsKeyPrev, hadTLSMirror, err := SnapshotTLSMirror(TLSMirrorDir)
	if err != nil {
		return "", err
	}

	armed := true
	defer func() {
		if !armed {
			return
		}
		_, _ = Systemctl(ctx, "disable", "--now", "xray", "hysteria-server")
		_ = RestoreTLSMirror(ctx, tlsCertPrev, tlsKeyPrev, hadTLSMirror)
		_ = AtomicCopyFile(filepath.Join(stage, "nginx.previous"), NginxSitePath, 0644, "root", "root")
		_ = AtomicCopyFile(filepath.Join(stage, "env.previous"), EnvFile, 0640, "root", "outpost")
		_ = AtomicCopyFile(filepath.Join(stage, "hysteria.previous"), hysteriaConfigPath, 0640, "root", "outpost")
		_ = AtomicCopyFile(filepath.Join(stage, "xray.previous"), xrayConfigPath, 0640, "root", "outpost")
		if _, err := RunCmd(ctx, "nginx", "-t"); err == nil {
			_, _ = Systemctl(ctx, "reload", "nginx")
		}
	}()

	if err := SyncTLSMirror(ctx, domain); err != nil {
		return "", err
	}

	existingEnvBytes, err := os.ReadFile(filepath.Join(stage, "env.previous"))
	if err != nil {
		return "", err
	}
	renderedNginx := RenderNginxConfig(string(nginxTemplate), domain, publicIP, adminPath, xhttpPath, grpcService)
	renderedHysteria := RenderHysteriaConfig(string(hysteriaTemplate), domain, statsSecret)
	renderedXray := RenderXrayConfig(string(xrayTemplate), xhttpPath, grpcService)
	renderedEnv := MergeOutpostEnv(existingEnvBytes, RenderOutpostEnv(version, publicIP, domain, adminPath, xhttpPath, grpcService, statsSecret))

	if err := AtomicWriteBytes(NginxSitePath, []byte(renderedNginx), 0644, "root", "root"); err != nil {
		return "", err
	}
	if err := AtomicWriteBytes(EnvFile, []byte(renderedEnv), 0640, "root", "outpost"); err != nil {
		return "", err
	}
	if err := AtomicWriteBytes(hysteriaConfigPath, []byte(renderedHysteria), 0640, "root", "outpost"); err != nil {
		return "", err
	}
	if err := AtomicWriteBytes(xrayConfigPath, []byte(renderedXray), 0640, "root", "outpost"); err != nil {
		return "", err
	}

	if out, err := RunCmd(ctx, "nginx", "-t"); err != nil {
		return "", fmt.Errorf("nginx -t failed: %w: %s", err, strings.TrimSpace(out))
	}
	if _, err := Systemctl(ctx, "reload", "nginx"); err != nil {
		return "", err
	}
	if _, err := Systemctl(ctx, "enable", "--now", "xray", "hysteria-server"); err != nil {
		return "", err
	}
	if _, err := RunCmd(ctx, "systemd-run", "--on-active=2s", "--collect", "--quiet", "/bin/systemctl", "restart", "outpost"); err != nil {
		return "", err
	}
	armed = false
	return "https://" + domain + adminPath + "/onboarding", nil
}

func RenderNginxConfig(tmpl, domain, publicIP, adminPath, xhttpPath, grpcService string) string {
	segment := strings.TrimPrefix(strings.TrimSpace(adminPath), "/")
	if segment == "" {
		segment = "admin"
	}
	return strings.NewReplacer(
		"__DOMAIN__", domain,
		"__PUBLIC_IP__", publicIP,
		"__ADMIN_PATH_SEGMENT__", regexp.QuoteMeta(segment),
		"__XHTTP_PATH__", xhttpPath,
		"__GRPC_SERVICE__", grpcService,
	).Replace(tmpl)
}

func RenderHysteriaConfig(tmpl, domain, statsSecret string) string {
	return strings.NewReplacer(
		"__DOMAIN__", domain,
		"__STATS_SECRET__", statsSecret,
	).Replace(tmpl)
}

func RenderXrayConfig(tmpl, xhttpPath, grpcService string) string {
	return strings.NewReplacer(
		"__XHTTP_PATH__", xhttpPath,
		"__GRPC_SERVICE__", grpcService,
	).Replace(tmpl)
}

func RenderOutpostEnv(version, publicIP, domain, adminPath, xhttpPath, grpcService, statsSecret string) string {
	return strings.Join([]string{
		"NODE_ENV=production",
		"OUTPOST_ENV=production",
		"OUTPOST_VERSION=" + version,
		"OUTPOST_SETUP=0",
		"OUTPOST_PUBLIC_IP=" + publicIP,
		"OUTPOST_DOMAIN=" + domain,
		"OUTPOST_RP_ID=" + domain,
		"OUTPOST_ORIGIN=https://" + domain,
		"OUTPOST_ADMIN_PATH=" + adminPath,
		"OUTPOST_XHTTP_PATH=" + xhttpPath,
		"OUTPOST_GRPC_SERVICE=" + grpcService,
		"OUTPOST_LISTEN=127.0.0.1:8181",
		"OUTPOST_DATA_DIR=/var/lib/outpost",
		"OUTPOST_CONFIG_DIR=/etc/outpost",
		"OUTPOST_WEB_ROOT=/opt/outpost/current/public",
		"OUTPOST_RELEASE_PUBLIC_KEY=/opt/outpost/current/infra/release/minisign.pub",
		"OUTPOST_HYSTERIA_STATS_URL=http://127.0.0.1:9999",
		"OUTPOST_HYSTERIA_STATS_SECRET=" + statsSecret,
		"OUTPOST_XRAY_BINARY=/opt/outpost/engines/xray/current/xray",
		"OUTPOST_XRAY_API=127.0.0.1:10085",
		"",
	}, "\n")
}

func domainResolvesToIPv4(ctx context.Context, domain, publicIP string) bool {
	addrs, err := net.DefaultResolver.LookupIPAddr(ctx, domain)
	if err != nil {
		return false
	}
	for _, addr := range addrs {
		if ipv4 := addr.IP.To4(); ipv4 != nil && ipv4.String() == publicIP {
			return true
		}
	}
	return false
}
