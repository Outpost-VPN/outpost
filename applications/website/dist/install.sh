#!/bin/sh
set -eu

repository=Outpost-VPN/outpost-vpn-server
api="https://api.github.com/repos/Outpost-VPN/outpost-vpn-server/releases?per_page=30"

if [ "$(id -u)" -ne 0 ]; then
	echo "Run this installer as root or with sudo" >&2
	exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
	export DEBIAN_FRONTEND=noninteractive
	apt-get update
	apt-get install -y --no-install-recommends ca-certificates curl
fi

work=$(mktemp -d /tmp/outpost-bootstrap.XXXXXX)
trap 'rm -rf "$work"' EXIT INT TERM
releases="$work/releases.json"
installer="$work/bootstrap"

curl -fsSLo "$releases" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" "$api"
version=$(sed -n 's/^[[:space:]]*"tag_name":[[:space:]]*"v\([^"]*\)".*/\1/p' "$releases" | head -n 1)

case "$version" in
	""|[!0-9]*|*[!0-9A-Za-z.-]*)
		echo "Could not resolve the latest Outpost release" >&2
		exit 1
		;;
esac

bootstrap="https://raw.githubusercontent.com/$repository/v$version/infra/scripts/bootstrap"
curl -fsSLo "$installer" "$bootstrap"
OUTPOST_VERSION="$version" bash "$installer"
