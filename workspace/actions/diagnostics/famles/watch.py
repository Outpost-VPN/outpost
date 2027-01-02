#!/usr/bin/env python3
"""Record bounded comparisons and capture the first observed failure locally."""

import argparse
import concurrent.futures
import datetime
import ipaddress
import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
from pathlib import Path

from compare import DEFAULT_CONTROLLER, health, list_proxies
from path_probe import (OPENSSL, SECONDARY_IP, SECONDARY_NAME, build_endpoints,
                        plain_probe, tls_probe)
from probe import SERVER_IP, SERVER_NAME, inspect_network, open_private
from quic_probe import quic_probe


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
    parser.add_argument("--gateway", default=os.environ.get("OUTPOST_GATEWAY") or None,
                        help="Optional LAN gateway IPv4 for reachability probe (env: OUTPOST_GATEWAY)")
    parser.add_argument("--controller", default=DEFAULT_CONTROLLER,
                        help="Proxy controller base URL (env: OUTPOST_CONTROLLER)")
    parser.add_argument("--openssl", default=OPENSSL,
                        help="Path to openssl binary (env: OUTPOST_OPENSSL)")
    parser.add_argument("--remote-interface", default=os.environ.get("OUTPOST_REMOTE_INTERFACE") or None,
                        help="Remote NIC passed to capture_server.py (env: OUTPOST_REMOTE_INTERFACE)")
    parser.add_argument("--local-proxy", default=os.environ.get("OUTPOST_LOCAL_PROXY") or None,
                        help="Local SOCKS5 proxy passed to capture_server.py (env: OUTPOST_LOCAL_PROXY)")
    parser.add_argument("--seconds", type=int, default=300)
    parser.add_argument("--interval", type=float, default=15)
    parser.add_argument("--source-file", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--capture-ssh-route", choices=("local-proxy", "secondary"),
                        default="secondary")
    args = parser.parse_args()
    if not 15 <= args.seconds <= 1800 or args.interval < 10:
        parser.error("Use 15–1800 seconds and an interval of at least 10 seconds")
    try:
        primary_ip = str(ipaddress.IPv4Address(args.primary_ip))
        secondary_ip = str(ipaddress.IPv4Address(args.secondary_ip))
        gateway = str(ipaddress.IPv4Address(args.gateway)) if args.gateway else None
    except ValueError as error:
        parser.error(f"Invalid IP address: {error}")
    endpoints = build_endpoints(primary_ip, args.primary_host,
                                secondary_ip, args.secondary_host)
    interface = socket.if_nametoindex(args.interface)
    args.output_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    deadline = time.monotonic() + args.seconds
    captures = []
    capture_triggered = False
    with open_private(args.output_dir / "watch.jsonl", "x") as output:

        def record(kind, data):
            entry = {"time": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                     "kind": kind, **data}
            output.write(json.dumps(entry) + "\n")
            output.flush()

        record("start", {"seconds": args.seconds, "interval": args.interval,
                         "network": inspect_network(args.interface)})
        try:
            cycle = 0
            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                while time.monotonic() < deadline:
                    started = time.monotonic()
                    cycle += 1
                    jobs = {}
                    for label, (address, name) in endpoints.items():
                        prefix = f"{cycle:04d}-{label}"
                        jobs[label + "-tls"] = pool.submit(
                            tls_probe, interface, address, name, "tls1_3", name, 0, 3,
                            args.output_dir / (prefix + "-tls.log"), openssl=args.openssl)
                        jobs[label + "-quic"] = pool.submit(
                            quic_probe, interface, address, name, 3,
                            args.output_dir / (prefix + "-quic.log"), openssl=args.openssl)
                    if gateway:
                        jobs["gateway"] = pool.submit(
                            plain_probe, interface, gateway, gateway, 80, "http", 2)
                    try:
                        proxy_names = list_proxies(args.controller)
                        proxy_error = None
                    except (OSError, ValueError, urllib.error.URLError) as error:
                        proxy_names = []
                        proxy_error = str(error)
                    for name in proxy_names:
                        jobs["active-" + name] = pool.submit(health, name, args.controller)
                    results = {name: future.result() for name, future in jobs.items()}
                    if proxy_error is not None:
                        results["proxy-discovery"] = {"ok": False, "error": proxy_error}
                    failures = [name for name, result in results.items()
                                if not (result.get("verified") if name.endswith(("-tls", "-quic"))
                                        else result.get("ok") if name in ("gateway", "proxy-discovery")
                                        else result.get("result", {}).get("delay", 0) > 0)]
                    record("sample", {"cycle": cycle, "failures": failures,
                                      "results": results})
                    print(json.dumps({"cycle": cycle, "failures": failures}), flush=True)
                    primary_failed = any(name.startswith("primary-") for name in failures)
                    if primary_failed and not capture_triggered:
                        capture_triggered = True
                        record("failure-network", {"network": inspect_network(args.interface)})
                        log = open_private(args.output_dir / "capture-run.log", "x")
                        command = [sys.executable, str(Path(__file__).with_name("capture_server.py")),
                                   "--source-file", str(args.source_file),
                                   "--output-prefix", str(args.output_dir / "failure-capture"),
                                   "--primary-ip", primary_ip,
                                   "--secondary-ip", secondary_ip,
                                   "--local-interface", args.interface,
                                   "--seconds", "45", "--protocol", "tcp",
                                   "--ssh-route", args.capture_ssh_route]
                        if args.remote_interface:
                            command += ["--remote-interface", args.remote_interface]
                        if args.local_proxy:
                            command += ["--local-proxy", args.local_proxy]
                        process = subprocess.Popen(command, stdout=log, stderr=log)
                        captures.append((process, log))
                        record("capture-started", {"cycle": cycle, "seconds": 45})
                    remaining = min(deadline - time.monotonic(),
                                    args.interval - (time.monotonic() - started))
                    if remaining > 0:
                        time.sleep(remaining)
        finally:
            for process, log in captures:
                try:
                    code = process.wait(timeout=60)
                except subprocess.TimeoutExpired:
                    process.kill()
                    code = process.wait()
                finally:
                    log.close()
                record("capture-exit", {"exit": code})
            record("complete", {"cycles": cycle, "failure_observed": capture_triggered,
                                "network": inspect_network(args.interface)})
    print(json.dumps({"completed": True, "cycles": cycle,
                      "failure_observed": capture_triggered}), flush=True)


if __name__ == "__main__":
    main()
