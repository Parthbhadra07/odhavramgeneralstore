"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Printer, Stamp, Settings, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getStampPrefs } from "@/utils/stamp-prefs";
import { buildShopStampSvgHtml } from "@/utils/print-stamp";
import { useAuth } from "@/hooks/use-auth";
import { isCashier } from "@/utils/roles";

export const REPORT_PRINT_EVENT = "ogs-report-print-modal";

export interface ReportPrintRequestDetail {
  docTitle: string;
  storeName?: string | null;
  storePhone?: string | null;
  storeGst?: string | null;
  defaultIncludeStamp?: boolean;
  onConfirm: (includeStamp: boolean) => void;
}

/**
 * Triggers the Report Print Stamp Prompt if mounted in AdminShell,
 * or falls back directly to executing onConfirm with default stamp preference.
 */
export function requestReportPrintWithStampOption(detail: ReportPrintRequestDetail): boolean {
  if (typeof window === "undefined") return false;
  const hasModal = document.getElementById("ogs-report-print-stamp-host");
  if (!hasModal) {
    const fallbackInclude =
      detail.defaultIncludeStamp ?? getStampPrefs().includeOnReportsDefault;
    detail.onConfirm(fallbackInclude);
    return true;
  }
  window.dispatchEvent(new CustomEvent<ReportPrintRequestDetail>(REPORT_PRINT_EVENT, { detail }));
  return true;
}

export function ReportPrintStampModal() {
  const { profile } = useAuth();
  const cashierUser = isCashier(profile?.role);
  const [request, setRequest] = useState<ReportPrintRequestDetail | null>(null);
  const [includeStamp, setIncludeStamp] = useState(true);
  const [stampKey, setStampKey] = useState(0);

  useEffect(() => {
    const onRequest = (e: Event) => {
      const detail = (e as CustomEvent<ReportPrintRequestDetail>).detail;
      if (!detail) return;
      const defaultChoice =
        detail.defaultIncludeStamp ?? getStampPrefs().includeOnReportsDefault;
      setIncludeStamp(defaultChoice);
      setStampKey((k) => k + 1);
      setRequest(detail);
    };

    const onStampChanged = () => setStampKey((k) => k + 1);

    window.addEventListener(REPORT_PRINT_EVENT, onRequest);
    window.addEventListener("ogs-stamp-settings-changed", onStampChanged);
    return () => {
      window.removeEventListener(REPORT_PRINT_EVENT, onRequest);
      window.removeEventListener("ogs-stamp-settings-changed", onStampChanged);
    };
  }, []);

  useEffect(() => {
    if (!request) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setRequest(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const confirmed = request;
        const flag = includeStamp;
        setRequest(null);
        confirmed.onConfirm(flag);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [request, includeStamp]);

  const previewHtml = request
    ? buildShopStampSvgHtml({
        storeName: request.storeName,
        subText: request.storeGst
          ? `GST: ${request.storeGst}`
          : request.storePhone
          ? `PH: ${request.storePhone}`
          : undefined,
        size: 68,
        idPrefix: `modal-preview-${stampKey}`,
      })
    : "";

  return (
    <>
      <div id="ogs-report-print-stamp-host" className="hidden print:hidden" />
      {request && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs print:hidden"
          onClick={() => setRequest(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-gray-200 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b bg-slate-50 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
                  <Printer className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-gray-900">Print Report Options</h3>
                  <p className="text-[11px] text-gray-500 truncate max-w-[240px]">
                    {request.docTitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRequest(null)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <label className="flex items-start gap-3 rounded-xl border border-gray-200 bg-blue-50/40 p-3.5 cursor-pointer hover:bg-blue-50/70 transition">
                <input
                  type="checkbox"
                  checked={includeStamp}
                  onChange={(e) => setIncludeStamp(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-blue-700 focus:ring-blue-600"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
                    <Stamp className="h-4 w-4 text-blue-700" />
                    <span>Add Official Shop Stamp on Report</span>
                  </div>
                  <p className="mt-0.5 text-xs text-gray-600">
                    Places your shop rubber stamp above the authorized signatory line at the bottom of the report.
                  </p>
                </div>
              </label>

              {/* Live Stamp Preview */}
              <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-3 flex items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                    Stamp Preview
                  </p>
                  <p className="text-xs text-gray-600">
                    {includeStamp
                      ? "Stamp will be printed at the bottom."
                      : "Printing without shop stamp."}
                  </p>
                  {!cashierUser && (
                    <Link
                      href="/admin/settings#stamp"
                      onClick={() => setRequest(null)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline pt-1"
                    >
                      <Settings className="h-3 w-3" />
                      <span>Design / Edit Stamp in Settings</span>
                    </Link>
                  )}
                </div>
                <div
                  className={
                    includeStamp
                      ? "flex items-center justify-center p-1"
                      : "flex items-center justify-center p-1 opacity-20 grayscale"
                  }
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t bg-gray-50 px-5 py-3">
              <Button type="button" variant="outline" size="sm" onClick={() => setRequest(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                autoFocus
                onClick={() => {
                  const confirmed = request;
                  const flag = includeStamp;
                  setRequest(null);
                  confirmed.onConfirm(flag);
                }}
                className="gap-1.5 bg-blue-700 hover:bg-blue-800 text-white font-bold"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print Report</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
