#!/usr/bin/env python3
"""Run the bounded peer capture on the first VPS through the working local proxy."""

import argparse
import ipaddress
import json
import os
import shlex
import subprocess
import time
from pathlib import Path

from probe import SERVER_IP, open_private
from path_probe import ENDPOINTS


DEFAULT_REMOTE_INTERFACE = os.environ.get("OUTPOST_REMOTE_INTERFACE") or "eth0"
DEFAULT_LOCAL_PROXY = os.environ.get("OUTPOST_LOCAL_PROXY") or "127.0.0.1:7890"
DEFAULT_LOCAL_INTERFACE = os.environ.get("OUTPOST_LOCAL_INTERFACE") or "en0"


def capture_ports(value):
    try:
        values = sorted(set(int(port) for port in value.split(',')))
        if not values or any(port < 1 or port > 65535 for port in values):
            raise ValueError
        return ','.join(map(str, values))
    except ValueError:
        raise argparse.ArgumentTypeError('Expected comma-separated ports in 1–65535')


def ssh_command(remote_command, route="local-proxy", address=None,
                local_proxy=None, local_interface=None, secondary_address=None):
    """Reach a diagnostic host with shared host checks and an explicit route."""
    target = address or SERVER_IP
    proxy_addr = local_proxy or DEFAULT_LOCAL_PROXY
    interface = local_interface or DEFAULT_LOCAL_INTERFACE
    secondary = secondary_address or ENDPOINTS["secondary"][0]
    options = [
        "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
        "-o", "HostKeyAlgorithms=ssh-ed25519", "-o", "ConnectTimeout=8",
        "-o", "ControlMaster=no", "-o", "ControlPath=none",
    ]
    proxy = shlex.join(["/usr/bin/nc", "-X", "5", "-x", proxy_addr, "%h", "%p"])
    if route in ("direct", "en0", interface):
        proxy = shlex.join(["/usr/bin/nc", "-4", "-b", interface, "-G", "5", "%h", "%p"])
    elif route == "secondary":
        nc_cmd = shlex.join(["/usr/bin/nc", "-4", "-b", interface, "-G", "5", secondary, "22"])
        proxy = shlex.join([
            "ssh", "-T", *options, "-o",
            f"ProxyCommand={nc_cmd}",
            "-W", "%h:%p", "root@" + secondary,
        ])
    return [
        "ssh", "-T", *options, "-o", "ProxyCommand=" + proxy,
        "root@" + target, remote_command,
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-file", type=Path, required=True)
    parser.add_argument("--output-prefix", type=Path, required=True)
    parser.add_argument("--primary-ip", default=SERVER_IP,
                        help="Primary server IPv4 (env: OUTPOST_PRIMARY_IP)")
    parser.add_argument("--secondary-ip", default=ENDPOINTS["secondary"][0],
                        help="Secondary jump host IPv4 (env: OUTPOST_SECONDARY_IP)")
    parser.add_argument("--remote-interface", default=DEFAULT_REMOTE_INTERFACE,
                        help="Remote NIC to capture on (env: OUTPOST_REMOTE_INTERFACE)")
    parser.add_argument("--local-proxy", default=DEFAULT_LOCAL_PROXY,
                        help="Local SOCKS5 proxy host:port (env: OUTPOST_LOCAL_PROXY)")
    parser.add_argument("--local-interface", default=DEFAULT_LOCAL_INTERFACE,
                        help="Local interface for direct/jump SSH (env: OUTPOST_LOCAL_INTERFACE)")
    parser.add_argument("--seconds", type=int, default=90, choices=range(1, 301))
    parser.add_argument("--ssh-route", choices=("local-proxy", "secondary"),
                        default="local-proxy")
    parser.add_argument("--protocol", choices=("tcp", "udp", "both"), default="both")
    parser.add_argument("--ports", type=capture_ports,
                        help="Capture selected listener ports instead of the historical defaults")
    arguments = parser.parse_args()
    try:
        primary_ip = str(ipaddress.IPv4Address(arguments.primary_ip))
        secondary_ip = str(ipaddress.IPv4Address(arguments.secondary_ip))
    except ValueError as error:
        parser.error(f"Invalid server IP: {error}")
    peer = str(ipaddress.IPv4Address(json.loads(arguments.source_file.read_text())["client_ip"]))
    capture_path = arguments.output_prefix.with_suffix(".pcap")
    log_path = arguments.output_prefix.with_suffix(".log")
    remote = ['python3', '-', peer, str(arguments.seconds),
              arguments.remote_interface, arguments.protocol]
    if arguments.ports:
        remote.append(arguments.ports)
    command = ssh_command(
        shlex.join(remote),
        arguments.ssh_route,
        address=primary_ip,
        local_proxy=arguments.local_proxy,
        local_interface=arguments.local_interface,
        secondary_address=secondary_ip,
    )
    with open_private(capture_path, "xb") as capture, open_private(log_path, "x") as log:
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
