package main

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"

	"github.com/Outpost-VPN/outpost-vpn-server/agent/internal/hostops"
)

func runSubcommand(ctx context.Context, args []string) (string, error) {
	if len(args) == 0 {
		return "", errors.New("subcommand is required")
	}
	cmd := args[0]
	rest := args[1:]
	switch cmd {
	case "prepare-engine-access":
		if len(rest) != 0 {
			return "", errors.New("usage: outpost-agent prepare-engine-access")
		}
		return "", hostops.PrepareEngineAccess()
	case "firewall":
		if len(rest) < 1 {
			return "", errors.New("usage: outpost-agent firewall --all|--clear|<engine> [--clear]")
		}
		return "", hostops.ApplyEngineFirewall(ctx, rest...)
	case "engine-health":
		if len(rest) != 1 {
			return "", errors.New("usage: outpost-agent engine-health <engine>")
		}
		return "", hostops.CheckEngineHealth(ctx, rest[0])
	case "apply-config":
		if len(rest) < 3 || len(rest) > 4 {
			return "", errors.New("usage: outpost-agent apply-config <source> <target> <engine> [0|1|validate-only|sync]")
		}
		restart := "1"
		if len(rest) == 4 {
			restart = rest[3]
		}
		return hostops.ApplyConfig(ctx, rest[0], rest[1], rest[2], restart)
	case "finalize-domain":
		if len(rest) != 2 {
			return "", errors.New("usage: outpost-agent finalize-domain <domain> <public-ip>")
		}
		return hostops.FinalizeDomain(ctx, rest[0], rest[1])
	case "update-engine":
		if len(rest) < 3 || len(rest) > 4 {
			return "", errors.New("usage: outpost-agent update-engine <engine> <version> <checksum> [update|install-only]")
		}
		mode := "update"
		if len(rest) == 4 {
			mode = rest[3]
		}
		return hostops.UpdateEngine(ctx, rest[0], rest[1], rest[2], mode)
	case "export-backup":
		if len(rest) < 1 || len(rest) > 2 {
			return "", errors.New("usage: outpost-agent export-backup <output> [--plain]")
		}
		output := rest[0]
		if len(rest) == 2 {
			if rest[1] != "--plain" {
				return "", errors.New("usage: outpost-agent export-backup <output> [--plain]")
			}
			return hostops.ExportBackupPlain(ctx, output)
		}
		if output == "" {
			return "", errors.New("output path is required")
		}
		parentDir := filepath.Dir(filepath.Clean(output))
		if parentDir != hostops.BackupsDir && parentDir != hostops.DataDir {
			return "", errors.New("Output must be directly inside /var/lib/outpost/backups or /var/lib/outpost")
		}
		passphrase, err := hostops.ReadPassphrase("Enter backup passphrase: ", true)
		if err != nil {
			return "", err
		}
		return hostops.ExportBackup(ctx, output, passphrase, 0600, "")
	case "restore-backup":
		if len(rest) < 1 || len(rest) > 2 {
			return "", errors.New("usage: outpost-agent restore-backup <archive> [--check|--consume]")
		}
		mode := ""
		if len(rest) == 2 {
			mode = rest[1]
		}
		return hostops.RestoreBackup(ctx, rest[0], mode, "")
	case "apply-update":
		if len(rest) < 1 || len(rest) > 4 {
			return "", errors.New("usage: outpost-agent apply-update <archive> [signature] [expected-version] [operation-id]")
		}
		archive := rest[0]
		signature := ""
		expectedVersion := ""
		operationID := ""
		if len(rest) >= 2 {
			signature = rest[1]
		}
		if len(rest) >= 3 {
			expectedVersion = rest[2]
		}
		if len(rest) >= 4 {
			operationID = rest[3]
		}
		return hostops.ApplyUpdate(ctx, archive, signature, expectedVersion, operationID)
	default:
		return "", fmt.Errorf("unknown subcommand: %s", cmd)
	}
}
