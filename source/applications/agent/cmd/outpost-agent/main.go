package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/Outpost-VPN/outpost-vpn-server/agent/internal/hostops"
	"github.com/Outpost-VPN/outpost-vpn-server/agent/internal/policy"
)

const (
	defaultSocket = "/run/outpost/agent.sock"
	agentBinary   = "/opt/outpost/current/bin/outpost-agent"
)

type response struct {
	OK     bool   `json:"ok"`
	Output string `json:"output,omitempty"`
	Error  string `json:"error,omitempty"`
}

func main() {
	if len(os.Args) > 1 && os.Args[1] != "serve" {
		output, err := runSubcommand(context.Background(), os.Args[1:])
		if err != nil && os.Args[1] == "apply-update" && len(os.Args) == 6 {
			code := updateExitCode(err)
			fmt.Fprintln(os.Stderr, updateReasons[code])
			os.Exit(code)
		}
		if output != "" {
			if strings.HasSuffix(output, "\n") {
				fmt.Print(output)
			} else {
				fmt.Println(output)
			}
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, err.Error())
			os.Exit(1)
		}
		return
	}
	socket := os.Getenv("OUTPOST_AGENT_SOCKET")
	if socket == "" {
		socket = defaultSocket
	}
	allowedUIDs, err := resolveAllowedPeerUIDs(socket, hostops.LookupUserUID, runtime.GOOS == "linux")
	if err != nil {
		log.Fatal(err)
	}
	if hostops.FileExists(hostops.EnvFile) && os.Geteuid() == 0 {
		if err := hostops.EnsureTLSMirrorFromEnv(context.Background()); err != nil {
			log.Printf("tls mirror sync skipped: %v", err)
		}
	}
	if err := os.MkdirAll(filepath.Dir(socket), 0750); err != nil {
		log.Fatal(err)
	}
	_ = os.Remove(socket)
	listener, err := net.Listen("unix", socket)
	if err != nil {
		log.Fatal(err)
	}
	if err := os.Chmod(socket, 0660); err != nil {
		log.Fatal(err)
	}
	notifySystemdReady()
	defer listener.Close()
	verifier := func(conn net.Conn) error {
		return verifyUnixPeer(conn, allowedUIDs)
	}
	log.Printf("outpost-agent listening on %s", socket)
	for {
		connection, err := listener.Accept()
		if err != nil {
			log.Printf("accept: %v", err)
			continue
		}
		go handleConn(connection, verifier)
	}
}

func resolveAllowedPeerUIDs(socket string, lookupUID func(string) (int, error), isLinux bool) ([]int, error) {
	allowed := []int{0}
	outpostUID, err := lookupUID("outpost")
	if err != nil {
		if isLinux && filepath.Clean(socket) == defaultSocket {
			return nil, fmt.Errorf("lookup outpost user: %w", err)
		}
		if euid := os.Geteuid(); euid > 0 {
			allowed = append(allowed, euid)
		}
		return allowed, nil
	}
	if outpostUID < 0 {
		return nil, fmt.Errorf("invalid outpost uid: %d", outpostUID)
	}
	if outpostUID != 0 {
		allowed = append(allowed, outpostUID)
	}
	return allowed, nil
}

func authorizePeerUID(uid int, allowed []int) error {
	if uid < 0 {
		return fmt.Errorf("unauthorized peer uid %d", uid)
	}
	for _, candidate := range allowed {
		if candidate == uid {
			return nil
		}
	}
	return fmt.Errorf("unauthorized peer uid %d", uid)
}

func verifyUnixPeer(conn net.Conn, allowed []int) error {
	unix, ok := conn.(*net.UnixConn)
	if !ok || unix == nil {
		return errors.New("expected unix socket connection")
	}
	uid, err := peerUID(unix)
	if err != nil {
		return err
	}
	return authorizePeerUID(uid, allowed)
}

func decodeRequest(line []byte) (policy.Request, error) {
	var request policy.Request
	decoder := json.NewDecoder(bytes.NewReader(line))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&request); err != nil {
		return policy.Request{}, err
	}
	var trailing any
	if err := decoder.Decode(&trailing); !errors.Is(err, io.EOF) {
		return policy.Request{}, errors.New("trailing JSON data")
	}
	return request, nil
}

func handle(connection net.Conn) {
	handleConn(connection, nil)
}

func handleConn(connection net.Conn, verify func(net.Conn) error) {
	defer connection.Close()
	if verify != nil {
		if err := verify(connection); err != nil {
			write(connection, response{OK: false, Error: "unauthorized peer"})
			return
		}
	}
	if unix, ok := connection.(*net.UnixConn); ok {
		_ = unix.SetReadBuffer(64 * 1024)
	}
	_ = connection.SetReadDeadline(time.Now().Add(5 * time.Second))
	reader := io.LimitReader(connection, 64*1024)
	line, err := bufio.NewReader(reader).ReadBytes('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		write(connection, response{OK: false, Error: "invalid request"})
		return
	}
	_ = connection.SetReadDeadline(time.Time{})
	request, err := decodeRequest(line)
	if err != nil {
		write(connection, response{OK: false, Error: "invalid JSON"})
		return
	}
	if err := policy.Validate(request); err != nil {
		write(connection, response{OK: false, Error: err.Error()})
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if request.Action == "network.ping" || request.Action == "logs.read" {
		// Closing the API socket cancels only diagnostic child processes.
		go func() {
			var extra [1]byte
			_, _ = connection.Read(extra[:])
			cancel()
		}()
	}
	output, err := execute(ctx, request)
	if err != nil {
		write(connection, response{OK: false, Error: err.Error(), Output: output})
		return
	}
	write(connection, response{OK: true, Output: output})
}

func execute(ctx context.Context, request policy.Request) (string, error) {
	switch request.Action {
	case "logs.read":
		return readConnectionEvents(ctx, request.Payload)
	case "network.ping":
		return probePing(ctx, request.Payload)
	case "telemetry.read":
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		var stdout, stderr bytes.Buffer
		cmd := exec.CommandContext(ctx, "/opt/outpost/engines/amneziawg/current/awg", "show", "outpost-awg", "transfer")
		cmd.Stdout = &stdout
		cmd.Stderr = &stderr
		if err := cmd.Run(); err != nil {
			if detail := strings.TrimSpace(stderr.String()); detail != "" {
				return stdout.String(), fmt.Errorf("%w: %s", err, detail)
			}
			return stdout.String(), err
		}
		return stdout.String(), nil
	case "service.restart":
		service := request.Payload["service"].(string)
		if service == "outpost" {
			return run("systemd-run", "--on-active=1s", "--collect", "--quiet", "/bin/systemctl", "restart", "outpost")
		}
		return run("systemctl", "restart", service)
	case "service.start":
		return run("systemctl", "start", request.Payload["service"].(string))
	case "service.stop":
		return run("systemctl", "stop", request.Payload["service"].(string))
	case "nginx.reload":
		if output, err := run("systemd-run", "--wait", "--collect", "--pipe", "--quiet", "/usr/sbin/nginx", "-t"); err != nil {
			return output, err
		}
		return run("systemctl", "reload", "nginx")
	case "setup.finalize":
		return run(
			"systemd-run", "--wait", "--collect", "--pipe", "--quiet",
			agentBinary, "finalize-domain",
			request.Payload["domain"].(string),
			request.Payload["publicIp"].(string),
		)
	case "engine.update":
		return hostops.UpdateEngine(
			ctx,
			request.Payload["engine"].(string),
			request.Payload["version"].(string),
			request.Payload["checksum"].(string),
			"update",
		)
	case "update.apply":
		command := applicationUpdateCommand(request.Payload)
		return updateResult(run(command[0], command[1:]...))
	case "backup.export":
		if passphrase, ok := request.Payload["passphrase"].(string); ok {
			return hostops.ExportBackup(ctx, request.Payload["output"].(string), passphrase, 0640, "outpost")
		}
		return hostops.ExportBackupPlainWithPerm(ctx, request.Payload["output"].(string), 0640, "outpost")
	case "backup.restore":
		passphrase, _ := request.Payload["passphrase"].(string)
		return restoreBackup(
			ctx,
			request.Payload["archive"].(string),
			request.Payload["restoreId"].(string),
			passphrase,
		)
	case "config.sync":
		engine := request.Payload["engine"].(string)
		definition := policy.Engines[engine]
		restart := "0"
		if _, err := run("systemctl", "is-active", "--quiet", definition.Service); err == nil {
			restart = "1"
			if engine == "amneziawg" {
				restart = "sync"
			}
		}
		return hostops.ApplyConfig(ctx, request.Payload["source"].(string), "/etc/outpost/engines/"+definition.File, engine, restart)
	case "config.apply":
		restart := "1"
		if value, ok := request.Payload["restart"].(bool); ok && !value {
			restart = "0"
		}
		return hostops.ApplyConfig(
			ctx,
			request.Payload["source"].(string),
			request.Payload["target"].(string),
			request.Payload["engine"].(string),
			restart,
		)
	case "xray.user.add":
		source := request.Payload["source"].(string)
		if !hostops.IsInsideDir(hostops.RuntimeDir, source) {
			return "", errors.New("source path is outside runtime directory")
		}
		stageDir, err := hostops.CreateRootTempDir("xray-add.")
		if err != nil {
			return "", err
		}
		defer os.RemoveAll(stageDir)
		stagedSource := filepath.Join(stageDir, "add.json")
		if err := hostops.CopyRegularBeneath(hostops.RuntimeDir, source, stagedSource, 0600); err != nil {
			return "", err
		}
		tags, installed, err := installXrayConfig(ctx, request.Payload["rendered"].(string))
		if err != nil {
			return installed, err
		}
		if _, err := run("systemctl", "is-active", "--quiet", "xray"); err != nil {
			return installed, nil
		}
		output, err := run("/opt/outpost/engines/xray/current/xray", "api", "adu", "--server=127.0.0.1:10085", stagedSource)
		if err == nil && len(tags) > 0 && xrayUserUpdateSucceeded(output, "Added", len(tags)) {
			return installed + "; " + output, nil
		}
		restarted, restartErr := run("systemctl", "restart", "xray")
		return installed + "; API hot-add failed, loaded recovery config; " + restarted, restartErr
	case "xray.user.revoke":
		tags, installed, err := installXrayConfig(ctx, request.Payload["rendered"].(string))
		if err != nil {
			return installed, err
		}
		if _, err := run("systemctl", "is-active", "--quiet", "xray"); err != nil {
			return installed, nil
		}
		if len(tags) == 0 {
			return installed, nil
		}
		email := request.Payload["email"].(string)
		var outputs strings.Builder
		allOK := true
		for _, tag := range tags {
			out, err := run("/opt/outpost/engines/xray/current/xray", "api", "rmu", "--server=127.0.0.1:10085", "-tag="+tag, email)
			outputs.WriteString(out)
			if err != nil {
				allOK = false
			}
		}
		output := outputs.String()
		if allOK && xrayUserUpdateSucceeded(output, "Removed", len(tags)) {
			return installed + "; " + output, nil
		}
		restarted, restartErr := run("systemctl", "restart", "xray")
		return installed + "; API hot-remove failed, loaded recovery config; " + restarted, restartErr
	default:
		return "", errors.New("unsupported action")
	}
}

// systemd-run --wait forwards the service exit code. Keep these values
// stable across agent upgrades; never forward stderr, paths or unit output.
const (
	updateCurrent      = 36
	updateLock         = 37
	updateArchive      = 20
	updateSignature    = 21
	updateKey          = 22
	updateVerification = 23
	updateManifest     = 24
	updateChecksums    = 25
	updateInstalled    = 26
	updateEnvironment  = 27
	updateEngines      = 28
	updateFormat       = 29
	updateSpace        = 30
	updatePermission   = 31
	updateRollback     = 32
	updateMissing      = 33
	updateUnknown      = 34
	updateLaunch       = 35
)

var updateReasons = map[int]string{
	updateCurrent:      "Invalid or active installation directory",
	updateLock:         "Cannot acquire update lock",
	updateArchive:      "Update archive missing or unreadable",
	updateSignature:    "Update signature file missing or unreadable",
	updateKey:          "Trusted release key not found",
	updateVerification: "Update signature verification failed",
	updateManifest:     "Invalid release manifest or version mismatch",
	updateChecksums:    "Update checksum verification failed",
	updateInstalled:    "This release is already installed",
	updateEnvironment:  "Outpost environment missing or incomplete",
	updateEngines:      "Cannot read engine list from new release",
	updateFormat:       "Invalid or unsupported update archive",
	updateSpace:        "Not enough disk space for update",
	updatePermission:   "Permission denied while installing update",
	updateRollback:     "Update failed and was rolled back",
	updateMissing:      "Update file or directory not found",
	updateUnknown:      "Update failed; check the outpost-update unit journal",
	updateLaunch:       "Cannot start systemd-run for update",
}

func updateExitCode(err error) int {
	message := err.Error()
	switch message {
	case "Release archive not found":
		return updateArchive
	case "Release signature not found":
		return updateSignature
	case "Trusted release public key not found":
		return updateKey
	case "release archive signature verification failed":
		return updateVerification
	case "Invalid release manifest", "Release manifest version does not match requested update":
		return updateManifest
	case "Outpost environment not found", "OUTPOST_VERSION is missing from environment":
		return updateEnvironment
	case "release archive contains no directory", "release archive exceeds size limit", "gzip: invalid header", "archive/tar: invalid tar header":
		return updateFormat
	}
	switch {
	case strings.HasPrefix(message, "Update failed and was rolled back to "):
		return updateRollback
	case strings.HasPrefix(message, "cannot replace active or invalid release:"), strings.HasPrefix(message, "unexpected current link:"), strings.HasPrefix(message, "invalid current directory:"):
		return updateCurrent
	case strings.HasPrefix(message, "cannot lock application update:"):
		return updateLock
	case strings.HasPrefix(message, "Release ") && strings.HasSuffix(message, " is already installed"):
		return updateInstalled
	case strings.HasPrefix(message, "checksum mismatch for "), strings.HasPrefix(message, "invalid SHA256SUMS "), message == "SHA256SUMS is empty":
		return updateChecksums
	case strings.HasPrefix(message, "outpostctl engine-list --optional failed:"), message == "Unknown engine":
		return updateEngines
	case strings.HasPrefix(message, "unexpected release entry:"), strings.HasPrefix(message, "unsafe release archive entry:"), strings.HasPrefix(message, "unsupported release archive entry type:"), errors.Is(err, io.ErrUnexpectedEOF):
		return updateFormat
	case errors.Is(err, syscall.ENOSPC):
		return updateSpace
	case errors.Is(err, os.ErrPermission):
		return updatePermission
	case errors.Is(err, os.ErrNotExist):
		return updateMissing
	}
	return updateUnknown
}

func updateResult(output string, err error) (string, error) {
	if err == nil {
		return output, nil
	}
	var exit *exec.ExitError
	if !errors.As(err, &exit) {
		return "", errors.New(updateReasons[updateLaunch])
	}
	reason := updateReasons[exit.ExitCode()]
	if reason == "" {
		reason = updateReasons[updateUnknown]
	}
	return "", errors.New(reason)
}

func applicationUpdateCommand(payload map[string]any) []string {
	operationID := payload["operationId"].(string)
	return []string{
		"systemd-run", "--wait", "--collect", "--quiet",
		"--unit", "outpost-update-" + operationID,
		agentBinary, "apply-update",
		payload["bundle"].(string),
		payload["signature"].(string),
		payload["version"].(string),
		operationID,
	}
}

func xrayUserUpdateSucceeded(output, action string, expected int) bool {
	needle := action + " 1 user(s)"
	return strings.Count(output, needle) == expected || strings.Contains(output, fmt.Sprintf("%s %d user(s)", action, expected))
}

func restoreBackup(ctx context.Context, archive, restoreID, passphrase string) (string, error) {
	if !hostops.IsInsideDir(hostops.IncomingDir, archive) {
		return "", errors.New("backup archive is outside incoming directory")
	}
	defer func() { _ = hostops.RemoveBeneath(hostops.IncomingDir, archive) }()
	if err := hostops.EnsureRootStagingDir(); err != nil {
		return "", err
	}
	plain := filepath.Join(hostops.StagingDir, "restore-"+restoreID+".plain.tar")
	_ = os.Remove(plain)
	if passphrase != "" {
		if err := hostops.DecryptAgeFileBeneath(hostops.IncomingDir, archive, plain, passphrase); err != nil {
			return "", err
		}
	} else {
		if err := hostops.CopyRegularBeneath(hostops.IncomingDir, archive, plain, 0600); err != nil {
			return "", err
		}
	}
	if checked, checkErr := hostops.RestoreBackup(ctx, plain, "--check", ""); checkErr != nil {
		_ = os.Remove(plain)
		return checked, checkErr
	}
	started, startErr := run(
		"systemd-run", "--on-active=1s", "--collect", "--quiet",
		"--unit", "outpost-restore-"+restoreID,
		agentBinary, "restore-backup", plain, "--consume",
	)
	if startErr != nil {
		_ = os.Remove(plain)
		return started, startErr
	}
	return "backup validated; restore scheduled", nil
}

func notifySystemdReady() {
	sock := os.Getenv("NOTIFY_SOCKET")
	if sock == "" {
		return
	}
	conn, err := net.Dial("unixgram", sock)
	if err != nil {
		log.Printf("systemd notify dial: %v", err)
		return
	}
	defer conn.Close()
	if _, err := conn.Write([]byte("READY=1")); err != nil {
		log.Printf("systemd notify write: %v", err)
	}
}

func xrayVlessInboundTags(configPath string) ([]string, error) {
	data, err := os.ReadFile(configPath)
	if err != nil {
		return nil, err
	}
	var config struct {
		Inbounds []struct {
			Tag      string `json:"tag"`
			Protocol string `json:"protocol"`
		} `json:"inbounds"`
	}
	if err := json.Unmarshal(data, &config); err != nil {
		return nil, err
	}
	var tags []string
	for _, inbound := range config.Inbounds {
		if inbound.Protocol == "vless" {
			if tag := strings.TrimSpace(inbound.Tag); tag != "" {
				tags = append(tags, tag)
			}
		}
	}
	return tags, nil
}

func installXrayConfig(ctx context.Context, source string) ([]string, string, error) {
	if !hostops.IsInsideDir(hostops.RuntimeDir, source) {
		return nil, "", errors.New("rendered config path is outside runtime directory")
	}
	stageDir, err := hostops.CreateRootTempDir("xray-sync.")
	if err != nil {
		return nil, "", err
	}
	defer os.RemoveAll(stageDir)
	staged := filepath.Join(stageDir, "xray.json")
	if err := hostops.CopyRegularBeneath(hostops.RuntimeDir, source, staged, 0600); err != nil {
		return nil, "", fmt.Errorf("could not stage rendered config: %w", err)
	}
	if out, err := hostops.ValidateEngineConfig(ctx, "xray", staged); err != nil {
		return nil, out, fmt.Errorf("rendered xray config failed validation: %w", err)
	}
	tags, err := xrayVlessInboundTags(staged)
	if err != nil {
		return nil, "", fmt.Errorf("could not parse rendered xray inbound tags: %w", err)
	}
	if err := hostops.AtomicCopyFile(staged, "/etc/outpost/engines/xray.json", 0640, "root", "outpost"); err != nil {
		return nil, "", fmt.Errorf("could not install rendered config: %w", err)
	}
	return tags, "recovery config installed", nil
}

func run(name string, args ...string) (string, error) {
	command := exec.Command(name, args...)
	command.Env = []string{"PATH=/usr/sbin:/usr/bin:/sbin:/bin", "LANG=C.UTF-8"}
	output, err := command.CombinedOutput()
	if err != nil {
		return string(output), fmt.Errorf("operation failed: %w", err)
	}
	return string(output), nil
}

func write(writer io.Writer, value response) {
	_ = json.NewEncoder(writer).Encode(value)
}
