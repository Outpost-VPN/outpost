#!/usr/bin/env python3
"""Check verified QUIC handshakes through a physical uplink, without credentials."""

import argparse
import json
import socket
import subprocess
import time
from pathlib import Path

from path_probe import ENDPOINTS, OPENSSL
from workspace import SERVER
import sys
sys.path.insert(0, str(SERVER / "src/diagnostics"))
from udp_relay import BoundDatagramRelay



def quic_probe(interface, address, name, timeout, log_path):
    started = time.monotonic()
    with BoundDatagramRelay(interface, address) as relay:
        command = [OPENSSL, "s_client", "-quic", "-alpn", "h3", "-brief",
                   "-connect", f"127.0.0.1:{relay.local_port}", "-servername", name,
                   "-verify_hostname", name, "-verify_return_error", "-ign_eof"]
        process = subprocess.Popen(command, stdin=subprocess.PIPE,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        timed_out = False
        try:
            stdout, stderr = process.communicate(b"", timeout=timeout)
        except subprocess.TimeoutExpired:
            timed_out = True
            process.kill()
            stdout, stderr = process.communicate()
    text = stderr.decode(errors="replace")
    with log_path.open("x") as log:
        log_path.chmod(0o600)
        log.write(text)
    verified = "Verification: OK" in text
    return {"verified": verified, "tls_established": "Protocol version:" in text,
            "bounded_process_timeout": timed_out, "exit": process.returncode,
            "seconds": round(time.monotonic() - started, 3), "relay": relay.stats,
            "scope": "QUIC/TLS only; no Hysteria authentication or proxy request",
            "private_log": str(log_path)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--interface", default="en0")
    parser.add_argument("--timeout", type=float, default=4)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    args.output_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (args.output_dir / "quic.jsonl").open("x") as output:
        Path(output.name).chmod(0o600)
        for label, (address, name) in ENDPOINTS.items():
            result = quic_probe(socket.if_nametoindex(args.interface), address, name,
                                args.timeout, args.output_dir / (label + "-quic.log"))
            line = json.dumps({"endpoint": label, "address": address, "result": result})
            output.write(line + "\n")
            output.flush()
            print(line, flush=True)


if __name__ == "__main__":
    main()
