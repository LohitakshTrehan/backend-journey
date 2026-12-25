#!/usr/bin/env bash
# Chapter 19's cluster: a Postgres primary and two streaming replicas, all on this machine.
#
#   ./cluster.sh up            create the cluster the first time, then start all three servers
#   ./cluster.sh down          stop all three
#   ./cluster.sh stop NAME     stop one server: primary, replica1 or replica2
#   ./cluster.sh start NAME    start it again
#   ./cluster.sh status        which servers run, and what the primary knows of its replicas
#
# To start again from nothing, run down, then delete the cluster's folder.
#
# replica2 applies every change 2 seconds after the primary made it (recovery_min_apply_delay), so
# stale reads are easy to see. Each replica has a replication slot on the primary, named after it.
#
# Settings, from the environment:
#   CLUSTER_DIR  the cluster's folder (default: cluster, beside this script)
#   PORT         the primary's port (default 5433); the replicas take the next two
#   PGBIN        the folder of Postgres's programs, such as initdb and pg_ctl (default: what
#                pg_config --bindir says, or else Homebrew's postgresql@16)
set -euo pipefail

DIR=${CLUSTER_DIR:-$(cd "$(dirname "$0")" && pwd)/cluster}
PORT=${PORT:-5433}
if [ -z "${PGBIN:-}" ]; then
  if command -v pg_config >/dev/null && [ -x "$(pg_config --bindir)/initdb" ]; then
    PGBIN=$(pg_config --bindir)
  elif command -v brew >/dev/null && [ -x "$(brew --prefix postgresql@16)/bin/initdb" ]; then
    PGBIN=$(brew --prefix postgresql@16)/bin
  else
    echo "can't find Postgres's programs: set PGBIN to the folder that holds initdb and pg_ctl" >&2
    exit 2
  fi
fi

port_of() {
  case $1 in
    primary) echo "$PORT" ;;
    replica1) echo $((PORT + 1)) ;;
    replica2) echo $((PORT + 2)) ;;
    *) echo "no server named $1: use primary, replica1 or replica2" >&2; exit 2 ;;
  esac
}

running() { "$PGBIN/pg_ctl" -D "$DIR/$1" status >/dev/null 2>&1; }

start() {
  port_of "$1" >/dev/null
  if running "$1"; then return; fi
  if ! "$PGBIN/pg_ctl" -D "$DIR/$1" -l "$DIR/$1.log" -w start >/dev/null; then
    echo "$1 didn't start. The end of $DIR/$1.log says why:" >&2
    tail -n 6 "$DIR/$1.log" >&2
    exit 1
  fi
  echo "$1 started on port $(port_of "$1")"
}

stop() {
  port_of "$1" >/dev/null
  if ! running "$1"; then return; fi
  "$PGBIN/pg_ctl" -D "$DIR/$1" -m fast -w stop >/dev/null
  echo "$1 stopped"
}

psql_primary() { "$PGBIN/psql" -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -Atc "$1"; }

# Each server is made in a folder with a temporary name, and gets its own name once it is complete, so
# an up that failed half way can simply be run again.
create_primary() {
  mkdir -p "$DIR"
  local new
  new=$(mktemp -d "$DIR/unfinished.XXXXXX")
  "$PGBIN/initdb" -D "$new" -U postgres -A trust >/dev/null
  # Later settings win, so these lines override the defaults above them.
  cat >>"$new/postgresql.conf" <<EOF
port = $PORT
listen_addresses = '127.0.0.1'
unix_socket_directories = ''
cluster_name = 'primary'
EOF
  mv "$new" "$DIR/primary"
}

create_replica() {
  local new
  new=$(mktemp -d "$DIR/unfinished.XXXXXX")
  # A copy that was interrupted leaves its slot behind.
  psql_primary "SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots WHERE slot_name = '$1'" >/dev/null
  # A copy of the primary's files, a slot that keeps WAL for this replica, and -R: the settings that
  # make it a standby, which streams from the primary.
  "$PGBIN/pg_basebackup" -h 127.0.0.1 -p "$PORT" -U postgres -D "$new" -R -X stream -C -S "$1"
  cat >>"$new/postgresql.conf" <<EOF
port = $(port_of "$1")
cluster_name = '$1'
EOF
  if [ "$1" = replica2 ]; then echo "recovery_min_apply_delay = '2s'" >>"$new/postgresql.conf"; fi
  mv "$new" "$DIR/$1"
}

up() {
  [ -d "$DIR/primary" ] || create_primary
  start primary
  for r in replica1 replica2; do
    [ -d "$DIR/$r" ] || create_replica "$r"
    start "$r"
  done
  for _ in $(seq 1 50); do
    if [ "$(psql_primary "SELECT count(*) FROM pg_stat_replication WHERE state = 'streaming' AND application_name IN ('replica1', 'replica2')")" = 2 ]; then
      echo "both replicas are streaming"
      return
    fi
    sleep 0.2
  done
  echo "the replicas didn't start streaming within 10 seconds: see $DIR/replica1.log and $DIR/replica2.log" >&2
  exit 1
}

status() {
  for s in primary replica1 replica2; do
    if running "$s"; then echo "$s: running on port $(port_of "$s")"; else echo "$s: stopped"; fi
  done
  if running primary; then
    psql_primary "SELECT application_name, state, sync_state FROM pg_stat_replication ORDER BY 1" | sed 's/^/  streaming to: /'
  fi
}

case ${1:-} in
  up) up ;;
  down) for s in replica2 replica1 primary; do stop "$s"; done ;;
  start) start "${2:?which server?}" ;;
  stop) stop "${2:?which server?}" ;;
  status) status ;;
  *) sed -n '2,11p' "$0" | cut -c3-; exit 2 ;;
esac
