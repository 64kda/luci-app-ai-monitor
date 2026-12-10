#!/bin/sh
# Installs only the plugin-owned files; rollback on detected failure.
set -eu
umask 077
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo 'Run as root.'; exit 1; }
[ -f /etc/openwrt_release ] && [ -d /www/luci-static/resources/view ] || { echo 'OpenWrt/LuCI required.'; exit 1; }
for x in curl uci jsonfilter ubus awk mktemp stat; do command -v "$x" >/dev/null || { echo "Missing dependency: $x (install separately)"; exit 1; }; done
[ -x /etc/init.d/rpcd ] || exit 1
[ -d root ] || exit 1
files='etc/config/ai-monitor etc/init.d/ai-monitor usr/libexec/ai-monitor usr/libexec/ai-monitor-loop usr/libexec/rpcd/ai-monitor usr/share/rpcd/acl.d/luci-app-ai-monitor.json usr/share/luci/menu.d/luci-app-ai-monitor.json www/luci-static/resources/view/ai-monitor.js www/luci-static/resources/view/status/include/05_ai_monitor.js'
old_running=0; old_enabled=0
if [ -x /etc/init.d/ai-monitor ]; then
 /etc/init.d/ai-monitor running >/dev/null 2>&1 && old_running=1
 /etc/init.d/ai-monitor enabled >/dev/null 2>&1 && old_enabled=1
fi
# Complete backups before changing anything. Refuse symlinks.
payload_bytes=0; backup_bytes=0
for f in $files; do
 [ -f "root/$f" ] || { echo "Missing $f"; exit 1; }
 [ ! -L "/$f" ] || { echo "Refusing symlink /$f"; exit 1; }
 size=$(wc -c < "root/$f")
 payload_bytes=$((payload_bytes + size))
 if [ -e "/$f" ]; then
  [ -f "/$f" ] || exit 1
  size=$(wc -c < "/$f")
  backup_bytes=$((backup_bytes + size))
 fi
done
payload_kb=$(((payload_bytes + 1023) / 1024 + 256))
backup_kb=$(((backup_bytes + 1023) / 1024 + 256))
root_stats=$(df -Pk / | awk 'END {print $1, $4}')
tmp_stats=$(df -Pk /tmp | awk 'END {print $1, $4}')
set -- $root_stats
root_fs=$1; root_free_kb=$2
set -- $tmp_stats
tmp_fs=$1; tmp_free_kb=$2
case "$root_free_kb:$tmp_free_kb" in *[!0-9:]*|:*) echo 'Cannot determine free space.' >&2; exit 1;; esac
if [ "$root_fs" = "$tmp_fs" ]; then
 root_needed_kb=$((payload_kb + backup_kb))
else
 root_needed_kb=$payload_kb
fi
[ "$root_free_kb" -ge "$root_needed_kb" ] || { echo "Insufficient space on /: need ${root_needed_kb} KiB, have ${root_free_kb} KiB." >&2; exit 1; }
[ "$tmp_free_kb" -ge "$backup_kb" ] || { echo "Insufficient space on /tmp for rollback backup: need ${backup_kb} KiB, have ${tmp_free_kb} KiB." >&2; exit 1; }
backup=$(mktemp -d /tmp/ai-monitor-install.XXXXXX)
for f in $files; do
 if [ -e "/$f" ]; then mkdir -p "$backup/$(dirname "$f")"; cp -p "/$f" "$backup/$f"; fi
done
rollback() {
 rc=$?; trap - EXIT INT TERM; [ "$rc" = 0 ] && return 0
 echo "Installation failed; attempting rollback (backup: $backup)." >&2
 set +e
 if [ -x /etc/init.d/ai-monitor ]; then /etc/init.d/ai-monitor stop; /etc/init.d/ai-monitor disable; fi
 failed=0
 for f in $files; do
  if [ -f "$backup/$f" ]; then cp -p "$backup/$f" "/$f" || failed=1; else rm -f "/$f" || failed=1; fi
 done
 rm -f /tmp/luci-indexcache
 /etc/init.d/rpcd restart || failed=1
 if [ -x /etc/init.d/ai-monitor ]; then
  if [ "$old_enabled" = 1 ]; then /etc/init.d/ai-monitor enable || failed=1; fi
  if [ "$old_running" = 1 ]; then /etc/init.d/ai-monitor start || failed=1; fi
 fi
 [ "$failed" = 0 ] || echo 'Rollback incomplete; retain backup for manual recovery.' >&2
 exit "$rc"
}
trap rollback EXIT; trap 'exit 130' INT; trap 'exit 143' TERM
if [ -x /etc/init.d/ai-monitor ]; then /etc/init.d/ai-monitor stop; fi
for f in $files; do
 # Preserve configuration when upgrading the new version.
 if [ "$f" = etc/config/ai-monitor ] && [ -f "/$f" ]; then continue; fi
 mkdir -p "/$(dirname "$f")"
 mode=644; case "$f" in etc/init.d/*|usr/libexec/*) mode=755;; esac
 tmp="/$f.ai-monitor-new.$$"; cp "root/$f" "$tmp"; chmod "$mode" "$tmp"; mv -f "$tmp" "/$f"
done
rm -f /tmp/luci-indexcache
/etc/init.d/rpcd restart
/etc/init.d/ai-monitor enable
/etc/init.d/ai-monitor start
# rpcd and procd may take a moment to initialize.
sleep 2
ubus -t 5 call ai-monitor status '{}' >/dev/null
/etc/init.d/ai-monitor running >/dev/null 2>&1
trap - EXIT INT TERM
rm -rf "$backup"
echo 'AI Monitor v0.2.1 installed. Open Services > AI Monitor (reload LuCI).'
