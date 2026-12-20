#!/usr/bin/env python3
"""Stream a bounded, peer-filtered Ethernet pcap from an existing Linux SSH session."""

import ipaddress
import os
import select
import socket
import struct
import sys
import time


peer = ipaddress.IPv4Address(sys.argv[1]).packed
duration = float(sys.argv[2])
interface = sys.argv[3]
protocols = {"tcp": {6}, "udp": {17}, "both": {6, 17}}[
    sys.argv[4] if len(sys.argv) > 4 else "both"]
snapshot = 160
ports = set(map(int, sys.argv[5].split(','))) if len(sys.argv) > 5 else {22, 80, 443, 8443}
if not ports or any(port < 1 or port > 65535 for port in ports):
    raise SystemExit('Invalid capture ports')
ssh_fields = os.environ.get("SSH_CONNECTION", "").split()
control = None
if len(ssh_fields) == 4:
    control = (ipaddress.ip_address(ssh_fields[0]).packed, int(ssh_fields[1]),
               ipaddress.ip_address(ssh_fields[2]).packed, int(ssh_fields[3]))
output = sys.stdout.buffer
output.write(struct.pack("<IHHIIII", 0xA1B2C3D4, 2, 4, 0, 0, snapshot, 1))
output.flush()
capture = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.htons(3))
capture.bind((interface, 0))
deadline = time.monotonic() + duration
count = 0
print("capture-ready", file=sys.stderr, flush=True)
try:
    while time.monotonic() < deadline and count < 2000:
        if not select.select([capture], [], [], .5)[0]:
            continue
        frame = capture.recv(65535)
        if len(frame) < 38 or frame[12:14] != b"\x08\x00":
            continue
        ip = frame[14:]
        if peer not in (ip[12:16], ip[16:20]) or ip[9] not in protocols:
            continue
        offset = 14 + (ip[0] & 15) * 4
        if len(frame) < offset + 4:
            continue
        source, destination = struct.unpack("!HH", frame[offset:offset + 4])
        if not ports.intersection((source, destination)):
            continue
        flow = (ip[12:16], source, ip[16:20], destination)
        if ip[9] == 6 and control and flow in (
                control, (control[2], control[3], control[0], control[1])):
            continue
        now = time.time()
        data = frame[:snapshot]
        output.write(struct.pack("<IIII", int(now), int(now % 1 * 1000000), len(data), len(frame)))
        output.write(data)
        output.flush()
        count += 1
finally:
    capture.close()
print(f"capture-complete packets={count}", file=sys.stderr, flush=True)
