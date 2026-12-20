"""Canonical local paths for the FAMLES measurement tools."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
SERVER = ROOT / "source/applications/server"
DIAGNOSTICS = ROOT / "source/packages/diagnostics"
NATIVE_TOOLS = ROOT / ".cache/native-tools"
