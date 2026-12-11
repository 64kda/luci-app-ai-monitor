#!/bin/sh
# Runs against the real installed package. Refuse physical routers.
set -eu
[ "${1:-}" = --disposable-qemu-only ] || { echo 'Pass --disposable-qemu-only'; exit 2; }
ubus call system board | jsonfilter -e '@.model' | grep -q '^QEMU ' || { echo 'QEMU VM required'; exit 2; }
D=/tmp/ai-monitor-v2
work=$(mktemp -d /tmp/ai-monitor-vm-test.XXXXXX)
cp -p /etc/config/ai-monitor "$work/config"
restore() {
 if [ -d "$work/runtime" ]; then
  [ ! -L "$D" ] || rm "$D"
  if [ -d "$D" ]; then rmdir "$D" || return 1; fi
  mv "$work/runtime" "$D"
 fi
 cp -p "$work/config" /etc/config/ai-monitor
 rm -rf "$work"
}
trap restore EXIT
trap 'exit 1' INT TERM HUP
expect_saved() {
 actual=$(printf '%s' "$1" | /usr/libexec/rpcd/ai-monitor call settings | jsonfilter -e '@.saved')
 [ "$actual" = "$2" ] || { echo "FAIL settings $1 -> $actual"; exit 1; }
}
for value in 300 900 1800 3600; do
 expect_saved "{\"interval\":$value,\"egress\":0}" true
 [ "$(uci get ai-monitor.main.interval)" = "$value" ]
done
expect_saved '{"interval":3600,"egress":1}' true
[ "$(uci get ai-monitor.main.egress)" = 1 ]
expect_saved '{"interval":3600,"egress":0}' true
before=$(sha256sum /etc/config/ai-monitor)
for input in '' '{' '[]' '{}' '{"interval":300}' '{"egress":0}' '{"interval":1,"egress":0}' '{"interval":300,"egress":2}' '{"interval":300,"egress":true}'; do
 expect_saved "$input" false
 [ "$before" = "$(sha256sum /etc/config/ai-monitor)" ]
done
echo 'PASS R01/R02: all intervals, egress, malformed/partial inputs preserve config'
for method in status check settings; do
 body="{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"call\",\"params\":[\"00000000000000000000000000000000\",\"ai-monitor\",\"$method\",{}]}"
 response=$(curl -q -fsS --max-time 10 --noproxy '*' -H 'Content-Type: application/json' -d "$body" http://127.0.0.1/ubus)
 code=$(printf '%s' "$response" | jsonfilter -e '@.result[0]' -e '@.error.code' || true)
 case "$code" in 6|-32002) :;; *) echo "FAIL anonymous $method -> $response"; exit 1;; esac
done
echo 'PASS R05: anonymous status/check/settings access denied'
# Keep the worker away from its next scheduled cycle during the directory tests.
limit=0
while [ -f "$D/running" ]; do
 [ "$limit" -lt 240 ] || { echo 'FAIL worker did not become idle'; exit 1; }
 sleep 1; limit=$((limit+1))
done
/etc/init.d/ai-monitor running
mv "$D" "$work/runtime"
answer=$(ubus call ai-monitor check '{}' | jsonfilter -e '@.accepted')
[ "$answer" = false ]
mkdir "$work/target"; touch "$work/target/sentinel"
ln -s "$work/target" "$D"
answer=$(ubus call ai-monitor check '{}' | jsonfilter -e '@.accepted')
[ "$answer" = false ] && [ ! -e "$work/target/request" ] && [ -f "$work/target/sentinel" ]
rm "$D"
mkdir "$D"; chown 65534:65534 "$D"
answer=$(ubus call ai-monitor check '{}' | jsonfilter -e '@.accepted')
[ "$answer" = false ]
rmdir "$D"; mv "$work/runtime" "$D"
echo 'PASS R03: missing/symlink/foreign-owner runtime rejected without touching target'
for i in 1 2 3 4 5; do ubus call ai-monitor check '{}' > "$work/check-$i" & done
wait
for i in 1 2 3 4 5; do [ "$(jsonfilter -i "$work/check-$i" -e '@.accepted')" = true ]; done
for i in 1 2 3 4 5; do
 count=$(ps w | awk '$NF=="/usr/libexec/ai-monitor" {n++} END {print n+0}')
 [ "$count" -le 1 ] || { echo "FAIL competing workers: $count"; exit 1; }
 sleep 1
done
echo 'PASS R04: five concurrent requests accepted; at most one probe worker'
echo 'VM RPC acceptance: PASS'
