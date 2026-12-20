#!/usr/bin/env python3
"""Record bounded comparisons and capture the first observed failure locally."""

import argparse
import concurrent.futures
import datetime
import json
import socket
import subprocess
import sys
import time
from pathlib import Path

from compare import health
from path_probe import ENDPOINTS, plain_probe, tls_probe
from probe import inspect_network
from quic_probe import quic_probe


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--interface", default="en0")
    parser.add_argument("--seconds", type=int, default=300)
    parser.add_argument("--interval", type=float, default=15)
    parser.add_argument("--source-file", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--capture-ssh-route", choices=("local-proxy", "secondary"),
                        default="secondary")
    args = parser.parse_args()
    if not 15 <= args.seconds <= 1800 or args.interval < 10:
        parser.error("Use 15–1800 seconds and an interval of at least 10 seconds")
    interface = socket.if_nametoindex(args.interface)
    args.output_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    deadline = time.monotonic() + args.seconds
    captures = []
    capture_triggered = False
    with (args.output_dir / "watch.jsonl").open("x") as output:
        Path(output.name).chmod(0o600)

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
                    for label, (address, name) in ENDPOINTS.items():
                        prefix = f"{cycle:04d}-{label}"
                        jobs[label + "-tls"] = pool.submit(
                            tls_probe, interface, address, name, "tls1_3", name, 0, 3,
                            args.output_dir / (prefix + "-tls.log"))
                        jobs[label + "-quic"] = pool.submit(
                            quic_probe, interface, address, name, 3,
                            args.output_dir / (prefix + "-quic.log"))
                    jobs["gateway"] = pool.submit(
                        plain_probe, interface, "192.168.31.1", "192.168.31.1",
                        80, "http", 2)
                    for name in ("Hysteria 2", "VLESS XHTTP", "VLESS gRPC"):
                        jobs["active-" + name] = pool.submit(health, name)
                    results = {name: future.result() for name, future in jobs.items()}
                    failures = [name for name, result in results.items()
                                if not (result.get("verified") if name.endswith(("-tls", "-quic"))
                                        else result.get("ok") if name == "gateway"
                                        else result.get("result", {}).get("delay", 0) > 0)]
                    record("sample", {"cycle": cycle, "failures": failures,
                                      "results": results})
                    print(json.dumps({"cycle": cycle, "failures": failures}), flush=True)
                    primary_failed = any(name.startswith("primary-") for name in failures)
                    if primary_failed and not capture_triggered:
                        capture_triggered = True
                        record("failure-network", {"network": inspect_network(args.interface)})
                        log = (args.output_dir / "capture-run.log").open("x")
                        Path(log.name).chmod(0o600)
                        command = [sys.executable, str(Path(__file__).with_name("capture_server.py")),
                                   "--source-file", str(args.source_file),
                                   "--output-prefix", str(args.output_dir / "failure-capture"),
                                   "--seconds", "45", "--protocol", "tcp",
                                   "--ssh-route", args.capture_ssh_route]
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
