"""Preserve the original unittest selector; assertions belong to diagnostics."""
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "outpost_relay_tests", Path(__file__).resolve().parents[1] / "src/diagnostics/.manifest.tests/test_udp_relay.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
DatagramRelayTest = module.DatagramRelayTest

if __name__ == "__main__":
    unittest.main()
