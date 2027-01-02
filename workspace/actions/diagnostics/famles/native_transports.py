#!/usr/bin/env python3
"""Test saved Outpost profiles with private SOCKS clients, without changing the VPN."""

import argparse
import contextlib
import copy
import datetime
import ipaddress
import json
import os
import socket
import ssl
import subprocess
import time
from pathlib import Path

import yaml

from capture_server import ssh_command
from compare import download
from path_probe import ENDPOINTS, SECONDARY_IP
from probe import SERVER_IP, SERVER_NAME, connect_bound, inspect_network, open_private
from workspace import NATIVE_TOOLS, ROOT


BINARIES = NATIVE_TOOLS
PROTOCOLS = {'hysteria2': 'mihomo', 'xhttp': 'mihomo', 'grpc': 'mihomo',
             'anytls': 'mihomo', 'trusttunnel': 'mihomo',
             'naive': 'sing-box', 'amneziawg': 'mihomo'}


def free_port():
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        return listener.getsockname()[1]


def wait_listener(process, port):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError('Private client exited; inspect its private log')
        try:
            with socket.create_connection(('127.0.0.1', port), timeout=.15):
                return
        except OSError:
            time.sleep(.05)
    raise TimeoutError('Private client did not open its loopback listener')


@contextlib.contextmanager
def child_process(command, log_path, environment=None):
    descriptor = os.open(log_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, 'w') as log:
        process = subprocess.Popen(command, stdout=log, stderr=log, env=environment)
        try:
            yield process
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


class NativeTransportProbe:
    def __init__(self, directory, interface, binaries,
                 primary_ip=SERVER_IP, secondary_ip=SECONDARY_IP):
        self.directory = directory
        self.interface = interface
        self.binaries = binaries
        self.primary_ip = primary_ip
        self.secondary_ip = secondary_ip
        self.profiles = {
            'mihomo': yaml.safe_load((directory / 'mihomo-modern.yaml').read_text()),
            'sing-box': json.loads((directory / 'sing-box-modern.json').read_text()),
        }

    def listener(self, protocol, profile=None):
        family = PROTOCOLS[protocol]
        profile = profile if profile is not None else self.profiles[family]
        candidates = profile['proxies' if family == 'mihomo' else 'outbounds']
        proxy_type = ('wireguard' if protocol == 'amneziawg' else
                      'vless' if protocol in ('xhttp', 'grpc') else protocol)
        proxy = copy.deepcopy(next(p for p in candidates if p['type'] == proxy_type
                                   and (protocol not in ('xhttp', 'grpc')
                                        or p.get('network') == protocol)))
        return proxy['port' if family == 'mihomo' else 'server_port'], proxy

    @contextlib.contextmanager
    def endpoint(self, path, port, directory):
        if path == 'direct':
            yield self.primary_ip, port
            return
        local_port = free_port()
        command = ssh_command('', 'direct', self.secondary_ip,
                              local_interface=self.interface,
                              secondary_address=self.secondary_ip)[:-1]
        command[1:1] = ['-N', '-L', f'127.0.0.1:{local_port}:{self.primary_ip}:{port}',
                        '-o', 'ExitOnForwardFailure=yes']
        with child_process(command, directory / 'control-ssh.log') as process:
            wait_listener(process, local_port)
            yield '127.0.0.1', local_port

    def client(self, protocol, proxy, path, host, port, socks_port, directory, upstream_socks=None):
        family = PROTOCOLS[protocol]
        proxy['server'] = host
        if family == 'mihomo':
            proxy['port'] = port
            if upstream_socks is not None:
                proxy.pop('interface-name', None)
                proxy['dialer-proxy'] = 'diagnostic-upstream'
            elif path == 'direct':
                proxy['interface-name'] = self.interface
            config = {'mixed-port': socks_port, 'bind-address': '127.0.0.1',
                      'allow-lan': False, 'mode': 'rule', 'log-level': 'warning',
                      'ipv6': False, 'tun': {'enable': False}, 'dns': {'enable': False},
                      'proxies': [proxy], 'rules': ['MATCH,' + proxy['name']]}
            if upstream_socks is not None:
                config['proxies'].append({'name': 'diagnostic-upstream', 'type': 'socks5',
                                          'server': '127.0.0.1', 'port': upstream_socks, 'udp': False})
            config_path = directory / 'client.yaml'
            with open_private(config_path, 'w') as output:
                output.write(yaml.safe_dump(config, allow_unicode=True))
            command = [str(self.binaries / 'mihomo'), '-d', str(directory), '-f', str(config_path)]
        else:
            proxy['server_port'] = port
            if upstream_socks is not None:
                proxy.pop('bind_interface', None)
                proxy['detour'] = 'diagnostic-upstream'
            elif path == 'direct':
                proxy['bind_interface'] = self.interface
            config = {'log': {'level': 'warn'},
                      'inbounds': [{'type': 'socks', 'listen': '127.0.0.1',
                                    'listen_port': socks_port}], 'outbounds': [proxy]}
            if upstream_socks is not None:
                config['outbounds'].append({'type': 'socks', 'tag': 'diagnostic-upstream',
                                           'server': '127.0.0.1', 'server_port': upstream_socks})
            config_path = directory / 'client.json'
            with open_private(config_path, 'w') as output:
                output.write(json.dumps(config))
            command = [str(self.binaries / 'sing-box'), 'run', '-c', str(config_path)]
        return command

    def run(self, protocol, path, attempt, upstream_socks=None):
        directory = self.directory / f'{protocol}-{path}-{attempt}'
        directory.mkdir(mode=0o700)
        port, proxy = self.listener(protocol)
        result = {'protocol': protocol, 'path': path, 'attempt': attempt,
                  'port': port, 'started_at': timestamp()}
        started = time.monotonic()
        try:
            result['stage'] = 'control-ssh' if path == 'via-secondary' else 'client-start'
            with self.endpoint(path, result['port'], directory) as endpoint:
                result['stage'] = 'client-start'
                socks_port = free_port()
                command = self.client(protocol, proxy, path, *endpoint, socks_port, directory,
                                      upstream_socks=upstream_socks)
                environment = {**os.environ, 'SAFE_PATHS': str(directory)}
                with child_process(command, directory / 'client.log', environment) as process:
                    wait_listener(process, socks_port)
                    for name, url, status in [('https', 'https://www.gstatic.com/generate_204', '204'),
                                              ('egress', 'https://api.ipify.org', '200')]:
                        result['stage'] = name
                        body = directory / (name + '.body')
                        os.close(os.open(body, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600))
                        request = subprocess.run(
                            ['curl', '--silent', '--show-error', '--noproxy', '',
                             '--socks5-hostname', f'127.0.0.1:{socks_port}',
                             '--connect-timeout', '6', '--max-time', '9',
                             '-o', str(body), '-w', '%{http_code}', url],
                            capture_output=True, text=True, timeout=11)
                        result[name] = {'exit': request.returncode,
                                        'http': request.stdout, 'bytes': body.stat().st_size}
                        if request.returncode or request.stdout != status:
                            result[name]['error'] = request.stderr.strip()
                            result['ok'] = False
                            break
                        if name == 'egress':
                            result['egress']['matches_primary'] = body.read_text().strip() == self.primary_ip
                            result['ok'] = result['egress']['matches_primary']
                    if result.get('ok'):
                        result['stage'] = 'download'
                        result['download'] = download('--socks5-hostname', f'127.0.0.1:{socks_port}')
        except (RuntimeError, OSError, subprocess.TimeoutExpired) as error:
            result.update(ok=False, error_type=type(error).__name__)
        result['seconds'] = round(time.monotonic() - started, 3)
        return result


def timestamp():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def tls_preflight(interface, port, server_ip=SERVER_IP, server_name=SERVER_NAME):
    result = {'kind': 'tls-preflight', 'port': port, 'started_at': timestamp()}
    started = time.monotonic()
    try:
        with connect_bound(socket.if_nametoindex(interface), server_ip, port, 5) as connection:
            result['source_port'] = connection.getsockname()[1]
            result['tcp_ms'] = round((time.monotonic() - started) * 1000)
            context = ssl.create_default_context()
            context.set_alpn_protocols(['h2', 'http/1.1'])
            with context.wrap_socket(connection, server_hostname=server_name) as secure:
                result.update(verified=True, tls=secure.version(), alpn=secure.selected_alpn_protocol())
    except (OSError, ssl.SSLError) as error:
        result.update(verified=False, error_type=type(error).__name__)
    result['seconds'] = round(time.monotonic() - started, 3)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, required=True)
    parser.add_argument('--interface', default='en0')
    parser.add_argument('--primary-ip', default=SERVER_IP,
                        help='Primary server IPv4 (env: OUTPOST_PRIMARY_IP)')
    parser.add_argument('--primary-host', default=SERVER_NAME,
                        help='Primary server hostname (env: OUTPOST_PRIMARY_HOST)')
    parser.add_argument('--secondary-ip', default=SECONDARY_IP,
                        help='Secondary jump host IPv4 (env: OUTPOST_SECONDARY_IP)')
    parser.add_argument('--expected-subnet', type=ipaddress.ip_network,
                        default=os.environ.get('OUTPOST_EXPECTED_SUBNET') or None,
                        help='Optional CIDR guard for the selected interface (env: OUTPOST_EXPECTED_SUBNET)')
    parser.add_argument('--binaries', type=Path, default=BINARIES)
    parser.add_argument('--attempts', type=int, choices=range(1, 6), default=2)
    parser.add_argument('--protocols', nargs='+', choices=PROTOCOLS,
                        default=['anytls', 'trusttunnel', 'naive'])
    parser.add_argument('--paths', nargs='+', choices=['direct', 'via-secondary'],
                        default=['via-secondary', 'direct'])
    arguments = parser.parse_args()
    try:
        primary_ip = str(ipaddress.IPv4Address(arguments.primary_ip))
        secondary_ip = str(ipaddress.IPv4Address(arguments.secondary_ip))
    except ValueError as error:
        parser.error(f'Invalid server IP: {error}')
    if arguments.expected_subnet is not None:
        address = subprocess.check_output(['ipconfig', 'getifaddr', arguments.interface], text=True).strip()
        if ipaddress.ip_address(address) not in arguments.expected_subnet:
            raise SystemExit(
                f'Expected interface address in {arguments.expected_subnet}; nothing changed'
            )
    if {'hysteria2', 'amneziawg'}.intersection(arguments.protocols) and 'via-secondary' in arguments.paths:
        parser.error('The SSH control forward is TCP-only; use direct for UDP methods')
    probe = NativeTransportProbe(arguments.directory, arguments.interface, arguments.binaries,
                                 primary_ip=primary_ip, secondary_ip=secondary_ip)
    with open_private(arguments.directory / 'network-before.json', 'w') as output:
        output.write(json.dumps(inspect_network(arguments.interface), indent=2))
    with open_private(arguments.directory / 'results.jsonl', 'x') as output:

        def record(value):
            line = json.dumps(value)
            output.write(line + '\n')
            output.flush()
            print(line, flush=True)

        if 'direct' in arguments.paths:
            for protocol in arguments.protocols:
                if protocol not in ('hysteria2', 'amneziawg'):
                    record(tls_preflight(arguments.interface, probe.listener(protocol)[0],
                                         server_ip=primary_ip, server_name=arguments.primary_host))
        for path in arguments.paths:
            for protocol in arguments.protocols:
                for attempt in range(1, (arguments.attempts if path == 'direct' else 1) + 1):
                    record(probe.run(protocol, path, attempt))
    with open_private(arguments.directory / 'network-after.json', 'w') as output:
        output.write(json.dumps(inspect_network(arguments.interface), indent=2))


if __name__ == '__main__':
    main()
