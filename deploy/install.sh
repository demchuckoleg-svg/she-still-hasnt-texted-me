#!/usr/bin/env bash
# Runs on the VPS as root after the build is uploaded to /opt/cogfall.
# Usage: SITE=cogfall.example.org bash install.sh
# Adds Cogfall beside Pastel Survivors. Pastel's own files are never changed.
set -euo pipefail

[[ "${SITE:-}" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "SITE must be a hostname"; exit 1; }
PORT=3001
MAIN=/etc/caddy/main.caddy
SITE_FILE=/etc/caddy/sites/cogfall.caddy
OVERRIDE=/etc/systemd/system/caddy.service.d/cogfall.conf

chmod -R a+rX /opt/cogfall

cat > /etc/systemd/system/cogfall-game.service <<UNIT
[Unit]
Description=Cogfall game server
After=network.target

[Service]
Type=simple
DynamicUser=yes
WorkingDirectory=/opt/cogfall/server
ExecStart=/usr/bin/node /opt/cogfall/server/index.mjs
Environment=PORT=$PORT HOST=127.0.0.1 CLIENT_DIR=/opt/cogfall/client NODE_ENV=production
Restart=always
RestartSec=3
MemoryMax=350M

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable cogfall-game
systemctl restart cogfall-game

for _ in $(seq 1 15); do
  curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS "http://127.0.0.1:$PORT/health"
echo

# Pastel's deploy rewrites /etc/caddy/Caddyfile every time, so Caddy reads a small
# main file that includes it, plus one file for this game.
mkdir -p /etc/caddy/sites "$(dirname "$OVERRIDE")"
KEEP=$(mktemp -d)
for f in "$MAIN" "$SITE_FILE" "$OVERRIDE"; do [ -f "$f" ] && cp "$f" "$KEEP/$(basename "$f")"; done
undo() {
  echo "Caddy did not accept the change; putting the old setup back."
  for f in "$MAIN" "$SITE_FILE" "$OVERRIDE"; do
    if [ -f "$KEEP/$(basename "$f")" ]; then cp "$KEEP/$(basename "$f")" "$f"; else rm -f "$f"; fi
  done
  systemctl daemon-reload
  systemctl reload caddy || systemctl restart caddy
  exit 1
}

printf 'import /etc/caddy/Caddyfile\nimport /etc/caddy/sites/*.caddy\n' > "$MAIN"
printf '%s {\n\tencode zstd gzip\n\treverse_proxy 127.0.0.1:%s\n}\n' "$SITE" "$PORT" > "$SITE_FILE"
cat > "$OVERRIDE" <<UNIT
[Service]
ExecStart=
ExecStart=/usr/bin/caddy run --environ --config $MAIN --adapter caddyfile
ExecReload=
ExecReload=/usr/bin/caddy reload --config $MAIN --adapter caddyfile --force
UNIT

caddy validate --config "$MAIN" --adapter caddyfile || undo
systemctl daemon-reload
# A reload switches config without dropping anyone who is playing Pastel.
systemctl reload caddy || undo
systemctl is-active caddy || undo
rm -rf "$KEEP"
echo "Cogfall is installed at https://$SITE"
