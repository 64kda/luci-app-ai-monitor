#!/bin/sh
set -eu
[ "$(id -u)" = 0 ] || exit 1
if [ -x /etc/init.d/ai-monitor ]; then /etc/init.d/ai-monitor stop; /etc/init.d/ai-monitor disable; fi
rm -f /usr/libexec/ai-monitor /usr/libexec/ai-monitor-loop /usr/libexec/rpcd/ai-monitor /etc/init.d/ai-monitor /usr/share/rpcd/acl.d/luci-app-ai-monitor.json /usr/share/luci/menu.d/luci-app-ai-monitor.json /www/luci-static/resources/view/ai-monitor.js /www/luci-static/resources/view/status/include/05_ai_monitor.js /tmp/luci-indexcache
rm -rf /tmp/ai-monitor-v2
if [ "${1:-}" = '--purge' ]; then rm -f /etc/config/ai-monitor; fi
/etc/init.d/rpcd restart
echo 'AI Monitor removed. Use --purge to remove its saved settings as well.'
