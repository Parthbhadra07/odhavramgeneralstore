"use client";

import { useEffect, useRef, useState } from "react";
import {
  Save,
  Settings,
  Printer,
  Calendar,
  Award,
  Landmark,
  Stamp,
  RotateCcw,
  Upload,
  Trash2,
  Palette,
  Sparkles,
  Eye,
} from "lucide-react";
import {
  getFinancialYearList,
  getFinancialYear,
  setActiveFinancialYearCode,
  formatFiscalBillNumber,
} from "@/utils/financial-year";
import {
  getAutoPrintPreference,
  getPrinterName,
  setAutoPrintPreference,
  setLocalReceiptWidth,
  setPrinterName,
  RECEIPT_WIDTH_OPTIONS,
  type ReceiptWidth,
} from "@/utils/printer-prefs";
import {
  BARCODE_FONT_OPTIONS,
  BARCODE_PAPER_OPTIONS,
  collectCurrentStorePrintPrefs,
  getBarcodePrinterPrefs,
  PRINT_DENSITY_OPTIONS,
  setBarcodePrinterPrefs,
} from "@/utils/barcode-printer-prefs";
import { toast } from "sonner";
import { settingsService } from "@/services/erp";
import type {
  BarcodeFontFamily,
  BarcodePaperType,
  PrintDensity,
  StoreSettings,
} from "@/types/erp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BluetoothPrinterPanel } from "@/components/admin/bluetooth-printer-panel";
import {
  DEFAULT_STAMP_PREFS,
  STAMP_COLOR_PRESETS,
  getStampPrefs,
  resetStampPrefs,
  setStampPrefs,
  syncStampPrefsFromStoreSettings,
  type ShopStampPrefs,
  type StampShape,
  type StampSizeScale,
} from "@/utils/stamp-prefs";
import { buildShopStampSvgHtml } from "@/utils/print-stamp";
import {
  DEFAULT_HOME_THEME,
  FESTIVAL_EFFECT_OPTIONS,
  HOME_THEME_PRESETS,
  normalizeHomeThemePrefs,
  type HomeSeasonalMotif,
  type HomeThemePrefs,
} from "@/utils/home-theme-prefs";
import { FestivalCardCorner, FestivalEffects, getFestivalGreeting } from "@/components/home/festival-effects";

async function resizeLogoFileToDataUrl(file: File): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read logo file"));
    reader.readAsDataURL(file);
  });

  if (file.type === "image/svg+xml" || file.size <= 35 * 1024) {
    return rawUrl;
  }

  return await new Promise<string>((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const maxDim = 320;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(rawUrl);
        return;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      try {
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(rawUrl);
      }
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}

export default function AdminSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeThemeHighlight, setActiveThemeHighlight] = useState<string | null>(null);
  const [form, setForm] = useState({
    store_name: "",
    store_mobile: "",
    store_address: "",
    store_logo_url: "",
    gst_number: "",
    currency: "INR",
    default_gst_percentage: 5,
    upi_id: "",
    upi_merchant_name: "",
    enable_upi_qr: false,
    receipt_header_text: "",
    receipt_footer_text: "",
    receipt_width: "80mm" as ReceiptWidth,
    printer_name: "",
    auto_print: true,
    barcode_paper: "roll58" as BarcodePaperType,
    barcode_density: "normal" as PrintDensity,
    barcode_font: "courier" as BarcodeFontFamily,
    barcode_font_size: 10,
    receipt_font_size: 11,
    active_financial_year: "auto",
    enable_loyalty_points: true,
    loyalty_point_value: 1,
    loyalty_points_per_100: 1,
    loyalty_min_points_redeem: 0,
    bank_name: "",
    bank_account_no: "",
    bank_ifsc: "",
    bank_branch: "",
    invoice_terms: "",
  });
  const [stampForm, setStampForm] = useState<ShopStampPrefs>(() => ({
    ...DEFAULT_STAMP_PREFS,
  }));
  const [homeThemeForm, setHomeThemeForm] = useState<HomeThemePrefs>(() => ({
    ...DEFAULT_HOME_THEME,
  }));
  const [savingTheme, setSavingTheme] = useState(false);
  const [savingStamp, setSavingStamp] = useState(false);
  const [savingLogo, setSavingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const updateStampField = (patch: Partial<ShopStampPrefs>) => {
    setStampForm((prev) => {
      const next = setStampPrefs({ ...prev, ...patch }, { markPending: true });
      return next;
    });
  };

  useEffect(() => {
    settingsService.clearCache();
    settingsService.get().then((s: StoreSettings) => {
      setForm({
        store_name: s.store_name,
        store_mobile: s.store_mobile,
        store_address: s.store_address ?? "",
        store_logo_url: s.store_logo_url ?? "",
        gst_number: s.gst_number ?? "",
        currency: s.currency ?? "INR",
        default_gst_percentage: Number(s.default_gst_percentage ?? 5),
        upi_id: s.upi_id ?? "",
        upi_merchant_name: s.upi_merchant_name ?? "",
        enable_upi_qr: s.enable_upi_qr,
        receipt_header_text: s.receipt_header_text ?? "",
        receipt_footer_text: s.receipt_footer_text ?? "",
        receipt_width: s.receipt_width,
        printer_name: getPrinterName(),
        auto_print: getAutoPrintPreference(),
        barcode_paper: getBarcodePrinterPrefs().paperType,
        barcode_density: getBarcodePrinterPrefs().printDensity,
        barcode_font: getBarcodePrinterPrefs().fontFamily,
        barcode_font_size: getBarcodePrinterPrefs().fontSize,
        receipt_font_size: getBarcodePrinterPrefs().receiptFontSize,
        active_financial_year: s.active_financial_year ?? "auto",
        enable_loyalty_points: s.enable_loyalty_points ?? true,
        loyalty_point_value: Number(s.loyalty_point_value ?? 1),
        loyalty_points_per_100: Number(s.loyalty_points_per_100 ?? 1),
        loyalty_min_points_redeem: Number(s.loyalty_min_points_redeem ?? 0),
        bank_name: s.bank_name ?? "TAMILNAD MERCANTILE BANK LTD",
        bank_account_no: s.bank_account_no ?? "391700050900006",
        bank_ifsc: s.bank_ifsc ?? "TMBL0000391",
        bank_branch: s.bank_branch ?? "",
        invoice_terms: s.invoice_terms ?? "1. GOODS ONCE SOLD WILL NOT BE ACCEPTED.\n2. CHEQUE RETURN CHARGES RS.500 WILL BE TAKEN EXTRA.\n3. ALL DISPUTES SUBJECT TO LOCAL JURISDICTION.",
      });
      setStampForm(syncStampPrefsFromStoreSettings(s.stamp_prefs));
      setHomeThemeForm(normalizeHomeThemePrefs(s.home_theme));
      setLoading(false);
    });
  }, []);

  const handleSaveLogo = async (overrideUrl?: string | null) => {
    setSavingLogo(true);
    try {
      const nextUrl =
        overrideUrl !== undefined
          ? overrideUrl
          : form.store_logo_url.trim() || null;
      await settingsService.update({ store_logo_url: nextUrl });
      setForm((prev) => ({ ...prev, store_logo_url: nextUrl ?? "" }));
      toast.success(nextUrl ? "Store logo saved" : "Reset to default store logo");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save logo");
    } finally {
      setSavingLogo(false);
    }
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file (PNG, JPG, WEBP, SVG)");
      return;
    }
    try {
      const dataUrl = await resizeLogoFileToDataUrl(file);
      await handleSaveLogo(dataUrl);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to process logo");
    }
  };

  const handleSaveStamp = async () => {
    setSavingStamp(true);
    try {
      const normalized = setStampPrefs(stampForm, { markPending: true });
      await settingsService.update({ stamp_prefs: normalized });
      setStampForm(getStampPrefs());
      toast.success("Stamp design saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save stamp");
    } finally {
      setSavingStamp(false);
    }
  };

  const handleSaveHomeTheme = async () => {
    setSavingTheme(true);
    try {
      const normalized = normalizeHomeThemePrefs(homeThemeForm);
      await settingsService.update({ home_theme: normalized });
      setHomeThemeForm(normalized);
      toast.success("Home page colors & theme saved!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save home theme");
    } finally {
      setSavingTheme(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const normalizedStamp = setStampPrefs(stampForm, { markPending: true });
      await settingsService.update({
        store_name: form.store_name.trim(),
        store_mobile: form.store_mobile.trim(),
        store_address: form.store_address.trim() || null,
        store_logo_url: form.store_logo_url.trim() || null,
        gst_number: form.gst_number.trim() || null,
        currency: form.currency.trim() || "INR",
        default_gst_percentage: form.default_gst_percentage,
        upi_id: form.upi_id.trim() || null,
        upi_merchant_name: form.upi_merchant_name.trim() || null,
        enable_upi_qr: form.enable_upi_qr,
        receipt_header_text: form.receipt_header_text.trim() || null,
        receipt_footer_text: form.receipt_footer_text.trim() || null,
        receipt_width: form.receipt_width,
        active_financial_year: form.active_financial_year,
        enable_loyalty_points: form.enable_loyalty_points,
        loyalty_point_value: form.loyalty_point_value,
        loyalty_points_per_100: form.loyalty_points_per_100,
        loyalty_min_points_redeem: form.loyalty_min_points_redeem,
        bank_name: form.bank_name.trim() || null,
        bank_account_no: form.bank_account_no.trim() || null,
        bank_ifsc: form.bank_ifsc.trim() || null,
        bank_branch: form.bank_branch.trim() || null,
        invoice_terms: form.invoice_terms.trim() || null,
        stamp_prefs: normalizedStamp,
        home_theme: normalizeHomeThemePrefs(homeThemeForm),
        print_prefs: collectCurrentStorePrintPrefs({
          receiptWidth: form.receipt_width,
          printerName: form.printer_name,
          autoPrint: form.auto_print,
          paperType: form.barcode_paper,
          printDensity: form.barcode_density,
          fontFamily: form.barcode_font,
          fontSize: form.barcode_font_size,
          receiptFontSize: form.receipt_font_size,
        }),
      });
      setActiveFinancialYearCode(form.active_financial_year);
      setLocalReceiptWidth(form.receipt_width);
      setPrinterName(form.printer_name);
      setAutoPrintPreference(form.auto_print);
      setBarcodePrinterPrefs({
        paperType: form.barcode_paper,
        printDensity: form.barcode_density,
        fontFamily: form.barcode_font,
        fontSize: form.barcode_font_size,
        receiptFontSize: form.receipt_font_size,
      });
      setStampForm(getStampPrefs());
      toast.success("Settings saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p className="p-8">Loading settings...</p>;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-100 text-green-700">
          <Settings className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold">Store Settings</h1>
          <p className="text-sm text-gray-600">
            Configure store details, receipts, and UPI payments
          </p>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="mb-4 font-semibold">Store Information</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium">Store Name</label>
              <Input
                value={form.store_name}
                onChange={(e) => setForm({ ...form, store_name: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Mobile Number</label>
              <Input
                value={form.store_mobile}
                onChange={(e) => setForm({ ...form, store_mobile: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">GST Number</label>
              <Input
                placeholder="22AAAAA0000A1Z5"
                value={form.gst_number}
                onChange={(e) => setForm({ ...form, gst_number: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Default GST %</label>
              <Input
                type="number"
                min={0}
                max={28}
                value={form.default_gst_percentage}
                onChange={(e) => setForm({ ...form, default_gst_percentage: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Currency</label>
              <Input
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2 rounded-xl border border-gray-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-start gap-4">
                <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-white p-1.5 shadow-xs">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={form.store_logo_url.trim() || "/logo.png"}
                    alt="Store Logo Preview"
                    onError={(e) => {
                      if (!e.currentTarget.src.endsWith("/logo.png")) {
                        e.currentTarget.src = "/logo.png";
                      }
                    }}
                    className="h-full w-full rounded-lg object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <label className="block text-sm font-medium text-gray-900">
                        Store Logo
                      </label>
                      <p className="text-xs text-gray-500">
                        {form.store_logo_url.trim()
                          ? "Using custom logo across navbar, sidebar, thermal print & watermark"
                          : "Using default /logo.png (upload an image or enter a URL below)"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleLogoFileChange}
                        className="hidden"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={savingLogo}
                        onClick={() => logoInputRef.current?.click()}
                        className="gap-1.5 text-xs bg-white"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Upload Logo
                      </Button>
                      {form.store_logo_url.trim() && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={savingLogo}
                          onClick={() => handleSaveLogo(null)}
                          className="gap-1 text-xs text-red-600 hover:text-red-700 bg-white"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Use Default
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      placeholder="https://... or /logo.png"
                      value={form.store_logo_url}
                      onChange={(e) => setForm({ ...form, store_logo_url: e.target.value })}
                      className="bg-white"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={savingLogo}
                      onClick={() => handleSaveLogo()}
                      className="shrink-0 gap-1.5"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Save Logo
                    </Button>
                  </div>
                </div>
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium">Store Address</label>
              <textarea
                value={form.store_address}
                onChange={(e) => setForm({ ...form, store_address: e.target.value })}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                rows={3}
              />
            </div>
          </div>
        </section>

        {/* WHOLESALE TAX INVOICE & AGENCY PRINT SETTINGS */}
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <Landmark className="h-5 w-5 text-green-700" />
            <div>
              <h2 className="font-semibold text-gray-900">Wholesale Invoice &amp; Agency Print Settings</h2>
              <p className="text-xs text-gray-500">
                Configure bank account details, branch, and terms &amp; conditions printed on wholesale tax invoices
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">Bank Name</label>
              <Input
                placeholder="e.g. TAMILNAD MERCANTILE BANK LTD"
                value={form.bank_name}
                onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Account Number</label>
              <Input
                placeholder="e.g. 391700050900006"
                value={form.bank_account_no}
                onChange={(e) => setForm({ ...form, bank_account_no: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">IFSC Code</label>
              <Input
                placeholder="e.g. TMBL0000391"
                value={form.bank_ifsc}
                onChange={(e) => setForm({ ...form, bank_ifsc: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Branch (Optional)</label>
              <Input
                placeholder="e.g. Vapi Main Branch"
                value={form.bank_branch}
                onChange={(e) => setForm({ ...form, bank_branch: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium">Invoice Terms &amp; Conditions</label>
              <textarea
                value={form.invoice_terms}
                onChange={(e) => setForm({ ...form, invoice_terms: e.target.value })}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                rows={4}
                placeholder="1. GOODS ONCE SOLD WILL NOT BE ACCEPTED.&#10;2. CHEQUE RETURN CHARGES RS.500 WILL BE TAKEN EXTRA.&#10;3. ALL DISPUTES SUBJECT TO LOCAL JURISDICTION."
              />
              <p className="mt-1 text-xs text-gray-500">
                Each line will appear as a separate term on printed wholesale tax invoices.
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <Calendar className="h-5 w-5 text-green-700" />
            <div>
              <h2 className="font-semibold text-gray-900">Financial Year & Billing Configuration</h2>
              <p className="text-xs text-gray-500">
                Indian Financial Year (April 1 to March 31) controls invoice numbering and sequence resets
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">Active Financial Year</label>
              <select
                value={form.active_financial_year}
                onChange={(e) => setForm({ ...form, active_financial_year: e.target.value })}
                className="w-full rounded-lg border px-3 py-2 text-sm bg-white"
              >
                <option value="auto">Auto / System (Current: FY {getFinancialYear().code})</option>
                {getFinancialYearList(2, 1).map((fy) => (
                  <option key={fy.code} value={fy.code}>
                    {fy.label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-gray-500">
                Select a specific financial year or keep Auto to calculate automatically.
              </p>
            </div>

            <div className="rounded-lg border bg-green-50/50 p-3.5 space-y-1.5 text-xs">
              <p className="font-semibold text-green-900 flex items-center justify-between">
                <span>Active Period: {getFinancialYear(form.active_financial_year !== "auto" ? form.active_financial_year : undefined).label}</span>
                <span className="rounded bg-green-200 px-1.5 py-0.5 text-[10px] text-green-900 font-bold">
                  {getFinancialYear(form.active_financial_year !== "auto" ? form.active_financial_year : undefined).quarterLabel}
                </span>
              </p>
              <p className="text-gray-600">
                Dates: <span className="font-medium text-gray-900">01-Apr-{getFinancialYear(form.active_financial_year !== "auto" ? form.active_financial_year : undefined).startYear}</span> to <span className="font-medium text-gray-900">31-Mar-{getFinancialYear(form.active_financial_year !== "auto" ? form.active_financial_year : undefined).endYear}</span>
              </p>
              <p className="text-gray-600">
                Invoice Number Preview:{" "}
                <span className="font-mono font-bold text-green-800">
                  {formatFiscalBillNumber(1, form.active_financial_year !== "auto" ? form.active_financial_year : undefined)}
                </span>
              </p>
            </div>
          </div>
        </section>

        {/* LOYALTY PROGRAM CONFIGURATION */}
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <Award className="h-5 w-5 text-green-700" />
            <div>
              <h2 className="font-semibold text-gray-900">Loyalty Points & Rewards Program</h2>
              <p className="text-xs text-gray-500">
                Reward repeat customers on both in-store POS billing and online web purchases
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border bg-slate-50 p-4">
              <div>
                <p className="text-sm font-semibold text-gray-900">Enable Customer Loyalty Program</p>
                <p className="text-xs text-gray-500">
                  When enabled, customers accumulate points on purchases and can redeem them for bill discounts.
                </p>
              </div>
              <label className="relative inline-flex cursor-pointer items-center">
                <input
                  type="checkbox"
                  checked={form.enable_loyalty_points}
                  onChange={(e) => setForm({ ...form, enable_loyalty_points: e.target.checked })}
                  className="peer sr-only"
                />
                <div className="peer h-6 w-11 rounded-full bg-gray-200 after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-gray-300 after:bg-white after:transition-all after:content-[''] peer-checked:bg-green-600 peer-checked:after:translate-x-full peer-checked:after:border-white peer-focus:outline-none"></div>
              </label>
            </div>

            {form.enable_loyalty_points && (
              <div className="grid gap-4 sm:grid-cols-3 pt-2">
                <div>
                  <label className="mb-1 block text-sm font-medium">
                    Point Value (₹ discount per 1 point)
                  </label>
                  <Input
                    type="number"
                    step="0.1"
                    min={0.1}
                    placeholder="1.00"
                    value={form.loyalty_point_value}
                    onChange={(e) =>
                      setForm({ ...form, loyalty_point_value: Number(e.target.value) || 1 })
                    }
                  />
                  <p className="mt-1 text-xs text-gray-500">
                    e.g. 1 point = ₹{form.loyalty_point_value.toFixed(2)} off on the bill
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium">
                    Points Earned per ₹100 spent
                  </label>
                  <Input
                    type="number"
                    step="0.5"
                    min={0}
                    placeholder="1"
                    value={form.loyalty_points_per_100}
                    onChange={(e) =>
                      setForm({ ...form, loyalty_points_per_100: Number(e.target.value) || 0 })
                    }
                  />
                  <p className="mt-1 text-xs text-gray-500">
                    A ₹1,000 bill awards {Math.floor(1000 / 100 * form.loyalty_points_per_100)} points
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium">
                    Min Points to Redeem
                  </label>
                  <Input
                    type="number"
                    min={0}
                    placeholder="0"
                    value={form.loyalty_min_points_redeem}
                    onChange={(e) =>
                      setForm({ ...form, loyalty_min_points_redeem: Number(e.target.value) || 0 })
                    }
                  />
                  <p className="mt-1 text-xs text-gray-500">
                    Minimum points a customer must have before redeeming
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="mb-4 font-semibold">UPI Payment</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">UPI ID</label>
              <Input
                placeholder="merchant@upi"
                value={form.upi_id}
                onChange={(e) => setForm({ ...form, upi_id: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Merchant Name</label>
              <Input
                placeholder="Odhavram General Store"
                value={form.upi_merchant_name}
                onChange={(e) =>
                  setForm({ ...form, upi_merchant_name: e.target.value })
                }
              />
            </div>
            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.enable_upi_qr}
                  onChange={(e) =>
                    setForm({ ...form, enable_upi_qr: e.target.checked })
                  }
                  className="rounded"
                />
                Enable UPI QR on receipts
              </label>
              <p className="mt-1 text-xs text-gray-500">
                Shows on all bills (except COD). Configure UPI ID above and enable this option.
              </p>
            </div>
          </div>
        </section>

        <section id="printer" className="rounded-xl border bg-white p-6 shadow-sm scroll-mt-20">
          <div className="mb-4 flex items-center gap-2">
            <Printer className="h-5 w-5 text-green-700" />
            <h2 className="font-semibold">Printer Settings</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">Thermal Paper Width</label>
              <select
                value={form.receipt_width}
                onChange={(e) =>
                  setForm({
                    ...form,
                    receipt_width: e.target.value as ReceiptWidth,
                  })
                }
                className="w-full rounded-lg border px-3 py-2 text-sm"
              >
                {RECEIPT_WIDTH_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-gray-500">
                Used for POS receipts, order bills, and sales history reprints.
              </p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Printer Name (optional)</label>
              <Input
                placeholder="e.g. TVS RP 3200, Epson TM-T82"
                value={form.printer_name}
                onChange={(e) => setForm({ ...form, printer_name: e.target.value })}
              />
              <p className="mt-1 text-xs text-gray-500">
                Select this printer in the browser print dialog when printing receipts.
              </p>
            </div>
            <div className="sm:col-span-2">
              <BluetoothPrinterPanel />
            </div>
            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.auto_print}
                  onChange={(e) => setForm({ ...form, auto_print: e.target.checked })}
                  className="rounded"
                />
                Auto-print when using Pay &amp; Print (F9) on POS
              </label>
            </div>
          </div>

          <div className="mt-6 border-t pt-6">
            <h3 className="mb-1 text-sm font-semibold text-gray-800">
              All Prints — Density &amp; Font
            </h3>
            <p className="mb-3 text-xs text-gray-500">
              Applies to POS receipts, order bills, and barcode labels. Thermal roll only — not A4.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium">Print Density</label>
                <select
                  value={form.barcode_density}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      barcode_density: e.target.value as PrintDensity,
                    })
                  }
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                >
                  {PRINT_DENSITY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium">Font Family</label>
                <select
                  value={form.barcode_font}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      barcode_font: e.target.value as BarcodeFontFamily,
                    })
                  }
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                >
                  {BARCODE_FONT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium">Receipt Font Size (80mm, px)</label>
                <Input
                  type="number"
                  min={8}
                  max={16}
                  value={form.receipt_font_size}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      receipt_font_size: Number(e.target.value) || 11,
                    })
                  }
                />
              </div>
            </div>
          </div>

          <div className="mt-6 border-t pt-6">
            <h3 className="mb-3 text-sm font-semibold text-gray-800">
              Barcode Label Paper
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium">Paper / Roll</label>
                <select
                  value={form.barcode_paper}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      barcode_paper: e.target.value as BarcodePaperType,
                    })
                  }
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                >
                  {BARCODE_PAPER_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium">Label Font Size (px)</label>
                <Input
                  type="number"
                  min={6}
                  max={18}
                  value={form.barcode_font_size}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      barcode_font_size: Number(e.target.value) || 10,
                    })
                  }
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-gray-500">
              Barcode labels print on thermal roll (58mm/80mm) or exact label size — not A4 paper.
            </p>
          </div>
        </section>

        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="mb-4 font-semibold">Receipt Text</h2>
          <div className="grid gap-4">
            <div>
              <label className="mb-1 block text-sm font-medium">Header Text</label>
              <Input
                placeholder="Thank You! Visit Again"
                value={form.receipt_header_text}
                onChange={(e) =>
                  setForm({ ...form, receipt_header_text: e.target.value })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Footer Text</label>
              <Input
                placeholder="Store name and contact"
                value={form.receipt_footer_text}
                onChange={(e) =>
                  setForm({ ...form, receipt_footer_text: e.target.value })
                }
              />
            </div>
          </div>
        </section>

        {/* SHOP STAMP DESIGNER */}
        <section id="stamp" className="rounded-xl border bg-white p-6 shadow-sm scroll-mt-20">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Stamp className="h-5 w-5 text-blue-700" />
              <div>
                <h2 className="font-semibold text-gray-900">Shop Rubber Stamp Designer</h2>
                <p className="text-xs text-gray-500">
                  Customize the shop stamp printed on Agency GST Invoices, Reports, Statements &amp; Receipts
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const defaults = resetStampPrefs({ markPending: true });
                  setStampForm(defaults);
                  toast.success("Stamp design reset to default (click Save Stamp to sync)");
                }}
                className="gap-1.5 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Default
              </Button>
              <Button
                type="button"
                size="sm"
                loading={savingStamp}
                onClick={handleSaveStamp}
                className="gap-1.5 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                Save Stamp Design
              </Button>
            </div>
          </div>

          <div className="grid gap-6 md:grid-cols-12">
            {/* Live Preview Box */}
            <div className="md:col-span-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-blue-200 bg-slate-50/70 p-5 text-center">
              <p className="mb-3 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                Live Stamp Preview
              </p>
              <div className="flex min-h-[130px] w-full items-center justify-center rounded-lg bg-white p-3 shadow-xs border border-gray-100">
                <div
                  dangerouslySetInnerHTML={{
                    __html: buildShopStampSvgHtml({
                      storeName: form.store_name,
                      subText: form.gst_number
                        ? `GST: ${form.gst_number}`
                        : form.store_mobile
                        ? `PH: ${form.store_mobile}`
                        : undefined,
                      size: 92,
                      idPrefix: "settings-preview",
                      prefsOverride: stampForm,
                    }),
                  }}
                />
              </div>
              <p className="mt-2.5 text-[11px] text-gray-500">
                For, <strong>{(form.store_name || "Store").toUpperCase()}</strong>
              </p>
            </div>

            {/* Stamp Editor Controls */}
            <div className="md:col-span-7 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-700">
                    Stamp Shape
                  </label>
                  <select
                    value={stampForm.shape}
                    onChange={(e) =>
                      updateStampField({ shape: e.target.value as StampShape })
                    }
                    className="w-full rounded-lg border px-3 py-2 text-sm bg-white"
                  >
                    <option value="round">Round (Circular Seal)</option>
                    <option value="oval">Oval (Corporate Seal)</option>
                    <option value="rectangular">Rectangular (Box Stamp)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-700">
                    Stamp Size
                  </label>
                  <select
                    value={stampForm.sizeScale}
                    onChange={(e) =>
                      updateStampField({
                        sizeScale: e.target.value as StampSizeScale,
                      })
                    }
                    className="w-full rounded-lg border px-3 py-2 text-sm bg-white"
                  >
                    <option value="sm">Compact / Small</option>
                    <option value="md">Standard / Medium</option>
                    <option value="lg">Bold / Large</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-gray-700">
                    Stamp Ink Color
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {STAMP_COLOR_PRESETS.map((preset) => (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => updateStampField({ color: preset.value })}
                        title={preset.label}
                        className={`h-7 w-7 rounded-full border-2 transition cursor-pointer ${
                          stampForm.color.toLowerCase() === preset.value.toLowerCase()
                            ? "border-gray-900 scale-110 shadow-sm"
                            : "border-white ring-1 ring-gray-300"
                        }`}
                        style={{ backgroundColor: preset.value }}
                      />
                    ))}
                    <div className="flex items-center gap-1.5 ml-2">
                      <input
                        type="color"
                        value={stampForm.color}
                        onChange={(e) =>
                          updateStampField({ color: e.target.value })
                        }
                        className="h-7 w-9 cursor-pointer rounded border p-0.5 bg-white"
                        title="Custom Stamp Ink Color"
                      />
                      <span className="text-xs font-mono text-gray-500">
                        {stampForm.color}
                      </span>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-700">
                    Top Ring / Header Text
                  </label>
                  <Input
                    placeholder={form.store_name || "Store Name"}
                    value={stampForm.topText}
                    onChange={(e) =>
                      updateStampField({ topText: e.target.value })
                    }
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-700">
                    Bottom Ring / Sub Text
                  </label>
                  <Input
                    placeholder={
                      form.gst_number
                        ? `GST: ${form.gst_number}`
                        : `PH: ${form.store_mobile || "Store Phone"}`
                    }
                    value={stampForm.bottomText}
                    onChange={(e) =>
                      updateStampField({ bottomText: e.target.value })
                    }
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-700">
                    Center Title
                  </label>
                  <Input
                    placeholder="OFFICIAL STAMP"
                    value={stampForm.centerText}
                    onChange={(e) =>
                      updateStampField({ centerText: e.target.value })
                    }
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-700">
                    Center Designation
                  </label>
                  <Input
                    placeholder="PROPRIETOR"
                    value={stampForm.centerSubText}
                    onChange={(e) =>
                      updateStampField({ centerSubText: e.target.value })
                    }
                  />
                </div>

                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-gray-700">
                      Stamp Tilt Angle ({stampForm.rotateDeg}°)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        updateStampField({
                          rotateDeg: DEFAULT_STAMP_PREFS.rotateDeg,
                        })
                      }
                      className="text-[11px] text-blue-600 hover:underline"
                    >
                      Reset angle
                    </button>
                  </div>
                  <input
                    type="range"
                    min={-18}
                    max={18}
                    value={stampForm.rotateDeg}
                    onChange={(e) =>
                      updateStampField({ rotateDeg: Number(e.target.value) })
                    }
                    className="w-full accent-blue-700"
                  />
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 pt-2 border-t text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stampForm.showStars}
                    onChange={(e) =>
                      updateStampField({ showStars: e.target.checked })
                    }
                    className="rounded"
                  />
                  <span>Show border stars (★ / •)</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stampForm.showInnerRing}
                    onChange={(e) =>
                      updateStampField({ showInnerRing: e.target.checked })
                    }
                    className="rounded"
                  />
                  <span>Show inner decorative frame</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={stampForm.includeOnReportsDefault}
                    onChange={(e) =>
                      updateStampField({
                        includeOnReportsDefault: e.target.checked,
                      })
                    }
                    className="rounded"
                  />
                  <span>Default ON for Reports (toggleable when printing each report)</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={stampForm.includeOnAgencyInvoice}
                    onChange={(e) =>
                      updateStampField({
                        includeOnAgencyInvoice: e.target.checked,
                      })
                    }
                    className="rounded"
                  />
                  <span>Include Shop Stamp on Agency Billing GST Invoices</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={stampForm.includeOnThermal}
                    onChange={(e) =>
                      updateStampField({
                        includeOnThermal: e.target.checked,
                      })
                    }
                    className="rounded"
                  />
                  <span>Include compact monochrome Shop Stamp on Thermal Receipts</span>
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* Home Page Theme & Color Customizer */}
        <section className="admin-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="admin-section-title flex items-center gap-2">
                <Palette className="h-5 w-5 text-rose-600" />
                Customer Website Theme, Colors &amp; Festival Studio
              </h2>
              <p className="mt-0.5 text-xs text-gray-500">
                Hover or pick any color or festival below — the Live Website Preview highlights the exact area changing in real time.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setHomeThemeForm({ ...DEFAULT_HOME_THEME })}
              >
                <RotateCcw className="mr-1 h-3.5 w-3.5" />
                Reset
              </Button>
              <Button
                type="button"
                size="sm"
                loading={savingTheme}
                onClick={handleSaveHomeTheme}
              >
                Save Website Theme
              </Button>
            </div>
          </div>

          <div className="grid gap-6 xl:grid-cols-12 items-start">
            {/* LEFT: Controls */}
            <div className="xl:col-span-7 space-y-5">
              {/* Quick Presets */}
              <div>
                <p className="mb-2 text-xs font-bold text-gray-700">1. Quick Festival &amp; Color Presets</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {HOME_THEME_PRESETS.map((preset) => {
                    const isSelected = homeThemeForm.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          setHomeThemeForm((prev) => ({
                            ...prev,
                            presetId: preset.id,
                            navbarBgColor: "#ffffff",
                            footerBgColor: preset.prefs.headerBgStart,
                            ...preset.prefs,
                          }))
                        }
                        className={`flex items-center gap-2 rounded-xl border p-2 text-left text-xs font-semibold transition cursor-pointer ${
                          isSelected
                            ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600"
                            : "border-gray-200 bg-white hover:bg-gray-50"
                        }`}
                      >
                        <span
                          className="h-6 w-6 shrink-0 rounded-full border border-black/10 shadow-2xs"
                          style={{
                            background: `linear-gradient(135deg, ${preset.prefs.headerBgStart}, ${preset.prefs.headerBgEnd})`,
                          }}
                        />
                        <span className="truncate">{preset.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Festival Animation Selector */}
              <div
                className="pt-3 border-t"
                onMouseEnter={() => setActiveThemeHighlight("seasonalMotif")}
                onMouseLeave={() => setActiveThemeHighlight(null)}
              >
                <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-gray-700">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  2. Festival Animation Effect (Santa, Holi Balloons &amp; Pichkari, Uttarayan Kites, Diwali &amp; More)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1 scrollbar-thin">
                  {FESTIVAL_EFFECT_OPTIONS.map((fest) => {
                    const active =
                      (homeThemeForm.seasonalMotif === "winter" ? "christmas" : homeThemeForm.seasonalMotif) ===
                      fest.id;
                    return (
                      <button
                        key={fest.id}
                        type="button"
                        onClick={() =>
                          setHomeThemeForm((prev) => ({
                            ...prev,
                            seasonalMotif: fest.id as HomeSeasonalMotif,
                          }))
                        }
                        className={`rounded-xl border p-2 text-left transition cursor-pointer ${
                          active
                            ? "border-amber-500 bg-amber-50/80 ring-1 ring-amber-500"
                            : "border-gray-200 bg-white hover:bg-gray-50"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
                          <span>{fest.emoji}</span>
                          <span className="truncate">{fest.label.split("(")[0].trim()}</span>
                        </div>
                        <p className="mt-0.5 text-[10px] text-gray-500 line-clamp-1">{fest.shortDesc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Interactive Color Pickers */}
              <div className="pt-3 border-t">
                <p className="mb-2 text-xs font-bold text-gray-700">
                  3. Website Colors (hover or pick a color to highlight that area on preview)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                  {[
                    ["navbarBgColor", "Top Navbar Background", "#ffffff", "Navbar strip background"],
                    ["headerBgStart", "Hero & Strip Top Color", "#7f1d1d", "Delivery bar + Hero top"],
                    ["headerBgEnd", "Hero & Strip Bottom Color", "#b91c1c", "Delivery bar + Hero bottom"],
                    ["accentColor", "Category 'From ₹' Bar", "#b4864b", "Bottom strip on categories"],
                    ["bestsellerBgStart", "Bestsellers Top Color", "#dc2626", "Bestsellers banner top"],
                    ["bestsellerBgEnd", "Bestsellers Bottom Color", "#b91c1c", "Bestsellers banner bottom"],
                    ["buttonAccentColor", "Buttons & Cart Accent", "#1d4ed8", "ADD+, Cart badge & links"],
                    ["pageBgTint", "Website Page Background", "#f8fafc", "Outer page backdrop"],
                    ["footerBgColor", "Footer Background", "#7f1d1d", "Bottom footer background"],
                  ].map(([fieldKey, label, fallback, desc]) => {
                    const currentVal = String(
                      homeThemeForm[fieldKey as keyof HomeThemePrefs] || fallback
                    );
                    const isFocused = activeThemeHighlight === fieldKey;
                    return (
                      <label
                        key={fieldKey}
                        onMouseEnter={() => setActiveThemeHighlight(fieldKey)}
                        onMouseLeave={() => setActiveThemeHighlight(null)}
                        onFocus={() => setActiveThemeHighlight(fieldKey)}
                        className={`block rounded-xl border p-2 transition cursor-pointer ${
                          isFocused
                            ? "border-amber-500 bg-amber-50/50 ring-1 ring-amber-400"
                            : "border-gray-200 bg-white hover:border-gray-300"
                        }`}
                      >
                        <span className="block font-bold text-gray-800">{label}</span>
                        <span className="mb-1.5 block text-[10px] text-gray-500">{desc}</span>
                        <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-2 py-1">
                          <input
                            type="color"
                            value={currentVal}
                            onChange={(e) => {
                              setActiveThemeHighlight(fieldKey);
                              setHomeThemeForm((prev) => ({
                                ...prev,
                                presetId: "custom",
                                [fieldKey]: e.target.value,
                              }));
                            }}
                            className="h-6 w-8 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                          />
                          <span className="font-mono text-[11px] font-semibold text-gray-700">
                            {currentVal}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Hero Copy */}
              <div className="grid gap-3 sm:grid-cols-2 pt-3 border-t">
                <Input
                  label="Hero Badge Text"
                  value={homeThemeForm.heroBadgeText}
                  onChange={(e) =>
                    setHomeThemeForm((prev) => ({ ...prev, heroBadgeText: e.target.value }))
                  }
                />
                <Input
                  label="Bestsellers Section Heading"
                  value={homeThemeForm.bestsellerTitle}
                  onChange={(e) =>
                    setHomeThemeForm((prev) => ({ ...prev, bestsellerTitle: e.target.value }))
                  }
                />
                <div className="sm:col-span-2">
                  <Input
                    label="Hero Main Headline"
                    value={homeThemeForm.heroTitle}
                    onChange={(e) =>
                      setHomeThemeForm((prev) => ({ ...prev, heroTitle: e.target.value }))
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label="Hero Subtitle"
                    value={homeThemeForm.heroSubtitle}
                    onChange={(e) =>
                      setHomeThemeForm((prev) => ({ ...prev, heroSubtitle: e.target.value }))
                    }
                  />
                </div>
              </div>
            </div>

            {/* RIGHT: Sticky Interactive Live Website Preview */}
            <div className="xl:col-span-5 xl:sticky xl:top-6 space-y-2.5">
              <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 font-bold text-gray-800">
                  <Eye className="h-4 w-4 text-blue-600" />
                  Live Website Preview
                </span>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                  {activeThemeHighlight
                    ? `Editing: ${
                        (
                          {
                            navbarBgColor: "Top Navbar",
                            headerBgStart: "Hero & Delivery Top",
                            headerBgEnd: "Hero & Delivery Bottom",
                            accentColor: "Category 'From ₹' Bars",
                            bestsellerBgStart: "Bestsellers Top",
                            bestsellerBgEnd: "Bestsellers Bottom",
                            buttonAccentColor: "Buttons & Cart Accent",
                            pageBgTint: "Page Background",
                            footerBgColor: "Website Footer",
                            seasonalMotif: "Festival Animation",
                          } as Record<string, string>
                        )[activeThemeHighlight] || activeThemeHighlight
                      }`
                    : "Hover any color to spotlight"}
                </span>
              </div>

              <div
                className={`rounded-2xl border border-gray-300 overflow-hidden shadow-md transition-all ${
                  activeThemeHighlight === "pageBgTint" ? "ring-4 ring-amber-400 ring-offset-2" : ""
                }`}
                style={{ backgroundColor: homeThemeForm.pageBgTint }}
              >
                {/* Preview Navbar + Connected JioMart Folder Tab */}
                <div
                  className={`border-b border-black/10 px-3 pt-2 transition-all ${
                    activeThemeHighlight === "navbarBgColor" ? "ring-3 ring-inset ring-amber-400" : ""
                  }`}
                  style={{
                    backgroundColor: homeThemeForm.navbarBgColor || "#ffffff",
                    color: homeThemeForm.headerBgStart,
                  }}
                >
                  <div className="flex items-center justify-between text-[11px] font-bold pb-1.5">
                    <span>Odhavram General Store</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[9.5px] font-black text-white transition-all ${
                        activeThemeHighlight === "buttonAccentColor" ? "ring-3 ring-amber-400 scale-105" : ""
                      }`}
                      style={{ backgroundColor: homeThemeForm.buttonAccentColor }}
                    >
                      Cart (2)
                    </span>
                  </div>
                  <div className="flex items-end gap-2 text-[9.5px] font-semibold">
                    <span
                      className="rounded-t-lg px-2.5 py-1 text-white font-bold"
                      style={{ backgroundColor: homeThemeForm.headerBgStart }}
                    >
                      Smart Buys
                    </span>
                    <span className="pb-1 text-gray-500">Explore All</span>
                    <span className="pb-1 text-gray-500">Daily Needs</span>
                  </div>
                </div>

                {/* Preview Full-Bleed Hero Stage WITH Live Festival Animations & Blended Cards */}
                <div
                  className={`relative overflow-hidden px-3 pt-4 pb-3.5 text-center text-white transition-all ${
                    activeThemeHighlight === "headerBgStart" ||
                    activeThemeHighlight === "headerBgEnd" ||
                    activeThemeHighlight === "seasonalMotif"
                      ? "ring-3 ring-inset ring-amber-400"
                      : ""
                  }`}
                  style={{
                    background: `linear-gradient(180deg, ${homeThemeForm.headerBgStart}, ${homeThemeForm.headerBgEnd})`,
                  }}
                >
                  <div className="relative min-h-[72px] flex flex-col items-center justify-center">
                    <FestivalEffects motif={homeThemeForm.seasonalMotif} compact={true} />
                    <div className="relative z-10">
                      {(() => {
                        const greet = getFestivalGreeting(homeThemeForm.seasonalMotif);
                        return greet ? (
                          <>
                            <p className="text-[9px] font-black tracking-[0.2em] text-amber-100">
                              {greet.topLine}
                            </p>
                            <p className="font-serif text-base font-black text-amber-300 leading-none">
                              {greet.mainLine}
                            </p>
                          </>
                        ) : (
                          <>
                            <span className="inline-block rounded-full bg-white/20 px-2 py-0.5 text-[8.5px] font-bold">
                              {homeThemeForm.heroBadgeText}
                            </span>
                            <p className="mt-0.5 text-xs font-black leading-tight drop-shadow-2xs">
                              {homeThemeForm.heroTitle}
                            </p>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                  <div className="relative z-10 mt-2.5 grid grid-cols-3 gap-1.5">
                    {["Dairy", "Snacks", "Grains"].map((sample) => (
                      <div key={sample} className="relative overflow-hidden rounded-lg bg-white text-gray-900 shadow-xs">
                        <FestivalCardCorner motif={homeThemeForm.seasonalMotif} position="top-left" />
                        <div className="py-2 text-[9.5px] font-black" style={{ color: homeThemeForm.headerBgStart }}>
                          {sample}
                        </div>
                        <div
                          className={`relative py-0.5 text-[9px] font-black text-white transition-all ${
                            activeThemeHighlight === "accentColor" ? "ring-2 ring-amber-300 scale-105" : ""
                          }`}
                          style={{ backgroundColor: homeThemeForm.accentColor }}
                        >
                          <span>From ₹25</span>
                          <FestivalCardCorner motif={homeThemeForm.seasonalMotif} position="bottom-right" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Preview Live Ad Strip */}
                <div className="px-2.5 pb-2">
                  <div className="rounded-lg bg-gradient-to-r from-rose-700 to-amber-600 px-3 py-2 text-white flex items-center justify-between text-[10px]">
                    <span className="font-bold">Ad Banner Carousel (from Admin Products)</span>
                    <span className="rounded bg-white px-2 py-0.5 font-black text-gray-900 text-[9px]">
                      Offers →
                    </span>
                  </div>
                </div>

                {/* Preview Sample Product Card + ADD+ CTA */}
                <div className="px-2.5 pb-2">
                  <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-white p-2.5 text-xs shadow-2xs">
                    <div>
                      <p className="text-[10px] font-bold text-gray-900">Sample Product · Amul Milk</p>
                      <p className="text-[10px] font-black" style={{ color: homeThemeForm.buttonAccentColor }}>
                        ₹33 / Ltr
                      </p>
                    </div>
                    <span
                      className={`rounded-lg border-2 bg-white px-2.5 py-0.5 text-[10px] font-black transition-all ${
                        activeThemeHighlight === "buttonAccentColor" ? "ring-3 ring-amber-400 scale-105" : ""
                      }`}
                      style={{
                        borderColor: homeThemeForm.buttonAccentColor,
                        color: homeThemeForm.buttonAccentColor,
                      }}
                    >
                      ADD +
                    </span>
                  </div>
                </div>

                {/* Preview Bestsellers Strip */}
                <div className="px-2.5 pb-2">
                  <div
                    className={`rounded-xl px-3 py-2 text-center text-xs font-black text-white shadow-2xs transition-all ${
                      activeThemeHighlight === "bestsellerBgStart" || activeThemeHighlight === "bestsellerBgEnd"
                        ? "ring-3 ring-amber-400"
                        : ""
                    }`}
                    style={{
                      background: `linear-gradient(180deg, ${homeThemeForm.bestsellerBgStart}, ${homeThemeForm.bestsellerBgEnd})`,
                    }}
                  >
                    ✨ {homeThemeForm.bestsellerTitle} ✨
                  </div>
                </div>

                {/* Preview Footer */}
                <div
                  className={`px-4 py-2.5 text-center text-[10px] font-semibold text-white/95 transition-all ${
                    activeThemeHighlight === "footerBgColor" ? "ring-3 ring-inset ring-amber-400" : ""
                  }`}
                  style={{
                    backgroundColor: homeThemeForm.footerBgColor || homeThemeForm.headerBgStart,
                  }}
                >
                  Footer · Odhavram General Store · Vapi
                </div>
              </div>
            </div>
          </div>
        </section>

        <Button type="submit" loading={saving} className="w-full sm:w-auto">
          <Save className="mr-1 h-4 w-4" />
          Save Settings
        </Button>
      </form>
    </div>
  );
}
