#!/usr/bin/env python3
"""Probe one macOS uplink without changing routes or the active VPN."""

import argparse
import datetime
import ipaddress
import json
import os
import platform
import socket
import ssl
import subprocess
import time
from pathlib import Path


DEFAULT_SERVER_IP = "192.0.2.1"  # RFC 5737 TEST-NET-1 placeholder.
DEFAULT_SERVER_NAME = "primary.example"  # RFC 2606 placeholder.
SERVER_IP = os.environ.get("OUTPOST_PRIMARY_IP") or DEFAULT_SERVER_IP
SERVER_NAME = os.environ.get("OUTPOST_PRIMARY_HOST") or DEFAULT_SERVER_NAME
IP_BOUND_IF = 25  # macOS: bind both destination routing and source interface.


def build_targets(server_ip=SERVER_IP, server_name=SERVER_NAME):
    return (
        ("outpost-https", server_ip, 443, server_name, "/readyz"),
        ("outpost-alt-https", server_ip, 8443, server_name, "/msx/start.json"),
        ("control-https", "1.1.1.1", 443, "one.one.one.one", "/cdn-cgi/trace"),
        ("outpost-ssh", server_ip, 22, None, None),
    )


def open_private(path, mode="x", encoding="utf-8"):
    """Open a file with 0o600 permissions atomically to avoid chmod TOCTOU."""
    flags = os.O_CREAT
    if "b" in mode:
        flags |= getattr(os, "O_BINARY", 0)
    if "x" in mode:
        flags |= os.O_EXCL | os.O_WRONLY
    elif "w" in mode:
        flags |= os.O_TRUNC | os.O_WRONLY
    elif "a" in mode:
        flags |= os.O_APPEND | os.O_WRONLY
    else:
        raise ValueError(f"Unsupported private file mode: {mode}")
    descriptor = os.open(path, flags, 0o600)
    if "b" in mode:
        return os.fdopen(descriptor, mode)
    return os.fdopen(descriptor, mode, encoding=encoding)


TARGETS = build_targets()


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
    parser.add_argument("--primary-ip", default=SERVER_IP,
                        help="Primary server IPv4 (env: OUTPOST_PRIMARY_IP)")
    parser.add_argument("--primary-host", default=SERVER_NAME,
                        help="Primary server hostname (env: OUTPOST_PRIMARY_HOST)")
    parser.add_argument("--attempts", type=int, default=2, choices=range(1, 6))
    parser.add_argument("--timeout", type=float, default=6)
    parser.add_argument("--output", type=Path, required=True)
    arguments = parser.parse_args()
    if platform.system() != "Darwin":
        parser.error("IP_BOUND_IF probes require macOS")
    try:
        primary_ip = str(ipaddress.IPv4Address(arguments.primary_ip))
    except ValueError as error:
        parser.error(f"Invalid --primary-ip: {error}")
    targets = build_targets(primary_ip, arguments.primary_host)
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
        for target in targets:
            result = probe(interface_index, target, arguments.timeout)
            result["attempt"] = attempt
            report["results"].append(result)
            print(json.dumps(result), flush=True)
    report["network_after"] = inspect_network(arguments.interface)
    with open_private(arguments.output, "w") as output:
        output.write(json.dumps(report, indent=2) + "\n")
    print(f"Saved: {arguments.output}")


if __name__ == "__main__":
    main()
