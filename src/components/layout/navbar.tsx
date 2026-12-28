"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useMounted } from "@/hooks/use-mounted";
import {
  ShoppingCart,
  User,
  Menu,
  X,
  Heart,
  LayoutDashboard,
  MapPin,
  Percent,
  Zap,
} from "lucide-react";
import { APP_NAME, FREE_DELIVERY_MIN, STORE_PHONE, STORE_PHONE_TEL } from "@/lib/constants";
import { CallStoreButton } from "@/components/call-store-button";
import { useAuth } from "@/hooks/use-auth";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { normalizeHomeThemePrefs, readLocalHomeTheme } from "@/utils/home-theme-prefs";
import { getDefaultAdminRoute, getRolePortalLabel } from "@/utils/roles";
import { useCartStore } from "@/store/cart-store";
import { SearchBar } from "@/components/search-bar";
import { CartDrawer } from "@/components/cart-drawer";
import { cn } from "@/utils/cn";

const navLinks = [
  { href: "/", label: "Home" },
  { href: "/products", label: "Shop" },
  { href: "/products?deals=true", label: "Offers & Deals" },
  { href: "/track-order", label: "Track Order" },
  { href: "/contact", label: "Contact" },
];

export function Navbar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const mounted = useMounted();
  const { profile, isStaff } = useAuth();
  const { settings } = useStoreSettings();
  const customLogo = mounted ? settings?.store_logo_url?.trim() || "" : "";
  const homeTheme = !mounted
    ? null
    : settings?.home_theme
      ? normalizeHomeThemePrefs(settings.home_theme)
      : readLocalHomeTheme();
  const accentBtn = homeTheme?.buttonAccentColor || "var(--site-primary)";
  const navbarBg = homeTheme?.navbarBgColor || "#ffffff";
  const { getItemCount, setOpen } = useCartStore();
  const itemCount = mounted ? getItemCount() : 0;

  if (pathname?.startsWith("/admin")) {
    return null;
  }

  const isHomePage = pathname === "/";
  const isCatalogPage = Boolean(
    pathname?.startsWith("/products") ||
    pathname?.startsWith("/categories") ||
    pathname === "/products"
  );

  return (
    <>
      <header
        data-main-navbar="true"
        style={{ backgroundColor: navbarBg }}
        className={cn(
          "main-website-header sticky top-0 z-40 backdrop-blur transition-colors",
          !isHomePage && "border-b border-gray-200/80",
          (isCatalogPage || isHomePage) && "hidden md:block"
        )}
      >
        <div className="container mx-auto px-4">
          <div className="flex h-16 items-center justify-between gap-3">
            <div className="flex items-center gap-3 shrink-0">
              <Link href="/" className="group flex shrink-0 items-center gap-2">
                <div
                  className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-white p-0.5 shadow-sm transition-transform group-hover:scale-105"
                  style={{ borderColor: "var(--site-accent)" }}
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
                      priority
                      className="h-full w-full rounded-full object-contain"
                    />
                  )}
                </div>
                <div className="flex flex-col">
                  <span className="hidden text-base font-black leading-tight sm:inline" style={{ color: "var(--site-header-start)" }}>
                    {settings?.store_name || APP_NAME}
                  </span>
                  <span className="text-sm font-black sm:hidden" style={{ color: "var(--site-header-start)" }}>OGS</span>
                  <span className="hidden text-[10px] font-semibold uppercase tracking-wider sm:inline" style={{ color: "var(--site-primary)" }}>
                    Vapi · Free Delivery ₹{FREE_DELIVERY_MIN}+
                  </span>
                </div>
              </Link>

              {/* JioMart-style Quick | Shop All Pill Switcher */}
              <div className="hidden xl:flex items-center rounded-full bg-gray-100 p-0.5 text-xs font-bold border border-gray-200/70">
                <Link
                  href="/products?deals=true"
                  className="flex items-center gap-1 rounded-full px-3 py-1 text-gray-700 hover:text-gray-950 transition"
                >
                  <Zap className="h-3 w-3 text-amber-500" />
                  <span>Quick Deals</span>
                </Link>
                <Link
                  href="/products"
                  style={{ backgroundColor: accentBtn }}
                  className="rounded-full px-3 py-1 text-white shadow-2xs transition hover:opacity-90"
                >
                  Shop All
                </Link>
              </div>

              {/* Delivery Location Pill */}
              <Link
                href="/track-order"
                className="hidden lg:flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-gray-600 hover:bg-gray-100/80 transition"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" style={{ color: accentBtn }} />
                <div className="leading-tight">
                  <span className="block text-[10px] font-semibold text-gray-400">Delivering to</span>
                  <span className="block text-[11px] font-bold text-gray-800">Vapi, Gujarat</span>
                </div>
              </Link>
            </div>

            <div className="hidden flex-1 max-w-xl md:block">
              <SearchBar />
            </div>

            {!isHomePage && (
              <nav className="hidden items-center gap-5 xl:flex">
                {navLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={cn(
                      "text-sm font-medium transition hover:opacity-80 whitespace-nowrap",
                      pathname === link.href ? "font-bold text-[var(--site-primary)]" : "text-gray-700 hover:text-[var(--site-primary)]"
                    )}
                  >
                    {link.label}
                  </Link>
                ))}
              </nav>
            )}

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <Link
                href="/products?deals=true"
                className="hidden sm:flex h-8 w-8 items-center justify-center rounded-full border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 transition"
                title="Offers & Deals"
                aria-label="Offers & Deals"
              >
                <Percent className="h-4 w-4" />
              </Link>
              <a
                href={STORE_PHONE_TEL}
                style={{ color: "var(--site-primary)", borderColor: "var(--site-primary)" }}
                className="hidden items-center gap-1 rounded-full px-3 py-1 text-xs font-bold hover:bg-gray-50 border/30 border xl:flex transition"
              >
                {STORE_PHONE}
              </a>
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="relative rounded-lg p-2 text-gray-700 hover:bg-green-50 transition"
                aria-label="Open cart"
              >
                <ShoppingCart className="h-5 w-5" />
                {itemCount > 0 && (
                  <span
                    className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold text-white shadow-xs"
                    style={{ backgroundColor: accentBtn }}
                  >
                    {itemCount > 9 ? "9+" : itemCount}
                  </span>
                )}
              </button>

              {profile ? (
                <div className="hidden items-center gap-1 sm:flex">
                  <Link
                    href="/dashboard/wishlist"
                    className="rounded-lg p-2 text-gray-700 hover:bg-green-50 transition"
                    aria-label="Wishlist"
                  >
                    <Heart className="h-5 w-5" />
                  </Link>
                  <Link
                    href="/dashboard"
                    className="rounded-lg p-2 text-gray-700 hover:bg-green-50 transition"
                    aria-label="Account"
                  >
                    <User className="h-5 w-5" />
                  </Link>
                  {isStaff && (
                    <Link
                      href={getDefaultAdminRoute(profile?.role)}
                      className="rounded-lg p-2 text-gray-700 hover:bg-green-50 transition"
                      aria-label={getRolePortalLabel(profile?.role)}
                    >
                      <LayoutDashboard className="h-5 w-5" />
                    </Link>
                  )}
                </div>
              ) : (
                <Link
                  href="/auth/login"
                  style={{ backgroundColor: accentBtn }}
                  className="hidden rounded-lg px-4 py-2 text-sm font-bold text-white shadow-sm hover:opacity-90 transition sm:block"
                >
                  Sign In
                </Link>
              )}

              <button
                type="button"
                className="rounded-lg p-2 text-gray-700 hover:bg-green-50 lg:hidden transition"
                onClick={() => setMobileOpen(!mobileOpen)}
                aria-label="Toggle menu"
              >
                {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
              </button>
            </div>
          </div>

          {!isCatalogPage && (
            <div className="pb-3 md:hidden">
              <SearchBar />
            </div>
          )}
        </div>

        <div
          className={cn(
            "border-t border-green-100 bg-white lg:hidden",
            mobileOpen ? "block" : "hidden"
          )}
        >
          <nav className="container mx-auto flex flex-col gap-1 px-4 py-3">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-lg px-3 py-2 text-gray-700 hover:bg-green-50"
                onClick={() => setMobileOpen(false)}
              >
                {link.label}
              </Link>
            ))}
            {!profile && (
              <Link
                href="/auth/login"
                className="rounded-lg px-3 py-2 font-bold text-green-700 hover:bg-green-50"
                onClick={() => setMobileOpen(false)}
              >
                Sign In
              </Link>
            )}
            {profile && (
              <>
                <Link
                  href="/dashboard"
                  className="rounded-lg px-3 py-2 text-gray-700 hover:bg-green-50"
                  onClick={() => setMobileOpen(false)}
                >
                  My Account
                </Link>
                {isStaff && (
                  <Link
                    href={getDefaultAdminRoute(profile?.role)}
                    className="rounded-lg px-3 py-2 text-gray-700 hover:bg-green-50"
                    onClick={() => setMobileOpen(false)}
                  >
                    {getRolePortalLabel(profile?.role)}
                  </Link>
                )}
              </>
            )}
          </nav>
        </div>
      </header>
      <CartDrawer />
    </>
  );
}
