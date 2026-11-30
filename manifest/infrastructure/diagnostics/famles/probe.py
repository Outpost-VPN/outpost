#!/usr/bin/env python3
"""Probe one macOS uplink without changing routes or the active VPN."""

import argparse
import datetime
import json
import platform
import socket
import ssl
import subprocess
import time
from pathlib import Path


SERVER_IP = "82.26.151.201"
SERVER_NAME = "outpost.semenova.icu"
IP_BOUND_IF = 25  # macOS: bind both destination routing and source interface.
TARGETS = (
    ("outpost-https", SERVER_IP, 443, SERVER_NAME, "/readyz"),
    ("outpost-alt-https", SERVER_IP, 8443, SERVER_NAME, "/msx/start.json"),
    ("control-https", "1.1.1.1", 443, "one.one.one.one", "/cdn-cgi/trace"),
    ("outpost-ssh", SERVER_IP, 22, None, None),
)


def connect_bound(interface_index, address, port, timeout):
    connection = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        connection.settimeout(timeout)
        connection.setsockopt(socket.IPPROTO_IP, IP_BOUND_IF, interface_index)
        connection.connect((address, port))
        return connection
    except BaseException:
        connection.close()
        raise


def inspect_network(interface):
    commands = (
        ["ifconfig", interface],
        ["route", "-n", "get", "-ifscope", interface, "default"],
        ["scutil", "--nwi"],
    )
    return {
        " ".join(command): subprocess.run(
            command, capture_output=True, text=True, check=False
        ).stdout.strip()
        for command in commands
    }


def probe(interface_index, target, timeout):
    name, address, port, hostname, path = target
    result = {"target": name, "address": address, "port": port, "stage": "tcp"}
    started = time.monotonic()
    connection = None
    try:
        connection = connect_bound(interface_index, address, port, timeout)
        result["local_address"] = connection.getsockname()[0]
        result["tcp_ms"] = round((time.monotonic() - started) * 1000)
        if hostname:
            result["stage"] = "tls"
            context = ssl.create_default_context()
            context.set_alpn_protocols(["http/1.1"])
            connection = context.wrap_socket(connection, server_hostname=hostname)
            result["tls_ms"] = round((time.monotonic() - started) * 1000)
            result["tls_version"] = connection.version()
            result["stage"] = "http"
            connection.sendall(
                f"GET {path} HTTP/1.1\r\nHost: {hostname}\r\n"
                "Connection: close\r\n\r\n".encode()
            )
            response = connection.recv(4096)
            result["response"] = response.split(b"\r\n", 1)[0].decode(
                "ascii", errors="replace"
            )
            result["ok"] = result["response"].startswith("HTTP/")
        else:
            result["stage"] = "ssh-banner"
            result["response"] = connection.recv(256).decode(
                "ascii", errors="replace"
            ).strip()
            result["ok"] = result["response"].startswith("SSH-")
    except (OSError, ssl.SSLError) as error:
        result.update(ok=False, error_type=type(error).__name__, error=str(error))
    finally:
        if connection is not None:
            connection.close()
    result["total_ms"] = round((time.monotonic() - started) * 1000)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--interface", required=True)
    parser.add_argument("--label", required=True)
    parser.add_argument("--attempts", type=int, default=2, choices=range(1, 6))
    parser.add_argument("--timeout", type=float, default=6)
    parser.add_argument("--output", type=Path, required=True)
    arguments = parser.parse_args()
    if platform.system() != "Darwin":
        parser.error("IP_BOUND_IF probes require macOS")
    interface_index = socket.if_nametoindex(arguments.interface)
    report = {
        "time": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "label": arguments.label,
        "interface": arguments.interface,
        "ssl_library": ssl.OPENSSL_VERSION,
        "network_before": inspect_network(arguments.interface),
        "results": [],
    }
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(1, arguments.attempts + 1):
        for target in TARGETS:
            result = probe(interface_index, target, arguments.timeout)
            result["attempt"] = attempt
            report["results"].append(result)
            print(json.dumps(result), flush=True)
    report["network_after"] = inspect_network(arguments.interface)
    arguments.output.write_text(json.dumps(report, indent=2) + "\n")
    arguments.output.chmod(0o600)
    print(f"Saved: {arguments.output}")


if __name__ == "__main__":
    main()
