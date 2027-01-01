#!/usr/bin/env python3
"""Summarize bounded peer captures without printing either endpoint address."""

import argparse
import json
import socket
import struct
from pathlib import Path

from probe import open_private


def summarize(path, peer):
    raw = path.read_bytes()
    if raw[:4] != b'\xd4\xc3\xb2\xa1':
        raise ValueError('Expected the capture helper little-endian Ethernet pcap')
    offset = 24
    flows = {}
    while offset + 16 <= len(raw):
        seconds, micros, size, original_size = struct.unpack_from('<IIII', raw, offset)
        offset += 16
        if offset + size > len(raw):
            raise ValueError('Incomplete capture record')
        frame = raw[offset:offset + size]
        offset += size
        if len(frame) < 42 or frame[12:14] != b'\x08\x00':
            continue
        ip = frame[14:]
        protocol = ip[9]
        if protocol not in (6, 17) or peer not in (ip[12:16], ip[16:20]):
            continue
        ip_size = (ip[0] & 15) * 4
        transport = ip[ip_size:]
        if len(transport) < (20 if protocol == 6 else 8):
            continue
        source, destination = struct.unpack_from('!HH', transport)
        incoming = ip[12:16] == peer
        client_port, server_port = (source, destination) if incoming else (destination, source)
        key = protocol, client_port, server_port
        row = flows.setdefault(key, {'protocol': 'tcp' if protocol == 6 else 'udp',
            'client_port': client_port, 'server_port': server_port,
            'packets': {'in': 0, 'out': 0}, 'payload_bytes': {'in': 0, 'out': 0},
            'flags': {}, 'events': []})
        side = 'in' if incoming else 'out'
        row['packets'][side] += 1
        event = {'t': round(seconds + micros / 1_000_000, 3), 'side': side}
        if protocol == 6:
            header_size = (transport[12] >> 4) * 4
            payload = max(0, int.from_bytes(ip[2:4], 'big') - ip_size - header_size)
            flags = ''.join(name for bit, name in [(2, 'S'), (16, 'A'), (8, 'P'),
                                                   (1, 'F'), (4, 'R')]
                            if transport[13] & bit)
            flag_key = side + ':' + flags
            row['flags'][flag_key] = row['flags'].get(flag_key, 0) + 1
            event.update(flags=flags, seq=int.from_bytes(transport[4:8], 'big'),
                         ack=int.from_bytes(transport[8:12], 'big'))
            if payload and len(transport) > header_size + 5 and transport[header_size] == 22:
                event['tls_handshake_type'] = transport[header_size + 5]
        else:
            payload = max(0, int.from_bytes(transport[4:6], 'big') - 8)
        event['bytes'] = payload
        row['payload_bytes'][side] += payload
        row['events'].append(event)
    summaries = []
    for row in flows.values():
        summary = {key: value for key, value in row.items() if key != 'events'}
        if row['protocol'] == 'tcp':
            for side in ('in', 'out'):
                initial = next((event['seq'] for event in row['events']
                    if event['side'] == side and 'S' in event['flags']), None)
                if initial is None:
                    continue
                last = max([((event['seq'] - initial - 1) & 0xffffffff) + event['bytes']
                    for event in row['events'] if event['side'] == side and event['bytes']] or [0])
                acknowledgements = [(event['ack'] - initial - 1) & 0xffffffff
                    for event in row['events'] if event['side'] != side and 'A' in event['flags']]
                acknowledged = max([value for value in acknowledgements if value < 2**31] or [0])
                summary[side + '_data_end'] = last
                summary[side + '_acked'] = min(last, acknowledged)
            for side, label, handshake in [('in', 'client_hellos_seen', 1), ('out', 'server_hellos_seen', 2)]:
                summary[label] = sum(event.get('tls_handshake_type') == handshake
                                    and event['side'] == side for event in row['events'])
        summaries.append(summary)
    return {'packets': sum(sum(row['packets'].values()) for row in flows.values()),
            'summary': summaries, 'flows': list(flows.values())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pcap', type=Path)
    parser.add_argument('--source-file', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    peer = socket.inet_aton(json.loads(args.source_file.read_text())['client_ip'])
    result = summarize(args.pcap, peer)
    with open_private(args.output, 'w') as output:
        json.dump(result, output, indent=2)
        output.write('\n')
    print(json.dumps({key: value for key, value in result.items() if key != 'flows'}))


if __name__ == '__main__':
    main()
