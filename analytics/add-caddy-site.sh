#!/bin/bash
# Preview as an ordinary user. Apply once as root after reviewing the diff.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
cd /etc/caddy
file=/etc/caddy/Caddyfile
test -f "$file" && test ! -L "$file" || exit 1
mode=${1:---preview}
case "$mode" in
 --apply) test "$EUID" = 0 || { echo "Run with sudo."; exit 1; }
          tmp=$(mktemp /etc/caddy/.plvs.XXXXXXXX) ;;
 --preview) tmp=$(mktemp) ;;
 *) exit 2 ;;
esac
trap 'rm -f -- "$tmp"' EXIT
if grep -Fq 'plvs-api.soundoer.com' "$file"; then
  echo "The hostname is already present. No changes made."
  exit 0
fi
curl --silent --max-time 5 --output /dev/null --write-out '%{http_code}' http://127.0.0.1:8787/analytics/report | grep -qx 401
before=$(sha256sum "$file")
cat "$file" > "$tmp"
cat >> "$tmp" <<'SITE'

plvs-api.soundoer.com {
    reverse_proxy 127.0.0.1:8787
}
SITE
diff -u "$file" "$tmp" || test "$?" = 1
caddy validate --adapter caddyfile --config "$tmp"
if test "$mode" = --preview; then exit 0; fi
backup="$file.before-plvs-analytics-$(date -u +%Y%m%dT%H%M%SZ)"
test ! -e "$backup"
cp -p -- "$file" "$backup"
chown --reference="$file" "$tmp"
chmod --reference="$file" "$tmp"
test "$before" = "$(sha256sum "$file")"
mv -T -- "$tmp" "$file"
if ! systemctl reload caddy || ! systemctl is-active --quiet caddy; then
  cp -p -- "$backup" "$file"
  systemctl reload caddy
  echo "Restored previous configuration." >&2
  exit 1
fi
echo "Caddy reloaded. Backup saved at $backup"
