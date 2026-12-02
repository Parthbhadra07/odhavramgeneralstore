"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Zap, Tag, Printer } from "lucide-react";
import { PosQuickBilling } from "@/components/erp/pos-quick-billing";
import { AdminPrinterSettings } from "@/components/admin/admin-printer-settings";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { canAccessAdminRoute } from "@/utils/roles";

export default function QuickPosPage() {
  const { profile } = useAuth();
  const canCheckPrice = canAccessAdminRoute(
    profile?.role,
    "/admin/inventory/price-checker"
  );

  // Shortcut for Printer Settings (F10 or Alt+P)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F10" || (e.altKey && (e.key === "p" || e.key === "P"))) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("open-printer-settings"));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm">
          <Zap className="h-4 w-4 text-amber-200" />
          <span>Quick POS Billing</span>
          <span className="rounded-full bg-amber-300 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-green-950">
            QUICK
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AdminPrinterSettings
            triggerButton={
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 border-green-300 bg-green-50 text-green-900 hover:bg-green-100 font-semibold text-xs shadow-sm cursor-pointer"
                title="Configure thermal printer & Bluetooth (F10)"
              >
                <Printer className="h-3.5 w-3.5 text-green-700" />
                Printer Settings
              </Button>
            }
          />

          {canCheckPrice && (
            <Link href="/admin/inventory/price-checker">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 font-semibold text-xs shadow-sm"
              >
                <Tag className="h-3.5 w-3.5 text-blue-600" />
                Full Price &amp; Stock Checker
              </Button>
            </Link>
          )}
        </div>
      </div>

      <PosQuickBilling />
    </div>
  );
}
