"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import {
  LayoutDashboard,
  Pin,
  PinOff,
  Package,
  FolderTree,
  ShoppingCart,
  Users,
  BarChart3,
  Store,
  LogOut,
  Volume2,
  VolumeX,
  Monitor,
  Warehouse,
  Truck,
  Building2,
  UserCircle,
  Receipt,
  Wallet,
  Banknote,
  Settings,
  RotateCcw,
  Undo2,
  Wallet2,
  BookOpen,
  FileStack,
  CalendarClock,
  History,
  SlidersHorizontal,
  Archive,
  BellRing,
  TrendingDown,
  Sparkles,
  Database,
  Printer,
  Tag,
  ScanBarcode,
  FileSpreadsheet,
  FileText,
  Zap,
  PanelLeftClose,
  PanelLeftOpen,
  Stamp,
  Film,
} from "lucide-react";
import { APP_NAME } from "@/lib/constants";
import { cn } from "@/utils/cn";
import { authService } from "@/services/auth.service";
import { useAuth } from "@/hooks/use-auth";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { canAccessAdminRoute, getRolePortalLabel } from "@/utils/roles";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useAdminOrderNotifications } from "@/hooks/use-admin-order-notifications";
import {
  playNewOrderSound,
  unlockNotificationAudio,
} from "@/utils/notification-sound";
import { requestNotificationPermission } from "@/utils/browser-notifications";

const navGroups: {
  label: string;
  links: {
    href: string;
    label: string;
    icon: any;
    shortcut?: string;
    badgeTag?: string;
  }[];
}[] = [
    {
      label: "Overview",
      links: [
        { href: "/admin", label: "Dashboard", icon: LayoutDashboard, shortcut: "Alt+0" },
        { href: "/admin/notifications", label: "Notifications", icon: BellRing },
        { href: "/admin/reports", label: "Reports", icon: BarChart3, shortcut: "Alt+8" },
        { href: "/admin/profit-loss", label: "Profit & Loss", icon: TrendingDown, shortcut: "Alt+9" },
      ],
    },
    {
      label: "Sales",
      links: [
        { href: "/admin/pos", label: "POS Billing", icon: Monitor, shortcut: "Alt+1" },
        {
          href: "/admin/quick-pos",
          label: "Quick Billing",
          icon: Zap,
          shortcut: "Alt+F",
          badgeTag: "QUICK",
        },
        { href: "/admin/agency-billing", label: "Agency Billing", icon: FileSpreadsheet, shortcut: "Alt+2" },
        { href: "/admin/sales-history", label: "Sales History", icon: FileStack, shortcut: "Alt+4" },
        { href: "/admin/orders", label: "Online Orders", icon: ShoppingCart, shortcut: "Alt+O" },
        { href: "/admin/sales-returns", label: "Sales Returns", icon: RotateCcw, shortcut: "Alt+5" },
        { href: "/admin/refunds", label: "Refunds", icon: Wallet2 },
        { href: "/admin/cash-closing", label: "Cash Closing", icon: Banknote, shortcut: "Alt+C" },
      ],
    },
    {
      label: "Inventory",
      links: [
        { href: "/admin/inventory", label: "Inventory", icon: Warehouse, shortcut: "Alt+7" },
        { href: "/admin/inventory/quick-stock", label: "Quick Stock Inward", icon: ScanBarcode, shortcut: "Alt+Q" },
        { href: "/admin/inventory/price-checker", label: "Price & Stock Check", icon: Tag },
        { href: "/admin/stock-history", label: "Stock History", icon: History },
        { href: "/admin/stock-adjustment", label: "Stock Adjustment", icon: SlidersHorizontal },
        { href: "/admin/dead-stock", label: "Dead Stock", icon: Archive },
        { href: "/admin/barcode-labels", label: "Barcode Labels", icon: Printer, shortcut: "Alt+B" },
        { href: "/admin/expiry", label: "Expiry", icon: CalendarClock, shortcut: "Alt+X" },
        { href: "/admin/reorder", label: "Reorder AI", icon: Sparkles },
      ],
    },
    {
      label: "Purchasing",
      links: [
        { href: "/admin/purchases", label: "Purchases", icon: Truck, shortcut: "Alt+3" },
        { href: "/admin/purchase-returns", label: "Purchase Returns", icon: Undo2, shortcut: "Alt+J" },
        { href: "/admin/suppliers", label: "Suppliers", icon: Building2 },
        { href: "/admin/supplier-payments", label: "Supplier Payments", icon: Banknote },
      ],
    },
    {
      label: "Catalog",
      links: [
        { href: "/admin/products", label: "Products", icon: Package, shortcut: "Alt+M" },
        { href: "/admin/products/catalogue", label: "Product Catalogue", icon: BookOpen },
        { href: "/admin/products/bulk-edit", label: "Bulk Edit Products", icon: SlidersHorizontal },
        { href: "/admin/products/spreadsheet", label: "Excel Grid Product Add", icon: FileSpreadsheet },
        { href: "/admin/products/import", label: "Bulk Import (CSV)", icon: FileSpreadsheet },
        { href: "/admin/categories", label: "Categories", icon: FolderTree },
      ],
    },
    {
      label: "Offers & Banners",
      links: [
        { href: "/admin/products?tab=offers", label: "Deals & Offers", icon: Tag },
        { href: "/admin/products?tab=banners", label: "Home Page Banners", icon: Sparkles },
        { href: "/admin/ad-designer", label: "Ad Photo & Video Studio", icon: Film },
      ],
    },
    {
      label: "People & Finance",
      links: [
        { href: "/admin/customers", label: "Customers", icon: UserCircle },
        { href: "/admin/credit", label: "Credit (Khatabook)", icon: BookOpen, shortcut: "Alt+6" },
        { href: "/admin/party-statements", label: "Party Statements", icon: FileText, shortcut: "Alt+K" },
        { href: "/admin/expenses", label: "Expenses", icon: Receipt, shortcut: "Alt+E" },
        { href: "/admin/users", label: "Users & Roles", icon: Wallet },
      ],
    },
    {
      label: "System",
      links: [
        { href: "/admin/settings", label: "Settings", icon: Settings },
        { href: "/admin/settings#printer", label: "Printer", icon: Printer },
        { href: "/admin/settings#stamp", label: "Stamp Designer", icon: Stamp },
        { href: "/admin/backup", label: "Backup", icon: Database },
      ],
    },
  ];

interface AdminSidebarProps {
  className?: string;
  onNavigate?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function AdminSidebar({
  className,
  onNavigate,
  collapsed = false,
  onToggleCollapse,
}: AdminSidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { profile } = useAuth();
  const { settings } = useStoreSettings();
  const customLogo = settings?.store_logo_url?.trim() || "";
  const portalLabel = getRolePortalLabel(profile?.role);
  const canViewOrders = canAccessAdminRoute(profile?.role, "/admin/orders");
  const { soundEnabled, setSoundEnabled, newOrderCount, testNotification } =
    useAdminOrderNotifications();

  const visibleNavGroups = navGroups
    .map((group) => ({
      ...group,
      links: group.links.filter((link) => canAccessAdminRoute(profile?.role, link.href)),
    }))
    .filter((group) => group.links.length > 0);

  const checkLinkActive = (href: string) => {
    const tabParam = searchParams?.get("tab");
    const isLinkWithTab = href.includes("?tab=");
    if (isLinkWithTab) {
      return pathname === "/admin/products" && href.includes(`tab=${tabParam}`);
    }
    const cleanPathname = pathname?.replace(/\/+$/, "") || "/";
    const cleanHref = href.replace(/\/+$/, "") || "/";
    return cleanPathname === cleanHref && (!tabParam || href !== "/admin/products");
  };

  const [pinnedHrefs, setPinnedHrefs] = useState<string[]>([]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("ogs_sidebar_pinned_items");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setPinnedHrefs(parsed.filter((x): x is string => typeof x === "string"));
        }
      }
    } catch {}
  }, []);

  const togglePin = (href: string, label: string) => {
    setPinnedHrefs((prev) => {
      const exists = prev.includes(href);
      const next = exists ? prev.filter((h) => h !== href) : [...prev, href];
      try {
        window.localStorage.setItem("ogs_sidebar_pinned_items", JSON.stringify(next));
      } catch {}
      toast.success(exists ? `Unpinned "${label}"` : `Pinned "${label}" to top`);
      return next;
    });
  };

  const allVisibleLinks = visibleNavGroups.flatMap((g) => g.links);
  const pinnedLinks = pinnedHrefs
    .map((href) => allVisibleLinks.find((l) => l.href === href))
    .filter((l): l is NonNullable<typeof l> => Boolean(l));

  const renderNavLink = (
    {
      href,
      label,
      icon: Icon,
      shortcut,
      badgeTag,
    }: {
      href: string;
      label: string;
      icon: any;
      shortcut?: string;
      badgeTag?: string;
    },
    inPinnedSection = false
  ) => {
    const isActive = checkLinkActive(href);
    const showBadge = href === "/admin/orders" && newOrderCount > 0;
    const isPinned = pinnedHrefs.includes(href);

    return (
      <div key={`${inPinnedSection ? "pin-" : ""}${href}`} className="group relative flex items-center">
        <Link
          href={href}
          onClick={onNavigate}
          title={
            collapsed
              ? `${label}${badgeTag ? ` [${badgeTag}]` : ""}${shortcut ? ` (${shortcut})` : ""}`
              : undefined
          }
          className={cn(
            "relative flex flex-1 min-w-0 items-center rounded-lg text-sm font-medium transition-colors",
            collapsed ? "justify-center px-2 py-2.5" : "gap-2.5 px-3 py-2",
            !collapsed && "pr-8",
            isActive
              ? "bg-green-50 text-green-800"
              : inPinnedSection
              ? "bg-amber-50/40 text-gray-800 hover:bg-amber-50"
              : "text-gray-600 hover:bg-gray-50"
          )}
        >
          <Icon
            className={cn(
              "h-4 w-4 shrink-0",
              collapsed && "h-[18px] w-[18px]",
              badgeTag === "QUICK" && !isActive && "text-amber-600",
              inPinnedSection && !isActive && "text-emerald-700"
            )}
          />
          {!collapsed && <span className="flex-1 truncate">{label}</span>}
          {!collapsed && badgeTag && (
            <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-amber-800">
              {badgeTag}
            </span>
          )}
          {!collapsed && shortcut && (
            <kbd className="hidden sm:inline-flex items-center rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[9.5px] font-mono font-semibold text-gray-400 group-hover:bg-white group-hover:text-blue-700 group-hover:border-blue-200 transition">
              {shortcut}
            </kbd>
          )}
          {!collapsed && showBadge && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">
              {newOrderCount > 99 ? "99+" : newOrderCount}
            </span>
          )}
          {collapsed && showBadge && (
            <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" />
          )}
          {collapsed && badgeTag === "QUICK" && (
            <span className="absolute right-1 bottom-1 rounded bg-amber-400 px-0.5 text-[7px] font-black leading-none text-amber-950">
              Q
            </span>
          )}
        </Link>
        {!collapsed && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              togglePin(href, label);
            }}
            title={isPinned ? `Unpin ${label}` : `Pin ${label} to top`}
            aria-label={isPinned ? `Unpin ${label}` : `Pin ${label} to top`}
            className={cn(
              "absolute right-1.5 rounded p-1 transition cursor-pointer",
              isPinned
                ? "text-amber-600 opacity-85 hover:bg-amber-100 hover:opacity-100"
                : "text-gray-400 opacity-0 group-hover:opacity-100 hover:bg-gray-200/70 hover:text-gray-700"
            )}
          >
            {isPinned ? (
              <PinOff className="h-3 w-3" />
            ) : (
              <Pin className="h-3 w-3" />
            )}
          </button>
        )}
      </div>
    );
  };

  const handleLogout = async () => {
    onNavigate?.();
    await authService.signOut();
    toast.success("Logged out");
    router.push("/auth/login");
  };

  return (
    <aside
      className={cn(
        "flex flex-col border-r border-gray-200 bg-white shadow-lg lg:shadow-none h-full max-h-screen overflow-hidden overscroll-contain",
        className
      )}
    >
      <div
        className={cn(
          "flex items-center border-b shrink-0 bg-white z-10 transition-all",
          collapsed ? "justify-center px-2 py-3.5" : "gap-2.5 px-4 py-3.5"
        )}
      >
        <div
          className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-green-200 bg-white p-0.5 shadow-sm"
          title={collapsed ? settings?.store_name || APP_NAME : undefined}
        >
          {customLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={customLogo}
              alt={settings?.store_name || APP_NAME}
              onError={(e) => {
                if (!e.currentTarget.src.endsWith("/logo.png")) {
                  e.currentTarget.src = "/logo.png";
                }
              }}
              className="h-full w-full rounded-full object-contain"
            />
          ) : (
            <Image
              src="/logo.png"
              alt={APP_NAME}
              width={36}
              height={36}
              className="h-full w-full rounded-full object-contain"
            />
          )}
        </div>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold leading-tight text-green-900">
              {settings?.store_name || APP_NAME}
            </span>
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-green-600">
              {portalLabel}
            </span>
          </div>
        )}
        {!collapsed && onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Minimize Sidebar (Alt + \)"
            className="hidden lg:inline-flex shrink-0 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition cursor-pointer"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>
      {collapsed && onToggleCollapse && (
        <div className="hidden lg:flex justify-center border-b border-gray-100 py-1.5 shrink-0 bg-gray-50/60">
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Expand Sidebar (Alt + \)"
            className="inline-flex items-center justify-center rounded-lg p-1.5 text-green-700 hover:bg-green-100 transition cursor-pointer"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}
      <nav
        className={cn(
          "flex-1 space-y-4 overflow-y-auto overscroll-contain scrollbar-thin scrollbar-thumb-gray-300 hover:scrollbar-thumb-gray-400",
          collapsed ? "px-2 py-3 space-y-2.5" : "p-3"
        )}
      >
        {/* Pinned Quick-Access Section */}
        {pinnedLinks.length > 0 && (
          <div className={cn(!collapsed && "rounded-xl border border-amber-200/80 bg-amber-50/30 p-1.5")}>
            {!collapsed ? (
              <p className="mb-1 flex items-center justify-between px-2 text-[10px] font-bold uppercase tracking-wider text-amber-700">
                <span className="inline-flex items-center gap-1">
                  <Pin className="h-3 w-3" />
                  <span>Pinned</span>
                </span>
                <span>{pinnedLinks.length}</span>
              </p>
            ) : (
              <div className="mx-2 mb-1.5 border-t-2 border-amber-400" title="Pinned" />
            )}
            <div className="space-y-0.5">
              {pinnedLinks.map((item) => renderNavLink(item, true))}
            </div>
          </div>
        )}

        {visibleNavGroups.map((group) => (
          <div key={group.label}>
            {!collapsed ? (
              <p className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                {group.label}
              </p>
            ) : (
              <div className="mx-2 mb-1.5 border-t border-gray-200/80" title={group.label} />
            )}
            <div className="space-y-0.5">
              {group.links.map((item) => renderNavLink(item, false))}
            </div>
          </div>
        ))}

        {/* Unified System Controls & Session Actions (Integrated into slide bar as a single part) */}
        <div className="pt-2 border-t border-gray-100">
          {!collapsed && (
            <p className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
              System &amp; Session
            </p>
          )}
          <div className="space-y-0.5">
            {canViewOrders && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void requestNotificationPermission();
                    unlockNotificationAudio();
                    testNotification();
                  }}
                  title={collapsed ? "Test notification" : undefined}
                  className={cn(
                    "flex w-full items-center rounded-lg text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50",
                    collapsed ? "justify-center px-2 py-2.5" : "gap-3 px-3 py-2"
                  )}
                >
                  <BellRing className="h-4 w-4 text-green-600 shrink-0" />
                  {!collapsed && <span className="flex-1 text-left truncate">Test notification</span>}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !soundEnabled;
                    setSoundEnabled(next);
                    if (next) {
                      unlockNotificationAudio();
                      playNewOrderSound(`toggle-${Date.now()}`);
                      toast.success("Order alert sound on");
                    } else {
                      toast.message("Order alert sound off");
                    }
                  }}
                  title={collapsed ? (soundEnabled ? "Order sound on" : "Order sound off") : undefined}
                  className={cn(
                    "flex w-full items-center rounded-lg text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50",
                    collapsed ? "justify-center px-2 py-2.5" : "gap-3 px-3 py-2"
                  )}
                >
                  {soundEnabled ? (
                    <Volume2 className="h-4 w-4 text-green-600 shrink-0" />
                  ) : (
                    <VolumeX className="h-4 w-4 text-gray-400 shrink-0" />
                  )}
                  {!collapsed && (
                    <>
                      <span className="flex-1 text-left truncate">
                        {soundEnabled ? "Order sound on" : "Order sound off"}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.2 text-[10px] font-semibold",
                          soundEnabled ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-500"
                        )}
                      >
                        {soundEnabled ? "ON" : "OFF"}
                      </span>
                    </>
                  )}
                </button>
              </>
            )}

            <Link
              href="/dashboard"
              onClick={onNavigate}
              title={collapsed ? "My Profile & Password" : undefined}
              className={cn(
                "flex items-center rounded-lg text-sm font-medium text-gray-700 transition-colors hover:bg-green-50 hover:text-green-700",
                collapsed ? "justify-center px-2 py-2.5" : "gap-3 px-3 py-2"
              )}
            >
              <UserCircle className="h-4 w-4 text-green-600 shrink-0" />
              {!collapsed && <span className="flex-1 truncate">My Profile &amp; Password</span>}
            </Link>

            <Link
              href="/"
              onClick={onNavigate}
              title={collapsed ? "Back to Store" : undefined}
              className={cn(
                "flex items-center rounded-lg text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50",
                collapsed ? "justify-center px-2 py-2.5" : "gap-3 px-3 py-2"
              )}
            >
              <Store className="h-4 w-4 text-green-600 shrink-0" />
              {!collapsed && <span className="flex-1 truncate">← Back to Store</span>}
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              title={collapsed ? "Logout" : undefined}
              className={cn(
                "flex w-full items-center rounded-lg text-sm font-medium text-red-600 transition-colors hover:bg-red-50 hover:text-red-700",
                collapsed ? "justify-center px-2 py-2.5" : "gap-3 px-3 py-2"
              )}
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="flex-1 text-left truncate">Logout</span>}
            </button>
          </div>
        </div>
      </nav>
    </aside>
  );
}
