include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-ai-monitor
PKG_VERSION:=0.2.1
PKG_RELEASE:=5
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-ai-monitor
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=AI Monitor
  DEPENDS:=+curl +ca-bundle +jsonfilter +rpcd +luci-base +coreutils-stat
endef

define Package/luci-app-ai-monitor/description
 Router-originated HTTPS availability monitor with a LuCI Status widget.
endef

define Build/Configure
endef

define Build/Compile
endef

define Package/luci-app-ai-monitor/conffiles
/etc/config/ai-monitor
endef

define Package/luci-app-ai-monitor/install
	$(INSTALL_DIR) $(1)/etc/config
	$(INSTALL_CONF) ./root/etc/config/ai-monitor $(1)/etc/config/ai-monitor
	$(INSTALL_DIR) $(1)/etc/init.d
	$(INSTALL_BIN) ./root/etc/init.d/ai-monitor $(1)/etc/init.d/ai-monitor
	$(INSTALL_DIR) $(1)/usr/libexec/rpcd $(1)/usr/libexec
	$(INSTALL_BIN) ./root/usr/libexec/ai-monitor $(1)/usr/libexec/ai-monitor
	$(INSTALL_BIN) ./root/usr/libexec/ai-monitor-loop $(1)/usr/libexec/ai-monitor-loop
	$(INSTALL_BIN) ./root/usr/libexec/rpcd/ai-monitor $(1)/usr/libexec/rpcd/ai-monitor
	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d $(1)/usr/share/luci/menu.d
	$(INSTALL_DATA) ./root/usr/share/rpcd/acl.d/luci-app-ai-monitor.json $(1)/usr/share/rpcd/acl.d/
	$(INSTALL_DATA) ./root/usr/share/luci/menu.d/luci-app-ai-monitor.json $(1)/usr/share/luci/menu.d/
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/status/include $(1)/www/luci-static/resources/view
	$(INSTALL_DATA) ./root/www/luci-static/resources/view/ai-monitor.js $(1)/www/luci-static/resources/view/
	$(INSTALL_DATA) ./root/www/luci-static/resources/view/status/include/05_ai_monitor.js $(1)/www/luci-static/resources/view/status/include/
	$(INSTALL_DIR) $(1)/www/luci-static/resources/ai-monitor $(1)/usr/share/ai-monitor
	$(INSTALL_DATA) ./root/www/luci-static/resources/ai-monitor/*.svg $(1)/www/luci-static/resources/ai-monitor/
	$(INSTALL_DATA) ./root/www/luci-static/resources/ai-monitor/*.css $(1)/www/luci-static/resources/ai-monitor/
	$(INSTALL_DATA) ./root/usr/share/ai-monitor/LICENSE.icons $(1)/usr/share/ai-monitor/
endef

define Package/luci-app-ai-monitor/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	/etc/init.d/rpcd restart
	/etc/init.d/ai-monitor enable
	/etc/init.d/ai-monitor start
	rm -f /tmp/luci-indexcache
}
endef

define Package/luci-app-ai-monitor/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	/etc/init.d/ai-monitor stop
	/etc/init.d/ai-monitor disable
}
endef

define Package/luci-app-ai-monitor/postrm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	rm -f /tmp/luci-indexcache
	/etc/init.d/rpcd restart
}
endef

$(eval $(call BuildPackage,luci-app-ai-monitor))
