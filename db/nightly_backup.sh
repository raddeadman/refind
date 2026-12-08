#!/usr/bin/env bash
# Nightly backup (§5.5). Owner: Habib.
#
# Runs db/backup_restore.sh unchanged, for cron: one run at a time (flock),
# output appended to backups/logs/backup-<date>.log, logs older than
# LOG_RETENTION_DAYS (default 30) removed, and the drill's exit code passed on
# so cron (or MAILTO) sees a failure.
#
#   db/nightly_backup.sh               run it now, as cron would
#   db/nightly_backup.sh --cron-line   print the crontab line for this checkout
#
# Install: crontab -e, then paste the line --cron-line prints (02:30 every
# night, before the 03:00 archive job). See "Nightly backup" in db/README.md.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SELF="$ROOT/db/nightly_backup.sh"

if [[ "${1:-}" == "--cron-line" ]]; then
  echo "30 2 * * * $SELF"
  exit 0
fi

# cron starts with a minimal PATH; docker and the mongo tools live in these.
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"

LOG_DIR="$ROOT/backups/logs"
LOG="$LOG_DIR/backup-$(date -u +%Y%m%d).log"
mkdir -p "$LOG_DIR"

exec 9>"$LOG_DIR/.lock"
if ! flock -n 9; then
  echo "$(date -u '+%F %T UTC') skipped: a backup is already running" >>"$LOG"
  exit 0
fi

"$ROOT/db/backup_restore.sh" >>"$LOG" 2>&1
status=$?
echo "$(date -u '+%F %T UTC') exit $status" >>"$LOG"

find "$LOG_DIR" -maxdepth 1 -name 'backup-*.log' -mtime +"${LOG_RETENTION_DAYS:-30}" -delete
exit "$status"
