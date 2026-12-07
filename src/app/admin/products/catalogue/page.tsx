"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import JsBarcode from "jsbarcode";
import {
  ArrowLeft,
  BookOpen,
  EyeOff,
  Palette,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { productService } from "@/services/product.service";
import { categoryService } from "@/services/category.service";
import { createClient } from "@/lib/supabase/client";
import { useStoreSettings } from "@/hooks/use-store-settings";
import type { Category, Product } from "@/types/database";
import { formatThermalNumber } from "@/utils/format";
import {
  CATALOGUE_THEMES,
  getDefaultCatalogueHeaderFooter,
  printCatalogueDocument,
  resolveCatalogueMrpAndSelling,
  type CataloguePerPage,
  type CatalogueThemePreset,
} from "@/utils/catalogue-print";
import { cn } from "@/utils/cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type SortMode = "newest" | "category" | "name" | "mrp-asc" | "mrp-desc";

function CatalogueBarcode({
  value,
  compact = false,
}: {
  value: string;
  compact?: boolean;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const clean = value.trim();

  useEffect(() => {
    if (!svgRef.current || !clean) return;
    const format = /^\d{13}$/.test(clean)
      ? "EAN13"
      : /^\d{8}$/.test(clean)
      ? "EAN8"
      : "CODE128";
    const opts = {
      format,
      width: compact ? 1.25 : 1.55,
      height: compact ? 24 : 34,
      displayValue: true,
      fontSize: compact ? 10 : 12,
      font: "monospace",
      fontOptions: "bold",
      margin: 2,
      background: "transparent",
      lineColor: "#111827",
    };
    try {
      JsBarcode(svgRef.current, clean, opts);
    } catch {
      try {
        JsBarcode(svgRef.current, clean, { ...opts, format: "CODE128" });
      } catch {
        // Fallback handled visually below
      }
    }
  }, [clean, compact]);

  if (!clean) {
    return (
      <span className="font-mono text-[11px] font-semibold text-gray-400">
        NO BARCODE
      </span>
    );
  }

  return (
    <svg
      ref={svgRef}
      className="max-w-full h-auto block"
      aria-label={`Barcode ${clean}`}
    />
  );
}

export default function ProductCataloguePage() {
  const { settings } = useStoreSettings();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  // Filters & sorting
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [brandFilter, setBrandFilter] = useState("all");
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [withPhotoOnly, setWithPhotoOnly] = useState(false);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set());

  // Brochure appearance settings
  const [perPage, setPerPage] = useState<CataloguePerPage>(2);
  const [theme, setTheme] = useState<CatalogueThemePreset>(CATALOGUE_THEMES[0]);
  const [customTagline, setCustomTagline] = useState("");
  const [customFooterText, setCustomFooterText] = useState("");
  const [showBarcodeBars, setShowBarcodeBars] = useState(true);
  const [showSellingPrice, setShowSellingPrice] = useState(true);
  const [showCategoryUnit, setShowCategoryUnit] = useState(true);

  const defaults = useMemo(
    () => getDefaultCatalogueHeaderFooter(settings),
    [settings]
  );
  const effectiveTagline = customTagline.trim() || defaults.tagline;
  const effectiveFooterText = customFooterText.trim() || defaults.footerText;
  const effectiveLogo = settings?.store_logo_url?.trim() || "/logo.png";

  const loadCatalogue = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setSyncing(true);
    try {
      const [prods, cats] = await Promise.all([
        productService.getAll({ includeInactive: false }),
        categoryService.getAll(),
      ]);
      setProducts(prods);
      setCategories(cats);
      setLastSyncedAt(new Date());
    } catch (err) {
      if (!silent) {
        toast.error(err instanceof Error ? err.message : "Failed to load catalogue");
      }
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  // Initial load + automatic refresh on window focus + Supabase realtime auto-sync
  useEffect(() => {
    loadCatalogue(false);

    const onFocus = () => loadCatalogue(true);
    window.addEventListener("focus", onFocus);

    const supabase = createClient();
    const channel = supabase
      ?.channel("catalogue-live-products")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        () => {
          loadCatalogue(true);
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener("focus", onFocus);
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
    };
  }, [loadCatalogue]);

  const brands = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.brand?.trim()) set.add(p.brand.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const catalogueProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = products.filter((p) => {
      if (excludedIds.has(p.id)) return false;
      if (categoryFilter !== "all" && (p.category_id || "") !== categoryFilter) {
        return false;
      }
      if (brandFilter !== "all" && (p.brand?.trim() || "") !== brandFilter) {
        return false;
      }
      if (inStockOnly && Number(p.stock ?? 0) <= 0) return false;
      if (withPhotoOnly && !p.image_url?.trim()) return false;
      if (q) {
        const matchName = p.name.toLowerCase().includes(q);
        const matchBc = (p.barcode || "").toLowerCase().includes(q);
        const matchSku = (p.sku || "").toLowerCase().includes(q);
        const matchBrand = (p.brand || "").toLowerCase().includes(q);
        if (!matchName && !matchBc && !matchSku && !matchBrand) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortMode === "newest") {
        return (
          new Date(b.created_at || 0).getTime() -
          new Date(a.created_at || 0).getTime()
        );
      }
      if (sortMode === "name") {
        return a.name.localeCompare(b.name);
      }
      if (sortMode === "category") {
        const ca = a.categories?.name || "zzz";
        const cb = b.categories?.name || "zzz";
        return ca !== cb ? ca.localeCompare(cb) : a.name.localeCompare(b.name);
      }
      const ma = resolveCatalogueMrpAndSelling(a).mrp;
      const mb = resolveCatalogueMrpAndSelling(b).mrp;
      return sortMode === "mrp-asc" ? ma - mb : mb - ma;
    });

    return sorted;
  }, [
    products,
    excludedIds,
    categoryFilter,
    brandFilter,
    inStockOnly,
    withPhotoOnly,
    search,
    sortMode,
  ]);

  const pages = useMemo(() => {
    const list: Product[][] = [];
    for (let i = 0; i < catalogueProducts.length; i += perPage) {
      list.push(catalogueProducts.slice(i, i + perPage));
    }
    return list;
  }, [catalogueProducts, perPage]);

  const toggleExclude = (id: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePrint = () => {
    if (catalogueProducts.length === 0) {
      toast.error("No products selected for catalogue");
      return;
    }
    printCatalogueDocument({
      products: catalogueProducts,
      perPage,
      theme,
      storeName: defaults.storeName,
      tagline: effectiveTagline,
      footerText: effectiveFooterText,
      logoUrl: effectiveLogo,
      showBarcodeBars,
      showSellingPrice,
      showCategoryUnit,
    });
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/admin/products"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition shadow-xs"
            title="Back to Products"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-100 text-rose-700">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="admin-page-title">Product Catalogue</h1>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                <Sparkles className="h-3 w-3" />
                Auto-Sync Live
              </span>
            </div>
            <p className="text-xs text-gray-500">
              Automatically pulls every product&apos;s <strong>Photo</strong>,{" "}
              <strong>Name</strong>, <strong>Barcode</strong> &amp;{" "}
              <strong>MRP</strong> — any newly added product appears here automatically.
              {lastSyncedAt && (
                <span className="ml-1.5 text-gray-400">
                  (Synced {lastSyncedAt.toLocaleTimeString("en-IN", { timeStyle: "short" })})
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {excludedIds.size > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExcludedIds(new Set())}
              className="gap-1.5 text-xs text-amber-700 border-amber-200 bg-amber-50 hover:bg-amber-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore Hidden ({excludedIds.size})
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => loadCatalogue(true)}
            disabled={loading || syncing}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", (loading || syncing) && "animate-spin")} />
            Sync Now
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handlePrint}
            disabled={catalogueProducts.length === 0}
            className="gap-1.5 text-xs font-bold shadow-xs"
            style={{ backgroundColor: theme.primary }}
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Save PDF ({pages.length} Page{pages.length === 1 ? "" : "s"})
          </Button>
        </div>
      </div>

      {/* Controls & Brochure Customizer Card */}
      <div className="admin-card p-4 space-y-4">
        {/* Row 1: Filters */}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product, barcode, SKU or brand..."
              className="pl-9 h-9 text-sm"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-700"
          >
            <option value="all">All Categories ({products.length})</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-700"
          >
            <option value="all">All Brands</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-700"
          >
            <option value="newest">Newest Added First</option>
            <option value="category">Category &amp; Name</option>
            <option value="name">Name (A → Z)</option>
            <option value="mrp-asc">MRP (Low → High)</option>
            <option value="mrp-desc">MRP (High → Low)</option>
          </select>
        </div>

        {/* Row 2: Layout, Theme & Brochure Branding */}
        <div className="grid gap-3 border-t border-gray-100 pt-3 md:grid-cols-12 items-end">
          <div className="md:col-span-4">
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-500">
              Page Layout
            </label>
            <div className="inline-flex w-full rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs">
              {(
                [
                  [2, "2/Page (Poster)"],
                  [4, "4/Page"],
                  [6, "6/Page"],
                  [8, "8/Page"],
                ] as [CataloguePerPage, string][]
              ).map(([count, label]) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setPerPage(count)}
                  className={cn(
                    "flex-1 rounded-md px-2 py-1.5 font-semibold transition cursor-pointer",
                    perPage === count
                      ? "bg-white text-gray-900 shadow-xs"
                      : "text-gray-500 hover:text-gray-900"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-3">
            <label className="mb-1 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-gray-500">
              <Palette className="h-3 w-3" /> Catalogue Theme
            </label>
            <div className="flex items-center gap-2 py-1">
              {CATALOGUE_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  title={t.label}
                  onClick={() => setTheme(t)}
                  className={cn(
                    "h-7 w-7 rounded-full border-2 transition cursor-pointer",
                    theme.id === t.id
                      ? "border-gray-900 scale-110 shadow-sm"
                      : "border-white ring-1 ring-gray-300"
                  )}
                  style={{ backgroundColor: t.primary }}
                />
              ))}
            </div>
          </div>

          <div className="md:col-span-5 grid gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-500">
                Header Tagline
              </label>
              <Input
                value={customTagline}
                onChange={(e) => setCustomTagline(e.target.value)}
                placeholder={defaults.tagline}
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-500">
                Footer Contact / Website
              </label>
              <Input
                value={customFooterText}
                onChange={(e) => setCustomFooterText(e.target.value)}
                placeholder={defaults.footerText}
                className="h-8 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Row 3: Quick Checkboxes + Count */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-gray-700">
              <input
                type="checkbox"
                checked={showBarcodeBars}
                onChange={(e) => setShowBarcodeBars(e.target.checked)}
                className="rounded accent-rose-600"
              />
              <span>Scannable Barcode</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-gray-700">
              <input
                type="checkbox"
                checked={showSellingPrice}
                onChange={(e) => setShowSellingPrice(e.target.checked)}
                className="rounded accent-rose-600"
              />
              <span>Offer Price Badge</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-gray-700">
              <input
                type="checkbox"
                checked={showCategoryUnit}
                onChange={(e) => setShowCategoryUnit(e.target.checked)}
                className="rounded accent-rose-600"
              />
              <span>Category / Unit</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-gray-700">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => setInStockOnly(e.target.checked)}
                className="rounded accent-rose-600"
              />
              <span>In-Stock Only</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-gray-700">
              <input
                type="checkbox"
                checked={withPhotoOnly}
                onChange={(e) => setWithPhotoOnly(e.target.checked)}
                className="rounded accent-rose-600"
              />
              <span>Only With Photo</span>
            </label>
          </div>

          <div className="font-semibold text-gray-600">
            Showing <span className="text-gray-900">{catalogueProducts.length}</span> products across{" "}
            <span className="text-gray-900">{pages.length}</span> booklet page{pages.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>

      {/* Interactive A4 Brochure Pages Preview */}
      {loading ? (
        <div className="admin-card py-16 text-center text-sm text-gray-500">
          Generating live product catalogue...
        </div>
      ) : catalogueProducts.length === 0 ? (
        <div className="admin-card py-16 text-center space-y-2">
          <p className="text-base font-semibold text-gray-700">
            No products match your current filters
          </p>
          <p className="text-xs text-gray-500">
            Clear search/filters or add a product in Products — it will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-8 flex flex-col items-center bg-neutral-900/90 rounded-2xl p-4 sm:p-8 shadow-inner">
          {pages.map((pageItems, pIdx) => {
            const pageNum = pIdx + 1;
            const stickerBg = `radial-gradient(circle at 30% 30%, ${theme.primary}, ${theme.accent})`;

            return (
              <div
                key={`page-${pageNum}`}
                className="w-full max-w-[800px] overflow-hidden rounded-sm shadow-2xl border border-white/15 flex flex-col justify-between"
                style={{
                  backgroundColor: "#faf7f5",
                  backgroundImage:
                    "radial-gradient(circle at 25% 25%, rgba(0,0,0,0.03) 2px, transparent 0), radial-gradient(circle at 75% 75%, rgba(0,0,0,0.03) 2px, transparent 0)",
                  backgroundSize: "24px 24px",
                  minHeight: perPage === 2 ? "1020px" : "980px",
                }}
              >
                {/* Brochure Top Header Band */}
                <div
                  className="flex flex-wrap items-center justify-between gap-3 px-6 sm:px-9 py-3.5 text-white"
                  style={{ backgroundColor: theme.primary }}
                >
                  <p className="text-sm sm:text-base font-extrabold italic tracking-wide drop-shadow-xs">
                    {effectiveTagline}
                  </p>
                  <div className="inline-flex items-center gap-2 rounded-md bg-white px-3 py-1.5 text-gray-900 shadow-md">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={effectiveLogo}
                      alt=""
                      className="h-6 w-6 rounded-full object-contain"
                      onError={(e) => {
                        if (!e.currentTarget.src.endsWith("/logo.png")) {
                          e.currentTarget.src = "/logo.png";
                        }
                      }}
                    />
                    <span className="text-xs sm:text-sm font-black uppercase tracking-wide">
                      {defaults.storeName}
                    </span>
                  </div>
                </div>

                {/* Brochure Page Content */}
                <div className="flex-1 px-6 sm:px-10 py-6 flex flex-col justify-center">
                  {perPage === 2 ? (
                    <div className="flex flex-col justify-evenly h-full gap-6">
                      {pageItems.map((product, idx) => {
                        const { mrp, selling, hasDiscount } =
                          resolveCatalogueMrpAndSelling(product);
                        const barcodeText = (product.barcode || product.sku || "").trim();
                        const imgSrc =
                          (product.image_url || "").trim() ||
                          "/images/product-placeholder.svg";
                        const meta = [
                          product.categories?.name,
                          product.brand,
                          product.unit || "pcs",
                        ]
                          .filter(Boolean)
                          .join(" • ");

                        return (
                          <div key={product.id} className="space-y-6">
                            <div className="group relative grid gap-6 sm:grid-cols-12 items-center py-2">
                              {/* Hide / Exclude quick button */}
                              <button
                                type="button"
                                onClick={() => toggleExclude(product.id)}
                                title="Hide this product from current catalogue print"
                                className="absolute right-0 top-0 opacity-0 group-hover:opacity-100 rounded-lg border border-gray-200 bg-white/90 px-2 py-1 text-[11px] font-medium text-gray-600 shadow-xs hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition inline-flex items-center gap-1 cursor-pointer"
                              >
                                <EyeOff className="h-3 w-3" />
                                Hide
                              </button>

                              {/* Left: Large Framed Product Photo */}
                              <div className="sm:col-span-6 flex items-center justify-center rounded-xl border border-black/5 bg-white/75 p-4 h-[290px] sm:h-[340px]">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={imgSrc}
                                  alt={product.name}
                                  className="max-h-full max-w-full object-contain drop-shadow-md transition-transform group-hover:scale-[1.02]"
                                  onError={(e) => {
                                    if (!e.currentTarget.src.endsWith("/images/product-placeholder.svg")) {
                                      e.currentTarget.src = "/images/product-placeholder.svg";
                                    }
                                  }}
                                />
                              </div>

                              {/* Right: Product Name, MRP Sticker & Barcode */}
                              <div className="sm:col-span-6 flex flex-col items-start gap-3.5">
                                {showCategoryUnit && meta && (
                                  <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                                    {meta}
                                  </span>
                                )}

                                <h2 className="text-2xl sm:text-[28px] font-black leading-tight text-[#3f1d14]">
                                  {product.name}
                                </h2>

                                {/* Glossy MRP / Offer Sticker Seal */}
                                <div
                                  className="flex h-28 w-28 sm:h-32 sm:w-32 flex-col items-center justify-center rounded-full border-2 border-white/50 p-2 text-center text-white shadow-xl"
                                  style={{ background: stickerBg }}
                                >
                                  <span
                                    className={cn(
                                      "text-xs font-extrabold leading-tight",
                                      hasDiscount && showSellingPrice && "line-through opacity-85"
                                    )}
                                  >
                                    M.R.P.: ₹{formatThermalNumber(mrp)}/-
                                  </span>
                                  {showSellingPrice ? (
                                    <>
                                      <span className="mt-0.5 text-2xl font-black text-yellow-200 leading-none">
                                        ₹{formatThermalNumber(selling)}/-
                                      </span>
                                      <span className="mt-1 text-[10px] font-bold opacity-95">
                                        {hasDiscount ? "Offer Price" : "Best Price"}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="mt-1 text-[11px] font-bold opacity-95">
                                      Per {product.unit || "pcs"}
                                    </span>
                                  )}
                                </div>

                                {/* Scannable Barcode Block */}
                                <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 shadow-2xs">
                                  {showBarcodeBars ? (
                                    <CatalogueBarcode value={barcodeText} />
                                  ) : (
                                    <div className="font-mono text-xs font-bold text-gray-900">
                                      BARCODE: {barcodeText || "N/A"}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Ornate Divider between 2 items on same page */}
                            {idx < pageItems.length - 1 && (
                              <div className="flex items-center gap-3 px-2">
                                <div className="h-[1.5px] flex-1 bg-gray-400/70" />
                                <span className="text-lg text-gray-500 select-none">❦</span>
                                <div className="h-[1.5px] flex-1 bg-gray-400/70" />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {pageItems.map((product) => {
                        const { mrp, selling, hasDiscount } =
                          resolveCatalogueMrpAndSelling(product);
                        const barcodeText = (product.barcode || product.sku || "").trim();
                        const imgSrc =
                          (product.image_url || "").trim() ||
                          "/images/product-placeholder.svg";
                        const meta = [
                          product.categories?.name,
                          product.brand,
                          product.unit || "pcs",
                        ]
                          .filter(Boolean)
                          .join(" • ");

                        return (
                          <div
                            key={product.id}
                            className="group relative flex flex-col justify-between rounded-xl border border-gray-200 bg-white/95 p-4 shadow-xs"
                          >
                            <button
                              type="button"
                              onClick={() => toggleExclude(product.id)}
                              title="Hide product from print"
                              className="absolute right-2 top-2 z-10 opacity-0 group-hover:opacity-100 rounded-md border border-gray-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-gray-500 hover:bg-red-50 hover:text-red-700 transition inline-flex items-center gap-1 cursor-pointer"
                            >
                              <EyeOff className="h-3 w-3" />
                              Hide
                            </button>

                            <div className="flex items-center justify-between gap-3 h-40">
                              <div className="flex-1 h-full flex items-center justify-center overflow-hidden">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={imgSrc}
                                  alt={product.name}
                                  className="max-h-full max-w-full object-contain"
                                  onError={(e) => {
                                    if (!e.currentTarget.src.endsWith("/images/product-placeholder.svg")) {
                                      e.currentTarget.src = "/images/product-placeholder.svg";
                                    }
                                  }}
                                />
                              </div>
                              <div
                                className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-full border border-white/40 p-1.5 text-center text-white shadow-md"
                                style={{ background: stickerBg }}
                              >
                                <span
                                  className={cn(
                                    "text-[10px] font-extrabold leading-tight",
                                    hasDiscount && showSellingPrice && "line-through opacity-85"
                                  )}
                                >
                                  MRP ₹{formatThermalNumber(mrp)}
                                </span>
                                {showSellingPrice && (
                                  <span className="mt-0.5 text-sm font-black text-yellow-200 leading-none">
                                    ₹{formatThermalNumber(selling)}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="mt-2.5 space-y-1.5">
                              {showCategoryUnit && meta && (
                                <p className="truncate text-[10px] font-bold uppercase tracking-wider text-gray-400">
                                  {meta}
                                </p>
                              )}
                              <h3 className="text-sm font-black text-[#3f1d14] line-clamp-2 leading-snug">
                                {product.name}
                              </h3>
                              <div className="pt-1.5 border-t border-dashed border-gray-200">
                                {showBarcodeBars ? (
                                  <CatalogueBarcode value={barcodeText} compact />
                                ) : (
                                  <span className="font-mono text-[11px] font-bold text-gray-800">
                                    BC: {barcodeText || "N/A"}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Brochure Bottom Footer Band with Page Number Pill */}
                <div
                  className="flex items-center justify-between gap-3 px-6 sm:px-9 py-2.5 text-white"
                  style={{ backgroundColor: theme.primary }}
                >
                  <p className="truncate text-xs font-bold tracking-wide">
                    {effectiveFooterText}
                  </p>
                  <span
                    className="inline-flex h-6 min-w-7 items-center justify-center rounded-full px-2 text-xs font-black shadow-xs"
                    style={{
                      backgroundColor: theme.badgeBg,
                      color: theme.badgeText,
                    }}
                  >
                    {pageNum}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
