"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { Menu, X, Store, Bell, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { AdminPrinterSettings } from "@/components/admin/admin-printer-settings";
import { BluetoothDevicePickerModal } from "@/components/admin/bluetooth-device-picker-modal";
import { DesktopInstallPrompt } from "@/components/admin/desktop-install-prompt";
import { FinancialYearSwitcher } from "@/components/admin/financial-year-switcher";
import { OfflineStatusBanner } from "@/components/erp/offline-status-banner";
import {
  AdminOrderNotificationsProvider,
  useAdminOrderNotifications,
} from "@/components/admin/admin-order-notifications-provider";
import {
  AdminGlobalShortcuts,
  AdminShortcutsHelpButton,
} from "@/components/admin/admin-global-shortcuts";
import { ReportPrintStampModal } from "@/components/admin/report-print-stamp-modal";
import { useDailyAutoRefill } from "@/hooks/use-daily-auto-refill";
import { useAuth } from "@/hooks/use-auth";
import { canAccessAdminRoute, getRolePortalLabel, isCashier, isStockPurchaseManager } from "@/utils/roles";
import { APP_NAME } from "@/lib/constants";
import { cn } from "@/utils/cn";

function AdminNotificationBell({ compact }: { compact?: boolean }) {
  const { soundEnabled, testNotification, newOrderCount } =
    useAdminOrderNotifications();

  return (
    <button
      type="button"
      onClick={testNotification}
      title={
        soundEnabled
          ? "Online Order Alerts Active — Click to test chime"
          : "Alerts Muted — Click to test sound"
      }
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition shadow-xs",
        soundEnabled
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
          : "border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100"
      )}
    >
      <Bell className="h-3.5 w-3.5 text-emerald-600" />
      {!compact && <span>{soundEnabled ? "Alerts On" : "Muted"}</span>}
      {newOrderCount > 0 && (
        <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white animate-pulse">
          {newOrderCount}
        </span>
      )}
    </button>
  );
}

const SIDEBAR_COLLAPSE_KEY = "ogs-admin-sidebar-collapsed";

export function AdminShell({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const pathname = usePathname();
  const { profile } = useAuth();
  const canViewOrders = canAccessAdminRoute(profile?.role, "/admin/orders");
  const canSwitchFy = !isCashier(profile?.role) && !isStockPurchaseManager(profile?.role);
  const portalLabel = getRolePortalLabel(profile?.role);

  // Run automated daily refills for milk, bread, and essentials
  useDailyAutoRefill();

  useEffect(() => {
    try {
      if (window.localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === "1") {
        setSidebarCollapsed(true);
      }
    } catch {}
  }, []);

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "\\" || e.code === "Backslash")) {
        e.preventDefault();
        toggleSidebarCollapse();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (sidebarOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [sidebarOpen]);

  return (
    <AdminOrderNotificationsProvider>
      <AdminGlobalShortcuts />
      <BluetoothDevicePickerModal />
      <ReportPrintStampModal />
      <div className="flex min-h-dvh w-full min-w-0 max-w-[100vw] overflow-x-clip bg-gray-50 lg:h-dvh lg:overflow-hidden print:h-auto print:overflow-visible">
        {/* Mobile backdrop */}
        <div
          className={cn(
            "fixed inset-0 z-40 bg-black/50 transition-opacity duration-300 lg:hidden print:hidden",
            sidebarOpen ? "opacity-100" : "pointer-events-none opacity-0"
          )}
          aria-hidden={!sidebarOpen}
          onClick={() => setSidebarOpen(false)}
        />

        {/* Sidebar drawer / menu bar — fixed drawer on mobile, static flex child locked to full height on desktop */}
        <AdminSidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={toggleSidebarCollapse}
          className={cn(
            "fixed left-0 top-0 bottom-0 z-50 flex h-dvh w-[min(100vw-2rem,16rem)] flex-col transition-all duration-300 ease-in-out lg:static lg:z-30 lg:h-full lg:shrink-0 lg:translate-x-0 print:hidden",
            sidebarCollapsed ? "lg:w-[4.5rem]" : "lg:w-64",
            sidebarOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full lg:translate-x-0"
          )}
          onNavigate={() => setSidebarOpen(false)}
        />

        {/* Main content — scrolls independently inside its own flex pane on desktop so sidebar stays fixed and never overlaps */}
        <div className="flex min-w-0 flex-1 flex-col lg:h-full lg:overflow-y-auto print:h-auto print:overflow-visible">
          {/* Desktop admin header bar */}
          <header className="hidden lg:flex h-14 shrink-0 items-center justify-between border-b border-gray-200 bg-white/95 backdrop-blur-xs px-4 sticky top-0 z-20 print:hidden">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                title={sidebarCollapsed ? "Expand Sidebar (Alt + \\)" : "Minimize Sidebar (Alt + \\)"}
                aria-label={sidebarCollapsed ? "Expand sidebar" : "Minimize sidebar"}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 hover:text-green-700 transition shadow-2xs cursor-pointer"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4 text-green-600" />
                ) : (
                  <PanelLeftClose className="h-4 w-4 text-gray-600" />
                )}
                <span className="hidden xl:inline">
                  {sidebarCollapsed ? "Expand Menu" : "Minimize"}
                </span>
              </button>
              <OfflineStatusBanner compact />
            </div>
            <div className="flex items-center gap-3">
              <AdminShortcutsHelpButton />
              {canViewOrders && <AdminNotificationBell />}
              {canSwitchFy && <FinancialYearSwitcher />}
              <DesktopInstallPrompt />
              <AdminPrinterSettings />
            </div>
          </header>

          {/* Mobile admin header — fixed at very top, left-aligned */}
          <header className="fixed inset-x-0 top-0 z-40 flex h-14 shrink-0 items-center gap-2 border-b border-gray-200 bg-white px-3 shadow-sm lg:hidden print:hidden">
            <button
              type="button"
              onClick={() => setSidebarOpen((o) => !o)}
              className="shrink-0 rounded-lg p-2 text-gray-700 transition-colors hover:bg-gray-100"
              aria-label={sidebarOpen ? "Close menu" : "Open menu"}
              aria-expanded={sidebarOpen}
            >
              {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <div className="flex min-w-0 flex-1 items-center gap-2 text-left">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-green-600 text-white">
                <Store className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold leading-tight text-green-800">
                  {portalLabel}
                </p>
                <p className="truncate text-xs leading-tight text-gray-500">{APP_NAME}</p>
              </div>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <AdminShortcutsHelpButton compact />
              {canViewOrders && <AdminNotificationBell compact />}
              {canSwitchFy && <FinancialYearSwitcher compact />}
              <OfflineStatusBanner compact />
              <div className="hidden sm:inline-flex">
                <DesktopInstallPrompt />
              </div>
              <AdminPrinterSettings />
            </div>
          </header>

          <main className="min-w-0 flex-1 overflow-x-hidden p-3 pt-[4.25rem] pb-24 sm:p-6 sm:pt-[4.5rem] lg:p-6 lg:pb-6">
            {children}
          </main>
        </div>
      </div>
    </AdminOrderNotificationsProvider>
  );
}
