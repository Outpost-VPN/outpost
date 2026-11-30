#!/usr/bin/env python3
"""Run the bounded peer capture on the first VPS through the working local proxy."""

import argparse
import ipaddress
import json
import shlex
import subprocess
import time
from pathlib import Path

from probe import SERVER_IP
from path_probe import ENDPOINTS


def capture_ports(value):
    try:
        values = sorted(set(int(port) for port in value.split(',')))
        if not values or any(port < 1 or port > 65535 for port in values):
            raise ValueError
        return ','.join(map(str, values))
    except ValueError:
        raise argparse.ArgumentTypeError('Expected comma-separated ports in 1–65535')


def ssh_command(remote_command, route="local-proxy", address=SERVER_IP):
    """Reach a diagnostic host with shared host checks and an explicit route."""
    options = [
        "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
        "-o", "HostKeyAlgorithms=ssh-ed25519", "-o", "ConnectTimeout=8",
        "-o", "ControlMaster=no", "-o", "ControlPath=none",
    ]
    proxy = "/usr/bin/nc -X 5 -x 127.0.0.1:7890 %h %p"
    if route == "en0":
        proxy = "/usr/bin/nc -4 -b en0 -G 5 %h %p"
    elif route == "secondary":
        secondary = ENDPOINTS["secondary"][0]
        proxy = shlex.join([
            "ssh", "-T", *options, "-o",
            f"ProxyCommand=/usr/bin/nc -4 -b en0 -G 5 {secondary} 22",
            "-W", "%h:%p", "root@" + secondary,
        ])
    return [
        "ssh", "-T", *options, "-o", "ProxyCommand=" + proxy,
        "root@" + address, remote_command,
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-file", type=Path, required=True)
    parser.add_argument("--output-prefix", type=Path, required=True)
    parser.add_argument("--seconds", type=int, default=90, choices=range(1, 301))
    parser.add_argument("--ssh-route", choices=("local-proxy", "secondary"),
                        default="local-proxy")
    parser.add_argument("--protocol", choices=("tcp", "udp", "both"), default="both")
    parser.add_argument("--ports", type=capture_ports,
                        help="Capture selected listener ports instead of the historical defaults")
    arguments = parser.parse_args()
    peer = str(ipaddress.IPv4Address(json.loads(arguments.source_file.read_text())["client_ip"]))
    capture_path = arguments.output_prefix.with_suffix(".pcap")
    log_path = arguments.output_prefix.with_suffix(".log")
    remote = ['python3', '-', peer, str(arguments.seconds), 'ens1', arguments.protocol]
    if arguments.ports:
        remote.append(arguments.ports)
    command = ssh_command(shlex.join(remote), arguments.ssh_route)
    with capture_path.open("xb") as capture, log_path.open("x") as log:
        capture_path.chmod(0o600)
        log_path.chmod(0o600)
        process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=capture, stderr=log)
        try:
            process.stdin.write(Path(__file__).with_name("capture_peer.py").read_bytes())
            process.stdin.close()
            deadline = time.monotonic() + 8
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    raise RuntimeError(f"Remote capture exited; inspect {log_path}")
                if "capture-ready" in log_path.read_text():
                    print(f"Capture ready, bounded to {arguments.seconds} seconds", flush=True)
                    break
                time.sleep(.1)
            else:
                raise RuntimeError("Remote capture did not become ready")
            result = process.wait(timeout=arguments.seconds + 15)
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
    print({"capture_exit": result, "bytes": capture_path.stat().st_size})


if __name__ == "__main__":
    main()
