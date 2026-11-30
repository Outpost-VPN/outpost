# FAMLES uplink diagnostics

`probe.py` uses macOS `IP_BOUND_IF` to send diagnostic sockets through one
physical interface. It does not edit routes, network services, VPN settings,
profiles, or server configuration. Certificate verification stays enabled.

The active investigation now uses a single offline comparison without USB.
See [STATUS.md](../../STATUS.md) for the measured failures and current network state.

For one comparison on the Wi-Fi network being investigated:

```sh
python3 infrastructure/diagnostics/famles/compare.py \
  --output artifacts/private/famles/famles-comparison.jsonl
```

This normally finishes within a minute and saves each result immediately,
even if the chat connection drops. It checks direct ports, the three current
Mihomo transports, a 512 KiB download through the selected proxy, and the same
download through a temporary SSH SOCKS connection on TCP/22. SSH uses the
existing local key and strict known-host verification. Its listener is bound
to loopback and its own process is closed after the test. The transport checks
update the client's normal health history; no configuration is replaced.
Use a fresh output filename for every run. The script never switches networks.

## Protocol-stage investigation

`path_probe.py` compares the first and second VPS using the shared
`connect_bound` socket owner in `probe.py`. Native OpenSSL and curl connect
through a loopback relay whose upstream is bound to the physical interface.
The selected VPN, routes, system DNS and server services are unchanged.

```sh
python3 infrastructure/diagnostics/famles/path_probe.py --phase baseline \
  --output-dir artifacts/private/famles/new-investigation
python3 infrastructure/diagnostics/famles/path_probe.py --phase tls-variants \
  --output-dir artifacts/private/famles/new-investigation
```

The baseline covers HTTP/80, plaintext HTTP/443, SSH banner/server KEXINIT,
and verified TLS 1.2/1.3. The second phase compares SNI and ClientHello
fragmentation. Certificate verification stays enabled: wrong/no SNI can
produce hostname mismatch after the server certificate arrives. That
result must not be classified as a network drop. OpenSSL is expected at
`/opt/homebrew/opt/openssl@3/bin/openssl` on this Mac.

`capture_server.py` reaches the first VPS through the existing local mixed
proxy and streams a bounded Linux AF_PACKET capture to a private local file.
It neither installs software nor changes the remote configuration. The source
JSON must contain the current direct public address as `client_ip`; keep it
private. A capture excludes unrelated peers and retains at most 160 bytes
per matching frame, capped to 2000 packets and the specified duration.
The SSH control connection identified by `SSH_CONNECTION` is excluded in both
directions, preventing capture output from recursively capturing itself when
the local proxy routes that connection directly. The packet cap can end a
capture well before its duration limit on a busy connection.

```sh
python3 infrastructure/diagnostics/famles/capture_server.py \
  --source-file artifacts/private/famles/new-investigation/source.json \
  --output-prefix artifacts/private/famles/new-investigation/server \
  --seconds 90 --ssh-route secondary --protocol tcp
```

`--ssh-route secondary` explicitly forwards SSH through the second VPS, whose
SSH socket is bound to `en0`; it does not depend on routing inside the loaded
Mihomo profile. The default `local-proxy` may still route the first address
DIRECT and fail during the very outage being investigated. `--protocol tcp`
prevents busy established UDP streams from exhausting the 2000-packet limit
before diagnostic TCP connections start. `both` remains available explicitly.

The 2026-10-19 results are in
`artifacts/private/famles/path-investigation-20261019/summary.json`.
The earlier failure was not reproducible during this run. Captures of
successful exchanges cannot establish the loss direction during the failure,
and successful TLS probes do not establish authenticated proxy behavior.
Fedor subsequently clarified that he rebooted the router and changed DHCP
DNS before that successful run. A later reported failure was also followed
by a router reboot before successful measurements. These are recovery-state
measurements; they do not isolate reboot, DNS, NAT, or upstream filtering.

## Bounded recurrence recording

`quic_probe.py` checks QUIC/TLS to both VPS addresses through a datagram relay
bound to the physical interface. Native OpenSSL verifies the server certificate
with ALPN `h3`; it sends no Hysteria credentials or proxy requests. The process
is deliberately terminated after the observation window, so its bounded timeout
or exit `-9` is not a handshake failure when `verified` is true.

```sh
python3 infrastructure/diagnostics/famles/quic_probe.py \
  --output-dir artifacts/private/famles/new-quic-comparison
python3 infrastructure/diagnostics/famles/watch.py --seconds 300 --interval 15 \
  --source-file artifacts/private/famles/new-investigation/source.json \
  --output-dir artifacts/private/famles/new-watch
```

`watch.py` compares verified TLS 1.3 and QUIC/TLS on both VPSs, HTTP reachability
of gateway `192.168.31.1`, and the three transports in the currently loaded
Mihomo profile. Those health checks do not authenticate against an inactive
profile. It records every sample immediately, including failures and network
snapshots, without switching profiles, changing routes, or restarting services.
On the first observed primary-endpoint failure it attempts one 45-second TCP
capture on that VPS, by default over explicit SSH forwarding through the second
VPS (`--capture-ssh-route secondary`). An isolated secondary QUIC failure no
longer consumes the sole primary capture before the primary outage starts.
Capture failure is recorded explicitly;
a failed proxy or a stale WAN source can prevent a useful capture. Keep the
source file current and save results privately. The recorder stops after the
requested duration (at most 30 minutes), allowing the capture to finish.

## Additional transport comparison

`native_transports.py` reads saved private `mihomo-modern.yaml` and
`sing-box-modern.json` profiles from its output directory. It launches a fresh
loopback-only SOCKS client for each attempt, disables TUN and DNS listeners, and
terminates only its own child processes. Direct outbounds bind to `en0`; the
control path uses a temporary, host-key-verified TCP forward through secondary.
It checks verified HTTPS, the primary egress IP, and a bounded 512 KiB download.
Download timeout is reported separately from successful authentication.

```sh
python3 infrastructure/diagnostics/famles/native_transports.py \
  --directory artifacts/private/famles/private-test-run \
  --binaries /absolute/path/to/verified/native-tools --attempts 2
```

Use a fresh directory containing the saved profiles for each run. The directory
and all credentials/logs remain private. PyYAML is required. The script requires
the expected `192.168.31.0/24` FAMLES LAN and never switches the active network.
AmneziaWG uses `--paths direct --protocols amneziawg`, a modern advanced Mihomo
profile containing its WireGuard outbound, and Mihomo ≥1.19.31. TCP forwarding
cannot serve as a UDP control; use a separately bounded server-local control.

`capture_server.py --ports 1443,2443,3443,51820` selects the new listener ports;
omitting it retains the historical port set. Confirm the peer against actual
server sockets: a plain HTTP public-IP service returned a different address in
the 2026-10-19 investigation. A zero-packet capture with the wrong peer filter
is not evidence of a network drop. Long streaming SSH capture can itself time
out; the release investigation also saved a bounded capture to a private server
temporary directory, retrieved it using a fresh connection, and removed that
directory after verification.

`pcap_summary.py CAPTURE.pcap --source-file SOURCE.json --output SUMMARY.json`
summarizes packet direction, TCP acknowledgements, payload lengths and initial
TLS handshake records without printing either endpoint address. Input is the
bounded IPv4/Ethernet pcap produced by `capture_peer.py`; raw captures and full
event reports remain private. Counts do not establish that a packet left the
Mac's physical interface or identify a particular DPI device.

## Installed SSH SOCKS reserve on Fedor's Mac

The user LaunchAgent `local.outpost.ssh-socks` was prepared for a loopback-only
SSH SOCKS listener. Fedor decided the working second Outpost is sufficient:
the agent is unloaded and persistently disabled in launchd. The profile and
configuration remain as inactive material; there is no listener on 11080.
Its authoritative SSH configuration, separate Mihomo profile,
private log, and offline check launcher are in
`/Users/fedor/Library/Application Support/Outpost/ssh-socks/`.
The agent definition is
`/Users/fedor/Library/LaunchAgents/local.outpost.ssh-socks.plist`.
It uses the existing SSH key and strict ED25519 host-key verification.
Native `nc -b en0` binds the transport socket to Wi-Fi, independently of the
active VPN route; launchd retries after disconnection. No server service is added.
The installed SSH backend is now the second Outpost (`192.142.53.192`).
The first server responds with an SSH banner on FAMLES but its key exchange
times out; the second completed authentication and a 512 KiB transfer on
the same Wi-Fi. The loopback address is unchanged, so the already imported
profile needs no replacement. Access to the first panel by domain name
was checked through the reserve. The original explicit first-server IP
exemption remains DIRECT in the imported profile; use the panel's domain.
Only this agent has soft/hard file limits of 4096: its original inherited
limit of 256 produced `Too many open files` during Fedor's field test.
The global launchd limits remain unchanged. This local failure does not
establish the cause of the FAMLES failure.

`Outpost SSH SOCKS.yaml` is a separate profile for manual import and activation.
Its DNS uses HTTPS through SSH. Local addresses go directly; other TCP traffic
uses SSH. UDP is rejected because OpenSSH SOCKS does not forward it. The profile
has no remote rule-set dependencies. Do not activate it or switch Wi-Fi on
Fedor's behalf: the live chat uses the current tunnel.

On 2026-10-19 the installed tunnel, its relaunch, and the profile's HTTPS/DNS
were checked on the mobile hotspot. Fedor then confirmed that the imported
profile works on mobile but fails on FAMLES with the first backend.
The later FAMLES report identified the first backend's stalled SSH key
exchange. After switching the reserve to the second backend, SOCKS
downloads and the unchanged profile's HTTPS/DNS checks passed on FAMLES.

Start `Check FAMLES.command` in the same folder before Fedor switches networks.
It waits up to five minutes for `en0` to receive a FAMLES address, then runs
one comparison locally and saves its report even if the chat is offline.
It neither switches networks nor changes the active Everywhere profile:

```sh
python3 infrastructure/diagnostics/famles/compare.py --wait-for-network 192.168.31.0/24 \
  --ssh-config '/Users/fedor/Library/Application Support/Outpost/ssh-socks/ssh_config' \
  --socks-address 127.0.0.1:11080 \
  --output artifacts/private/famles/famles-persistent-socks.jsonl
```

The `--ssh-config` probe opens a fresh SSH session using the installed
configuration, clears its port forwards, and reads 512 KiB of zero bytes
from the server without writing anything there. Its private debug log and
the `fresh-ssh-transfer` result identify handshake, authentication and
transfer progress independently of the persistent SOCKS session. The test
is bounded to 20 seconds and closes its own process group on timeout.
Omit `--wait-for-network` to run a control on the currently connected network.

If the separate SSH profile is already active, the old transport health checks
may report missing proxy names; the `ssh-download` entry still checks SSH.
The launcher requires this workspace at its current path.

Inspect or stop only this reserve, without touching Everywhere:

```sh
launchctl print gui/$(id -u)/local.outpost.ssh-socks
launchctl bootout gui/$(id -u) "$HOME/Library/LaunchAgents/local.outpost.ssh-socks.plist"
```

To restore it if needed, run `launchctl enable` for the service label first,
then `launchctl bootstrap` using the same domain and plist path. Do not
activate the Everywhere profile on Fedor's behalf.

The lower-level direct probe can also run independently:

Run from the workspace root, with a label matching the network actually
connected to the chosen interface:

```sh
python3 infrastructure/diagnostics/famles/probe.py --interface en0 --label famles \
  --output artifacts/private/famles/famles.json
```

The probe checks Outpost HTTPS on TCP/443 and TCP/8443, its SSH banner on
TCP/22, and a separate HTTPS control. The report records the source address,
TCP and TLS timing, the response status, and interface state before and after.
Reports are local, ignored by Git, and saved with mode `0600`.

- TCP failures to Outpost with a successful control narrow the problem to
  reachability of that endpoint or those ports.
- TCP success followed by TLS failure narrows the failure to the TLS stage;
  it does not by itself identify DPI or its operator.
- HTTPS success does not verify Hysteria, VLESS, HTTP/2, or sustained transfers.
  These require separate protocol tests with a current client profile.
- The system Python on this Mac uses LibreSSL 2.8.3 and tests TLS 1.2.
  Its success does not establish that a proxy's TLS 1.3 fingerprint succeeds.

## Isolated tpws experiments

`tpws_probe.py` uses a separately built upstream tpws in loopback SOCKS mode.
It does not install a service, alter system routes/proxies, edit subscriptions,
or control Everywhere. Its routing library is loaded only into each private
tpws child and sets macOS `IP_BOUND_IF`; an invalid-interface negative control
must fail before network tests begin. A source-address bind alone is not proof
that traffic bypasses the active VPN.

The runner reuses `path_probe.tls_probe` and native OpenSSL for verified TLS 1.3,
and `NativeTransportProbe` for a private authenticated client. The optional
SOCKS upstream is owned by that existing client-config builder for both Mihomo
and sing-box. Every child is stopped using its own process handle.

Each strategy has a primary-server control through the active default route,
a secondary-server control through en0, and separate primary en0 tests. A
default-route success is never a successful FAMLES bypass. Record manipulation
can also fail against the secondary endpoint, so retain both controls when
interpreting failures. Debug logs establish that TLS-record/split operations
actually ran. Captures must use a freshly observed WAN peer and stay bounded.

Supply `--tpws`, `--interface-library`, `--profiles`, and a new private
`--directory`. The 2026-10-19 build, routing-library source, provenance, controls,
and results are in `artifacts/private/famles/tpws-20261019/`. Strategies cover
baseline, two TLS-record positions, TCP splitting, disorder, and OOB. This is
a TCP experiment; it does not test UDP Hysteria or AWG.

`capture.mjs` records a bounded sample of the local controller's health,
traffic counters, and warning stream. It requires Node.js with built-in
WebSocket support. It does not change the client's logging configuration.
