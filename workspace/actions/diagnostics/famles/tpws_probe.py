#!/usr/bin/env python3
"""Test isolated tpws SOCKS strategies on en0 without changing the active VPN."""

import argparse
import ipaddress
import json
import os
import shutil
import socket
import struct
import subprocess
import time
from pathlib import Path

from native_transports import (BINARIES, NativeTransportProbe, child_process,
                               free_port, timestamp, wait_listener)
from path_probe import OPENSSL, SECONDARY_IP, SECONDARY_NAME, tls_probe
from probe import SERVER_IP, SERVER_NAME, inspect_network, open_private


STRATEGIES = {
    'baseline': [],
    'tlsrec-7': ['--tlsrec=7'],
    'tlsrec-sni': ['--tlsrec=midsld'],
    'tlsrec-split': ['--tlsrec=midsld', '--split-pos=1,midsld'],
    'disorder': ['--split-pos=1,midsld', '--disorder=tls'],
    'tlsrec-disorder': ['--tlsrec=midsld', '--split-pos=1,midsld', '--disorder=tls'],
    'oob': ['--split-pos=midsld', '--oob=tls'],
}


def receive_exact(connection, count):
    value = b''
    while len(value) < count:
        block = connection.recv(count - len(value))
        if not block:
            raise ConnectionError('SOCKS response ended early')
        value += block
    return value


def socks_connect(port, address, target_port, timeout=7):
    connection = socket.create_connection(('127.0.0.1', port), timeout=timeout)
    try:
        connection.sendall(b'\x05\x01\x00')
        if receive_exact(connection, 2) != b'\x05\x00':
            raise ConnectionError('SOCKS authentication negotiation failed')
        connection.sendall(b'\x05\x01\x00\x01' + socket.inet_aton(address)
                           + struct.pack('!H', target_port))
        reply = receive_exact(connection, 4)
        if reply[:2] != b'\x05\x00':
            raise ConnectionError(f'SOCKS connect rejected: {reply[1]}')
        address_size = {1: 4, 4: 16}.get(reply[3])
        if address_size is None:
            address_size = receive_exact(connection, 1)[0]
        receive_exact(connection, address_size + 2)
        return connection
    except BaseException:
        connection.close()
        raise


def https_probe(port, address, domain, log_path, openssl=None):
    started_at = timestamp()
    result = tls_probe(0, address, domain, 'tls1_3', domain, 0, 7, log_path,
                       connector=lambda interface, host, target_port, timeout:
                           socks_connect(port, host, target_port, timeout),
                       openssl=openssl)
    result.update(started_at=started_at,
                  stage='http' if result['verified'] else 'tls',
                  ok=result['verified'] and result['response'].startswith('HTTP/1.1 200'))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, required=True)
    parser.add_argument('--tpws', type=Path, required=True)
    parser.add_argument('--interface-library', type=Path, required=True)
    parser.add_argument('--profiles', type=Path, required=True)
    parser.add_argument('--interface', default='en0')
    parser.add_argument('--primary-ip', default=SERVER_IP,
                        help='Primary server IPv4 (env: OUTPOST_PRIMARY_IP)')
    parser.add_argument('--primary-host', default=SERVER_NAME,
                        help='Primary server hostname (env: OUTPOST_PRIMARY_HOST)')
    parser.add_argument('--secondary-ip', default=SECONDARY_IP,
                        help='Secondary server IPv4 (env: OUTPOST_SECONDARY_IP)')
    parser.add_argument('--secondary-host', default=SECONDARY_NAME,
                        help='Secondary server hostname (env: OUTPOST_SECONDARY_HOST)')
    parser.add_argument('--openssl', default=OPENSSL,
                        help='Path to openssl binary (env: OUTPOST_OPENSSL)')
    parser.add_argument('--expected-subnet', type=ipaddress.ip_network,
                        default=os.environ.get('OUTPOST_EXPECTED_SUBNET') or None,
                        help='Optional CIDR guard for the selected interface (env: OUTPOST_EXPECTED_SUBNET)')
    parser.add_argument('--strategies', nargs='+', choices=STRATEGIES, default=list(STRATEGIES))
    parser.add_argument('--protocols', nargs='*', choices=['anytls', 'trusttunnel', 'naive'],
                        default=['anytls'])
    parser.add_argument('--interval', type=float, default=5)
    args = parser.parse_args()
    if args.interval < 5:
        parser.error('Keep at least five seconds between strategy probes')
    try:
        primary_ip = str(ipaddress.IPv4Address(args.primary_ip))
        secondary_ip = str(ipaddress.IPv4Address(args.secondary_ip))
    except ValueError as error:
        parser.error(f'Invalid server IP: {error}')
    if args.expected_subnet is not None:
        address = subprocess.check_output(['ipconfig', 'getifaddr', args.interface], text=True).strip()
        if ipaddress.ip_address(address) not in args.expected_subnet:
            parser.error(f'Expected interface address in {args.expected_subnet}; no settings changed')
    args.directory.mkdir(mode=0o700)
    for name in ['mihomo-modern.yaml', 'sing-box-modern.json']:
        target = args.directory / name
        with (args.profiles / name).open('rb') as source, open_private(target, 'wb') as destination:
            shutil.copyfileobj(source, destination)
    native = NativeTransportProbe(args.directory, args.interface, BINARIES,
                                  primary_ip=primary_ip, secondary_ip=secondary_ip)
    environment = {**os.environ, 'DYLD_INSERT_LIBRARIES': str(args.interface_library.resolve()),
                   'OUTPOST_TPWS_INTERFACE': args.interface}
    base = [str(args.tpws.resolve()), '--socks', '--bind-addr=127.0.0.1', '--no-resolve',
            '--maxconn=16', '--debug=2']
    secondary_name = args.secondary_host
    with open_private(args.directory / 'network-before.json', 'w') as output:
        output.write(json.dumps(inspect_network(args.interface), indent=2))
    results_path = args.directory / 'results.jsonl'
    with open_private(results_path, 'x') as output:

        def record(value):
            output.write(json.dumps(value) + '\n')
            output.flush()
            print(json.dumps(value), flush=True)

        # A deliberately invalid interface must prevent outbound connections.
        # This verifies dyld loaded the guard and cannot silently use the VPN.
        guard_port = free_port()
        guard_log = args.directory / 'guard-negative.log'
        bad_environment = {**environment, 'OUTPOST_TPWS_INTERFACE': 'outpost-no-such-interface'}
        with child_process(base + [f'--port={guard_port}'], guard_log, bad_environment) as process:
            wait_listener(process, guard_port)
            try:
                with socks_connect(guard_port, secondary_ip, 443):
                    raise RuntimeError('Interface guard unexpectedly allowed a connection')
            except ConnectionError:
                pass
        if 'interface-guard: unknown interface' not in guard_log.read_text():
            raise RuntimeError('Interface guard was not loaded; stop before network tests')
        record({'kind': 'interface-guard', 'fail_closed': True})

        for index, strategy in enumerate(args.strategies, 1):
            directory = args.directory / strategy
            directory.mkdir(mode=0o700)
            port = free_port()
            options = STRATEGIES[strategy]
            command = base + [f'--port={port}', '--filter-l7=tls', *options]
            log = directory / 'tpws.log'
            control_port = free_port()
            control_command = base + [f'--port={control_port}', '--filter-l7=tls', *options]
            # This control follows the existing default VPN route. It proves
            # the primary TLS endpoint accepts the modified records; it is
            # deliberately never counted as success through the direct uplink.
            with child_process(control_command, directory / 'default-route-tpws.log') as process:
                wait_listener(process, control_port)
                default_control = https_probe(control_port, primary_ip, args.primary_host,
                                              directory / 'default-route-tls.log',
                                              openssl=args.openssl)
                record({'kind': 'https-default-route-control', 'strategy': strategy,
                        **default_control})
                if strategy == 'baseline':
                    for protocol in args.protocols:
                        control_probe = native.run(protocol, 'direct', 100 + index,
                                                   upstream_socks=control_port)
                        control_probe.update(kind='authenticated-default-route-control',
                                             strategy=strategy, via='local-tpws-default-route')
                        record(control_probe)
            with child_process(command, log, environment) as process:
                wait_listener(process, port)
                control = https_probe(port, secondary_ip, secondary_name,
                                      directory / 'control-tls.log', openssl=args.openssl)
                record({'kind': 'https-control', 'strategy': strategy, **control})
                if not control.get('ok'):
                    record({'kind': 'secondary-control-failed', 'strategy': strategy,
                            'primary_server_acceptance_control': default_control.get('ok', False)})
                time.sleep(args.interval)
                result = https_probe(port, primary_ip, args.primary_host,
                                     directory / 'primary-tls.log', openssl=args.openssl)
                record({'kind': 'https-primary', 'strategy': strategy, **result})
                for protocol in args.protocols:
                    time.sleep(args.interval)
                    probe = native.run(protocol, 'direct', index, upstream_socks=port)
                    probe.update(kind='authenticated-primary', strategy=strategy, via='local-tpws-en0')
                    record(probe)
            if 'interface-guard: bound=' not in log.read_text():
                raise RuntimeError('No bound outbound socket observed')
            time.sleep(args.interval)
    with open_private(args.directory / 'network-after.json', 'w') as output:
        output.write(json.dumps(inspect_network(args.interface), indent=2))


if __name__ == '__main__':
    main()
