#!/usr/bin/env python3
"""Compare protocol stages over one physical interface, without changing VPN state."""

import argparse
import contextlib
import datetime
import ipaddress
import json
import os
import select
import shutil
import socket
import subprocess
import threading
import time
from pathlib import Path

from probe import SERVER_IP, SERVER_NAME, connect_bound, inspect_network, open_private


DEFAULT_SECONDARY_IP = "198.51.100.1"  # RFC 5737 TEST-NET-2 placeholder.
DEFAULT_SECONDARY_NAME = "secondary.example"  # RFC 2606 placeholder.
SECONDARY_IP = os.environ.get("OUTPOST_SECONDARY_IP") or DEFAULT_SECONDARY_IP
SECONDARY_NAME = os.environ.get("OUTPOST_SECONDARY_HOST") or DEFAULT_SECONDARY_NAME


def build_endpoints(primary_ip=SERVER_IP, primary_name=SERVER_NAME,
                    secondary_ip=SECONDARY_IP, secondary_name=SECONDARY_NAME):
    return {
        "primary": (primary_ip, primary_name),
        "secondary": (secondary_ip, secondary_name),
    }


def resolve_openssl():
    """Locate openssl via OUTPOST_OPENSSL env var, PATH, or default command name."""
    return os.environ.get("OUTPOST_OPENSSL") or shutil.which("openssl") or "openssl"


ENDPOINTS = build_endpoints()
OPENSSL = resolve_openssl()


class BoundRelay:
    """Give a native TLS process a TCP connection owned by the selected uplink."""

    def __init__(self, interface, address, port, timeout, fragment=0, connector=None):
        self.interface = interface
        self.address = address
        self.port = port
        self.timeout = timeout
        self.fragment = fragment
        self.connector = connector or connect_bound
        self.stop = threading.Event()
        self.stats = {"client_bytes": 0, "server_bytes": 0}

    def __enter__(self):
        self.listener = socket.socket()
        self.listener.bind(("127.0.0.1", 0))
        self.listener.listen(1)
        self.listener.settimeout(self.timeout)
        self.local_port = self.listener.getsockname()[1]
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()
        return self

    def run(self):
        try:
            with self.listener.accept()[0] as client, self.connector(
                    self.interface, self.address, self.port, self.timeout) as remote:
                self.stats["local_address"], self.stats["source_port"] = remote.getsockname()
                remote.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                sockets = [client, remote]
                first = True
                while sockets and not self.stop.is_set():
                    ready, _, _ = select.select(sockets, [], [], .1)
                    for source in ready:
                        destination = remote if source is client else client
                        data = source.recv(65536)
                        if not data:
                            sockets.remove(source)
                            with contextlib.suppress(OSError):
                                destination.shutdown(socket.SHUT_WR)
                            continue
                        key = "client_bytes" if source is client else "server_bytes"
                        self.stats[key] += len(data)
                        if source is client and first and self.fragment:
                            self.stats["first_client_write"] = len(data)
                            for offset in range(0, len(data), self.fragment):
                                destination.sendall(data[offset:offset + self.fragment])
                                time.sleep(.02)
                        else:
                            destination.sendall(data)
                        if source is client:
                            first = False
        except OSError as error:
            self.stats["relay_error"] = str(error)

    def __exit__(self, *unused):
        self.stop.set()
        self.listener.close()
        self.thread.join(timeout=self.timeout + 1)


def plain_probe(interface, address, name, port, protocol, timeout):
    started = time.monotonic()
    result = {"stage": "tcp", "received": 0}
    try:
        with connect_bound(interface, address, port, timeout) as connection:
            result["local_address"], result["source_port"] = connection.getsockname()
            result["tcp_ms"] = round((time.monotonic() - started) * 1000)
            if protocol == "ssh":
                result["stage"] = "ssh-banner"
                banner = connection.recv(4096)
                result["banner"] = banner.split(b"\n", 1)[0].decode(errors="replace").strip()
                connection.sendall(b"SSH-2.0-OutpostProbe\r\n")
                result["stage"] = "ssh-server-kex"
                data = connection.recv(4096)
                result["received"] = len(data)
                result["packet_length"] = int.from_bytes(data[:4], "big") if len(data) >= 4 else None
                result["ok"] = len(data) >= 6 and data[5] == 20
            else:
                result["stage"] = "http"
                request = f"GET /readyz HTTP/1.1\r\nHost: {name}\r\nConnection: close\r\n\r\n"
                connection.sendall(request.encode())
                data = connection.recv(4096)
                result["received"] = len(data)
                result["response"] = data.split(b"\r\n", 1)[0].decode(errors="replace")
                result["ok"] = data.startswith(b"HTTP/")
    except OSError as error:
        result.update(ok=False, error_type=type(error).__name__, error=str(error))
    result["total_ms"] = round((time.monotonic() - started) * 1000)
    return result


def tls_probe(interface, address, name, version, sni, fragment, timeout, log_path, port=443,
              connector=None, openssl=None):
    started = time.monotonic()
    timed_out = False
    binary = openssl or OPENSSL
    with BoundRelay(interface, address, port, timeout, fragment, connector) as relay:
        command = [binary, "s_client", "-connect", f"127.0.0.1:{relay.local_port}",
                   "-brief", "-ign_eof", "-verify_return_error", "-verify_hostname", name,
                   "-alpn", "http/1.1", "-" + version]
        command += ["-servername", sni] if sni else ["-noservername"]
        process = subprocess.Popen(command, stdin=subprocess.PIPE,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        request = f"GET /readyz HTTP/1.1\r\nHost: {name}\r\nConnection: close\r\n\r\n"
        try:
            stdout, stderr = process.communicate(request.encode(), timeout=timeout + 1)
        except subprocess.TimeoutExpired:
            timed_out = True
            process.kill()
            stdout, stderr = process.communicate()
    text = stderr.decode(errors="replace")
    with open_private(log_path, "x") as output:
        output.write(text)
    return {
        "exit": process.returncode, "timeout": timed_out,
        "tls_established": "Protocol version:" in text,
        "verified": "Verification: OK" in text,
        "verification_error": next((line for line in text.splitlines()
                                    if line.startswith("verify error:")), None),
        "response": stdout.split(b"\r\n", 1)[0].decode(errors="replace"),
        "relay": relay.stats, "seconds": round(time.monotonic() - started, 3),
        "private_log": str(log_path),
    }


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
    parser.add_argument("--phase", choices=("baseline", "tls-variants"), required=True)
    parser.add_argument("--timeout", type=float, default=4)
    parser.add_argument("--output-dir", type=Path, required=True)
    arguments = parser.parse_args()
    try:
        primary_ip = str(ipaddress.IPv4Address(arguments.primary_ip))
        secondary_ip = str(ipaddress.IPv4Address(arguments.secondary_ip))
    except ValueError as error:
        parser.error(f"Invalid server IP: {error}")
    endpoints = build_endpoints(primary_ip, arguments.primary_host,
                                secondary_ip, arguments.secondary_host)
    interface = socket.if_nametoindex(arguments.interface)
    arguments.output_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    if arguments.phase == "baseline":
        cases = [(server, kind, None, None, 0)
                 for kind in ("http-80", "http-443", "ssh", "tls1_2", "tls1_3")
                 for server in endpoints]
    else:
        cases = [
            ("primary", "tls1_3", "none", None, 0),
            ("secondary", "tls1_3", "none", None, 0),
            ("primary", "tls1_3", "other", endpoints["secondary"][1], 0),
            ("secondary", "tls1_3", "other", endpoints["primary"][1], 0),
            ("primary", "tls1_2", "none", None, 0),
            ("primary", "tls1_3", "fragment-64", endpoints["primary"][1], 64),
        ]
    report = arguments.output_dir / (arguments.phase + ".jsonl")
    with open_private(report, "x") as output:

        def record(data):
            entry = {"time": datetime.datetime.now(datetime.timezone.utc).isoformat(), **data}
            line = json.dumps(entry)
            output.write(line + "\n")
            output.flush()
            print(line, flush=True)

        record({"kind": "network-before", "network": inspect_network(arguments.interface)})
        for server, kind, variant, sni, fragment in cases:
            address, name = endpoints[server]
            case = f"{server}-{kind}-{variant or 'default'}"
            if kind.startswith("tls"):
                result = tls_probe(interface, address, name, kind,
                                   name if variant is None else sni, fragment,
                                   arguments.timeout, arguments.output_dir / (case + ".log"),
                                   openssl=arguments.openssl)
            else:
                port = 22 if kind == "ssh" else int(kind.split("-")[1])
                result = plain_probe(interface, address, name, port, kind, arguments.timeout)
            record({"case": case, "address": address, "result": result})
        record({"kind": "network-after", "network": inspect_network(arguments.interface)})


if __name__ == "__main__":
    main()
