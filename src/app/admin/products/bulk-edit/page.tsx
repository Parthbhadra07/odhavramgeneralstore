"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  ImageIcon,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { productService } from "@/services/product.service";
import { categoryService } from "@/services/category.service";
import { inventoryService, settingsService } from "@/services/erp";
import { uploadProductImage } from "@/services/storage.service";
import type { Category, Product } from "@/types/database";
import { formatPrice } from "@/utils/format";
import { downloadCSVFile, parseCSV } from "@/utils/csv-helper";
import { printSystematicDocument } from "@/utils/document-print";
import { cn } from "@/utils/cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type StatusFilter = "all" | "active" | "modified" | "low" | "archived";
type NavCol =
  | "image"
  | "name"
  | "barcode"
  | "brand"
  | "purchase"
  | "selling"
  | "mrp"
  | "gst"
  | "stock"
  | "minStock";

const COMMON_UNITS = ["pcs", "kg", "g", "ltr", "ml", "pkt", "box", "dozen", "meter"];

interface BulkProductDraft {
  image_url: string;
  name: string;
  barcode: string;
  category_id: string;
  brand: string;
  unit: string;
  is_loose: boolean;
  purchaseStr: string;
  sellingStr: string;
  mrpStr: string;
  gstStr: string;
  stockStr: string;
  minStockStr: string;
  is_active: boolean;
  error?: string;
}

function numToInputStr(v?: number | null, fallback = ""): string {
  if (v === undefined || v === null || Number.isNaN(Number(v))) return fallback;
  return String(Number(v));
}

function roundQty(n: number, isLoose?: boolean): number {
  if (!Number.isFinite(n)) return 0;
  return isLoose ? Math.round(n * 1000) / 1000 : Math.round(n);
}

function productToDraft(p: Product): BulkProductDraft {
  return {
    image_url: p.image_url ?? "",
    name: p.name ?? "",
    barcode: p.barcode ?? "",
    category_id: p.category_id ?? "",
    brand: p.brand ?? "",
    unit: p.unit || "pcs",
    is_loose: Boolean(p.is_loose),
    purchaseStr: numToInputStr(p.purchase_price),
    sellingStr: numToInputStr(p.selling_price ?? p.price, "0"),
    mrpStr: numToInputStr(p.mrp),
    gstStr: numToInputStr(p.gst_percentage, "0"),
    stockStr: numToInputStr(p.stock, "0"),
    minStockStr: numToInputStr(p.min_stock_level ?? p.reorder_level ?? 5, "5"),
    is_active: p.is_active !== false,
  };
}

function parseNonNegNumber(str: string): number | null {
  if (str.trim() === "") return null;
  const n = Number(str);
  return Number.isFinite(n) ? n : Number.NaN;
}

export default function BulkEditProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingAll, setSavingAll] = useState(false);
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [saveProgress, setSaveProgress] = useState<{ done: number; total: number } | null>(null);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [drafts, setDrafts] = useState<Record<string, BulkProductDraft>>({});

  // Paste Excel / Import CSV modal
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [uploadingProductId, setUploadingProductId] = useState<string | null>(null);
  const [activeUploadProductId, setActiveUploadProductId] = useState<string | null>(null);
  const [sellingColWidth, setSellingColWidth] = useState(140);
  const [mrpColWidth, setMrpColWidth] = useState(125);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      try {
        const raw = localStorage.getItem("bulk_edit_price_col_widths");
        if (!raw) return;
        const parsed = JSON.parse(raw) as { selling?: number; mrp?: number };
        if (typeof parsed.selling === "number" && parsed.selling >= 95 && parsed.selling <= 360) {
          setSellingColWidth(parsed.selling);
        }
        if (typeof parsed.mrp === "number" && parsed.mrp >= 95 && parsed.mrp <= 360) {
          setMrpColWidth(parsed.mrp);
        }
      } catch {
        // Ignore storage errors
      }
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const persistPriceWidths = useCallback((selling: number, mrp: number) => {
    try {
      localStorage.setItem("bulk_edit_price_col_widths", JSON.stringify({ selling, mrp }));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const startPriceColResize = (e: React.MouseEvent, col: "selling" | "mrp") => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = col === "selling" ? sellingColWidth : mrpColWidth;
    let latestW = startW;

    const onMove = (ev: MouseEvent) => {
      latestW = Math.max(95, Math.min(360, Math.round(startW + (ev.clientX - startX))));
      if (col === "selling") setSellingColWidth(latestW);
      else setMrpColWidth(latestW);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      persistPriceWidths(
        col === "selling" ? latestW : sellingColWidth,
        col === "mrp" ? latestW : mrpColWidth
      );
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const resetPriceColWidth = (col: "selling" | "mrp") => {
    const nextSelling = col === "selling" ? 140 : sellingColWidth;
    const nextMrp = col === "mrp" ? 125 : mrpColWidth;
    setSellingColWidth(nextSelling);
    setMrpColWidth(nextMrp);
    persistPriceWidths(nextSelling, nextMrp);
  };

  const cellRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const searchInputRef = useRef<HTMLInputElement>(null);
  const csvFileInputRef = useRef<HTMLInputElement>(null);
  const imageFileInputRef = useRef<HTMLInputElement>(null);

  const registerCellRef = useCallback(
    (productId: string, col: NavCol, el: HTMLInputElement | null) => {
      const key = `${productId}:${col}`;
      if (el) cellRefs.current.set(key, el);
      else cellRefs.current.delete(key);
    },
    []
  );

  const loadData = useCallback(async (keepDrafts = false) => {
    setLoading(true);
    try {
      const [prodRows, catRows] = await Promise.all([
        productService.getAll({ includeInactive: true }),
        categoryService.getAll(),
      ]);
      setProducts(prodRows);
      setCategories(catRows);
      if (!keepDrafts) setDrafts({});
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load products");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) map.set(c.id, c.name);
    return map;
  }, [categories]);

  const getComputedRow = useCallback(
    (product: Product) => {
      const orig = productToDraft(product);
      const draft = drafts[product.id];
      const active = draft ?? orig;

      const changed = new Set<string>();
      if (active.image_url.trim() !== orig.image_url.trim()) changed.add("image");
      if (active.name.trim() !== orig.name.trim()) changed.add("name");
      if (active.barcode.trim() !== orig.barcode.trim()) changed.add("barcode");
      if ((active.category_id || "") !== (orig.category_id || "")) changed.add("category");
      if (active.brand.trim() !== orig.brand.trim()) changed.add("brand");
      if ((active.unit || "pcs") !== (orig.unit || "pcs")) changed.add("unit");
      if (active.is_loose !== orig.is_loose) changed.add("is_loose");
      if (active.purchaseStr.trim() !== orig.purchaseStr.trim()) changed.add("purchase");
      if (active.sellingStr.trim() !== orig.sellingStr.trim()) changed.add("selling");
      if (active.mrpStr.trim() !== orig.mrpStr.trim()) changed.add("mrp");
      if (active.gstStr.trim() !== orig.gstStr.trim()) changed.add("gst");
      if (active.stockStr.trim() !== orig.stockStr.trim()) changed.add("stock");
      if (active.minStockStr.trim() !== orig.minStockStr.trim()) changed.add("minStock");
      if (active.is_active !== orig.is_active) changed.add("is_active");

      const purchaseNum = parseNonNegNumber(active.purchaseStr);
      const sellingNum = parseNonNegNumber(active.sellingStr);
      const mrpNum = parseNonNegNumber(active.mrpStr);
      const gstNum = parseNonNegNumber(active.gstStr);
      const stockNum = parseNonNegNumber(active.stockStr);
      const minStockNum = parseNonNegNumber(active.minStockStr);

      let validationError = draft?.error || "";
      if (!active.name.trim()) {
        validationError = "Product name is required";
      } else if (
        sellingNum === null ||
        Number.isNaN(sellingNum) ||
        sellingNum < 0
      ) {
        validationError = "Valid selling price (>= 0) required";
      } else if (purchaseNum !== null && (Number.isNaN(purchaseNum) || purchaseNum < 0)) {
        validationError = "Purchase price must be >= 0";
      } else if (mrpNum !== null && (Number.isNaN(mrpNum) || mrpNum < 0)) {
        validationError = "MRP must be >= 0";
      } else if (
        gstNum !== null &&
        (Number.isNaN(gstNum) || gstNum < 0 || gstNum > 100)
      ) {
        validationError = "GST % must be between 0 and 100";
      } else if (stockNum === null || Number.isNaN(stockNum) || stockNum < 0) {
        validationError = "Stock must be >= 0";
      } else if (!active.is_loose && !Number.isInteger(stockNum)) {
        validationError = "Use whole number stock for pcs";
      } else if (minStockNum !== null && (Number.isNaN(minStockNum) || minStockNum < 0)) {
        validationError = "Min stock must be >= 0";
      }

      const marginPct =
        purchaseNum && purchaseNum > 0 && sellingNum !== null && sellingNum > 0
          ? Math.round(((sellingNum - purchaseNum) / purchaseNum) * 1000) / 10
          : null;

      return {
        values: active,
        orig,
        changed,
        isModified: changed.size > 0,
        isInvalid: Boolean(validationError),
        validationError,
        purchaseNum,
        sellingNum: sellingNum ?? 0,
        mrpNum,
        gstNum: gstNum ?? 0,
        stockNum: stockNum ?? 0,
        minStockNum: minStockNum ?? 5,
        marginPct,
      };
    },
    [drafts]
  );

  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "all" && (p.category_id || "") !== categoryFilter) {
        return false;
      }
      if (q) {
        const matchName = p.name.toLowerCase().includes(q);
        const matchBarcode = (p.barcode || "").toLowerCase().includes(q);
        const matchSku = (p.sku || "").toLowerCase().includes(q);
        const matchBrand = (p.brand || "").toLowerCase().includes(q);
        if (!matchName && !matchBarcode && !matchSku && !matchBrand) return false;
      }
      const computed = getComputedRow(p);
      const minLevel = Number(p.min_stock_level ?? p.reorder_level ?? 10);
      if (statusFilter === "active") return computed.values.is_active;
      if (statusFilter === "archived") return !computed.values.is_active;
      if (statusFilter === "low") {
        return computed.values.is_active && Number(p.stock ?? 0) <= minLevel;
      }
      if (statusFilter === "modified") return computed.isModified;
      return true;
    });
  }, [products, categoryFilter, search, statusFilter, getComputedRow]);

  const stats = useMemo(() => {
    let modifiedRows = 0;
    let modifiedCells = 0;
    let invalidRows = 0;
    let activeCount = 0;
    let archivedCount = 0;

    for (const p of products) {
      if (p.is_active !== false) activeCount++;
      else archivedCount++;

      const row = getComputedRow(p);
      if (row.isModified) {
        modifiedRows++;
        modifiedCells += row.changed.size;
      }
      if (row.isInvalid && row.isModified) {
        invalidRows++;
      }
    }

    return {
      total: products.length,
      activeCount,
      archivedCount,
      modifiedRows,
      modifiedCells,
      invalidRows,
    };
  }, [products, getComputedRow]);

  const updateProductField = (
    product: Product,
    patch: Partial<BulkProductDraft>
  ) => {
    setDrafts((prev) => {
      const base = prev[product.id] ?? productToDraft(product);
      const next: BulkProductDraft = { ...base, ...patch, error: undefined };
      const orig = productToDraft(product);

      const hasDiff =
        next.image_url.trim() !== orig.image_url.trim() ||
        next.name.trim() !== orig.name.trim() ||
        next.barcode.trim() !== orig.barcode.trim() ||
        (next.category_id || "") !== (orig.category_id || "") ||
        next.brand.trim() !== orig.brand.trim() ||
        (next.unit || "pcs") !== (orig.unit || "pcs") ||
        next.is_loose !== orig.is_loose ||
        next.purchaseStr.trim() !== orig.purchaseStr.trim() ||
        next.sellingStr.trim() !== orig.sellingStr.trim() ||
        next.mrpStr.trim() !== orig.mrpStr.trim() ||
        next.gstStr.trim() !== orig.gstStr.trim() ||
        next.stockStr.trim() !== orig.stockStr.trim() ||
        next.minStockStr.trim() !== orig.minStockStr.trim() ||
        next.is_active !== orig.is_active;

      const copy = { ...prev };
      if (!hasDiff) {
        delete copy[product.id];
      } else {
        copy[product.id] = next;
      }
      return copy;
    });
  };

  const resetRow = (productId: string) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number,
    col: NavCol
  ) => {
    if (e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      const targetRow = visibleProducts[rowIndex + 1];
      if (targetRow) {
        const el = cellRefs.current.get(`${targetRow.id}:${col}`);
        el?.focus();
        el?.select();
      }
    } else if (e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey)) {
      e.preventDefault();
      const targetRow = visibleProducts[rowIndex - 1];
      if (targetRow) {
        const el = cellRefs.current.get(`${targetRow.id}:${col}`);
        el?.focus();
        el?.select();
      }
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (visibleProducts.length > 0) {
        const first = visibleProducts[0];
        const el = cellRefs.current.get(`${first.id}:selling`);
        el?.focus();
        el?.select();
      }
    }
  };

  const persistSingleProduct = async (product: Product): Promise<Product> => {
    const computed = getComputedRow(product);
    const { values, changed } = computed;

    const patch: Partial<Product> = {};
    if (changed.has("image")) patch.image_url = values.image_url.trim() || null;
    if (changed.has("name")) patch.name = values.name.trim();
    if (changed.has("barcode")) patch.barcode = values.barcode.trim() || null;
    if (changed.has("category")) patch.category_id = values.category_id || null;
    if (changed.has("brand")) patch.brand = values.brand.trim() || null;
    if (changed.has("unit")) patch.unit = values.unit || "pcs";
    if (changed.has("is_loose")) patch.is_loose = values.is_loose;
    if (changed.has("purchase")) patch.purchase_price = computed.purchaseNum;
    if (changed.has("selling")) {
      patch.price = computed.sellingNum;
      patch.selling_price = computed.sellingNum;
    }
    if (changed.has("mrp")) patch.mrp = computed.mrpNum;
    if (changed.has("gst")) patch.gst_percentage = computed.gstNum;
    if (changed.has("minStock")) {
      patch.min_stock_level = computed.minStockNum;
      patch.reorder_level = computed.minStockNum;
    }
    if (changed.has("is_active")) patch.is_active = values.is_active;

    let updatedProduct: Product = product;
    if (Object.keys(patch).length > 0) {
      updatedProduct = await productService.update(product.id, patch);
    }

    let finalStock = Number(updatedProduct.stock ?? product.stock ?? 0);
    if (changed.has("stock")) {
      const currentStock = Number(product.stock ?? 0);
      const delta = roundQty(computed.stockNum - currentStock, values.is_loose);
      if (delta !== 0) {
        finalStock = await inventoryService.adjustStock(
          product.id,
          delta,
          "Bulk product edit",
          "adjustment"
        );
      }
    }

    const catName = updatedProduct.category_id
      ? categoryNameById.get(updatedProduct.category_id)
      : undefined;

    return {
      ...product,
      ...updatedProduct,
      stock: finalStock,
      categories: updatedProduct.category_id
        ? {
            id: updatedProduct.category_id,
            name: catName || product.categories?.name || "",
            slug: product.categories?.slug || "",
            image: product.categories?.image || null,
          }
        : undefined,
    };
  };

  const applySingleRow = async (product: Product) => {
    const computed = getComputedRow(product);
    if (!computed.isModified) return;
    if (computed.isInvalid) {
      toast.error(computed.validationError || "Fix invalid values first");
      return;
    }

    setSavingRowId(product.id);
    try {
      const updated = await persistSingleProduct(product);
      setProducts((prev) => prev.map((p) => (p.id === product.id ? updated : p)));
      resetRow(product.id);
      toast.success(`Updated ${updated.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save";
      setDrafts((prev) => ({
        ...prev,
        [product.id]: {
          ...(prev[product.id] ?? productToDraft(product)),
          error: msg,
        },
      }));
      toast.error(`${product.name}: ${msg}`);
    } finally {
      setSavingRowId(null);
    }
  };

  const handleApplyAll = async () => {
    const toApply = products
      .map((product) => ({ product, row: getComputedRow(product) }))
      .filter(({ row }) => row.isModified);

    if (toApply.length === 0) {
      toast.error("No product changes to save.");
      return;
    }

    const firstInvalid = toApply.find(({ row }) => row.isInvalid);
    if (firstInvalid) {
      toast.error(
        `${firstInvalid.product.name}: ${firstInvalid.row.validationError}`
      );
      const el = cellRefs.current.get(`${firstInvalid.product.id}:name`);
      el?.focus();
      return;
    }

    setSavingAll(true);
    setSaveProgress({ done: 0, total: toApply.length });

    let successCount = 0;
    let failCount = 0;
    const succeededMap = new Map<string, Product>();
    const errorMap = new Map<string, string>();

    for (let i = 0; i < toApply.length; i++) {
      const { product } = toApply[i];
      try {
        const updated = await persistSingleProduct(product);
        succeededMap.set(product.id, updated);
        successCount++;
      } catch (err) {
        failCount++;
        errorMap.set(
          product.id,
          err instanceof Error ? err.message : "Update failed"
        );
      }
      setSaveProgress({ done: i + 1, total: toApply.length });
    }

    setProducts((prev) =>
      prev.map((p) => succeededMap.get(p.id) ?? p)
    );

    setDrafts((prev) => {
      const next: Record<string, BulkProductDraft> = {};
      for (const [id, d] of Object.entries(prev)) {
        if (succeededMap.has(id)) continue;
        next[id] = { ...d, error: errorMap.get(id) };
      }
      return next;
    });

    setSavingAll(false);
    setSaveProgress(null);

    if (successCount > 0 && failCount === 0) {
      toast.success(`Saved changes to ${successCount} product(s)`);
    } else if (successCount > 0) {
      toast.warning(`Saved ${successCount}, failed ${failCount}. Check highlighted rows.`);
    } else {
      toast.error(`Failed to update ${failCount} product(s)`);
    }
  };

  const triggerRowImageUpload = (productId: string) => {
    setActiveUploadProductId(productId);
    if (imageFileInputRef.current) {
      imageFileInputRef.current.value = "";
      imageFileInputRef.current.click();
    }
  };

  const handleRowImageSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeUploadProductId) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file (JPG, PNG, WEBP)");
      return;
    }

    const targetId = activeUploadProductId;
    const targetProduct = products.find((p) => p.id === targetId);
    setUploadingProductId(targetId);
    try {
      const url = await uploadProductImage(file);
      if (targetProduct) {
        updateProductField(targetProduct, { image_url: url });
      }
      toast.success("Image uploaded — click Save to apply");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload image");
    } finally {
      setUploadingProductId(null);
      setActiveUploadProductId(null);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "Barcode",
      "Product Name",
      "Image URL",
      "Category",
      "Brand",
      "Unit",
      "Loose",
      "Purchase Price",
      "Selling Price",
      "MRP",
      "GST %",
      "Stock",
      "Min Stock",
      "Status",
    ];
    const escape = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.map(escape).join(","),
      ...visibleProducts.map((p) => {
        const r = getComputedRow(p);
        const catName =
          categoryNameById.get(r.values.category_id) || p.categories?.name || "";
        return [
          r.values.barcode,
          r.values.name,
          r.values.image_url,
          catName,
          r.values.brand,
          r.values.unit,
          r.values.is_loose ? "Yes" : "No",
          r.values.purchaseStr,
          r.values.sellingStr,
          r.values.mrpStr,
          r.values.gstStr,
          r.values.stockStr,
          r.values.minStockStr,
          r.values.is_active ? "Active" : "Archived",
        ]
          .map(escape)
          .join(",");
      }),
    ];
    downloadCSVFile(
      `products-bulk-edit-${new Date().toISOString().slice(0, 10)}.csv`,
      lines.join("\r\n")
    );
    toast.success("Exported bulk edit sheet to CSV");
  };

  const handlePrintSheet = async () => {
    if (visibleProducts.length === 0) {
      toast.error("No products to print");
      return;
    }

    let settings = null;
    try {
      settings = await settingsService.get();
    } catch {}

    const catLabel =
      categoryFilter === "all"
        ? "All Categories"
        : categoryNameById.get(categoryFilter) || "Category";

    printSystematicDocument(
      {
        docTitle: "Products Price & Catalog Sheet",
        docBadge: `${visibleProducts.length} Items`,
        docDate: new Date().toLocaleDateString("en-IN", { dateStyle: "medium" }),
        storeName: settings?.store_name,
        storeAddress: settings?.store_address ?? undefined,
        storePhone: settings?.store_mobile,
        storeGst: settings?.gst_number ?? undefined,
        storeLogoUrl: settings?.store_logo_url,
        metadata: [
          { label: "Category", value: catLabel },
          { label: "Status Filter", value: statusFilter.toUpperCase() },
          { label: "Listed Products", value: String(visibleProducts.length) },
          { label: "Edited Rows", value: String(stats.modifiedRows) },
        ],
        columns: [
          { header: "#", align: "center", width: "30px" },
          { header: "Product Name", align: "left" },
          { header: "Barcode", align: "left", width: "95px" },
          { header: "Cat / Unit", align: "left", width: "85px" },
          { header: "Cost", align: "right", width: "60px" },
          { header: "Selling", align: "right", width: "62px" },
          { header: "MRP", align: "right", width: "60px" },
          { header: "GST%", align: "right", width: "44px" },
          { header: "Stock", align: "right", width: "52px" },
        ],
        rows: visibleProducts.map((p, idx) => {
          const r = getComputedRow(p);
          const catName =
            categoryNameById.get(r.values.category_id) || p.categories?.name || "";
          return {
            cells: [
              String(idx + 1),
              r.values.name + (r.isModified ? " *" : ""),
              r.values.barcode || "—",
              `${catName ? `${catName} · ` : ""}${r.values.unit}`,
              r.purchaseNum !== null ? formatPrice(r.purchaseNum) : "—",
              formatPrice(r.sellingNum),
              r.mrpNum !== null ? formatPrice(r.mrpNum) : "—",
              `${r.gstNum}%`,
              String(r.stockNum),
            ],
          };
        }),
        summaryRows: [
          { label: "Listed Products", value: String(visibleProducts.length) },
          { label: "Pending Edited Products", value: String(stats.modifiedRows) },
        ],
        notes: [
          "Rows marked with (*) reflect unsaved sheet edits prior to applying.",
          "Selling Price and GST % govern POS billing and catalog display rates.",
        ],
        signatories: ["Prepared By", "Storekeeper", "Authorized Signatory"],
      },
      "Products Catalog & Price Sheet"
    );
  };

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      setPasteText(text);
      toast.success(`Loaded ${file.name}. Click "Load into Sheet" to apply.`);
    } catch {
      toast.error("Failed to read file");
    }
  };

  const handleClipboardPaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        toast.error("Clipboard is empty");
        return;
      }
      setPasteText(text);
      toast.success("Clipboard data pasted");
    } catch {
      toast.error("Press Ctrl+V inside the box below to paste");
    }
  };

  const handlePasteExcelCsv = () => {
    const trimmed = pasteText.trim();
    if (!trimmed) {
      toast.error("Paste rows or upload a CSV file first");
      return;
    }

    const looksTab = trimmed.includes("\t");
    const parsedRows: string[][] = looksTab
      ? trimmed
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => l.split("\t").map((c) => c.replace(/^["']|["']$/g, "").trim()))
      : parseCSV(trimmed);

    if (parsedRows.length === 0) {
      toast.error("No valid rows found");
      return;
    }

    const byBarcode = new Map<string, Product>();
    const byName = new Map<string, Product>();
    for (const p of products) {
      if (p.barcode?.trim()) byBarcode.set(p.barcode.trim().toLowerCase(), p);
      byName.set(p.name.trim().toLowerCase(), p);
    }

    const catIdByName = new Map<string, string>();
    for (const c of categories) {
      catIdByName.set(c.name.trim().toLowerCase(), c.id);
    }

    const hdr = parsedRows[0].map((c) => c.toLowerCase().trim());
    const hasHeader =
      hdr.some((h) => h.includes("barcode") || h.includes("product name") || h.includes("selling"));

    const colIdx = (candidates: string[]) =>
      hdr.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

    const cBarcode = hasHeader ? colIdx(["barcode"]) : -1;
    const cName = hasHeader ? colIdx(["product name", "name"]) : -1;
    const cImage = hasHeader ? colIdx(["image", "photo", "img"]) : -1;
    const cCat = hasHeader ? colIdx(["category"]) : -1;
    const cBrand = hasHeader ? colIdx(["brand"]) : -1;
    const cUnit = hasHeader ? colIdx(["unit"]) : -1;
    const cLoose = hasHeader ? colIdx(["loose"]) : -1;
    const cPurchase = hasHeader ? colIdx(["purchase", "cost"]) : -1;
    const cSelling = hasHeader ? colIdx(["selling", "price"]) : -1;
    const cMrp = hasHeader ? colIdx(["mrp"]) : -1;
    const cGst = hasHeader ? colIdx(["gst"]) : -1;
    const cStock = hasHeader ? colIdx(["stock"]) : -1;
    const cMinStock = hasHeader ? colIdx(["min stock", "min_stock", "reorder"]) : -1;
    const cStatus = hasHeader ? colIdx(["status"]) : -1;

    let matched = 0;
    let skipped = 0;
    const nextDrafts = { ...drafts };

    for (let i = hasHeader ? 1 : 0; i < parsedRows.length; i++) {
      const parts = parsedRows[i];
      if (!parts || parts.length === 0 || !parts.some((x) => x !== "")) continue;

      let prod: Product | undefined;
      if (hasHeader) {
        const bVal = cBarcode >= 0 ? (parts[cBarcode] || "").trim().toLowerCase() : "";
        const nVal = cName >= 0 ? (parts[cName] || "").trim().toLowerCase() : "";
        prod = (bVal && byBarcode.get(bVal)) || (nVal && byName.get(nVal)) || undefined;
      } else {
        // Simple 2-5 col format: [Barcode/Name, Selling Price, MRP, Purchase Price, Stock]
        const key = (parts[0] || "").trim().toLowerCase();
        prod = byBarcode.get(key) || byName.get(key);
      }

      if (!prod) {
        skipped++;
        continue;
      }

      const currentDraft = nextDrafts[prod.id] ?? productToDraft(prod);
      const updated = { ...currentDraft };

      if (hasHeader) {
        if (cName >= 0 && parts[cName]) updated.name = parts[cName];
        if (cBarcode >= 0 && parts[cBarcode] !== undefined) updated.barcode = parts[cBarcode];
        if (cImage >= 0 && parts[cImage] !== undefined) updated.image_url = parts[cImage];
        if (cCat >= 0 && parts[cCat]) {
          const cid = catIdByName.get(parts[cCat].trim().toLowerCase());
          if (cid) updated.category_id = cid;
        }
        if (cBrand >= 0 && parts[cBrand] !== undefined) updated.brand = parts[cBrand];
        if (cUnit >= 0 && parts[cUnit]) updated.unit = parts[cUnit].toLowerCase();
        if (cLoose >= 0 && parts[cLoose]) {
          const lv = parts[cLoose].toLowerCase();
          updated.is_loose = lv === "yes" || lv === "true" || lv === "1";
        }
        if (cPurchase >= 0 && parts[cPurchase] !== "") updated.purchaseStr = parts[cPurchase];
        if (cSelling >= 0 && parts[cSelling] !== "") updated.sellingStr = parts[cSelling];
        if (cMrp >= 0 && parts[cMrp] !== "") updated.mrpStr = parts[cMrp];
        if (cGst >= 0 && parts[cGst] !== "") {
          updated.gstStr = parts[cGst].replace(/[^0-9.]/g, "") || "0";
        }
        if (cStock >= 0 && parts[cStock] !== "") updated.stockStr = parts[cStock];
        if (cMinStock >= 0 && parts[cMinStock] !== "") updated.minStockStr = parts[cMinStock];
        if (cStatus >= 0 && parts[cStatus]) {
          const st = parts[cStatus].toLowerCase();
          if (st.includes("arch") || st.includes("inact")) updated.is_active = false;
          else if (st.includes("act")) updated.is_active = true;
        }
      } else {
        // Simple columns: [Key, Selling, MRP?, Purchase?, Stock?]
        if (parts[1] && Number.isFinite(Number(parts[1]))) updated.sellingStr = parts[1];
        if (parts[2] && Number.isFinite(Number(parts[2]))) updated.mrpStr = parts[2];
        if (parts[3] && Number.isFinite(Number(parts[3]))) updated.purchaseStr = parts[3];
        if (parts[4] && Number.isFinite(Number(parts[4]))) updated.stockStr = parts[4];
      }

      nextDrafts[prod.id] = updated;
      matched++;
    }

    setDrafts(nextDrafts);
    setShowPasteModal(false);
    setPasteText("");
    if (matched > 0) {
      toast.success(
        `Loaded ${matched} product update(s) into sheet${skipped > 0 ? ` (${skipped} skipped)` : ""}`
      );
    } else {
      toast.error("No matching products found. Match using Barcode or exact Product Name.");
    }
  };

  return (
    <div className="space-y-4 pb-20">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/admin/products"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition shadow-xs"
            title="Back to Products Catalog"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="admin-page-title">Bulk Edit Products</h1>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                Excel Grid Mode
              </span>
            </div>
            <p className="text-xs text-gray-500">
              Edit prices, MRP, GST %, barcodes, categories, units &amp; stock across all products in one sheet. Use{" "}
              <kbd className="rounded border bg-gray-100 px-1 font-mono text-[10px]">↑</kbd>{" "}
              <kbd className="rounded border bg-gray-100 px-1 font-mono text-[10px]">↓</kbd>{" "}
              <kbd className="rounded border bg-gray-100 px-1 font-mono text-[10px]">Enter</kbd>{" "}
              to move across rows.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowPasteModal(true)}
            className="gap-1.5 text-xs"
          >
            <ClipboardPaste className="h-3.5 w-3.5 text-blue-600" />
            Paste Excel / CSV
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={visibleProducts.length === 0}
            className="gap-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5 text-emerald-700" />
            Export CSV
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handlePrintSheet}
            disabled={visibleProducts.length === 0}
            className="gap-1.5 text-xs"
          >
            <Printer className="h-3.5 w-3.5 text-indigo-700" />
            Print Sheet
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => loadData(false)}
            disabled={loading || savingAll}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            Reload
          </Button>
          <Button
            type="button"
            size="sm"
            loading={savingAll}
            disabled={stats.modifiedRows === 0 || savingAll}
            onClick={handleApplyAll}
            className="gap-1.5 text-xs font-bold shadow-xs"
          >
            <Save className="h-3.5 w-3.5" />
            Save All Changes ({stats.modifiedRows})
          </Button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-xl border bg-white px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-gray-500">Total Products</p>
          <p className="text-lg font-bold text-gray-900 tabular-nums">{stats.total}</p>
        </div>
        <div className="rounded-xl border bg-white px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-gray-500">Showing in Sheet</p>
          <p className="text-lg font-bold text-gray-900 tabular-nums">{visibleProducts.length}</p>
        </div>
        <div
          className={cn(
            "rounded-xl border px-3.5 py-2.5 shadow-xs transition",
            stats.modifiedRows > 0 ? "border-amber-300 bg-amber-50/70" : "bg-white"
          )}
        >
          <p className="text-[11px] font-medium text-gray-500">Edited Rows</p>
          <p className="text-lg font-bold text-amber-800 tabular-nums">
            {stats.modifiedRows}
          </p>
        </div>
        <div className="rounded-xl border bg-white px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-gray-500">Modified Cells</p>
          <p className="text-lg font-bold text-blue-700 tabular-nums">{stats.modifiedCells}</p>
        </div>
        <div className="col-span-2 sm:col-span-1 rounded-xl border bg-white px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-gray-500">Active / Archived</p>
          <p className="text-lg font-bold text-emerald-700 tabular-nums">
            {stats.activeCount} <span className="text-xs font-normal text-gray-400">/ {stats.archivedCount}</span>
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="admin-card p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            ref={searchInputRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search or scan barcode / product name / brand (Enter jumps to Selling Price)..."
            className="pl-9 h-9 text-sm"
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                searchInputRef.current?.focus();
              }}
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
          <option value="all">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs">
          {(
            [
              ["active", `Active (${stats.activeCount})`],
              ["all", `All (${stats.total})`],
              ["modified", `Edited (${stats.modifiedRows})`],
              ["low", "Low Stock"],
              ["archived", `Archived (${stats.archivedCount})`],
            ] as [StatusFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={cn(
                "rounded-md px-2.5 py-1 font-medium transition cursor-pointer",
                statusFilter === key
                  ? "bg-white text-green-800 shadow-xs font-semibold"
                  : "text-gray-600 hover:text-gray-900"
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {stats.modifiedRows > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setDrafts({})}
            className="ml-auto h-8 px-2.5 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 gap-1"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Discard All
          </Button>
        )}
      </div>

      {/* Excel Spreadsheet Table */}
      <div className="rounded-xl border border-gray-300 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto max-h-[68vh] overflow-y-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-20 bg-slate-100 text-gray-700 shadow-[0_1px_0_0_#cbd5e1]">
              <tr>
                <th className="w-10 border-b border-r border-gray-300 bg-slate-200/70 px-2 py-2.5 text-center font-bold text-gray-600">
                  #
                </th>
                <th className="min-w-[175px] border-b border-r border-gray-300 px-2.5 py-2.5 text-left font-bold">
                  Image
                </th>
                <th className="min-w-[210px] border-b border-r border-gray-300 px-2.5 py-2.5 text-left font-bold">
                  Product Name *
                </th>
                <th className="min-w-[130px] border-b border-r border-gray-300 px-2.5 py-2.5 text-left font-bold">
                  Barcode
                </th>
                <th className="min-w-[135px] border-b border-r border-gray-300 px-2.5 py-2.5 text-left font-bold">
                  Category
                </th>
                <th className="min-w-[105px] border-b border-r border-gray-300 px-2.5 py-2.5 text-left font-bold">
                  Brand
                </th>
                <th className="w-20 border-b border-r border-gray-300 px-2 py-2.5 text-center font-bold">
                  Unit
                </th>
                <th className="w-14 border-b border-r border-gray-300 px-1.5 py-2.5 text-center font-bold">
                  Loose
                </th>
                <th className="w-24 border-b border-r border-gray-300 px-2 py-2.5 text-right font-bold">
                  Cost ₹
                </th>
                <th
                  style={{
                    width: `${sellingColWidth}px`,
                    minWidth: `${sellingColWidth}px`,
                    maxWidth: `${sellingColWidth}px`,
                  }}
                  className="group relative select-none border-b border-r border-gray-300 bg-emerald-50/80 px-2.5 py-2.5 text-right font-bold text-emerald-900"
                >
                  Selling ₹ *
                  <div
                    onMouseDown={(e) => startPriceColResize(e, "selling")}
                    onDoubleClick={() => resetPriceColWidth("selling")}
                    title="Drag to resize column · Double-click to reset"
                    className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize flex items-center justify-center hover:bg-emerald-500/20"
                  >
                    <span className="h-4 w-0.5 rounded bg-emerald-400/70 group-hover:bg-emerald-700" />
                  </div>
                </th>
                <th
                  style={{
                    width: `${mrpColWidth}px`,
                    minWidth: `${mrpColWidth}px`,
                    maxWidth: `${mrpColWidth}px`,
                  }}
                  className="group relative select-none border-b border-r border-gray-300 px-2.5 py-2.5 text-right font-bold"
                >
                  MRP ₹
                  <div
                    onMouseDown={(e) => startPriceColResize(e, "mrp")}
                    onDoubleClick={() => resetPriceColWidth("mrp")}
                    title="Drag to resize column · Double-click to reset"
                    className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize flex items-center justify-center hover:bg-emerald-500/20"
                  >
                    <span className="h-4 w-0.5 rounded bg-gray-400/70 group-hover:bg-emerald-700" />
                  </div>
                </th>
                <th className="w-20 border-b border-r border-gray-300 px-2 py-2.5 text-right font-bold">
                  GST %
                </th>
                <th className="w-24 border-b border-r border-gray-300 bg-blue-50/70 px-2 py-2.5 text-right font-bold text-blue-900">
                  Stock
                </th>
                <th className="w-20 border-b border-r border-gray-300 px-2 py-2.5 text-right font-bold">
                  Min Qty
                </th>
                <th className="w-20 border-b border-r border-gray-300 px-2 py-2.5 text-center font-bold">
                  Status
                </th>
                <th className="w-20 border-b border-gray-300 px-2 py-2.5 text-center font-bold">
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={16} className="px-4 py-12 text-center text-sm text-gray-500">
                    Loading products sheet...
                  </td>
                </tr>
              ) : visibleProducts.length === 0 ? (
                <tr>
                  <td colSpan={16} className="px-4 py-12 text-center text-sm text-gray-500">
                    No matching products found.
                  </td>
                </tr>
              ) : (
                visibleProducts.map((product, idx) => {
                  const row = getComputedRow(product);
                  const { values, changed } = row;

                  const rowBg = row.isInvalid && row.isModified
                    ? "bg-red-50/70"
                    : row.isModified
                    ? "bg-amber-50/45"
                    : idx % 2 === 1
                    ? "bg-slate-50/40"
                    : "bg-white";

                  const unitList = COMMON_UNITS.includes(values.unit)
                    ? COMMON_UNITS
                    : [values.unit, ...COMMON_UNITS];

                  return (
                    <tr
                      key={product.id}
                      className={cn("transition-colors hover:bg-blue-50/30", rowBg)}
                    >
                      {/* # */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 bg-slate-100/70 px-1.5 py-1 text-center font-mono text-[11px] text-gray-500 select-none",
                          row.isModified && !row.isInvalid && "border-l-4 border-l-emerald-500 font-bold text-emerald-800",
                          row.isInvalid && row.isModified && "border-l-4 border-l-red-500 font-bold text-red-700"
                        )}
                      >
                        {idx + 1}
                      </td>

                      {/* Image */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 px-2 py-1 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600",
                          changed.has("image") && "bg-emerald-50/70"
                        )}
                      >
                        <div className="flex items-center gap-1.5">
                          <div className="h-7 w-7 shrink-0 overflow-hidden rounded border border-gray-200 bg-gray-50 flex items-center justify-center">
                            {values.image_url.trim() ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={values.image_url.trim()}
                                alt=""
                                className="h-full w-full object-cover"
                                onError={(e) => {
                                  e.currentTarget.style.display = "none";
                                }}
                              />
                            ) : (
                              <ImageIcon className="h-3.5 w-3.5 text-gray-300" />
                            )}
                          </div>
                          <input
                            ref={(el) => registerCellRef(product.id, "image", el)}
                            type="text"
                            placeholder="Paste URL..."
                            value={values.image_url}
                            onChange={(e) =>
                              updateProductField(product, { image_url: e.target.value })
                            }
                            onKeyDown={(e) => handleCellKeyDown(e, idx, "image")}
                            title={values.image_url || "Paste image URL or upload"}
                            className="h-7 w-full min-w-0 bg-transparent px-1 font-mono text-[10.5px] text-gray-600 placeholder:text-gray-300 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => triggerRowImageUpload(product.id)}
                            disabled={uploadingProductId === product.id}
                            title="Upload product photo"
                            className="shrink-0 rounded p-1 text-gray-500 hover:bg-gray-200 hover:text-gray-800 transition cursor-pointer"
                          >
                            {uploadingProductId === product.id ? (
                              <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                            ) : (
                              <Camera className="h-3.5 w-3.5" />
                            )}
                          </button>
                          {values.image_url.trim() && (
                            <button
                              type="button"
                              onClick={() =>
                                updateProductField(product, { image_url: "" })
                              }
                              title="Remove image"
                              className="shrink-0 rounded p-0.5 text-gray-400 hover:bg-red-50 hover:text-red-600 transition cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Product Name */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-emerald-600",
                          changed.has("name") && "bg-emerald-50/70"
                        )}
                      >
                        <input
                          ref={(el) => registerCellRef(product.id, "name", el)}
                          type="text"
                          value={values.name}
                          onChange={(e) => updateProductField(product, { name: e.target.value })}
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "name")}
                          className="h-9 w-full bg-transparent px-2.5 text-xs font-semibold text-gray-900 outline-none"
                        />
                        {row.isInvalid && row.isModified && row.validationError && (
                          <p className="px-2.5 pb-1 flex items-center gap-1 text-[10px] font-semibold text-red-600">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            {row.validationError}
                          </p>
                        )}
                      </td>

                      {/* Barcode */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600",
                          changed.has("barcode") && "bg-emerald-50/70"
                        )}
                      >
                        <input
                          ref={(el) => registerCellRef(product.id, "barcode", el)}
                          type="text"
                          value={values.barcode}
                          placeholder="—"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => updateProductField(product, { barcode: e.target.value })}
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "barcode")}
                          className="h-9 w-full bg-transparent px-2 font-mono text-[11px] text-gray-700 placeholder:text-gray-300 outline-none"
                        />
                      </td>

                      {/* Category */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600",
                          changed.has("category") && "bg-emerald-50/70"
                        )}
                      >
                        <select
                          value={values.category_id}
                          onChange={(e) =>
                            updateProductField(product, { category_id: e.target.value })
                          }
                          className="h-9 w-full bg-transparent px-2 text-xs text-gray-700 outline-none cursor-pointer"
                        >
                          <option value="">Uncategorized</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Brand */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600",
                          changed.has("brand") && "bg-emerald-50/70"
                        )}
                      >
                        <input
                          ref={(el) => registerCellRef(product.id, "brand", el)}
                          type="text"
                          value={values.brand}
                          placeholder="—"
                          onChange={(e) => updateProductField(product, { brand: e.target.value })}
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "brand")}
                          className="h-9 w-full bg-transparent px-2 text-xs text-gray-700 placeholder:text-gray-300 outline-none"
                        />
                      </td>

                      {/* Unit */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600",
                          changed.has("unit") && "bg-emerald-50/70"
                        )}
                      >
                        <select
                          value={values.unit}
                          onChange={(e) => updateProductField(product, { unit: e.target.value })}
                          className="h-9 w-full bg-transparent px-1.5 text-center text-xs text-gray-700 outline-none cursor-pointer"
                        >
                          {unitList.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Loose */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 px-1.5 text-center",
                          changed.has("is_loose") && "bg-emerald-50/70"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={values.is_loose}
                          onChange={(e) =>
                            updateProductField(product, { is_loose: e.target.checked })
                          }
                          className="h-4 w-4 rounded border-gray-300 accent-emerald-700 cursor-pointer"
                          title="Loose / weight-based item"
                        />
                      </td>

                      {/* Cost / Purchase Price */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600",
                          changed.has("purchase") && "bg-emerald-50/70"
                        )}
                      >
                        <input
                          ref={(el) => registerCellRef(product.id, "purchase", el)}
                          type="number"
                          step="0.01"
                          min={0}
                          value={values.purchaseStr}
                          placeholder="0"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) =>
                            updateProductField(product, { purchaseStr: e.target.value })
                          }
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "purchase")}
                          className="h-9 w-full bg-transparent px-2 text-right font-mono text-xs text-gray-700 outline-none tabular-nums"
                        />
                      </td>

                      {/* Selling Price */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-emerald-600 bg-emerald-50/20",
                          changed.has("selling") && "bg-emerald-100/70"
                        )}
                      >
                        <input
                          ref={(el) => registerCellRef(product.id, "selling", el)}
                          type="number"
                          step="0.01"
                          min={0}
                          value={values.sellingStr}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) =>
                            updateProductField(product, { sellingStr: e.target.value })
                          }
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "selling")}
                          className="h-8 w-full bg-transparent px-2 text-right font-mono text-xs font-bold text-emerald-900 outline-none tabular-nums"
                        />
                        {row.marginPct !== null && (
                          <div className="px-2 pb-0.5 text-right text-[9.5px] font-medium text-gray-500">
                            {row.marginPct >= 0 ? "+" : ""}
                            {row.marginPct}% margin
                          </div>
                        )}
                      </td>

                      {/* MRP */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600",
                          changed.has("mrp") && "bg-emerald-50/70"
                        )}
                      >
                        <input
                          ref={(el) => registerCellRef(product.id, "mrp", el)}
                          type="number"
                          step="0.01"
                          min={0}
                          value={values.mrpStr}
                          placeholder="—"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) =>
                            updateProductField(product, { mrpStr: e.target.value })
                          }
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "mrp")}
                          className="h-9 w-full bg-transparent px-2 text-right font-mono text-xs text-gray-700 outline-none tabular-nums"
                        />
                      </td>

                      {/* GST % */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600",
                          changed.has("gst") && "bg-emerald-50/70"
                        )}
                      >
                        <input
                          ref={(el) => registerCellRef(product.id, "gst", el)}
                          type="number"
                          step="0.5"
                          min={0}
                          max={100}
                          value={values.gstStr}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) =>
                            updateProductField(product, { gstStr: e.target.value })
                          }
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "gst")}
                          className="h-9 w-full bg-transparent px-2 text-right font-mono text-xs text-gray-700 outline-none tabular-nums"
                        />
                      </td>

                      {/* Stock */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600 bg-blue-50/20",
                          changed.has("stock") && "bg-blue-100/70"
                        )}
                      >
                        <input
                          ref={(el) => registerCellRef(product.id, "stock", el)}
                          type="number"
                          step={values.is_loose ? "0.001" : "1"}
                          min={0}
                          value={values.stockStr}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) =>
                            updateProductField(product, { stockStr: e.target.value })
                          }
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "stock")}
                          className="h-9 w-full bg-transparent px-2 text-right font-mono text-xs font-bold text-blue-900 outline-none tabular-nums"
                        />
                      </td>

                      {/* Min Stock */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600",
                          changed.has("minStock") && "bg-emerald-50/70"
                        )}
                      >
                        <input
                          ref={(el) => registerCellRef(product.id, "minStock", el)}
                          type="number"
                          step="1"
                          min={0}
                          value={values.minStockStr}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) =>
                            updateProductField(product, { minStockStr: e.target.value })
                          }
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "minStock")}
                          className="h-9 w-full bg-transparent px-2 text-right font-mono text-xs text-gray-700 outline-none tabular-nums"
                        />
                      </td>

                      {/* Active / Archived Status */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 px-1.5 text-center",
                          changed.has("is_active") && "bg-emerald-50/70"
                        )}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            updateProductField(product, { is_active: !values.is_active })
                          }
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-bold cursor-pointer transition",
                            values.is_active
                              ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                              : "bg-gray-200 text-gray-600 hover:bg-gray-300"
                          )}
                        >
                          {values.is_active ? "Active" : "Archived"}
                        </button>
                      </td>

                      {/* Row Action */}
                      <td className="border-b border-gray-200 px-1.5 text-center">
                        {row.isModified ? (
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => applySingleRow(product)}
                              disabled={row.isInvalid || savingRowId === product.id || savingAll}
                              title="Save this product"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 transition cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => resetRow(product.id)}
                              disabled={savingRowId === product.id || savingAll}
                              title="Undo row changes"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 hover:bg-gray-100 hover:text-gray-800 transition cursor-pointer"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-gray-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Hidden file input for per-row image upload */}
      <input
        ref={imageFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleRowImageSelected}
        className="hidden"
      />

      {/* Sticky Bottom Bulk Save Bar */}
      {stats.modifiedRows > 0 && (
        <div className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 w-[calc(100%-2rem)] max-w-3xl rounded-2xl border border-emerald-200 bg-white/95 backdrop-blur-md px-4 py-3 shadow-2xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs sm:text-sm">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-800">
              {stats.modifiedRows}
            </span>
            <div>
              <p className="font-bold text-gray-900">
                {stats.modifiedRows} product{stats.modifiedRows > 1 ? "s" : ""} modified ({stats.modifiedCells} cells)
              </p>
              {stats.invalidRows > 0 ? (
                <p className="text-xs font-semibold text-red-600">
                  {stats.invalidRows} row(s) have validation errors
                </p>
              ) : (
                <p className="text-xs text-gray-500">
                  Stock edits will also be logged in the Stock Ledger automatically
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={savingAll}
              onClick={() => setDrafts({})}
              className="text-xs"
            >
              Discard All
            </Button>
            <Button
              type="button"
              size="sm"
              loading={savingAll}
              disabled={savingAll || stats.invalidRows > 0}
              onClick={handleApplyAll}
              className="gap-1.5 text-xs font-bold"
            >
              <Save className="h-3.5 w-3.5" />
              {saveProgress
                ? `Saving ${saveProgress.done}/${saveProgress.total}...`
                : `Apply ${stats.modifiedRows} Product Updates`}
            </Button>
          </div>
        </div>
      )}

      {/* Paste from Excel / CSV Modal */}
      {showPasteModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setShowPasteModal(false)}
        >
          <div
            className="w-full max-w-xl rounded-2xl border bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b bg-slate-50 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-gray-900">
                  Paste from Excel / Import CSV
                </h3>
                <p className="text-xs text-gray-500">
                  Upload a CSV exported from this sheet, or paste Excel columns (Barcode/Name, Selling Price, MRP, Cost, Stock)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-end gap-2">
                <input
                  ref={csvFileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt"
                  onChange={handleCsvFileUpload}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => csvFileInputRef.current?.click()}
                  className="h-7 gap-1 text-xs"
                >
                  <Upload className="h-3 w-3" />
                  Upload CSV File
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClipboardPaste}
                  className="h-7 gap-1 text-xs"
                >
                  <ClipboardPaste className="h-3 w-3" />
                  Paste Clipboard
                </Button>
              </div>

              <textarea
                rows={7}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={
                  "Quick format (Barcode/Name, Selling Price, MRP, Cost, Stock):\n8901058000123\t48\t55\t40\t30\n\nOr upload/paste an Export CSV with header row."
                }
                className="w-full rounded-xl border border-gray-300 p-3 font-mono text-xs focus:border-emerald-600 focus:outline-none"
              />

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowPasteModal(false)}
                >
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={handlePasteExcelCsv}>
                  Load into Sheet
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
