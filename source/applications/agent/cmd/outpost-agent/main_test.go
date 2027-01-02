package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestApplicationUpdateRunsOutsideAgentServiceCgroup(t *testing.T) {
	payload := map[string]any{
		"bundle":      "/var/lib/outpost/incoming/outpost-0.1.1-linux-amd64.tar.gz",
		"signature":   "/var/lib/outpost/incoming/outpost-0.1.1-linux-amd64.tar.gz.minisig",
		"version":     "0.1.1",
		"operationId": "12345678-1234-4234-8234-123456789abc",
	}

	command := applicationUpdateCommand(payload)
	if command[0] != "systemd-run" {
		t.Fatalf("application update executable = %q, want systemd-run", command[0])
	}
	if command[4] != "--unit" || command[5] != "outpost-update-"+payload["operationId"].(string) {
		t.Fatalf("transient unit name = %q", command[5])
	}
	if command[6] != "/opt/outpost/current/bin/outpost-agent" || command[7] != "apply-update" {
		t.Fatalf("transient unit command = %q %q", command[6], command[7])
	}
	for _, argument := range command {
		if argument == "--pipe" {
			t.Fatal("application update output must remain attached to the transient unit journal")
		}
	}
	if command[len(command)-1] != payload["operationId"] {
		t.Fatalf("operation ID was not forwarded")
	}
}

func TestXrayUserUpdateSucceeded(t *testing.T) {
	tests := []struct {
		name   string
		output string
		action string
		want   bool
	}{
		{name: "added", output: "processing inbound: vless-xhttp\nprocessing inbound: vless-grpc\nAdded 2 user(s) in total.", action: "Added", want: true},
		{name: "removed", output: "Removed 1 user(s) in total.\nRemoved 1 user(s) in total.", action: "Removed", want: true},
		{name: "partial remove", output: "Removed 1 user(s) in total.", action: "Removed", want: false},
		{name: "silent add failure", output: "failed to build config: no Port(s) set\nAdded 0 user(s) in total.", action: "Added", want: false},
		{name: "wrong operation", output: "Removed 2 user(s) in total.", action: "Added", want: false},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := xrayUserUpdateSucceeded(test.output, test.action, 2); got != test.want {
				t.Fatalf("xrayUserUpdateSucceeded() = %v, want %v", got, test.want)
			}
		})
	}
}

func TestDecodeRequestStrictJSON(t *testing.T) {
	if _, err := decodeRequest([]byte(`{"action":"nginx.reload","payload":{}}`)); err != nil {
		t.Fatalf("valid request rejected: %v", err)
	}
	if _, err := decodeRequest([]byte(`{"action":"nginx.reload","payload":{},"extra":1}`)); err == nil {
		t.Fatal("unknown top-level field accepted")
	}
	if _, err := decodeRequest([]byte(`{"action":"nginx.reload","payload":{}}{"action":"nginx.reload"}`)); err == nil {
		t.Fatal("trailing JSON accepted")
	}
}

func TestAuthorizePeerUID(t *testing.T) {
	allowed := []int{0, 998}

	for _, uid := range []int{0, 998} {
		if err := authorizePeerUID(uid, allowed); err != nil {
			t.Fatalf("authorizePeerUID(%d) unexpectedly rejected: %v", uid, err)
		}
	}
	for _, uid := range []int{61184, 33, 1000, -1, -998} {
		if err := authorizePeerUID(uid, allowed); err == nil {
			t.Fatalf("authorizePeerUID(%d) unexpectedly allowed", uid)
		}
	}
	if err := authorizePeerUID(-1, []int{-1, 0}); err == nil {
		t.Fatal("negative uid must always be rejected")
	}
}

func TestResolveAllowedPeerUIDs(t *testing.T) {
	lookupOK := func(name string) (int, error) {
		if name != "outpost" {
			t.Fatalf("unexpected lookup user %q", name)
		}
		return 998, nil
	}
	lookupMissing := func(string) (int, error) {
		return -1, errors.New("unknown user outpost")
	}

	got, err := resolveAllowedPeerUIDs(defaultSocket, lookupOK, true)
	if err != nil {
		t.Fatalf("expected success with outpost user: %v", err)
	}
	if !reflect.DeepEqual(got, []int{0, 998}) {
		t.Fatalf("allowed UIDs = %v, want [0 998]", got)
	}

	if _, err := resolveAllowedPeerUIDs(defaultSocket, lookupMissing, true); err == nil {
		t.Fatal("expected fail-closed error on Linux defaultSocket when outpost user is missing")
	}

	customSocket := filepath.Join(t.TempDir(), "agent.sock")
	got, err = resolveAllowedPeerUIDs(customSocket, lookupMissing, true)
	if err != nil {
		t.Fatalf("expected fallback on custom socket: %v", err)
	}
	want := []int{0}
	if euid := os.Geteuid(); euid > 0 {
		want = append(want, euid)
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("fallback allowed UIDs = %v, want %v", got, want)
	}
}

type noReadConn struct {
	net.Conn
	readCalled bool
	written    bytes.Buffer
	closed     bool
}

func (c *noReadConn) Read([]byte) (int, error) {
	c.readCalled = true
	return 0, errors.New("read must not be called for unauthorized peer")
}

func (c *noReadConn) Write(p []byte) (int, error) {
	return c.written.Write(p)
}

func (c *noReadConn) Close() error {
	c.closed = true
	return nil
}

func (c *noReadConn) SetReadDeadline(time.Time) error {
	return errors.New("deadline must not be set before peer verification")
}

func TestHandleConnRejectsUnauthorizedPeerWithoutReading(t *testing.T) {
	conn := &noReadConn{}
	handleConn(conn, func(net.Conn) error {
		return errors.New("denied")
	})

	if conn.readCalled {
		t.Fatal("handleConn read from unauthorized peer socket")
	}
	if !conn.closed {
		t.Fatal("handleConn did not close unauthorized peer socket")
	}
	got := strings.TrimSpace(conn.written.String())
	want := `{"ok":false,"error":"unauthorized peer"}`
	if got != want {
		t.Fatalf("response = %q, want %q", got, want)
	}
}

func TestVerifyUnixPeerOnTempSocket(t *testing.T) {
	if err := verifyUnixPeer(&noReadConn{}, []int{0}); err == nil {
		t.Fatal("non-unix connection must be rejected")
	}

	dir, err := os.MkdirTemp("/tmp", "oa-*")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	socketPath := filepath.Join(dir, "s.sock")
	listener, err := net.Listen("unix", socketPath)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()

	clientErr := make(chan error, 1)
	go func() {
		conn, err := net.Dial("unix", socketPath)
		if err != nil {
			clientErr <- err
			return
		}
		defer conn.Close()
		clientErr <- nil
	}()

	serverConn, err := listener.Accept()
	if err != nil {
		t.Fatal(err)
	}
	defer serverConn.Close()

	if err := <-clientErr; err != nil {
		t.Fatal(err)
	}

	unixConn, ok := serverConn.(*net.UnixConn)
	if !ok {
		t.Fatalf("expected *net.UnixConn, got %T", serverConn)
	}
	uid, err := peerUID(unixConn)
	if err != nil {
		t.Fatalf("peerUID() error = %v", err)
	}
	euid := os.Geteuid()
	if uid != euid {
		t.Fatalf("peerUID() = %d, want %d", uid, euid)
	}
	if err := verifyUnixPeer(serverConn, []int{euid}); err != nil {
		t.Fatalf("verifyUnixPeer() rejected current euid %d: %v", euid, err)
	}
	if err := verifyUnixPeer(serverConn, []int{euid + 1000}); err == nil {
		t.Fatalf("verifyUnixPeer() unexpectedly allowed euid %d", euid)
	}
}

func TestUpdateFailureBoundary(t *testing.T) {
	const secret = "private-token"
	if code := os.Getenv("OUTPOST_TEST_UPDATE_EXIT"); code != "" {
		n, err := strconv.Atoi(code)
		if err != nil {
			t.Fatal(err)
		}
		fmt.Fprintln(os.Stderr, secret)
		os.Exit(n)
	}
	for _, tc := range []struct {
		cause error
		want  int
	}{
		{errors.New("release archive signature verification failed"), updateVerification},
		{errors.New("checksum mismatch for " + secret), updateChecksums},
		{errors.New("Release 2.0.0 is already installed"), updateInstalled},
		{errors.New("cannot replace active or invalid release: " + secret), updateCurrent},
		{errors.New("outpostctl engine-list --optional failed: exit status 1: " + secret), updateEngines},
		{fmt.Errorf("outpostctl engine-list --optional failed: %w", errors.New("/opt/outpost/.staging/update.1/extracted/outpost-2.3.0/bin/outpost failed: exit status 1: "+secret)), updateEngines},
		{&os.PathError{Op: "open", Path: secret, Err: os.ErrPermission}, updatePermission},
		{errors.New("Update failed and was rolled back to " + secret), updateRollback},
		{errors.New(secret), updateUnknown},
	} {
		if got := updateExitCode(tc.cause); got != tc.want {
			t.Errorf("code %d, want %d", got, tc.want)
		}
	}
	for _, code := range []int{updateVerification, updateChecksums, updatePermission, 1, 200} {
		cmd := exec.Command(os.Args[0], "-test.run=^TestUpdateFailureBoundary$")
		cmd.Env = append(os.Environ(), "OUTPOST_TEST_UPDATE_EXIT="+strconv.Itoa(code))
		raw, err := cmd.CombinedOutput()
		if !bytes.Contains(raw, []byte(secret)) {
			t.Fatal("missing test output")
		}
		out, failure := updateResult(string(raw), fmt.Errorf("operation failed: %w", err))
		want := updateReasons[code]
		if want == "" {
			want = updateReasons[updateUnknown]
		}
		if out != "" || failure == nil || failure.Error() != want || strings.Contains(failure.Error(), secret) {
			t.Fatalf("unsafe or incorrect response for code %d", code)
		}
	}
	if out, err := updateResult(secret, errors.New(secret)); out != "" || err.Error() != updateReasons[updateLaunch] {
		t.Fatal("unsafe start error")
	}
	if out, err := updateResult("ok", nil); out != "ok" || err != nil {
		t.Fatal("success changed")
	}
}

func TestXrayVlessInboundTags(t *testing.T) {
	dir := t.TempDir()
	tests := []struct {
		name    string
		content string
		want    []string
		wantErr bool
	}{
		{
			name:    "single vless inbound",
			content: `{"inbounds":[{"tag":"vless-xhttp","protocol":"vless"}]}`,
			want:    []string{"vless-xhttp"},
		},
		{
			name:    "two vless inbounds",
			content: `{"inbounds":[{"tag":"vless-xhttp","protocol":"vless"},{"tag":"vless-grpc","protocol":"vless"}]}`,
			want:    []string{"vless-xhttp", "vless-grpc"},
		},
		{
			name: "filters non-vless and empty tags",
			content: `{"inbounds":[
				{"tag":"api","protocol":"dokodemo-door"},
				{"tag":"","protocol":"vless"},
				{"tag":"   ","protocol":"vless"},
				{"tag":"trojan-in","protocol":"trojan"},
				{"tag":"vless-ws","protocol":"vless"}
			]}`,
			want: []string{"vless-ws"},
		},
		{
			name:    "only non-vless inbounds",
			content: `{"inbounds":[{"tag":"api","protocol":"dokodemo-door"},{"tag":"direct","protocol":"freedom"}]}`,
			want:    nil,
		},
		{
			name:    "invalid json",
			content: `{invalid`,
			wantErr: true,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			path := filepath.Join(dir, strings.ReplaceAll(test.name, " ", "_")+".json")
			if err := os.WriteFile(path, []byte(test.content), 0600); err != nil {
				t.Fatal(err)
			}
			got, err := xrayVlessInboundTags(path)
			if (err != nil) != test.wantErr {
				t.Fatalf("xrayVlessInboundTags() error = %v, wantErr %v", err, test.wantErr)
			}
			if !test.wantErr && !reflect.DeepEqual(got, test.want) {
				t.Fatalf("xrayVlessInboundTags() = %v, want %v", got, test.want)
			}
		})
	}
}

func TestNotifySystemdReady(t *testing.T) {
	dir, err := os.MkdirTemp("/tmp", "oa-notify-*")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	socketPath := filepath.Join(dir, "notify.sock")

	pc, err := net.ListenPacket("unixgram", socketPath)
	if err != nil {
		t.Fatal(err)
	}
	defer pc.Close()

	t.Setenv("NOTIFY_SOCKET", socketPath)
	notifySystemdReady()

	if err := pc.SetReadDeadline(time.Now().Add(time.Second)); err != nil {
		t.Fatal(err)
	}
	buf := make([]byte, 64)
	n, _, err := pc.ReadFrom(buf)
	if err != nil {
		t.Fatalf("ReadFrom() error = %v", err)
	}
	if got := string(buf[:n]); got != "READY=1" {
		t.Fatalf("notify payload = %q, want READY=1", got)
	}

	t.Setenv("NOTIFY_SOCKET", "")
	notifySystemdReady()

	t.Setenv("NOTIFY_SOCKET", filepath.Join(dir, "missing.sock"))
	notifySystemdReady()
}

func TestExportBackupValidatesOutputDirBeforePassphrase(t *testing.T) {
	ctx := context.Background()
	for _, tc := range []struct {
		output string
		want   string
	}{
		{"", "output path is required"},
		{"/tmp/backup.age", "Output must be directly inside /var/lib/outpost/backups or /var/lib/outpost"},
		{"/var/lib/outpost/backups/nested/backup.age", "Output must be directly inside /var/lib/outpost/backups or /var/lib/outpost"},
	} {
		_, err := runSubcommand(ctx, []string{"export-backup", tc.output})
		if err == nil || err.Error() != tc.want {
			t.Fatalf("export-backup %q error = %v, want %q", tc.output, err, tc.want)
		}
	}
}
