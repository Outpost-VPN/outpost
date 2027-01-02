package policy

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

//go:embed engines.json
var engineManifest []byte

type EngineDefinition struct {
	Service  string `json:"service"`
	File     string `json:"file"`
	Optional bool   `json:"optional"`
}

var Engines = map[string]EngineDefinition{}
var allowedServices = map[string]bool{"outpost": true, "nginx": true}
var allowedEngineServices = map[string]bool{}

func init() {
	if err := json.Unmarshal(engineManifest, &Engines); err != nil {
		panic(err)
	}
	for _, engine := range Engines {
		allowedServices[engine.Service] = true
		allowedEngineServices[engine.Service] = true
	}
}

var (
	uuidLowerRegex      = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	xrayEmailRegex      = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[0-9]+)?@outpost\.local$`)
	backupFileNameRegex = regexp.MustCompile(`^[A-Za-z0-9._-]+\.(age|tar)$`)
)

type Request struct {
	Action  string         `json:"action"`
	Payload map[string]any `json:"payload"`
}

func requireExactKeys(payload map[string]any, required []string, optional ...string) error {
	allowed := make(map[string]bool, len(required)+len(optional))
	for _, key := range required {
		if _, ok := payload[key]; !ok {
			return fmt.Errorf("missing required field: %s", key)
		}
		allowed[key] = true
	}
	for _, key := range optional {
		allowed[key] = true
	}
	for key := range payload {
		if !allowed[key] {
			return fmt.Errorf("unexpected payload field: %s", key)
		}
	}
	return nil
}

func Validate(request Request) error {
	switch request.Action {
	case "network.ping":
		return validatePing(request.Payload)
	case "logs.read":
		if err := requireExactKeys(request.Payload, []string{"engine", "connectionId", "since", "limit"}); err != nil {
			return errors.New("invalid managed connection log query")
		}
		engine, ok := request.Payload["engine"].(string)
		id, validID := request.Payload["connectionId"].(string)
		since, validSince := request.Payload["since"].(float64)
		limit, validLimit := request.Payload["limit"].(float64)
		now := float64(time.Now().UnixMilli())
		if !ok || !isEngine(engine) || !validID || !uuidLowerRegex.MatchString(id) || !validSince || since < now-86400000 || since > now || !validLimit || limit < 1 || limit > 100 || limit != float64(int(limit)) {
			return errors.New("invalid managed connection log query")
		}
		return nil
	case "telemetry.read":
		if err := requireExactKeys(request.Payload, []string{"engine"}); err != nil || request.Payload["engine"] != "amneziawg" {
			return errors.New("only managed AmneziaWG telemetry is allowed")
		}
		return nil
	case "service.restart":
		if err := requireExactKeys(request.Payload, []string{"service"}); err != nil {
			return err
		}
		service, ok := request.Payload["service"].(string)
		if !ok || !allowedServices[service] {
			return errors.New("service is not allowed")
		}
	case "service.start", "service.stop":
		if err := requireExactKeys(request.Payload, []string{"service"}); err != nil {
			return err
		}
		service, ok := request.Payload["service"].(string)
		if !ok || !allowedEngineServices[service] {
			return errors.New("engine service is not allowed")
		}
	case "nginx.reload":
		return requireExactKeys(request.Payload, nil)
	case "setup.finalize":
		if err := requireExactKeys(request.Payload, []string{"domain", "publicIp"}); err != nil {
			return err
		}
		domain, ok := request.Payload["domain"].(string)
		if !ok || !validDomain(domain) {
			return errors.New("valid domain is required")
		}
		address, ok := request.Payload["publicIp"].(string)
		if !ok || !validIPv4(address) {
			return errors.New("valid public IPv4 is required")
		}
		return nil
	case "engine.update":
		if err := requireExactKeys(request.Payload, []string{"engine", "version", "checksum"}); err != nil {
			return err
		}
		engine, ok := request.Payload["engine"].(string)
		if !ok || !isEngine(engine) {
			return errors.New("engine is not allowed")
		}
		version, ok := request.Payload["version"].(string)
		if !ok || !safeVersion(version) {
			return errors.New("valid engine version is required")
		}
		checksum, ok := request.Payload["checksum"].(string)
		if !ok || !validSHA256(checksum) {
			return errors.New("valid sha256 checksum is required")
		}
		return nil
	case "update.apply":
		if err := requireExactKeys(request.Payload, []string{"version", "operationId", "bundle", "signature"}); err != nil {
			return err
		}
		version, ok := request.Payload["version"].(string)
		if !ok || !safeVersion(version) {
			return errors.New("valid application version is required")
		}
		operationID, ok := request.Payload["operationId"].(string)
		if !ok || !validOperationID(operationID) {
			return errors.New("valid operation id is required")
		}
		if err := requirePath(request.Payload, "bundle", "/var/lib/outpost/incoming"); err != nil {
			return err
		}
		if err := requirePath(request.Payload, "signature", "/var/lib/outpost/incoming"); err != nil {
			return err
		}
		bundle := request.Payload["bundle"].(string)
		signature := request.Payload["signature"].(string)
		expected := filepath.Join("/var/lib/outpost/incoming", "outpost-"+version+"-linux-amd64.tar.gz")
		if bundle != expected || signature != expected+".minisig" {
			return errors.New("application archive does not match version")
		}
		return nil
	case "backup.export":
		if err := requireExactKeys(request.Payload, []string{"output"}, "passphrase"); err != nil {
			return err
		}
		if err := requirePath(request.Payload, "output", "/var/lib/outpost/backups"); err != nil {
			return err
		}
		output := filepath.Clean(request.Payload["output"].(string))
		if filepath.Dir(output) != "/var/lib/outpost/backups" || !backupFileNameRegex.MatchString(filepath.Base(output)) {
			return errors.New("backup output must be a flat .age or .tar file inside /var/lib/outpost/backups")
		}
		encrypted := strings.HasSuffix(output, ".age")
		passphrase, hasPassphrase := request.Payload["passphrase"]
		if encrypted {
			value, valid := passphrase.(string)
			if !hasPassphrase || !valid || len(value) < 12 || len(value) > 200 {
				return errors.New("passphrase must contain 12 to 200 characters")
			}
		} else if hasPassphrase {
			return errors.New("plain backup must not include a passphrase")
		}
		return nil
	case "backup.restore":
		if err := requireExactKeys(request.Payload, []string{"archive", "restoreId"}, "passphrase"); err != nil {
			return err
		}
		if err := requirePath(request.Payload, "archive", "/var/lib/outpost/incoming"); err != nil {
			return err
		}
		restoreID, ok := request.Payload["restoreId"].(string)
		if !ok || !validOperationID(restoreID) {
			return errors.New("valid restore id is required")
		}
		archive := request.Payload["archive"].(string)
		encrypted := archive == filepath.Join("/var/lib/outpost/incoming", "restore-"+restoreID+".age")
		plain := archive == filepath.Join("/var/lib/outpost/incoming", "restore-"+restoreID+".tar")
		if !encrypted && !plain {
			return errors.New("backup archive does not match restore id")
		}
		passphrase, hasPassphrase := request.Payload["passphrase"]
		if encrypted {
			value, valid := passphrase.(string)
			if !hasPassphrase || !valid || len(value) < 12 || len(value) > 200 {
				return errors.New("passphrase must contain 12 to 200 characters")
			}
		} else if hasPassphrase {
			return errors.New("plain backup must not include a passphrase")
		}
		return nil
	case "config.sync":
		if err := requireExactKeys(request.Payload, []string{"engine", "source"}); err != nil {
			return err
		}
		engine, ok := request.Payload["engine"].(string)
		if !ok || !isEngine(engine) {
			return errors.New("known engine is required")
		}
		return requirePath(request.Payload, "source", "/var/lib/outpost/runtime")
	case "config.apply":
		if err := requireExactKeys(request.Payload, []string{"engine", "source", "target"}, "restart"); err != nil {
			return err
		}
		if err := requirePath(request.Payload, "source", "/var/lib/outpost/runtime"); err != nil {
			return err
		}
		if err := requirePath(request.Payload, "target", "/etc/outpost/engines"); err != nil {
			return err
		}
		engine, ok := request.Payload["engine"].(string)
		if !ok || !isEngine(engine) {
			return errors.New("engine is not allowed")
		}
		if request.Payload["target"] != "/etc/outpost/engines/"+Engines[engine].File {
			return errors.New("configuration target does not match engine")
		}
		if restart, ok := request.Payload["restart"]; ok {
			if _, valid := restart.(bool); !valid {
				return errors.New("restart must be boolean")
			}
		}
		return nil
	case "xray.user.add":
		if err := requireExactKeys(request.Payload, []string{"source", "rendered"}); err != nil {
			return err
		}
		if err := requirePath(request.Payload, "source", "/var/lib/outpost/runtime"); err != nil {
			return err
		}
		return requirePath(request.Payload, "rendered", "/var/lib/outpost/runtime")
	case "xray.user.revoke":
		if err := requireExactKeys(request.Payload, []string{"email", "rendered"}); err != nil {
			return err
		}
		email, ok := request.Payload["email"].(string)
		if !ok || !xrayEmailRegex.MatchString(email) {
			return errors.New("valid email is required")
		}
		return requirePath(request.Payload, "rendered", "/var/lib/outpost/runtime")
	default:
		return errors.New("action is not allowed")
	}
	return nil
}

func isEngine(value string) bool { _, ok := Engines[value]; return ok }

func safeVersion(value string) bool {
	if len(value) < 1 || len(value) > 40 || value[0] < '0' || value[0] > '9' {
		return false
	}
	for _, char := range value {
		if (char < '0' || char > '9') && (char < 'a' || char > 'z') && (char < 'A' || char > 'Z') && char != '.' && char != '-' {
			return false
		}
	}
	return true
}

func validSHA256(value string) bool {
	if len(value) != 64 {
		return false
	}
	for _, char := range value {
		if (char < '0' || char > '9') && (char < 'a' || char > 'f') {
			return false
		}
	}
	return true
}

func validOperationID(value string) bool {
	if len(value) != 36 || value[8] != '-' || value[13] != '-' || value[18] != '-' || value[23] != '-' {
		return false
	}
	for index, char := range value {
		if index == 8 || index == 13 || index == 18 || index == 23 {
			continue
		}
		if (char < '0' || char > '9') && (char < 'a' || char > 'f') && (char < 'A' || char > 'F') {
			return false
		}
	}
	return true
}

func validDomain(value string) bool {
	if len(value) < 4 || len(value) > 253 || value[0] == '.' || value[len(value)-1] == '.' || validIPv4(value) {
		return false
	}
	dots := 0
	labelLength := 0
	for index, char := range value {
		if char == '.' {
			if labelLength == 0 || value[index-1] == '-' {
				return false
			}
			dots++
			labelLength = 0
			continue
		}
		if labelLength == 0 && char == '-' {
			return false
		}
		if (char < 'a' || char > 'z') && (char < '0' || char > '9') && char != '-' {
			return false
		}
		labelLength++
		if labelLength > 63 {
			return false
		}
	}
	suffix := value[strings.LastIndex(value, ".")+1:]
	hasLetter := false
	for _, char := range suffix {
		hasLetter = hasLetter || (char >= 'a' && char <= 'z')
	}
	return dots > 0 && labelLength > 0 && value[len(value)-1] != '-' && hasLetter
}

func validIPv4(value string) bool {
	addr, err := netip.ParseAddr(value)
	return err == nil && addr.Is4()
}

func requirePath(payload map[string]any, key, root string) error {
	value, ok := payload[key].(string)
	if !ok || value == "" {
		return fmt.Errorf("%s path is required", key)
	}
	cleanRoot := filepath.Clean(root)
	if rootInfo, rootStatErr := os.Lstat(cleanRoot); rootStatErr == nil && rootInfo.Mode()&os.ModeSymlink != 0 {
		return fmt.Errorf("%s root must not be a symlink", key)
	}
	clean := filepath.Clean(value)
	relative, err := filepath.Rel(cleanRoot, clean)
	if err != nil || relative == ".." || filepath.IsAbs(relative) || relative == "." || hasParentPrefix(relative) {
		return fmt.Errorf("%s path is outside allowed root", key)
	}
	// Reject symlinks on any path component below root (prevents parent-directory symlink escapes).
	prefix := cleanRoot
	for _, segment := range strings.Split(relative, string(filepath.Separator)) {
		prefix = filepath.Join(prefix, segment)
		info, statErr := os.Lstat(prefix)
		if statErr != nil {
			if errors.Is(statErr, os.ErrNotExist) {
				break
			}
			return fmt.Errorf("%s path could not be verified", key)
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return fmt.Errorf("%s path must not contain a symlink", key)
		}
	}
	if resolvedRoot, rootErr := filepath.EvalSymlinks(cleanRoot); rootErr == nil {
		ancestor := clean
		for ancestor != cleanRoot && ancestor != filepath.Dir(ancestor) {
			if resolvedAncestor, err := filepath.EvalSymlinks(ancestor); err == nil {
				rel, relErr := filepath.Rel(resolvedRoot, resolvedAncestor)
				if relErr != nil || rel == ".." || filepath.IsAbs(rel) || hasParentPrefix(rel) {
					return fmt.Errorf("%s path escapes allowed root", key)
				}
				break
			}
			ancestor = filepath.Dir(ancestor)
		}
	}
	return nil
}

func hasParentPrefix(relative string) bool {
	return len(relative) >= 3 && relative[:3] == ".."+string(filepath.Separator)
}
