#!/usr/bin/env bash
# Install as the current DEV user. No TCP database listener or passwords.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
state="$HOME/.local/share/poker-lab"
units="$HOME/.config/systemd/user"
bin=/usr/lib/postgresql/16/bin
mkdir -p "$state" "$units"
if ! test -s "$state/db/PG_VERSION"; then
  "$bin/initdb" -D "$state/db" --encoding=UTF8 --locale=C.UTF-8 --auth-local=peer --auth-host=reject
  printf "listen_addresses = ''\nunix_socket_directories = '%s'\nport = 55486\n" "$state" >> "$state/db/postgresql.conf"
  printf 'local poker,poker_lab_test pokerlab peer map=lab\nlocal all all peer\n' > "$state/db/pg_hba.conf"
  printf 'lab %s pokerlab\n' "$(id -un)" >> "$state/db/pg_ident.conf"
fi
cat > "$units/poker-lab-db.service" <<UNIT
[Unit]
Description=Poker Lab private PostgreSQL 16
[Service]
Type=notify
ExecStart=$bin/postgres -D $state/db
KillSignal=SIGINT
Restart=on-failure
UMask=0077
[Install]
WantedBy=default.target
UNIT
cat > "$units/poker-lab.service" <<UNIT
[Unit]
Description=Poker Lab training and review
Requires=poker-lab-db.service
After=poker-lab-db.service
[Service]
WorkingDirectory=$PWD
Environment=LAB_TAILNET=1
EnvironmentFile=-$state/coach.env
ExecStart=$(command -v node) lab/server.mjs
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
UMask=0077
[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now poker-lab-db.service
export PGHOST="$state" PGPORT=55486
psql -X -d postgres -v ON_ERROR_STOP=1 <<'SQL'
SELECT 'CREATE ROLE pokerlab LOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='pokerlab')\gexec
SELECT 'CREATE DATABASE poker OWNER pokerlab' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname='poker')\gexec
SQL
for migration in lab/migrations/*.sql; do
  psql -X -U pokerlab -d poker -v ON_ERROR_STOP=1 -f "$migration"
done
if [[ ${1:-} != --db-only ]]; then
  node scripts/decks-manifest.mjs public/cards
  node scripts/tables-manifest.mjs public/table
  node scripts/seats-manifest.mjs public/seats
  systemctl --user enable poker-lab.service
  systemctl --user restart poker-lab.service
fi
