"use client";

import { useEffect } from "react";
import Link from "next/link";
import { FileSpreadsheet, Tag, Printer } from "lucide-react";
import { PosInvoiceBilling } from "@/components/erp/pos-invoice-billing";
import { AdminPrinterSettings } from "@/components/admin/admin-printer-settings";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { canAccessAdminRoute } from "@/utils/roles";

export default function PosPage() {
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
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-[#1a365d] px-3 py-1.5 text-xs sm:text-sm font-semibold text-white shadow-sm">
          <FileSpreadsheet className="h-4 w-4" />
          <span>Invoice POS Billing</span>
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

      <PosInvoiceBilling />
    </div>
  );
}
