"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { Toaster } from "sonner";
import { useCartSync } from "@/hooks/use-cart-sync";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { CapacitorMobileProvider } from "@/components/mobile/capacitor-mobile-provider";
import {
  applyHomeThemeToDocument,
  normalizeHomeThemePrefs,
  readLocalHomeTheme,
} from "@/utils/home-theme-prefs";

function CartSyncProvider({ children }: { children: React.ReactNode }) {
  useCartSync();
  return <>{children}</>;
}

function StoreThemeSync() {
  const { settings } = useStoreSettings();
  const pathname = usePathname();
  const isAdmin = pathname?.startsWith("/admin");

  useEffect(() => {
    const prefs = settings?.home_theme
      ? normalizeHomeThemePrefs(settings.home_theme)
      : readLocalHomeTheme() || normalizeHomeThemePrefs(null);
    applyHomeThemeToDocument(prefs, Boolean(isAdmin));
  }, [settings?.home_theme, isAdmin]);

  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <CartSyncProvider>
      <StoreThemeSync />
      <CapacitorMobileProvider>
        {children}
        <Toaster position="top-center" richColors closeButton />
      </CapacitorMobileProvider>
    </CartSyncProvider>
  );
}
