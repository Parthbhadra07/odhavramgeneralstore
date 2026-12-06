"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  Download,
  FileSpreadsheet,
  History,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  AlertTriangle,
  ClipboardPaste,
  Printer,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { inventoryService, settingsService } from "@/services/erp";
import type { ErpProduct } from "@/types/erp";
import { formatPrice } from "@/utils/format";
import { downloadCSVFile, parseCSV } from "@/utils/csv-helper";
import { printSystematicDocument } from "@/utils/document-print";
import { cn } from "@/utils/cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ReasonType = "adjustment" | "damaged" | "expired";
type StatusFilter = "all" | "modified" | "low" | "out";
type NavCol = "newStock" | "delta" | "notes";

interface DraftAdjustment {
  newStockStr: string;
  deltaStr: string;
  reason: ReasonType;
  notes: string;
  error?: string;
}

const REASON_OPTIONS: { value: ReasonType; label: string; short: string; forceNegative: boolean }[] = [
  { value: "adjustment", label: "General Adjustment", short: "Adjustment", forceNegative: false },
  { value: "damaged", label: "Damaged Stock", short: "Damaged (-)", forceNegative: true },
  { value: "expired", label: "Expired Stock", short: "Expired (-)", forceNegative: true },
];

function roundQty(n: number, isLoose?: boolean): number {
  if (!Number.isFinite(n)) return 0;
  return isLoose ? Math.round(n * 1000) / 1000 : Math.round(n);
}

function formatQtyNum(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export default function StockAdjustmentPage() {
  const [products, setProducts] = useState<ErpProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingAll, setSavingAll] = useState(false);
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [saveProgress, setSaveProgress] = useState<{ done: number; total: number } | null>(null);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [defaultReason, setDefaultReason] = useState<ReasonType>("adjustment");
  const [drafts, setDrafts] = useState<Record<string, DraftAdjustment>>({});

  // Paste-from-Excel Modal
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteMode, setPasteMode] = useState<"set" | "delta">("set");
  const [pasteText, setPasteText] = useState("");

  const cellRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const searchInputRef = useRef<HTMLInputElement>(null);
  const csvFileInputRef = useRef<HTMLInputElement>(null);

  const registerCellRef = useCallback(
    (productId: string, col: NavCol, el: HTMLInputElement | null) => {
      const key = `${productId}:${col}`;
      if (el) {
        cellRefs.current.set(key, el);
      } else {
        cellRefs.current.delete(key);
      }
    },
    []
  );

  const loadProducts = useCallback(async (keepDrafts = false) => {
    setLoading(true);
    try {
      const rows = await inventoryService.listProducts();
      setProducts(rows);
      if (!keepDrafts) {
        setDrafts({});
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load products");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const categories = useMemo(() => {
    const names = new Set<string>();
    for (const p of products) {
      if (p.categories?.name) names.add(p.categories.name);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const getComputedRow = useCallback(
    (product: ErpProduct) => {
      const current = Number(product.stock ?? 0);
      const draft = drafts[product.id];
      if (!draft) {
        return {
          current,
          newStock: current,
          delta: 0,
          isModified: false,
          isInvalid: false,
          validationError: "",
          reason: defaultReason,
          notes: "",
          newStockStr: formatQtyNum(current),
          deltaStr: "",
        };
      }

      const parsedDelta =
        draft.deltaStr.trim() === "" || draft.deltaStr === "-" || draft.deltaStr === "+"
          ? 0
          : Number(draft.deltaStr);
      const hasValidDelta = Number.isFinite(parsedDelta);
      const delta = hasValidDelta ? roundQty(parsedDelta, Boolean(product.is_loose)) : 0;
      const newStock = roundQty(current + delta, Boolean(product.is_loose));
      const isModified = Math.abs(delta) > 0.0001 || draft.newStockStr.trim() !== formatQtyNum(current);

      let validationError = draft.error || "";
      if (!hasValidDelta) {
        validationError = "Invalid number";
      } else if (newStock < 0) {
        validationError = `Cannot be < 0 (Avail: ${formatQtyNum(current)})`;
      } else if (!product.is_loose && !Number.isInteger(delta)) {
        validationError = "Use whole number for pcs";
      }

      return {
        current,
        newStock,
        delta,
        isModified: Math.abs(delta) > 0.0001,
        isInvalid: Boolean(validationError) || !hasValidDelta || newStock < 0,
        validationError,
        reason: draft.reason,
        notes: draft.notes,
        newStockStr: draft.newStockStr,
        deltaStr: draft.deltaStr,
      };
    },
    [drafts, defaultReason]
  );

  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "all" && (p.categories?.name || "") !== categoryFilter) {
        return false;
      }
      if (q) {
        const matchName = p.name.toLowerCase().includes(q);
        const matchBarcode = (p.barcode || "").toLowerCase().includes(q);
        const matchSku = (p.sku || "").toLowerCase().includes(q);
        const matchBrand = (p.brand || "").toLowerCase().includes(q);
        if (!matchName && !matchBarcode && !matchSku && !matchBrand) return false;
      }
      const stock = Number(p.stock ?? 0);
      const min = Number(p.min_stock_level ?? p.reorder_level ?? 10);
      if (statusFilter === "low") return stock > 0 && stock <= min;
      if (statusFilter === "out") return stock <= 0;
      if (statusFilter === "modified") return getComputedRow(p).isModified;
      return true;
    });
  }, [products, categoryFilter, search, statusFilter, getComputedRow]);

  const stats = useMemo(() => {
    let modifiedCount = 0;
    let totalIn = 0;
    let totalOut = 0;
    let lowOrOutCount = 0;
    let invalidCount = 0;

    for (const p of products) {
      const stock = Number(p.stock ?? 0);
      const min = Number(p.min_stock_level ?? p.reorder_level ?? 10);
      if (stock <= min) lowOrOutCount++;

      const row = getComputedRow(p);
      if (row.isModified) {
        modifiedCount++;
        if (row.delta > 0) totalIn += row.delta;
        if (row.delta < 0) totalOut += Math.abs(row.delta);
        if (row.isInvalid) invalidCount++;
      } else if (row.isInvalid) {
        invalidCount++;
      }
    }

    return {
      total: products.length,
      modifiedCount,
      totalIn: Math.round(totalIn * 1000) / 1000,
      totalOut: Math.round(totalOut * 1000) / 1000,
      lowOrOutCount,
      invalidCount,
    };
  }, [products, getComputedRow]);

  // Cell updaters
  const handleNewStockChange = (product: ErpProduct, raw: string) => {
    const current = Number(product.stock ?? 0);
    if (raw.trim() === "") {
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      return;
    }

    const parsed = Number(raw);
    const delta = Number.isFinite(parsed)
      ? roundQty(parsed - current, Boolean(product.is_loose))
      : 0;

    setDrafts((prev) => {
      const existing = prev[product.id];
      let reason = existing?.reason ?? defaultReason;
      if (delta > 0 && (reason === "damaged" || reason === "expired")) {
        reason = "adjustment";
      }
      return {
        ...prev,
        [product.id]: {
          newStockStr: raw,
          deltaStr: Number.isFinite(parsed) ? (delta === 0 ? "" : formatQtyNum(delta)) : "",
          reason,
          notes: existing?.notes ?? "",
        },
      };
    });
  };

  const handleDeltaChange = (product: ErpProduct, raw: string) => {
    const current = Number(product.stock ?? 0);
    if (raw.trim() === "") {
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      return;
    }

    if (raw === "-" || raw === "+") {
      setDrafts((prev) => {
        const existing = prev[product.id];
        return {
          ...prev,
          [product.id]: {
            newStockStr: formatQtyNum(current),
            deltaStr: raw,
            reason: existing?.reason ?? defaultReason,
            notes: existing?.notes ?? "",
          },
        };
      });
      return;
    }

    const parsed = Number(raw);
    const delta = Number.isFinite(parsed)
      ? roundQty(parsed, Boolean(product.is_loose))
      : 0;
    const newStock = Number.isFinite(parsed)
      ? roundQty(current + delta, Boolean(product.is_loose))
      : current;

    setDrafts((prev) => {
      const existing = prev[product.id];
      let reason = existing?.reason ?? defaultReason;
      if (delta > 0 && (reason === "damaged" || reason === "expired")) {
        reason = "adjustment";
      }
      return {
        ...prev,
        [product.id]: {
          newStockStr: formatQtyNum(newStock),
          deltaStr: raw,
          reason,
          notes: existing?.notes ?? "",
        },
      };
    });
  };

  const stepDelta = (product: ErpProduct, step: number) => {
    const row = getComputedRow(product);
    const nextDelta = roundQty(row.delta + step, Boolean(product.is_loose));
    if (nextDelta === 0) {
      resetRow(product.id);
      return;
    }
    if (row.current + nextDelta < 0) return;
    handleDeltaChange(product, formatQtyNum(nextDelta));
  };

  const handleReasonChange = (product: ErpProduct, nextReason: ReasonType) => {
    const current = Number(product.stock ?? 0);
    setDrafts((prev) => {
      const existing = prev[product.id];
      const existingDelta =
        existing && existing.deltaStr.trim() !== "" ? Number(existing.deltaStr) : 0;
      const shouldFlipNegative =
        (nextReason === "damaged" || nextReason === "expired") &&
        Number.isFinite(existingDelta) &&
        existingDelta > 0;
      const nextDelta = shouldFlipNegative ? -existingDelta : existingDelta;
      const nextStock = roundQty(current + nextDelta, Boolean(product.is_loose));

      return {
        ...prev,
        [product.id]: {
          newStockStr: formatQtyNum(nextStock),
          deltaStr: nextDelta === 0 ? existing?.deltaStr ?? "" : formatQtyNum(nextDelta),
          reason: nextReason,
          notes: existing?.notes ?? "",
        },
      };
    });
  };

  const handleNotesChange = (product: ErpProduct, notes: string) => {
    const current = Number(product.stock ?? 0);
    setDrafts((prev) => {
      const existing = prev[product.id];
      return {
        ...prev,
        [product.id]: {
          newStockStr: existing?.newStockStr ?? formatQtyNum(current),
          deltaStr: existing?.deltaStr ?? "",
          reason: existing?.reason ?? defaultReason,
          notes,
        },
      };
    });
  };

  const resetRow = (productId: string) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  };

  const applyDefaultReasonToModified = (nextReason: ReasonType) => {
    setDefaultReason(nextReason);
    setDrafts((prev) => {
      const next: Record<string, DraftAdjustment> = {};
      for (const [id, d] of Object.entries(prev)) {
        const prod = products.find((p) => p.id === id);
        const current = Number(prod?.stock ?? 0);
        const rawDelta = Number(d.deltaStr);
        const shouldFlip =
          (nextReason === "damaged" || nextReason === "expired") &&
          Number.isFinite(rawDelta) &&
          rawDelta > 0;
        const delta = shouldFlip ? -rawDelta : rawDelta;
        next[id] = {
          ...d,
          reason: nextReason,
          deltaStr: Number.isFinite(delta) && delta !== 0 ? formatQtyNum(delta) : d.deltaStr,
          newStockStr: Number.isFinite(delta)
            ? formatQtyNum(roundQty(current + delta, Boolean(prod?.is_loose)))
            : d.newStockStr,
        };
      }
      return next;
    });
  };

  // Excel-like vertical & horizontal navigation inside grid cells
  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number,
    col: NavCol
  ) => {
    if (e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      const targetRow = visibleProducts[rowIndex + 1];
      if (targetRow) {
        const target = cellRefs.current.get(`${targetRow.id}:${col}`);
        target?.focus();
        target?.select();
      }
    } else if (e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey)) {
      e.preventDefault();
      const targetRow = visibleProducts[rowIndex - 1];
      if (targetRow) {
        const target = cellRefs.current.get(`${targetRow.id}:${col}`);
        target?.focus();
        target?.select();
      }
    }
  };

  // Barcode / quick search jump on Enter in search box
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (visibleProducts.length > 0) {
        const first = visibleProducts[0];
        const cell = cellRefs.current.get(`${first.id}:newStock`);
        cell?.focus();
        cell?.select();
      }
    }
  };

  const applySingleRow = async (product: ErpProduct) => {
    const row = getComputedRow(product);
    if (!row.isModified || row.delta === 0) return;
    if (row.isInvalid) {
      toast.error(row.validationError || "Fix invalid quantity before applying");
      return;
    }

    setSavingRowId(product.id);
    try {
      const reasonCfg = REASON_OPTIONS.find((r) => r.value === row.reason);
      const directionLabel = row.delta > 0 ? "increase" : "decrease";
      const noteText =
        row.notes.trim() || `${reasonCfg?.label ?? "Adjustment"} — ${directionLabel}`;

      const updatedStock = await inventoryService.adjustStock(
        product.id,
        row.delta,
        noteText,
        row.reason
      );

      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, stock: updatedStock } : p))
      );
      resetRow(product.id);
      toast.success(`${product.name}: Stock updated to ${formatQtyNum(updatedStock)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to adjust stock";
      setDrafts((prev) => ({
        ...prev,
        [product.id]: {
          ...(prev[product.id] ?? {
            newStockStr: row.newStockStr,
            deltaStr: row.deltaStr,
            reason: row.reason,
            notes: row.notes,
          }),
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
      .filter(({ row }) => row.isModified && row.delta !== 0);

    if (toApply.length === 0) {
      toast.error("No stock changes to save. Edit New Stock or Adjust (+/-) cells first.");
      return;
    }

    const firstInvalid = toApply.find(({ row }) => row.isInvalid);
    if (firstInvalid) {
      toast.error(
        `${firstInvalid.product.name}: ${firstInvalid.row.validationError || "Invalid quantity"}`
      );
      const cell = cellRefs.current.get(`${firstInvalid.product.id}:newStock`);
      cell?.focus();
      cell?.select();
      return;
    }

    setSavingAll(true);
    setSaveProgress({ done: 0, total: toApply.length });

    let successCount = 0;
    let failCount = 0;
    const succeededIds = new Set<string>();
    const updatedStockMap = new Map<string, number>();
    const failedErrors = new Map<string, string>();

    for (let i = 0; i < toApply.length; i++) {
      const { product, row } = toApply[i];
      const reasonCfg = REASON_OPTIONS.find((r) => r.value === row.reason);
      const directionLabel = row.delta > 0 ? "increase" : "decrease";
      const noteText =
        row.notes.trim() || `${reasonCfg?.label ?? "Adjustment"} — ${directionLabel}`;

      try {
        const afterStock = await inventoryService.adjustStock(
          product.id,
          row.delta,
          noteText,
          row.reason
        );
        successCount++;
        succeededIds.add(product.id);
        updatedStockMap.set(product.id, afterStock);
      } catch (err) {
        failCount++;
        failedErrors.set(
          product.id,
          err instanceof Error ? err.message : "Failed to save"
        );
      }
      setSaveProgress({ done: i + 1, total: toApply.length });
    }

    setProducts((prev) =>
      prev.map((p) =>
        updatedStockMap.has(p.id) ? { ...p, stock: updatedStockMap.get(p.id)! } : p
      )
    );

    setDrafts((prev) => {
      const next: Record<string, DraftAdjustment> = {};
      for (const [id, d] of Object.entries(prev)) {
        if (succeededIds.has(id)) continue;
        next[id] = {
          ...d,
          error: failedErrors.get(id),
        };
      }
      return next;
    });

    setSavingAll(false);
    setSaveProgress(null);

    if (successCount > 0 && failCount === 0) {
      toast.success(
        `Saved ${successCount} stock adjustment${successCount > 1 ? "s" : ""} to ledger`
      );
    } else if (successCount > 0 && failCount > 0) {
      toast.warning(
        `Saved ${successCount}, failed ${failCount}. Check highlighted rows.`
      );
    } else {
      toast.error(`Failed to adjust stock for ${failCount} item(s).`);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "Barcode",
      "SKU",
      "Product Name",
      "Category",
      "Unit",
      "Current Stock",
      "New Stock",
      "Adjust Delta",
      "Reason",
      "Notes",
    ];
    const escape = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.map(escape).join(","),
      ...visibleProducts.map((p) => {
        const r = getComputedRow(p);
        return [
          p.barcode || "",
          p.sku || "",
          p.name,
          p.categories?.name || "",
          p.unit || "pcs",
          formatQtyNum(r.current),
          formatQtyNum(r.newStock),
          r.delta === 0 ? "0" : formatQtyNum(r.delta),
          r.reason,
          r.notes,
        ]
          .map(escape)
          .join(",");
      }),
    ];
    downloadCSVFile(
      `stock-adjustment-sheet-${new Date().toISOString().slice(0, 10)}.csv`,
      lines.join("\r\n")
    );
    toast.success("Stock adjustment sheet exported to CSV");
  };

  const handlePrintSheet = async () => {
    if (visibleProducts.length === 0) {
      toast.error("No rows to print");
      return;
    }

    let settings = null;
    try {
      settings = await settingsService.get();
    } catch {}

    const editedVisibleCount = visibleProducts.filter((p) => getComputedRow(p).isModified).length;

    printSystematicDocument(
      {
        docTitle:
          editedVisibleCount > 0
            ? "Stock Adjustment Sheet"
            : "Physical Stock Count & Adjustment Sheet",
        docBadge: `${visibleProducts.length} Items`,
        docDate: new Date().toLocaleDateString("en-IN", { dateStyle: "medium" }),
        storeName: settings?.store_name,
        storeAddress: settings?.store_address ?? undefined,
        storePhone: settings?.store_mobile,
        storeGst: settings?.gst_number ?? undefined,
        storeLogoUrl: settings?.store_logo_url,
        metadata: [
          {
            label: "Category Filter",
            value: categoryFilter === "all" ? "All Categories" : categoryFilter,
          },
          { label: "View Mode", value: statusFilter.toUpperCase() },
          { label: "Listed Products", value: String(visibleProducts.length) },
          { label: "Modified Rows", value: String(editedVisibleCount) },
        ],
        columns: [
          { header: "#", align: "center", width: "32px" },
          { header: "Product Name", align: "left" },
          { header: "Barcode / SKU", align: "left", width: "105px" },
          { header: "Unit", align: "center", width: "48px" },
          { header: "Current", align: "right", width: "64px" },
          { header: "New Stock", align: "right", width: "68px" },
          { header: "Adj (+/-)", align: "right", width: "64px" },
          { header: "Reason", align: "left", width: "78px" },
          { header: "Notes", align: "left", width: "110px" },
        ],
        rows: visibleProducts.map((p, idx) => {
          const r = getComputedRow(p);
          const deltaLabel = r.isModified
            ? `${r.delta > 0 ? "+" : ""}${formatQtyNum(r.delta)}`
            : "—";
          const newStockLabel = r.isModified ? formatQtyNum(r.newStock) : "______";
          const reasonLabel = r.isModified
            ? REASON_OPTIONS.find((x) => x.value === r.reason)?.short ?? r.reason
            : "—";
          return {
            cells: [
              String(idx + 1),
              p.name,
              p.barcode || p.sku || "—",
              p.unit || "pcs",
              formatQtyNum(r.current),
              newStockLabel,
              deltaLabel,
              reasonLabel,
              r.notes.trim() || "—",
            ],
          };
        }),
        summaryRows: [
          { label: "Listed Products", value: String(visibleProducts.length) },
          { label: "Modified Items", value: String(editedVisibleCount) },
          {
            label: "Total Stock Increase (+)",
            value: `+${formatQtyNum(stats.totalIn)}`,
          },
          {
            label: "Total Stock Decrease (-)",
            value: `-${formatQtyNum(stats.totalOut)}`,
            isBold: true,
          },
        ],
        notes: [
          "Stock adjustments update inventory quantities and audit movements immediately upon saving.",
          editedVisibleCount === 0
            ? "Blank New Stock lines can be used for manual shelf counting before entry."
            : "Only edited rows with non-zero adjustment quantities are posted to the stock ledger.",
        ],
        signatories: ["Counted By", "Storekeeper", "Authorized Signatory"],
      },
      "Stock Adjustment Sheet"
    );
  };

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      setPasteText(text);
      toast.success(`Loaded ${file.name}. Verify mode below and click "Load into Sheet".`);
    } catch {
      toast.error("Failed to read CSV file");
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
      toast.error("Browser blocked direct clipboard read — press Ctrl+V in the box below");
    }
  };

  const handlePasteFromExcel = () => {
    const trimmed = pasteText.trim();
    if (!trimmed) {
      toast.error("Paste data or upload a CSV file first");
      return;
    }

    // Use RFC-4180 parseCSV for comma-separated data, or split lines/tabs for Excel TSV paste
    const looksTabDelimited = trimmed.includes("\t");
    const parsedRows: string[][] = looksTabDelimited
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

    const byBarcode = new Map<string, ErpProduct>();
    const bySku = new Map<string, ErpProduct>();
    const byName = new Map<string, ErpProduct>();
    for (const p of products) {
      if (p.barcode?.trim()) byBarcode.set(p.barcode.trim().toLowerCase(), p);
      if (p.sku?.trim()) bySku.set(p.sku.trim().toLowerCase(), p);
      byName.set(p.name.trim().toLowerCase(), p);
    }

    // Detect whether row 0 is a header row (e.g. from Export CSV)
    const firstHeader = parsedRows[0].map((c) => c.toLowerCase().trim());
    const hasExportHeader =
      firstHeader.includes("barcode") ||
      firstHeader.includes("product name") ||
      firstHeader.includes("product") ||
      firstHeader.includes("new stock") ||
      firstHeader.includes("adjust delta");

    let startIdx = 0;
    let colBarcode = -1;
    let colSku = -1;
    let colName = -1;
    let colNewStock = -1;
    let colDelta = -1;
    let colReason = -1;
    let colNotes = -1;

    if (hasExportHeader) {
      startIdx = 1;
      colBarcode = firstHeader.findIndex((h) => h.includes("barcode"));
      colSku = firstHeader.findIndex((h) => h === "sku");
      colName = firstHeader.findIndex((h) => h.includes("product"));
      colNewStock = firstHeader.findIndex((h) => h === "new stock" || h === "physical stock");
      colDelta = firstHeader.findIndex((h) => h.includes("delta") || h.includes("adjust"));
      colReason = firstHeader.findIndex((h) => h.includes("reason"));
      colNotes = firstHeader.findIndex((h) => h.includes("note") || h.includes("remark"));
    }

    let matched = 0;
    let skipped = 0;
    const nextDrafts = { ...drafts };

    for (let i = startIdx; i < parsedRows.length; i++) {
      const parts = parsedRows[i];
      if (!parts || parts.length === 0 || !parts.some((c) => c !== "")) continue;

      let prod: ErpProduct | undefined;
      if (hasExportHeader) {
        const bKey = colBarcode >= 0 ? (parts[colBarcode] || "").toLowerCase() : "";
        const sKey = colSku >= 0 ? (parts[colSku] || "").toLowerCase() : "";
        const nKey = colName >= 0 ? (parts[colName] || "").toLowerCase() : "";
        prod =
          (bKey && byBarcode.get(bKey)) ||
          (sKey && bySku.get(sKey)) ||
          (nKey && byName.get(nKey)) ||
          undefined;
      } else {
        if (parts.length < 2) {
          skipped++;
          continue;
        }
        const key = (parts[0] || "").toLowerCase();
        prod = byBarcode.get(key) || bySku.get(key) || byName.get(key);
      }

      if (!prod) {
        skipped++;
        continue;
      }

      const current = Number(prod.stock ?? 0);
      let delta = 0;
      let hasQty = false;

      if (hasExportHeader && (colNewStock >= 0 || colDelta >= 0)) {
        const rawDelta = colDelta >= 0 ? (parts[colDelta] || "").trim() : "";
        const rawNew = colNewStock >= 0 ? (parts[colNewStock] || "").trim() : "";

        if (pasteMode === "delta" && rawDelta !== "" && Number.isFinite(Number(rawDelta))) {
          delta = roundQty(Number(rawDelta), Boolean(prod.is_loose));
          hasQty = true;
        } else if (pasteMode === "set" && rawNew !== "" && Number.isFinite(Number(rawNew))) {
          delta = roundQty(Number(rawNew) - current, Boolean(prod.is_loose));
          hasQty = true;
        } else if (rawDelta !== "" && Number.isFinite(Number(rawDelta)) && Number(rawDelta) !== 0) {
          delta = roundQty(Number(rawDelta), Boolean(prod.is_loose));
          hasQty = true;
        } else if (rawNew !== "" && Number.isFinite(Number(rawNew))) {
          delta = roundQty(Number(rawNew) - current, Boolean(prod.is_loose));
          hasQty = true;
        }
      } else {
        const qtyNum = Number(parts[1]);
        if (Number.isFinite(qtyNum)) {
          delta =
            pasteMode === "set"
              ? roundQty(qtyNum - current, Boolean(prod.is_loose))
              : roundQty(qtyNum, Boolean(prod.is_loose));
          hasQty = true;
        }
      }

      if (!hasQty) {
        skipped++;
        continue;
      }

      const newStock = roundQty(current + delta, Boolean(prod.is_loose));
      const notes =
        hasExportHeader && colNotes >= 0 ? parts[colNotes] || "" : parts[2] || "";
      const rawReason =
        hasExportHeader && colReason >= 0 ? (parts[colReason] || "").toLowerCase() : "";
      let rowReason: ReasonType = delta < 0 ? defaultReason : "adjustment";
      if (rawReason.includes("damag")) rowReason = "damaged";
      else if (rawReason.includes("expir")) rowReason = "expired";
      else if (rawReason.includes("adjust")) rowReason = "adjustment";

      if (delta === 0) {
        delete nextDrafts[prod.id];
      } else {
        nextDrafts[prod.id] = {
          newStockStr: formatQtyNum(newStock),
          deltaStr: formatQtyNum(delta),
          reason: rowReason,
          notes,
        };
      }
      matched++;
    }

    setDrafts(nextDrafts);
    setShowPasteModal(false);
    setPasteText("");
    if (matched > 0) {
      toast.success(
        `Loaded ${matched} row(s) into sheet${skipped > 0 ? ` (${skipped} skipped)` : ""}`
      );
    } else {
      toast.error(
        "No matching products found. Include Barcode, SKU, or exact Product Name."
      );
    }
  };

  return (
    <div className="space-y-4 pb-20">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="admin-page-title">Stock Adjustment Sheet</h1>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  Excel Grid Mode
                </span>
              </div>
              <p className="text-xs text-gray-500">
                Edit <strong>New Stock</strong> (physical count) or <strong>Adjust (+/-)</strong> directly in the table. Use <kbd className="rounded border bg-gray-100 px-1 font-mono text-[10px]">↑</kbd> <kbd className="rounded border bg-gray-100 px-1 font-mono text-[10px]">↓</kbd> <kbd className="rounded border bg-gray-100 px-1 font-mono text-[10px]">Enter</kbd> to move across rows.
              </p>
            </div>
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
          <Link href="/admin/stock-history">
            <Button variant="outline" size="sm" className="gap-1.5 text-xs">
              <History className="h-3.5 w-3.5 text-gray-600" />
              Stock Ledger
            </Button>
          </Link>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => loadProducts(false)}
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
            disabled={stats.modifiedCount === 0 || savingAll}
            onClick={handleApplyAll}
            className="gap-1.5 text-xs font-bold shadow-xs"
          >
            <Save className="h-3.5 w-3.5" />
            Save All Changes ({stats.modifiedCount})
          </Button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-xl border bg-white px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-gray-500">Total Items</p>
          <p className="text-lg font-bold text-gray-900 tabular-nums">{stats.total}</p>
        </div>
        <div
          className={cn(
            "rounded-xl border px-3.5 py-2.5 shadow-xs transition",
            stats.modifiedCount > 0 ? "border-amber-300 bg-amber-50/70" : "bg-white"
          )}
        >
          <p className="text-[11px] font-medium text-gray-500">Pending Edits</p>
          <p className="text-lg font-bold text-amber-800 tabular-nums">
            {stats.modifiedCount}
          </p>
        </div>
        <div className="rounded-xl border bg-white px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-gray-500">Total Stock In (+)</p>
          <p className="text-lg font-bold text-emerald-700 tabular-nums">
            +{formatQtyNum(stats.totalIn)}
          </p>
        </div>
        <div className="rounded-xl border bg-white px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-gray-500">Total Stock Out (-)</p>
          <p className="text-lg font-bold text-red-600 tabular-nums">
            -{formatQtyNum(stats.totalOut)}
          </p>
        </div>
        <div className="col-span-2 sm:col-span-1 rounded-xl border bg-white px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-gray-500">Low / Out Stock</p>
          <p className="text-lg font-bold text-orange-600 tabular-nums">
            {stats.lowOrOutCount}
          </p>
        </div>
      </div>

      {/* Filter & Bulk Controls Bar */}
      <div className="admin-card p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            ref={searchInputRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search or scan barcode / SKU / product name (Enter jumps to edit)..."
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
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs">
          {(
            [
              ["all", `All (${products.length})`],
              ["modified", `Edited (${stats.modifiedCount})`],
              ["low", "Low Stock"],
              ["out", "Out (0)"],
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

        <div className="flex items-center gap-1.5 ml-auto">
          <span className="text-[11px] font-medium text-gray-500">Default Reason:</span>
          <select
            value={defaultReason}
            onChange={(e) => applyDefaultReasonToModified(e.target.value as ReasonType)}
            className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-xs font-medium text-gray-700"
            title="Set default movement reason"
          >
            {REASON_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          {stats.modifiedCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDrafts({})}
              className="h-8 px-2.5 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 gap-1"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear All
            </Button>
          )}
        </div>
      </div>

      {/* Excel-like Tabular Spreadsheet Grid */}
      <div className="rounded-xl border border-gray-300 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto max-h-[68vh] overflow-y-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-20 bg-slate-100 text-gray-700 shadow-[0_1px_0_0_#cbd5e1]">
              <tr>
                <th className="w-11 border-b border-r border-gray-300 bg-slate-200/70 px-2 py-2.5 text-center font-bold text-gray-600">
                  #
                </th>
                <th className="min-w-[230px] border-b border-r border-gray-300 px-3 py-2.5 text-left font-bold">
                  Product Name
                </th>
                <th className="min-w-[125px] border-b border-r border-gray-300 px-2.5 py-2.5 text-left font-bold">
                  Barcode / SKU
                </th>
                <th className="w-24 border-b border-r border-gray-300 px-2.5 py-2.5 text-right font-bold">
                  Price / Cost
                </th>
                <th className="w-24 border-b border-r border-gray-300 px-2.5 py-2.5 text-right font-bold">
                  Current Stock
                </th>
                <th className="w-28 border-b border-r border-gray-300 bg-emerald-50/80 px-2.5 py-2.5 text-right font-bold text-emerald-900">
                  New Stock
                </th>
                <th className="w-36 border-b border-r border-gray-300 bg-blue-50/70 px-2.5 py-2.5 text-center font-bold text-blue-900">
                  Adjust (+/-)
                </th>
                <th className="w-36 border-b border-r border-gray-300 px-2.5 py-2.5 text-left font-bold">
                  Reason Type
                </th>
                <th className="min-w-[170px] border-b border-r border-gray-300 px-2.5 py-2.5 text-left font-bold">
                  Notes / Remark
                </th>
                <th className="w-24 border-b border-gray-300 px-2 py-2.5 text-center font-bold">
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-sm text-gray-500">
                    Loading inventory sheet...
                  </td>
                </tr>
              ) : visibleProducts.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-sm text-gray-500">
                    No matching products found.
                  </td>
                </tr>
              ) : (
                visibleProducts.map((product, idx) => {
                  const row = getComputedRow(product);
                  const minStock = Number(
                    product.min_stock_level ?? product.reorder_level ?? 10
                  );
                  const stockBadgeCls =
                    row.current <= 0
                      ? "bg-red-100 text-red-700 border-red-200"
                      : row.current <= minStock
                      ? "bg-amber-100 text-amber-800 border-amber-200"
                      : "bg-gray-100 text-gray-800 border-gray-200";

                  const rowBg = row.isInvalid
                    ? "bg-red-50/70"
                    : row.isModified
                    ? row.delta > 0
                      ? "bg-emerald-50/45"
                      : "bg-amber-50/55"
                    : idx % 2 === 1
                    ? "bg-slate-50/40"
                    : "bg-white";

                  return (
                    <tr
                      key={product.id}
                      className={cn(
                        "transition-colors hover:bg-blue-50/35",
                        rowBg
                      )}
                    >
                      {/* Row # */}
                      <td
                        className={cn(
                          "border-b border-r border-gray-200 bg-slate-100/70 px-1.5 py-1.5 text-center font-mono text-[11px] text-gray-500 select-none",
                          row.isModified && !row.isInvalid && "border-l-4 border-l-emerald-500 font-bold text-emerald-800",
                          row.isInvalid && "border-l-4 border-l-red-500 font-bold text-red-700"
                        )}
                      >
                        {idx + 1}
                      </td>

                      {/* Product Info */}
                      <td className="border-b border-r border-gray-200 px-3 py-1.5">
                        <div className="font-semibold text-gray-900 leading-tight">
                          {product.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-gray-500">
                          {product.categories?.name && (
                            <span className="rounded bg-gray-100 px-1.5 py-0.2 font-medium text-gray-700">
                              {product.categories.name}
                            </span>
                          )}
                          <span className="uppercase font-medium">
                            Unit: {product.unit || "pcs"}
                            {product.is_loose ? " (Loose)" : ""}
                          </span>
                          <span>• Min: {minStock}</span>
                        </div>
                        {row.isInvalid && row.validationError && (
                          <p className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-red-600">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            {row.validationError}
                          </p>
                        )}
                      </td>

                      {/* Barcode / SKU */}
                      <td className="border-b border-r border-gray-200 px-2.5 py-1.5 font-mono text-[11px] text-gray-600">
                        {product.barcode ? (
                          <div className="truncate max-w-[130px]" title={product.barcode}>
                            {product.barcode}
                          </div>
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                        {product.sku && (
                          <div className="text-[10px] text-gray-400">SKU: {product.sku}</div>
                        )}
                      </td>

                      {/* Selling / Cost Price */}
                      <td className="border-b border-r border-gray-200 px-2.5 py-1.5 text-right tabular-nums">
                        <div className="font-medium text-gray-800">
                          {formatPrice(product.selling_price ?? product.price)}
                        </div>
                        <div className="text-[10px] text-gray-400">
                          Cost: {formatPrice(product.purchase_price ?? 0)}
                        </div>
                      </td>

                      {/* Current Stock */}
                      <td className="border-b border-r border-gray-200 px-2.5 py-1.5 text-right">
                        <span
                          className={cn(
                            "inline-flex items-center justify-end rounded border px-2 py-0.5 font-mono text-xs font-bold tabular-nums",
                            stockBadgeCls
                          )}
                        >
                          {formatQtyNum(row.current)}
                        </span>
                      </td>

                      {/* New Stock (Excel Editable Cell) */}
                      <td className="border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-emerald-600 bg-white/75">
                        <input
                          ref={(el) => registerCellRef(product.id, "newStock", el)}
                          type="number"
                          step={product.is_loose ? "0.001" : "1"}
                          min={0}
                          value={row.newStockStr}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => handleNewStockChange(product, e.target.value)}
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "newStock")}
                          className={cn(
                            "h-10 w-full bg-transparent px-2.5 text-right font-mono text-xs font-bold outline-none tabular-nums",
                            row.isInvalid
                              ? "text-red-700"
                              : row.isModified
                              ? "text-emerald-800"
                              : "text-gray-700"
                          )}
                          aria-label={`New stock for ${product.name}`}
                        />
                      </td>

                      {/* Adjust (+/-) (Excel Editable Cell + steppers) */}
                      <td className="border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600 bg-white/75">
                        <div className="flex h-10 items-center">
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => stepDelta(product, -1)}
                            title="Decrease by 1"
                            className="flex h-full w-7 shrink-0 items-center justify-center border-r border-gray-200 text-gray-500 hover:bg-red-50 hover:text-red-700 transition cursor-pointer"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <input
                            ref={(el) => registerCellRef(product.id, "delta", el)}
                            type="text"
                            inputMode="decimal"
                            placeholder="0"
                            value={row.deltaStr}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => handleDeltaChange(product, e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, "delta")}
                            className={cn(
                              "h-full w-full min-w-0 bg-transparent px-1.5 text-center font-mono text-xs font-bold outline-none tabular-nums",
                              row.delta > 0
                                ? "text-emerald-700"
                                : row.delta < 0
                                ? "text-red-600"
                                : "text-gray-400"
                            )}
                            aria-label={`Stock delta for ${product.name}`}
                          />
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => stepDelta(product, 1)}
                            title="Increase by 1"
                            className="flex h-full w-7 shrink-0 items-center justify-center border-l border-gray-200 text-gray-500 hover:bg-emerald-50 hover:text-emerald-700 transition cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      </td>

                      {/* Reason */}
                      <td className="border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600">
                        <select
                          value={row.reason}
                          onChange={(e) =>
                            handleReasonChange(product, e.target.value as ReasonType)
                          }
                          className="h-10 w-full bg-transparent px-2 text-xs font-medium text-gray-700 outline-none cursor-pointer"
                          aria-label={`Reason for ${product.name}`}
                        >
                          {REASON_OPTIONS.map((r) => (
                            <option key={r.value} value={r.value}>
                              {r.short}
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Notes */}
                      <td className="border-b border-r border-gray-200 p-0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-600">
                        <input
                          ref={(el) => registerCellRef(product.id, "notes", el)}
                          type="text"
                          value={row.notes}
                          placeholder="Reason / remark..."
                          onChange={(e) => handleNotesChange(product, e.target.value)}
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "notes")}
                          className="h-10 w-full bg-transparent px-2.5 text-xs text-gray-700 placeholder:text-gray-300 outline-none"
                          aria-label={`Notes for ${product.name}`}
                        />
                      </td>

                      {/* Row Action */}
                      <td className="border-b border-gray-200 px-1.5 py-1 text-center">
                        {row.isModified ? (
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => applySingleRow(product)}
                              disabled={row.isInvalid || savingRowId === product.id || savingAll}
                              title="Save this row now"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 transition cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => resetRow(product.id)}
                              disabled={savingRowId === product.id || savingAll}
                              title="Undo row edit"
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

      {/* Sticky Bottom Bulk Save Bar */}
      {stats.modifiedCount > 0 && (
        <div className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 w-[calc(100%-2rem)] max-w-3xl rounded-2xl border border-emerald-200 bg-white/95 backdrop-blur-md px-4 py-3 shadow-2xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs sm:text-sm">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-800">
              {stats.modifiedCount}
            </span>
            <div>
              <p className="font-bold text-gray-900">
                {stats.modifiedCount} product{stats.modifiedCount > 1 ? "s" : ""} modified
              </p>
              <p className="text-xs text-gray-500">
                <span className="font-semibold text-emerald-700">+{formatQtyNum(stats.totalIn)} in</span>
                {" / "}
                <span className="font-semibold text-red-600">-{formatQtyNum(stats.totalOut)} out</span>
                {stats.invalidCount > 0 && (
                  <span className="ml-2 font-semibold text-red-600">
                    • {stats.invalidCount} invalid
                  </span>
                )}
              </p>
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
              disabled={savingAll || stats.invalidCount > 0}
              onClick={handleApplyAll}
              className="gap-1.5 text-xs font-bold"
            >
              <Save className="h-3.5 w-3.5" />
              {saveProgress
                ? `Saving ${saveProgress.done}/${saveProgress.total}...`
                : `Apply ${stats.modifiedCount} Adjustments`}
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
                  Paste rows from Excel/Google Sheets or upload a CSV file (including exported CSVs)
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-gray-700">Quantity means:</span>
                  <button
                    type="button"
                    onClick={() => setPasteMode("set")}
                    className={cn(
                      "rounded-md border px-2.5 py-1 font-medium cursor-pointer",
                      pasteMode === "set"
                        ? "border-emerald-600 bg-emerald-50 text-emerald-800 font-semibold"
                        : "border-gray-200 text-gray-600"
                    )}
                  >
                    New Physical Stock
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasteMode("delta")}
                    className={cn(
                      "rounded-md border px-2.5 py-1 font-medium cursor-pointer",
                      pasteMode === "delta"
                        ? "border-blue-600 bg-blue-50 text-blue-800 font-semibold"
                        : "border-gray-200 text-gray-600"
                    )}
                  >
                    Adjust (+/-)
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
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
              </div>

              <textarea
                rows={7}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={
                  "Quick 2-3 col format (Barcode/SKU/Name, Qty, Notes):\n8901058000123\t45\tAudit count\nAmul Gold 500ml,20,Morning check\n\nOr upload/paste an exported CSV with headers."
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
                <Button type="button" size="sm" onClick={handlePasteFromExcel}>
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
