#!/usr/bin/env python3
"""Save one bounded comparison; keep routes, profiles, and the VPN unchanged."""

import argparse
import concurrent.futures
import datetime
import ipaddress
import json
import os
import signal
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from probe import SERVER_IP, TARGETS, inspect_network, probe


def ssh_transfer(config, log_path):
    """Check a fresh authenticated session and bulk transfer, without SOCKS."""
    command = [
        "ssh", "-vv", "-T", "-F", str(config),
        "-o", "ClearAllForwardings=yes", "outpost-socks",
        "dd if=/dev/zero bs=65536 count=8 status=none",
    ]
    started = time.monotonic()
    timed_out = False
    descriptor = os.open(log_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w") as log, tempfile.TemporaryFile() as payload:
        process = subprocess.Popen(
            command, stdout=payload, stderr=log, start_new_session=True)
        try:
            process.wait(timeout=20)
        except subprocess.TimeoutExpired:
            timed_out = True
            os.killpg(process.pid, signal.SIGKILL)
            process.wait()
        received = payload.tell()
    debug = log_path.read_text()
    stages = {
        "server-banner": "Remote protocol version",
        "key-exchange": "SSH2_MSG_NEWKEYS received",
        "authenticated": "Authenticated to ",
        "command-sent": "Sending command:",
    }
    return {
        "exit": process.returncode, "timeout": timed_out,
        "bytes": received, "expected_bytes": 524288,
        "ok": process.returncode == 0 and received == 524288,
        "seconds": round(time.monotonic() - started, 3),
        "stages": {name: marker in debug for name, marker in stages.items()},
        "private_log": str(log_path),
    }


def wait_for_network(interface, network, timeout, record):
    deadline = time.monotonic() + timeout
    previous = None
    record("waiting-for-network", {"network": str(network), "timeout": timeout})
    while time.monotonic() < deadline:
        result = subprocess.run(
            ["ipconfig", "getifaddr", interface], capture_output=True, text=True,
            timeout=3)
        address = result.stdout.strip() or None
        if address != previous:
            record("interface-address", {"interface": interface, "address": address})
            previous = address
        if address and ipaddress.ip_address(address) in network:
            return True
        time.sleep(1)
    record("network-wait-timeout", {"network": str(network)})
    return False


def health(name):
    query = urllib.parse.urlencode({
        "url": "https://www.gstatic.com/generate_204", "timeout": 5000,
    })
    url = "http://127.0.0.1:9090/proxies/" + urllib.parse.quote(name, safe="")
    try:
        with urllib.request.urlopen(url + "/delay?" + query, timeout=7) as response:
            return {"proxy": name, "result": json.load(response)}
    except urllib.error.HTTPError as error:
        return {"proxy": name, "http": error.code, "error": error.read().decode()}
    except OSError as error:
        return {"proxy": name, "error": str(error)}


def download(proxy_option, proxy_address):
    command = [
        "curl", "--silent", "--show-error", proxy_option, proxy_address,
        "--noproxy", "", "--max-time", "10", "-o", "/dev/null",
        "-w", "%{http_code} %{size_download} %{time_appconnect} "
        "%{time_starttransfer} %{time_total}",
        "https://speed.cloudflare.com/__down?bytes=524288",
    ]
    result = subprocess.run(command, capture_output=True, text=True, timeout=12)
    return {"exit": result.returncode, "metrics": result.stdout,
            "error": result.stderr.strip()}


def ssh_download(interface, log_path):
    with socket.socket() as reservation:
        reservation.bind(("127.0.0.1", 0))
        port = reservation.getsockname()[1]
    command = [
        "ssh", "-N", "-T", "-B", interface, "-D", f"127.0.0.1:{port}",
        "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
        "-o", "ConnectTimeout=7", "-o", "ExitOnForwardFailure=yes",
        "-o", "ControlMaster=no", "-o", "ControlPath=none",
        "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=2",
        f"root@{SERVER_IP}",
    ]
    with log_path.open("w") as log:
        log_path.chmod(0o600)
        process = subprocess.Popen(command, stdout=log, stderr=log)
        try:
            deadline = time.monotonic() + 9
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    return {"error": "SSH exited; see the private SSH log"}
                try:
                    with socket.create_connection(("127.0.0.1", port), timeout=.1):
                        break
                except OSError:
                    time.sleep(.1)
            else:
                return {"error": "SSH did not open its local listener in 9 seconds"}
            return download("--socks5-hostname", f"127.0.0.1:{port}")
        finally:
            process.terminate()
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--interface", default="en0")
    parser.add_argument("--socks-address", help="Check an existing SSH SOCKS listener")
    parser.add_argument("--ssh-config", type=Path,
                        help="Check a fresh outpost-socks session with this SSH config")
    parser.add_argument("--wait-for-network", type=ipaddress.ip_network,
                        help="Wait for the interface to receive an address in this subnet")
    parser.add_argument("--wait-timeout", type=float, default=300)
    parser.add_argument("--output", type=Path, required=True)
    arguments = parser.parse_args()
    interface_index = socket.if_nametoindex(arguments.interface)
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    with arguments.output.open("x") as output:
        arguments.output.chmod(0o600)

        def record(kind, data):
            entry = {"time": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                     "kind": kind, "data": data}
            output.write(json.dumps(entry) + "\n")
            output.flush()
            print(json.dumps(entry), flush=True)

        if arguments.wait_for_network and not wait_for_network(
                arguments.interface, arguments.wait_for_network,
                arguments.wait_timeout, record):
            return
        record("network-before", inspect_network(arguments.interface))
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            for result in pool.map(lambda target: probe(interface_index, target, 4), TARGETS):
                record("direct", result)
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            for result in pool.map(health, ["Hysteria 2", "VLESS XHTTP", "VLESS gRPC"]):
                record("transport", result)
        if arguments.ssh_config:
            record("fresh-ssh-transfer", ssh_transfer(
                arguments.ssh_config, arguments.output.with_suffix(".ssh-debug.log")))
        record("current-proxy-download", download("--proxy", "http://127.0.0.1:7890"))
        if arguments.socks_address:
            record("ssh-download", download("--socks5-hostname", arguments.socks_address))
        else:
            record("ssh-download", ssh_download(
                arguments.interface, arguments.output.with_suffix(".ssh.log")))
        record("network-after", inspect_network(arguments.interface))


if __name__ == "__main__":
    main()
