#!/usr/bin/env python3
"""Check verified QUIC handshakes through a physical uplink, without credentials."""

import argparse
import ipaddress
import json
import socket
import subprocess
import time
from pathlib import Path

from path_probe import (ENDPOINTS, OPENSSL, SECONDARY_IP, SECONDARY_NAME,
                        build_endpoints)
from probe import SERVER_IP, SERVER_NAME, open_private
from workspace import DIAGNOSTICS
import sys
sys.path.insert(0, str(DIAGNOSTICS))
from udp_relay import BoundDatagramRelay



def quic_probe(interface, address, name, timeout, log_path, openssl=None):
    started = time.monotonic()
    binary = openssl or OPENSSL
    with BoundDatagramRelay(interface, address) as relay:
        command = [binary, "s_client", "-quic", "-alpn", "h3", "-brief",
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
    with open_private(log_path, "x") as log:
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
    parser.add_argument("--primary-ip", default=SERVER_IP,
                        help="Primary server IPv4 (env: OUTPOST_PRIMARY_IP)")
    parser.add_argument("--primary-host", default=SERVER_NAME,
                        help="Primary server hostname (env: OUTPOST_PRIMARY_HOST)")
    parser.add_argument("--secondary-ip", default=SECONDARY_IP,
                        help="Secondary server IPv4 (env: OUTPOST_SECONDARY_IP)")
    parser.add_argument("--secondary-host", default=SECONDARY_NAME,
                        help="Secondary server hostname (env: OUTPOST_SECONDARY_HOST)")
    parser.add_argument("--openssl", default=OPENSSL,
                        help="Path to openssl binary (env: OUTPOST_OPENSSL)")
    parser.add_argument("--timeout", type=float, default=4)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    try:
        primary_ip = str(ipaddress.IPv4Address(args.primary_ip))
        secondary_ip = str(ipaddress.IPv4Address(args.secondary_ip))
    except ValueError as error:
        parser.error(f"Invalid server IP: {error}")
    endpoints = build_endpoints(primary_ip, args.primary_host,
                                secondary_ip, args.secondary_host)
    args.output_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    with open_private(args.output_dir / "quic.jsonl", "x") as output:
        for label, (address, name) in endpoints.items():
            result = quic_probe(socket.if_nametoindex(args.interface), address, name,
                                args.timeout, args.output_dir / (label + "-quic.log"),
                                openssl=args.openssl)
            line = json.dumps({"endpoint": label, "address": address, "result": result})
            output.write(line + "\n")
            output.flush()
            print(line, flush=True)


if __name__ == "__main__":
    main()
