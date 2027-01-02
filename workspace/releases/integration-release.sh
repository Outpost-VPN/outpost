#!/usr/bin/env bash
set -euo pipefail

# Real services and filesystem paths: run only on a fresh disposable runner.
if test "${OUTPOST_RELEASE_LAB:-}" = 1; then
  test -f /etc/outpost-release-lab
else
  test "${GITHUB_ACTIONS:-}" = true
  test "${RUNNER_ENVIRONMENT:-}" = github-hosted
  test "$(uname -m)" = x86_64
fi
test "$(id -u)" -eq 0
test ! -e /opt/outpost
test ! -e /var/lib/outpost
test ! -e /etc/outpost
archive=$(realpath "${1:?Release archive is required}")
baseline_archive=${2:-}
source_root=$(cd "$(dirname "$0")/../.." && pwd)
bun_binary=$(command -v bun)
version=$("$bun_binary" -p "require('$source_root/source/applications/server/package.json').version")
baseline=0.2.0-beta.4
lab=$(mktemp -d /var/tmp/outpost-release-smoke.XXXXXX)
optional_services=()
trap 'systemctl stop outpost outpost-agent hysteria-server xray nginx "${optional_services[@]}" >/dev/null 2>&1 || true; rm -rf "$lab" /var/tmp/outpost-release-smoke.json' EXIT

download="https://github.com/Outpost-VPN/outpost/releases/download/v$baseline/outpost-$baseline-linux-amd64.tar.gz"
if test -n "$baseline_archive"; then
  cp "$baseline_archive" "$lab/baseline.tar.gz"
  cp "$baseline_archive.minisig" "$lab/baseline.tar.gz.minisig"
else
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 "$download" -o "$lab/baseline.tar.gz"
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 "$download.minisig" -o "$lab/baseline.tar.gz.minisig"
fi
minisign -Vm "$lab/baseline.tar.gz" -p "$source_root/source/packages/host/release/minisign.pub"
install -d /opt/outpost/releases
tar --no-same-owner -xzf "$lab/baseline.tar.gz" -C "$lab"
(cd "$lab/outpost-$baseline" && sha256sum -c SHA256SUMS >/dev/null)
mv "$lab/outpost-$baseline" "/opt/outpost/releases/$baseline"
ln -s "releases/$baseline" /opt/outpost/current
useradd --system --home-dir /var/lib/outpost --shell /usr/sbin/nologin outpost
install -d -o outpost -g outpost -m 0700 /var/lib/outpost /var/lib/outpost/incoming
install -d -o root -g outpost -m 0750 /etc/outpost /etc/outpost/engines
install -d -m 0755 /var/www/outpost-acme /etc/letsencrypt/live/release-smoke.example
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=release-smoke.example \
  -addext 'subjectAltName=DNS:release-smoke.example,IP:203.0.113.42,IP:203.0.113.77' \
  -keyout /etc/letsencrypt/live/release-smoke.example/privkey.pem \
  -out /etc/letsencrypt/live/release-smoke.example/fullchain.pem 2>/dev/null
for ip in 203.0.113.42 203.0.113.77; do
  cp -a /etc/letsencrypt/live/release-smoke.example "/etc/letsencrypt/live/$ip"
done
cat >/etc/outpost/outpost.env <<ENV
NODE_ENV=production
OUTPOST_ENV=production
OUTPOST_VERSION=$baseline
OUTPOST_SETUP=0
OUTPOST_DOMAIN=release-smoke.example
OUTPOST_PUBLIC_IP=203.0.113.42
OUTPOST_RP_ID=release-smoke.example
OUTPOST_ORIGIN=https://release-smoke.example
OUTPOST_ADMIN_PATH=/admin
OUTPOST_XHTTP_PATH=/release-smoke-xhttp
OUTPOST_GRPC_SERVICE=release-smoke-grpc
OUTPOST_HYSTERIA_STATS_SECRET=0123456789abcdef0123456789abcdef0123456789abcdef
OUTPOST_LISTEN=127.0.0.1:8181
OUTPOST_DATA_DIR=/var/lib/outpost
OUTPOST_CONFIG_DIR=/etc/outpost
OUTPOST_WEB_ROOT=/opt/outpost/current/public
OUTPOST_RELEASE_PUBLIC_KEY=/opt/outpost/current/infra/release/minisign.pub
OUTPOST_XRAY_BINARY=/opt/outpost/engines/xray/current/xray
OUTPOST_XRAY_API=127.0.0.1:10085
ENV
chmod 0640 /etc/outpost/outpost.env
chown root:outpost /etc/outpost/outpost.env
set -a
# shellcheck source=/dev/null
. /etc/outpost/outpost.env
set +a

# Seed through the baseline's application owners, never through a deployed DB.
mkdir "$lab/legacy-source"
git -C "$(git -C "$source_root" rev-parse --show-toplevel)" archive "v$baseline" | tar -x -C "$lab/legacy-source"
ln -s "$source_root/node_modules" "$lab/legacy-source/node_modules"
OUTPOST_DEMO=1 OUTPOST_ENV=development "$bun_binary" "$source_root/workspace/releases/release-smoke-fixture.ts" seed "$lab/legacy-source"
/opt/outpost/current/infra/scripts/install-engines
systemctl stop nginx
for _ in {1..10}; do
  if ! pgrep -x nginx >/dev/null 2>&1; then break; fi
  sleep 0.5
done
bind_smoke_nginx_loopback() {
  local target=$1
  if ss -H -ltn '( sport = :443 )' | grep -q '127\.0\.0\.2:443'; then
    sed -i 's/listen 443 /listen 127.0.0.1:443 /g' "$target"
  fi
  if ss -H -ltn '( sport = :80 )' | grep -q '127\.0\.0\.2:80'; then
    sed -i 's/listen 80\([ ;]\)/listen 127.0.0.1:80\1/g' "$target"
  fi
}
sed -e 's|__DOMAIN__|release-smoke.example|g' -e 's|__PUBLIC_IP__|203.0.113.42|g' \
  -e 's|__XHTTP_PATH__|/release-smoke-xhttp|g' -e 's|__GRPC_SERVICE__|release-smoke-grpc|g' \
  /opt/outpost/current/infra/nginx/outpost.conf.template >/etc/nginx/sites-available/outpost
bind_smoke_nginx_loopback /etc/nginx/sites-available/outpost
rm -f /etc/nginx/sites-enabled/default
ln -s /etc/nginx/sites-available/outpost /etc/nginx/sites-enabled/outpost
install -m 0644 /opt/outpost/current/infra/systemd/*.service /etc/systemd/system/
chown -R outpost:outpost /var/lib/outpost
chown -R root:outpost /etc/outpost
ufw --force enable
systemctl daemon-reload
nginx -t
systemctl start outpost-agent outpost hysteria-server xray
if ! systemctl start nginx; then
  systemctl --no-pager status nginx.service || true
  journalctl -u nginx.service -n 30 --no-pager || true
  ss -tlnp || true
  sleep 2
  systemctl start nginx
fi

ready() {
  for _ in {1..40}; do
    if curl -fsS --noproxy '*' --cacert /etc/letsencrypt/live/release-smoke.example/fullchain.pem \
      --resolve release-smoke.example:443:127.0.0.1 https://release-smoke.example/readyz >/dev/null; then return 0; fi
    sleep 1
  done
  systemctl --no-pager status outpost outpost-agent hysteria-server xray nginx || true
  return 1
}
fixture() {
  set -a
  # shellcheck source=/dev/null
  . /etc/outpost/outpost.env
  set +a
  "$bun_binary" "$source_root/workspace/releases/release-smoke-fixture.ts" "$1" "${2:-$source_root}"
}
ready
fixture baseline "$lab/legacy-source"
before_hysteria=$(systemctl show -p MainPID --value hysteria-server)
before_xray=$(systemctl show -p MainPID --value xray)
test "$before_hysteria" -gt 0
test "$before_xray" -gt 0

# Reproduce an engine installed by an older root agent with a private staging directory.
hysteria_dir=$(realpath /opt/outpost/engines/hysteria/current)
[[ "$hysteria_dir" == /opt/outpost/engines/hysteria/* ]]
chmod 0700 "$hysteria_dir"

# The exact release bytes use a disposable signing key for this isolated test.
# The publish job signs and verifies the same bytes with the production key.
minisign -G -W -p "$lab/test.pub" -s "$lab/test.key" >/dev/null
cp "$lab/test.pub" /opt/outpost/current/infra/release/minisign.pub
cp "$archive" /var/lib/outpost/incoming/update.tar.gz
minisign -S -W -s "$lab/test.key" -m /var/lib/outpost/incoming/update.tar.gz
/opt/outpost/current/infra/scripts/apply-update /var/lib/outpost/incoming/update.tar.gz \
  /var/lib/outpost/incoming/update.tar.gz.minisig "$version"
bind_smoke_nginx_loopback /opt/outpost/current/infra/nginx/outpost.conf.template
ready
test "$(basename "$(readlink -f /opt/outpost/current)")" = "$version"
test "$(systemctl show -p DynamicUser --value hysteria-server)" = yes
test "$(stat -c %u "$hysteria_dir")" = 0
test -z "$(find "$hysteria_dir" -maxdepth 0 -perm /022 -print)"
after_hysteria=$(systemctl show -p MainPID --value hysteria-server)
after_xray=$(systemctl show -p MainPID --value xray)
test "$after_hysteria" -gt 0
test "$after_xray" -gt 0
# Preset migrations upgrade Hysteria (v2->v4) and Xray (v2->v3) from beta.4.
test "$after_hysteria" != "$before_hysteria"
test "$after_xray" != "$before_xray"
fixture verify
OUTPOST_RESTART_HYSTERIA=1 OUTPOST_RESTART_XRAY=1 \
  /opt/outpost/current/infra/scripts/outpostctl reconcile-engine-presets
test "$(systemctl show -p MainPID --value hysteria-server)" = "$after_hysteria"
test "$(systemctl show -p MainPID --value xray)" = "$after_xray"
echo "Signed baseline update passed with Hysteria/Xray preset migrations and idempotent reconciliation"

# Reproduce the VPS restriction only on this disposable host. A public literal
# routed locally avoids external ICMP filtering and makes the probe deterministic.
apt-get install -y --no-install-recommends iputils-ping
ip address add 11.0.0.1/32 dev lo
sysctl -q -w 'net.ipv4.ping_group_range=1 0'
test "$(systemctl show -p NoNewPrivileges --value outpost)" = yes
test "$(systemctl show -p NoNewPrivileges --value outpost-agent)" = yes
if runuser -u outpost -- setpriv --no-new-privs /usr/bin/ping -n -c 1 -W 1 11.0.0.1 >"$lab/unprivileged-ping.log" 2>&1; then
  echo "Smoke test failed to reproduce the unprivileged ping restriction" >&2; exit 1
fi
journalctl --sync
journalctl --unit=hysteria-server --since=-5min --output=json --output-fields=MESSAGE --no-pager \
  | jq -se 'any(.[]; (.MESSAGE | type) == "array")' >/dev/null
fixture diagnostics
ip address del 11.0.0.1/32 dev lo
rm /etc/systemd/system/hysteria-server.service.d/release-smoke-journal.conf /etc/systemd/system/hysteria-server.service.d/release-smoke-journal.sh
systemctl daemon-reload

# A full source has optional engines and methods; the destination has neither
# their binaries nor their prior service state. Exercise actual provisioning.
optional_ids=()
while IFS= read -r engine; do
  mapfile -t info < <(/opt/outpost/current/bin/outpost engine-info "$engine")
  optional_ids+=("$engine"); optional_services+=("${info[0]}")
  /opt/outpost/current/bin/outpost-agent update-engine "$engine" "${info[4]}" "${info[5]}" install-only
done < <(/opt/outpost/current/bin/outpost engine-list --optional)
fixture expanded
# Existing installations can have private version directories for any engine.
for engine in xray mihomo sing-box amneziawg; do
  dir=$(realpath "/opt/outpost/engines/$engine/current")
  [[ "$dir" == "/opt/outpost/engines/$engine/"* ]]
  chmod 0700 "$dir"
done
systemctl restart outpost-agent
for unit in xray outpost-mihomo outpost-sing-box; do
  test "$(systemctl show -p DynamicUser --value "$unit")" = yes
done
test "$(stat -Lc %a /opt/outpost/engines/amneziawg/current)" = 700
systemctl restart xray
/opt/outpost/current/bin/outpost-agent engine-health xray
systemctl start "${optional_services[@]}"
for engine in "${optional_ids[@]}"; do /opt/outpost/current/bin/outpost-agent engine-health "$engine"; done
/opt/outpost/current/bin/outpost-agent export-backup /var/lib/outpost/backups/release-smoke.tar --plain
cp /var/lib/outpost/backups/release-smoke.tar "$lab/backup.tar"
systemctl stop outpost hysteria-server xray nginx "${optional_services[@]}"
systemctl disable "${optional_services[@]}"
for engine in "${optional_ids[@]}"; do
  mapfile -t info < <(/opt/outpost/current/bin/outpost engine-info "$engine")
  rm -rf "/opt/outpost/engines/$engine"
  rm -f "/etc/outpost/engines/${info[1]}"
done
rm -f /var/lib/outpost/outpost.sqlite /var/lib/outpost/outpost.sqlite-wal /var/lib/outpost/outpost.sqlite-shm /var/lib/outpost/master.key
sed -i 's/OUTPOST_PUBLIC_IP=203.0.113.42/OUTPOST_PUBLIC_IP=203.0.113.77/' /etc/outpost/outpost.env
/opt/outpost/current/infra/scripts/outpostctl migrate
test ! -e /var/lib/outpost/master.key
chown -R outpost:outpost /var/lib/outpost
/opt/outpost/current/bin/outpost-agent restore-backup "$lab/backup.tar" --check
test ! -e /var/lib/outpost/master.key

# Force a late optional-service failure, after data/key and optional binaries
# have been replaced, and verify a retry starts from the original empty state.
failing_service=${optional_services[0]}
dropin_dir="/etc/systemd/system/${failing_service}.service.d"
mkdir -p "$dropin_dir"
printf '[Service]\nExecStart=\nExecStart=/bin/false\n' >"$dropin_dir/release-smoke-fail.conf"
systemctl daemon-reload
if /opt/outpost/current/bin/outpost-agent restore-backup "$lab/backup.tar"; then
  echo "Restore ignored optional service startup failure" >&2; exit 1
fi
rm -f "$dropin_dir/release-smoke-fail.conf"
rmdir "$dropin_dir" 2>/dev/null || true
systemctl daemon-reload
test ! -e /var/lib/outpost/master.key
test "$(sqlite3 /var/lib/outpost/outpost.sqlite 'SELECT COUNT(*) FROM owners;')" = 0
for index in "${!optional_ids[@]}"; do
  test ! -e "/opt/outpost/engines/${optional_ids[$index]}/current"
  if systemctl is-active --quiet "${optional_services[$index]}"; then echo "Optional engine remained active after rollback" >&2; exit 1; fi
  if systemctl is-enabled --quiet "${optional_services[$index]}"; then echo "Optional engine remained enabled after rollback" >&2; exit 1; fi
done
echo "Late restore failure rolled back the empty database, absent key and optional runtimes"

/opt/outpost/current/bin/outpost-agent restore-backup "$lab/backup.tar"
ready
fixture restored
systemctl is-enabled --quiet outpost-firewall
for index in "${!optional_ids[@]}"; do
  engine=${optional_ids[$index]}
  systemctl is-enabled --quiet "${optional_services[$index]}"
  /opt/outpost/current/bin/outpost-agent engine-health "$engine"
  chain="OUTPOST_IN_${engine^^}"; chain=${chain//-/_}
  iptables -C ufw-user-input -j "$chain"
  while IFS= read -r endpoint; do
    test -n "$endpoint" || continue
    iptables -C "$chain" -p "${endpoint#*/}" --dport "${endpoint%/*}" -j ACCEPT
  done < <(/opt/outpost/current/bin/outpost engine-public-ports "$engine")
done
echo "Full backup restore passed and kept the destination server IP"
