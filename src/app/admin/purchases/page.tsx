"use client";

import { useEffect, useRef, useState } from "react";
import {
  Eye,
  Pencil,
  Plus,
  Printer,
  Trash2,
  ScanBarcode,
  Camera,
  Calculator,
  CheckCircle2,
  AlertTriangle,
  Building2,
  Calendar,
  Layers,
  ArrowRight,
  TrendingUp,
  Receipt,
  RotateCcw,
  Sparkles,
  Tag,
  Check,
  X,
  FileSpreadsheet,
  Package,
  Boxes,
  Box,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { purchaseService, supplierService, inventoryService } from "@/services/erp";
import type { PurchaseBill, Supplier, ErpProduct } from "@/types/erp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/admin/form-field";
import { ResponsiveTable } from "@/components/admin/responsive-table";
import { ActionButton } from "@/components/admin/action-button";
import { AdminFab } from "@/components/admin/admin-fab";
import { Modal } from "@/components/admin/modal";
import { BarcodeScanner } from "@/components/erp/barcode-scanner";
import { formatPrice, formatDate } from "@/utils/format";
import { printReceipt } from "@/components/erp/receipt-print";
import { printSystematicDocument } from "@/utils/document-print";
import { lineItemInclusiveGst } from "@/utils/gst";
import { APP_NAME, STORE_ADDRESS } from "@/lib/constants";

interface PurchaseGridRow {
  id: string;
  productId: string;
  productName: string;
  barcode: string;
  masterBarcode: string;
  hasDifferentBarcode: boolean;
  updateMasterBarcode: boolean;
  lotNumber: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  purchaseRate: number; // Single item price (INCL. GST)
  totalBillAmount: number; // Line total bill amount (INCL. GST)
  sellingPrice: number; // Selling price (INCL. GST)
  mrp: number; // MRP (INCL. GST)
  gstPercentage: number;
  lastEditedField: "rate" | "total";
  currentStock?: number;
  unit?: string;
}

function newGridRow(): PurchaseGridRow {
  return {
    id: `prow-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId: "",
    productName: "",
    barcode: "",
    masterBarcode: "",
    hasDifferentBarcode: false,
    updateMasterBarcode: true,
    lotNumber: "",
    batchNumber: "",
    expiryDate: "",
    quantity: 1,
    purchaseRate: 0,
    totalBillAmount: 0,
    sellingPrice: 0,
    mrp: 0,
    gstPercentage: 5,
    lastEditedField: "rate",
  };
}

function recalcGridRow(
  current: PurchaseGridRow,
  changes: Partial<PurchaseGridRow>
): PurchaseGridRow {
  const updated = { ...current, ...changes };
  const effectiveQty = updated.quantity > 0 ? updated.quantity : 1;

  if (
    changes.totalBillAmount !== undefined ||
    (changes.quantity !== undefined && updated.lastEditedField === "total")
  ) {
    const totalAmt = updated.totalBillAmount || 0;
    const calculatedUnitRate = Math.round((totalAmt / effectiveQty) * 100) / 100;
    return {
      ...updated,
      purchaseRate: calculatedUnitRate,
      lastEditedField:
        changes.totalBillAmount !== undefined ? "total" : updated.lastEditedField,
    };
  }

  if (
    changes.purchaseRate !== undefined ||
    (changes.quantity !== undefined && updated.lastEditedField === "rate")
  ) {
    const unitRate = updated.purchaseRate || 0;
    const calculatedTotal = Math.round(unitRate * effectiveQty * 100) / 100;
    return {
      ...updated,
      totalBillAmount: calculatedTotal,
      lastEditedField:
        changes.purchaseRate !== undefined ? "rate" : updated.lastEditedField,
    };
  }

  return updated;
}

function getGridRowMetrics(row: PurchaseGridRow) {
  const qty = row.quantity > 0 ? row.quantity : 0;
  const rate = row.purchaseRate || 0;
  const gst = lineItemInclusiveGst(rate, qty || 1, row.gstPercentage || 0);
  const totalCost = qty > 0 ? gst.totalWithGst : 0;
  const taxableSubtotal = qty > 0 ? gst.taxableAmount : 0;
  const totalGst = qty > 0 ? gst.totalGst : 0;
  const profit =
    row.sellingPrice > 0 ? Math.round((row.sellingPrice - rate) * 100) / 100 : 0;
  const marginPct =
    row.sellingPrice > 0 ? Math.round((profit / row.sellingPrice) * 1000) / 10 : 0;
  return {
    taxableSubtotal,
    totalGst,
    totalCost,
    profit,
    marginPct,
    isLoss: row.sellingPrice > 0 && row.sellingPrice < rate,
  };
}

function gridCellClass(extra = "") {
  return `h-8 w-full border-0 bg-transparent px-2 text-xs sm:text-sm outline-none focus:bg-amber-50 ${extra}`;
}

const emptyForm = {
  billNumber: "",
  invoiceDate: new Date().toISOString().slice(0, 10),
  supplierId: "",
  paymentType: "credit" as "credit" | "cash",
  productId: "",
  barcode: "",
  hasDifferentBarcode: false,
  updateMasterBarcode: true,
  lotNumber: "",
  batchNumber: "",
  expiryDate: "",
  quantity: 1,
  purchaseRate: 0, // Single item price (INCL. GST)
  totalBillAmount: 0, // Line total bill amount (INCL. GST)
  sellingPrice: 0,
  mrp: 0,
  gstPercentage: 5,
  taxMode: "inclusive" as const,
  lastEditedField: "total" as "rate" | "total",
};

type FormState = typeof emptyForm;
type FormErrors = Partial<Record<keyof FormState, string>>;

function playScanSound() {
  if (typeof window === "undefined") return;
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1760, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch { }
}

export default function PurchasesPage() {
  const [bills, setBills] = useState<PurchaseBill[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<ErpProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);

  // Grid-based multi-item purchase invoice rows
  const [gridRows, setGridRows] = useState<PurchaseGridRow[]>([newGridRow()]);
  const [activeGridRowId, setActiveGridRowId] = useState<string | null>(null);
  const [gridSearchQuery, setGridSearchQuery] = useState("");
  const [gridSearchIndex, setGridSearchIndex] = useState(0);
  const [showGridSearchSuggest, setShowGridSearchSuggest] = useState(false);
  const [showLotColumns, setShowLotColumns] = useState(false);
  const [rowSuggestState, setRowSuggestState] = useState<{
    rowId: string;
    query: string;
    index: number;
    rect: { top: number; left: number; width: number };
  } | null>(null);

  // Camera Barcode Scanner
  const [showCameraScan, setShowCameraScan] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<"create" | "edit">("create");

  // Modals
  const [viewBill, setViewBill] = useState<PurchaseBill | null>(null);
  const [editBill, setEditBill] = useState<PurchaseBill | null>(null);
  const [editForm, setEditForm] = useState<FormState>(emptyForm);
  const [editItemId, setEditItemId] = useState("");

  const formRef = useRef<HTMLDivElement>(null);
  const gridSearchInputRef = useRef<HTMLInputElement>(null);
  const gridSearchBoxRef = useRef<HTMLDivElement>(null);
  const gridRowInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const load = () => {
    setLoading(true);
    Promise.all([
      purchaseService.list().then(setBills),
      supplierService.list().then(setSuppliers),
      inventoryService.listProducts().then(setProducts),
    ]).finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const openAddForm = () => {
    setShowForm(true);
    setErrors({});
    setGridRows([newGridRow()]);
    setGridSearchQuery("");
    setShowGridSearchSuggest(false);
    setRowSuggestState(null);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth" });
      gridSearchInputRef.current?.focus();
    }, 100);
  };

  const matchCatalogProducts = (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) return [];
    const starMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*\*\s*(.*)$/);
    const clean = (starMatch ? starMatch[2] : trimmed).trim().toLowerCase();
    if (!clean) return [];
    const tokens = clean.split(/\s+/).filter(Boolean);

    const exactCode = products.filter(
      (p) =>
        p.barcode?.toLowerCase() === clean ||
        p.packet_barcode?.toLowerCase() === clean ||
        p.box_barcode?.toLowerCase() === clean ||
        p.sku?.toLowerCase() === clean
    );
    const others = products.filter((p) => {
      if (exactCode.some((e) => e.id === p.id)) return false;
      const hay = `${p.name} ${p.brand || ""} ${p.barcode || ""} ${p.sku || ""}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
    return [...exactCode, ...others].slice(0, 12);
  };

  const gridTopMatches = matchCatalogProducts(gridSearchQuery);
  const gridRowMatches = rowSuggestState ? matchCatalogProducts(rowSuggestState.query) : [];

  useEffect(() => {
    if (!showGridSearchSuggest) return;
    const onDown = (e: MouseEvent) => {
      if (gridSearchBoxRef.current && !gridSearchBoxRef.current.contains(e.target as Node)) {
        setShowGridSearchSuggest(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [showGridSearchSuggest]);

  const focusGridCell = (id: string) => {
    requestAnimationFrame(() => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      if (!el) return;
      el.focus();
      el.select();
    });
  };

  const updateGridRow = (rowId: string, changes: Partial<PurchaseGridRow>) => {
    setGridRows((prev) =>
      prev.map((r) => (r.id === rowId ? recalcGridRow(r, changes) : r))
    );
  };

  const addProductToGrid = (
    product: ErpProduct,
    options?: {
      targetRowId?: string;
      scannedBarcode?: string;
      quantity?: number;
      keepSearchFocus?: boolean;
    }
  ) => {
    const masterCode = product.barcode ?? "";
    const effectiveBarcode = options?.scannedBarcode?.trim() || masterCode;
    const hasDiff = Boolean(effectiveBarcode && masterCode && effectiveBarcode !== masterCode);
    const qtyToAdd = options?.quantity && options.quantity > 0 ? options.quantity : 1;

    const existingRate = Number(product.purchase_price ?? 0);
    const existingSelling = Number(product.selling_price ?? product.price ?? 0);
    const existingMrp = Number(product.mrp ?? product.price ?? 0);
    const existingGst = Number(product.gst_percentage ?? 5);

    let affectedRowId = options?.targetRowId || "";

    setGridRows((prev) => {
      // When adding from top search/scanner (not editing a specific row), merge into matching row
      if (!options?.targetRowId) {
        const existing = prev.find(
          (r) => r.productId === product.id && (r.barcode || "") === effectiveBarcode
        );
        if (existing) {
          affectedRowId = existing.id;
          return prev.map((r) =>
            r.id === existing.id
              ? recalcGridRow(r, { quantity: (r.quantity || 0) + qtyToAdd })
              : r
          );
        }
      }

      const emptyTarget =
        options?.targetRowId || prev.find((r) => !r.productId)?.id || "";

      const filledPatch: Partial<PurchaseGridRow> = {
        productId: product.id,
        productName: product.name,
        barcode: effectiveBarcode,
        masterBarcode: masterCode,
        hasDifferentBarcode: hasDiff,
        updateMasterBarcode: true,
        quantity: qtyToAdd,
        purchaseRate: existingRate,
        totalBillAmount: Math.round(existingRate * qtyToAdd * 100) / 100,
        sellingPrice: existingSelling,
        mrp: existingMrp,
        gstPercentage: existingGst,
        lastEditedField: "rate",
        currentStock: product.stock ?? 0,
        unit: product.unit || "pcs",
      };

      let next: PurchaseGridRow[];
      if (emptyTarget && prev.some((r) => r.id === emptyTarget)) {
        affectedRowId = emptyTarget;
        next = prev.map((r) =>
          r.id === emptyTarget ? { ...r, ...filledPatch } : r
        );
      } else {
        const created = { ...newGridRow(), ...filledPatch };
        affectedRowId = created.id;
        next = [...prev, created];
      }

      if (next.every((r) => Boolean(r.productId))) {
        next = [...next, newGridRow()];
      }
      return next;
    });

    setActiveGridRowId(affectedRowId);
    setRowSuggestState(null);
    setShowGridSearchSuggest(false);
    setGridSearchQuery("");

    queueMicrotask(() => {
      if (affectedRowId) {
        document.getElementById(`purchase-grid-row-${affectedRowId}`)?.scrollIntoView({
          block: "nearest",
        });
        if (!options?.keepSearchFocus) {
          focusGridCell(`grid-qty-${affectedRowId}`);
        } else {
          gridSearchInputRef.current?.focus();
        }
      }
    });
  };

  // Helper to recompute rate and total bill amount bidirectionally (Always GST-inclusive)
  const recalculatePricing = (
    current: FormState,
    changes: Partial<FormState>
  ): FormState => {
    const updated = { ...current, ...changes };
    const effectiveQty = Math.max(1, updated.quantity || 1);

    if (changes.totalBillAmount !== undefined || (changes.quantity !== undefined && updated.lastEditedField === "total")) {
      // User entered Total Bill Amount (e.g. ₹1200 for 10 pcs -> ₹120/pc)
      const totalAmt = updated.totalBillAmount || 0;
      const calculatedUnitRate = Math.round((totalAmt / effectiveQty) * 100) / 100;

      return {
        ...updated,
        quantity: effectiveQty,
        purchaseRate: calculatedUnitRate,
        lastEditedField: changes.totalBillAmount !== undefined ? "total" : updated.lastEditedField,
      };
    } else if (changes.purchaseRate !== undefined || (changes.quantity !== undefined && updated.lastEditedField === "rate")) {
      // User entered Single Item Purchase Rate
      const unitRate = updated.purchaseRate || 0;
      const calculatedTotal = Math.round(unitRate * effectiveQty * 100) / 100;

      return {
        ...updated,
        quantity: effectiveQty,
        totalBillAmount: calculatedTotal,
        lastEditedField: changes.purchaseRate !== undefined ? "rate" : updated.lastEditedField,
      };
    }

    return { ...updated, quantity: effectiveQty };
  };

  const handleProductSelect = (productId: string, target: "create" | "edit") => {
    const p = products.find((x) => x.id === productId);
    if (!p) return;

    const existingRate = Number(p.purchase_price ?? 0);
    const existingSelling = Number(p.selling_price ?? p.price ?? 0);
    const existingMrp = Number(p.mrp ?? p.price ?? 0);
    const existingGst = Number(p.gst_percentage ?? 5);

    const patch: Partial<FormState> = {
      productId,
      barcode: p.barcode ?? "",
      hasDifferentBarcode: false,
      updateMasterBarcode: true,
      purchaseRate: existingRate,
      sellingPrice: existingSelling,
      mrp: existingMrp,
      gstPercentage: existingGst,
      lastEditedField: "rate",
    };

    if (target === "create") {
      setForm((f) => recalculatePricing(f, patch));
    } else {
      setEditForm((f) => recalculatePricing(f, patch));
    }

    // Auto-focus quantity field for quick entry
    setTimeout(() => {
      const el = document.getElementById(
        target === "create" ? "purchase-qty-input" : "edit-purchase-qty-input"
      );
      el?.focus();
    }, 60);
  };

  const handleBarcodeChange = (code: string, target: "create" | "edit") => {
    const clean = code.trim();
    if (target === "create") {
      setForm((f) => ({ ...f, barcode: code }));
    } else {
      setEditForm((f) => ({ ...f, barcode: code }));
    }

    // Auto-match product from catalog if barcode matches exactly
    if (clean.length >= 3) {
      const matched = products.find(
        (p) => p.barcode === clean || p.packet_barcode === clean || p.box_barcode === clean
      );
      if (matched) {
        playScanSound();
        handleProductSelect(matched.id, target);
        toast.success(`Matched: ${matched.name}`);
      }
    }
  };

  // Scanning Gun Enter key handler — processes barcode immediately and advances focus
  const handleBarcodeKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    target: "create" | "edit"
  ) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();

      const currentForm = target === "create" ? form : editForm;
      const code = currentForm.barcode.trim();
      if (!code) {
        const nextEl = document.getElementById(
          target === "create" ? "purchase-qty-input" : "edit-purchase-qty-input"
        );
        nextEl?.focus();
        return;
      }

      // 1. Check if product matches in loaded store products
      const matched = products.find(
        (p) =>
          p.barcode === code ||
          p.sku === code
      );

      // 2. If a product was already selected and this scanned barcode is DIFFERENT from the master:
      if (currentForm.productId) {
        const activeProd = products.find((p) => p.id === currentForm.productId);
        if (activeProd && activeProd.barcode !== code) {
          playScanSound();
          if (target === "create") {
            setForm((f) => ({
              ...f,
              barcode: code,
              hasDifferentBarcode: true,
              updateMasterBarcode: true,
            }));
          } else {
            setEditForm((f) => ({
              ...f,
              barcode: code,
              hasDifferentBarcode: true,
              updateMasterBarcode: true,
            }));
          }
          toast.success(`✓ Different barcode recorded for ${activeProd.name}: ${code}`);
          const nextEl = document.getElementById(
            target === "create" ? "purchase-total-bill-input" : "edit-purchase-total-bill-input"
          ) || document.getElementById(
            target === "create" ? "purchase-qty-input" : "edit-purchase-qty-input"
          );
          nextEl?.focus();
          return;
        }
      }

      // 3. If matched a product from store:
      if (matched) {
        playScanSound();
        handleProductSelect(matched.id, target);
        toast.success(`Matched: ${matched.name}`);
        setTimeout(() => {
          const nextEl = document.getElementById(
            target === "create" ? "purchase-qty-input" : "edit-purchase-qty-input"
          );
          nextEl?.focus();
        }, 80);
        return;
      }

      toast.info(`Barcode "${code}" not found. Select a product to link this barcode.`);

      const nextEl = document.getElementById(
        target === "create" ? "purchase-qty-input" : "edit-purchase-qty-input"
      );
      nextEl?.focus();
    }
  };

  const handleScannedFromCamera = (scannedCode: string) => {
    playScanSound();
    setShowCameraScan(false);
    const clean = scannedCode.trim();
    const matched = products.find(
      (p) =>
        p.barcode === clean ||
        p.packet_barcode === clean ||
        p.box_barcode === clean ||
        p.sku === clean
    );

    if (scannerTarget === "create") {
      if (matched) {
        addProductToGrid(matched, { scannedBarcode: clean });
        toast.success(`Scanned: ${matched.name} (${clean})`);
      } else {
        setGridSearchQuery(clean);
        setShowGridSearchSuggest(true);
        toast.info(`Barcode "${clean}" not found — select a product to link it.`);
        setTimeout(() => gridSearchInputRef.current?.focus(), 60);
      }
      return;
    }

    handleBarcodeChange(scannedCode, "edit");
    if (matched) {
      toast.success(`Scanned: ${matched.name} (${scannedCode})`);
      setTimeout(() => {
        document.getElementById("edit-purchase-qty-input")?.focus();
      }, 100);
    } else {
      toast.info(`Scanned Barcode: ${scannedCode}. Please select product.`);
    }
  };

  // Global Handheld Scanner Gun Listener (captures rapid scanner bursts ending in Enter)
  useEffect(() => {
    if (!showForm && !editBill) return;

    let scanBuffer = "";
    let lastKeyTime = 0;

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl?.id === "purchase-grid-search-input" ||
        activeEl?.id === "edit-purchase-barcode-input" ||
        activeEl?.id?.startsWith("grid-barcode-")
      ) {
        return;
      }

      const isInput =
        activeEl?.tagName === "INPUT" ||
        activeEl?.tagName === "TEXTAREA" ||
        activeEl?.tagName === "SELECT";

      const now = Date.now();
      const timeDiff = now - lastKeyTime;

      if (e.key === "Enter") {
        if (scanBuffer.length >= 3 && timeDiff < 80) {
          e.preventDefault();
          e.stopPropagation();
          const code = scanBuffer.trim();
          scanBuffer = "";
          if (editBill) {
            setEditForm((f) => ({ ...f, barcode: code }));
            const syntheticEvent = {
              key: "Enter",
              preventDefault: () => {},
              stopPropagation: () => {},
            } as unknown as React.KeyboardEvent<HTMLInputElement>;
            handleBarcodeKeyDown(syntheticEvent, "edit");
          } else {
            const matched = products.find(
              (p) =>
                p.barcode === code ||
                p.packet_barcode === code ||
                p.box_barcode === code ||
                p.sku === code
            );
            if (matched) {
              playScanSound();
              addProductToGrid(matched, { scannedBarcode: code });
              toast.success(`Scanned: ${matched.name}`);
            } else {
              setGridSearchQuery(code);
              setShowGridSearchSuggest(true);
              toast.info(`Barcode "${code}" not found — select product.`);
              gridSearchInputRef.current?.focus();
            }
          }
        } else {
          scanBuffer = "";
        }
        return;
      }

      if (e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey) {
        return;
      }

      if (timeDiff < 60 || scanBuffer.length === 0) {
        scanBuffer += e.key;
      } else {
        scanBuffer = isInput ? "" : e.key;
      }
      lastKeyTime = now;
    };

    window.addEventListener("keydown", handleWindowKeyDown, true);
    return () => window.removeEventListener("keydown", handleWindowKeyDown, true);
  }, [showForm, editBill, products]);

  // Live item computation (for pricing breakdown badge — All amounts are GST-inclusive)
  const computeItemBadge = (f: FormState) => {
    const qty = Math.max(1, f.quantity || 1);
    const rate = f.purchaseRate || 0; // Single item price (INCL. GST)
    const gstPercent = f.gstPercentage || 0;
    const gst = lineItemInclusiveGst(rate, qty, gstPercent);
    const totalLineCost = gst.totalWithGst; // Line total (INCL. GST)
    const landedUnitCost = rate; // Unit price (INCL. GST)
    const taxableBaseRate = Math.round((gst.taxableAmount / qty) * 100) / 100;
    const unitGst = Math.round((gst.totalGst / qty) * 100) / 100;
    const sellingPrice = f.sellingPrice || 0;
    const mrp = f.mrp || 0;
    const unitProfit = sellingPrice > 0 ? Math.round((sellingPrice - landedUnitCost) * 100) / 100 : 0;
    const marginPercent = sellingPrice > 0 ? Math.round((unitProfit / sellingPrice) * 1000) / 10 : 0;
    const totalBatchProfit = Math.round(unitProfit * qty * 100) / 100;

    return {
      qty,
      taxableSubtotal: gst.taxableAmount,
      taxableBaseRate,
      unitGst,
      cgst: gst.cgst,
      sgst: gst.sgst,
      totalGst: gst.totalGst,
      totalLineCost,
      landedUnitCost,
      unitProfit,
      marginPercent,
      totalBatchProfit,
      isLoss: sellingPrice > 0 && sellingPrice < landedUnitCost,
    };
  };

  // Validate edit modal item
  const validateItem = (f: FormState): FormErrors => {
    const errs: FormErrors = {};
    if (!f.supplierId) errs.supplierId = "Select a supplier";
    if (!f.productId) errs.productId = "Select a product";
    if (!f.invoiceDate) errs.invoiceDate = "Purchase date is required";
    if (f.quantity <= 0) errs.quantity = "Quantity must be greater than 0";
    if (f.purchaseRate < 0) errs.purchaseRate = "Purchase rate cannot be negative";
    if (f.gstPercentage < 0 || f.gstPercentage > 100) {
      errs.gstPercentage = "GST must be between 0 and 100";
    }
    return errs;
  };

  // Save Complete Purchase Bill from Grid Rows
  const handleSavePurchaseBill = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const headerErrs: FormErrors = {};
    if (!form.supplierId) headerErrs.supplierId = "Select a supplier";
    if (!form.invoiceDate) headerErrs.invoiceDate = "Purchase date is required";
    setErrors(headerErrs);
    if (Object.keys(headerErrs).length > 0) {
      toast.error("Select a supplier and purchase date first");
      return;
    }

    const filledRows = gridRows.filter((r) => Boolean(r.productId));
    if (filledRows.length === 0) {
      toast.error("Add at least one product to the purchase grid");
      gridSearchInputRef.current?.focus();
      return;
    }

    for (const r of filledRows) {
      if (r.quantity <= 0) {
        toast.error(`Enter valid quantity for ${r.productName}`);
        focusGridCell(`grid-qty-${r.id}`);
        return;
      }
      if (r.purchaseRate < 0) {
        toast.error(`Purchase rate cannot be negative for ${r.productName}`);
        focusGridCell(`grid-rate-${r.id}`);
        return;
      }
      if (r.gstPercentage < 0 || r.gstPercentage > 100) {
        toast.error(`Invalid GST % for ${r.productName}`);
        return;
      }
    }

    const billNumber = form.billNumber.trim() || `PUR-${Date.now().toString().slice(-6)}`;
    const supplierId = form.supplierId;
    const invoiceDate = form.invoiceDate;

    const itemsToSave = filledRows.map((item) => ({
      productId: item.productId,
      barcode: item.barcode.trim() || undefined,
      updateMasterBarcode: item.updateMasterBarcode ?? true,
      lotNumber: item.lotNumber.trim() || undefined,
      batchNumber: item.batchNumber.trim() || undefined,
      expiryDate: item.expiryDate || undefined,
      quantity: item.quantity,
      purchaseRate: item.purchaseRate,
      sellingPrice: item.sellingPrice || undefined,
      mrp: item.mrp || undefined,
      gstPercentage: item.gstPercentage,
    }));

    setSaving(true);
    try {
      await purchaseService.create({
        billNumber,
        invoiceDate,
        supplierId,
        paymentType: form.paymentType,
        items: itemsToSave,
      });

      toast.success(
        `Purchase ${billNumber} saved as ${
          form.paymentType === "cash" ? "CASH PURCHASE" : "CREDIT PURCHASE"
        } (${itemsToSave.length} items) — Stock inwarded!`
      );
      setShowForm(false);
      setForm(emptyForm);
      setGridRows([newGridRow()]);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save purchase");
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (bill: PurchaseBill) => {
    const item = bill.purchase_items?.[0];
    if (!item) {
      toast.error("No purchase items to edit");
      return;
    }
    setEditBill(bill);
    setEditItemId(item.id);

    const rate = Number(item.purchase_rate);
    const qty = item.quantity;
    const gstPercent = Number(item.gst_percentage);
    const gst = lineItemInclusiveGst(rate, qty, gstPercent);

    setEditForm({
      billNumber: bill.bill_number,
      invoiceDate: bill.invoice_date,
      supplierId: bill.supplier_id,
      paymentType: (bill.payment_type as "cash" | "credit") ?? "credit",
      productId: item.product_id,
      barcode: item.barcode ?? "",
      hasDifferentBarcode: Boolean(item.barcode && item.products?.barcode && item.barcode !== item.products?.barcode),
      updateMasterBarcode: true,
      lotNumber: item.lot_number ?? "",
      batchNumber: item.batch_number ?? "",
      expiryDate: item.expiry_date ?? "",
      quantity: item.quantity,
      purchaseRate: rate,
      totalBillAmount: gst.totalWithGst,
      sellingPrice: Number(item.selling_price ?? 0),
      mrp: Number(item.mrp ?? 0),
      gstPercentage: gstPercent,
      taxMode: "inclusive" as const,
      lastEditedField: "total",
    });
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editBill) return;
    const validation = validateItem(editForm);
    if (Object.keys(validation).length > 0) {
      toast.error("Please fix form errors");
      return;
    }
    setSaving(true);
    try {
      await purchaseService.updateBill({
        billId: editBill.id,
        itemId: editItemId,
        supplierId: editForm.supplierId,
        invoiceDate: editForm.invoiceDate,
        billNumber: editForm.billNumber,
        productId: editForm.productId,
        barcode: editForm.barcode.trim() || undefined,
        updateMasterBarcode: editForm.updateMasterBarcode,
        lotNumber: editForm.lotNumber.trim() || undefined,
        batchNumber: editForm.batchNumber.trim() || undefined,
        expiryDate: editForm.expiryDate || undefined,
        quantity: editForm.quantity,
        purchaseRate: editForm.purchaseRate,
        sellingPrice: editForm.sellingPrice || undefined,
        mrp: editForm.mrp || undefined,
        gstPercentage: editForm.gstPercentage,
      });
      toast.success("Purchase updated — stock and rate adjusted");
      setEditBill(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this purchase? Stock and supplier balance will be reversed.")) return;
    try {
      await purchaseService.delete(id);
      toast.success("Purchase deleted");
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete");
    }
  };

  // Thermal 80mm Print
  const printPurchase = (bill: PurchaseBill) => {
    const items = bill.purchase_items ?? [];
    const receiptHtml = document.createElement("div");
    receiptHtml.id = "purchase-print";
    receiptHtml.className = "thermal-receipt thermal-receipt-border mx-auto bg-white p-4 font-mono text-xs";
    receiptHtml.style.width = "80mm";

    const itemsRows = items
      .map(
        (it) => `
      <div style="margin-bottom:6px">
        <div style="font-weight:bold">${it.products?.name ?? "Item"}</div>
        <div style="display:flex;justify-content:space-between;color:#444">
          <span>${it.quantity} x ₹${Number(it.purchase_rate).toFixed(2)} (${it.gst_percentage}% GST)</span>
          <span>₹${Number(it.total_amount).toFixed(2)}</span>
        </div>
        ${it.barcode ? `<div style="font-size:10px;color:#777">Barcode: ${it.barcode}</div>` : ""}
      </div>
    `
      )
      .join("");

    receiptHtml.innerHTML = `
      <div style="text-align:center;font-weight:bold;font-size:14px">${APP_NAME}</div>
      <div style="text-align:center;font-size:11px;color:#555">PURCHASE INWARD VOUCHER / GRN</div>
      <div style="text-align:center;font-size:10px;color:#777">${STORE_ADDRESS}</div>
      <hr style="border-top:2px solid #000;margin:8px 0"/>
      <div style="display:flex;justify-content:space-between">
        <span><strong>Bill #:</strong> ${bill.bill_number}</span>
        <span><strong>Date:</strong> ${formatDate(bill.invoice_date)}</span>
      </div>
      <div><strong>Supplier:</strong> ${bill.suppliers?.name ?? "Wholesale Supplier"}</div>
      ${bill.suppliers?.gst_number ? `<div><strong>GSTIN:</strong> ${bill.suppliers.gst_number}</div>` : ""}
      <div><strong>Payment Terms:</strong> ${bill.payment_type === "cash" ? "💵 CASH PURCHASE (PAID)" : "📋 CREDIT PURCHASE (UDHAAR)"}</div>
      <hr style="border-top:1px dashed #000;margin:8px 0"/>
      <div style="margin-bottom:6px"><strong>INWARD PRODUCTS (${items.length}):</strong></div>
      ${itemsRows}
      <hr style="border-top:1px dashed #000;margin:8px 0"/>
      <div style="display:flex;justify-content:space-between">
        <span>Taxable Subtotal</span>
        <span>₹${Number(bill.subtotal).toFixed(2)}</span>
      </div>
      <div style="display:flex;justify-content:space-between">
        <span>CGST + SGST</span>
        <span>₹${(Number(bill.cgst) + Number(bill.sgst)).toFixed(2)}</span>
      </div>
      <hr style="border-top:2px solid #000;margin:8px 0"/>
      <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:bold">
        <span>TOTAL INVOICE AMOUNT</span>
        <span>${formatPrice(bill.total_amount)}</span>
      </div>
      <div style="margin-top:14px;display:flex;justify-content:space-between;font-size:10px">
        <span>Goods Received By: ________</span>
        <span>Storekeeper Sign: ________</span>
      </div>
    `;

    document.body.appendChild(receiptHtml);
    printReceipt("purchase-print", "80mm");
    document.body.removeChild(receiptHtml);
  };

  // Systematic A4 Purchase Voucher / GRN Print
  const printPurchaseA4 = (bill: PurchaseBill) => {
    const items = bill.purchase_items ?? [];
    printSystematicDocument(
      {
        docTitle: "PURCHASE INWARD VOUCHER / GRN",
        docBadge: "ACCOUNTS & INWARD VOUCHER",
        docNumber: bill.bill_number,
        docDate: formatDate(bill.invoice_date),
        partyTitle: "Distributor / Supplier Details",
        partyDetails: {
          name: bill.suppliers?.name ?? "Wholesale Supplier",
          mobile: bill.suppliers?.mobile ?? undefined,
          address: bill.suppliers?.address ?? undefined,
          gstin: bill.suppliers?.gst_number ?? undefined,
        },
        metadata: [
          { label: "Invoice Date", value: formatDate(bill.invoice_date) },
          {
            label: "Payment Terms",
            value:
              bill.payment_type === "cash"
                ? "💵 CASH PURCHASE (Paid Full On Spot)"
                : "📋 CREDIT PURCHASE (On Account / Udhaar)",
          },
          { label: "Items Count", value: `${items.length} product(s)` },
          { label: "Total Units", value: `${items.reduce((acc, i) => acc + i.quantity, 0)} units` },
        ],
        columns: [
          { header: "#", width: "35px", align: "center" },
          { header: "Product / Item Inward", align: "left" },
          { header: "Barcode / Batch", align: "left" },
          { header: "Expiry", align: "center" },
          { header: "Qty", align: "right" },
          { header: "Unit Rate", align: "right" },
          { header: "GST %", align: "center" },
          { header: "Total Amount", align: "right" },
        ],
        rows: items.map((it, idx) => ({
          cells: [
            idx + 1,
            it.products?.name ?? "Item",
            [it.barcode ? `Barcode: ${it.barcode}` : "", it.batch_number ? `Batch: ${it.batch_number}` : ""].filter(Boolean).join(" · ") || "—",
            it.expiry_date ? formatDate(it.expiry_date) : "—",
            `${it.quantity} units`,
            formatPrice(Number(it.purchase_rate || 0)),
            `${it.gst_percentage || 0}%`,
            formatPrice(Number(it.total_amount || 0)),
          ],
        })),
        summaryRows: [
          { label: "Taxable Subtotal", value: formatPrice(bill.subtotal) },
          { label: "Input Tax Credit (CGST + SGST)", value: formatPrice(Number(bill.cgst || 0) + Number(bill.sgst || 0) + Number(bill.igst || 0)) },
          { label: "Total Invoice Amount", value: formatPrice(bill.total_amount), isBold: true, isHighlight: true },
        ],
        notes: [
          "Merchandise physically verified, counted, and recorded in store inventory ledger.",
          "Payment to be settled as per agreed credit terms with supplier.",
        ],
        signatories: ["Goods Received By", "Storekeeper Sign", "Authorized Signatory"],
      },
      `Purchase-Voucher-${bill.bill_number}`
    );
  };

  const printPurchaseRegister = () => {
    printSystematicDocument(
      {
        docTitle: "PURCHASE REGISTER AUDIT REPORT",
        docBadge: "ACCOUNTS & TAX AUDIT COPY",
        docDate: new Date().toLocaleDateString("en-IN", { dateStyle: "medium" }),
        columns: [
          { header: "#", width: "35px", align: "center" },
          { header: "Bill #", align: "left" },
          { header: "Date", align: "left" },
          { header: "Supplier / Distributor", align: "left" },
          { header: "Items", align: "center" },
          { header: "GST Amount", align: "right" },
          { header: "Total Amount", align: "right" },
        ],
        rows: bills.map((b, idx) => ({
          cells: [
            idx + 1,
            b.bill_number,
            formatDate(b.invoice_date),
            b.suppliers?.name ?? "—",
            `${(b.purchase_items ?? []).length} items`,
            formatPrice(Number(b.cgst || 0) + Number(b.sgst || 0) + Number(b.igst || 0)),
            formatPrice(b.total_amount),
          ],
        })),
        summaryRows: [
          { label: "Total Inward Bills", value: `${bills.length} bills`, isBold: true },
          { label: "Total Purchase Turnover", value: formatPrice(bills.reduce((acc, b) => acc + Number(b.total_amount || 0), 0)), isBold: true, isHighlight: true },
        ],
        notes: [
          "Complete record of wholesale distributor purchase invoices inwarded into inventory.",
        ],
      },
      "Purchase-Register-Report"
    );
  };

  const supplierOptions = suppliers.map((s) => ({ value: s.id, label: s.name }));
  const productOptions = products.map((p) => ({
    value: p.id,
    label: `${p.name} ${p.stock !== undefined ? `(Stock: ${p.stock})` : ""} · MRP ${formatPrice(p.mrp ?? p.price ?? 0)} · Buy: ${formatPrice(p.purchase_price ?? 0)}`,
  }));

  const filledGridRows = gridRows.filter((r) => Boolean(r.productId));
  const gridTaxableSubtotal = filledGridRows.reduce(
    (acc, r) => acc + getGridRowMetrics(r).taxableSubtotal,
    0
  );
  const gridTotalGst = filledGridRows.reduce(
    (acc, r) => acc + getGridRowMetrics(r).totalGst,
    0
  );
  const gridGrandTotal = Math.round(
    filledGridRows.reduce((acc, r) => acc + getGridRowMetrics(r).totalCost, 0) * 100
  ) / 100;
  const gridTotalUnits = Math.round(
    filledGridRows.reduce((acc, r) => acc + Number(r.quantity || 0), 0) * 1000
  ) / 1000;

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight sm:text-3xl">
              Purchase Management
            </h1>
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
              Inward Stock &amp; GST
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Record wholesale distributor bills, calculate single item cost automatically, track barcodes &amp; lots
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {bills.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={printPurchaseRegister}
              className="gap-1.5 font-bold"
            >
              <Printer className="h-4 w-4 text-emerald-600" />
              <span>Print Purchase Register</span>
            </Button>
          )}
          <Button onClick={openAddForm} className="gap-1.5 font-bold shadow-xs">
            <Plus className="h-4 w-4" />
            <span>New Purchase Bill</span>
          </Button>
        </div>
      </div>

      <AdminFab label="Add Purchase" icon={Plus} onClick={openAddForm} />

      {/* Camera Barcode Scanner Modal */}
      {showCameraScan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-3 border-b mb-4">
              <div className="flex items-center gap-2">
                <ScanBarcode className="h-5 w-5 text-emerald-600" />
                <h3 className="font-bold text-base text-slate-900">Scan Product / Carton Barcode</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCameraScan(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <BarcodeScanner
              defaultMode="camera"
              onScan={handleScannedFromCamera}
              onClose={() => setShowCameraScan(false)}
            />
          </div>
        </div>
      )}

      {/* NEW PURCHASE BILL CREATOR — SYSTEMATIC POS-STYLE GRID */}
      {showForm && (
        <div
          ref={formRef}
          className="flex flex-col overflow-hidden rounded-xl border border-slate-700 bg-white shadow-md animate-in fade-in"
        >
          {/* Dark Header Strip */}
          <header className="flex flex-wrap items-center justify-between gap-2 bg-[#1a365d] px-4 py-2 text-white">
            <div className="flex items-center gap-2.5">
              <Receipt className="h-4 w-4 text-emerald-300 shrink-0" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm sm:text-base font-bold tracking-wide">
                    Purchase Inward Invoice (GRN)
                  </h2>
                  <span className="rounded bg-emerald-500/20 border border-emerald-400/40 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                    GST-Inclusive Grid
                  </span>
                </div>
                <p className="hidden sm:block text-[11px] text-slate-300">
                  Scan or search item → Qty ↵ → Line Total ↵ (auto-calculates unit rate) → Next item
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowLotColumns((v) => !v)}
                className={`h-7 text-xs border-slate-500 ${
                  showLotColumns
                    ? "bg-amber-400 text-slate-900 border-amber-300 font-bold"
                    : "bg-slate-800/80 text-slate-200 hover:bg-slate-700 hover:text-white"
                }`}
              >
                <Layers className="mr-1 h-3.5 w-3.5" />
                {showLotColumns ? "Hide Lot & Expiry" : "Lot & Expiry"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowForm(false)}
                className="h-7 text-xs border-slate-500 bg-slate-800/80 text-slate-200 hover:bg-rose-600 hover:border-rose-500 hover:text-white"
              >
                <X className="mr-1 h-3.5 w-3.5" />
                Close
              </Button>
            </div>
          </header>

          {/* Row 1: Supplier & Invoice Header */}
          <div className="grid gap-2 border-b bg-slate-50 px-3 sm:px-4 py-2 sm:grid-cols-2 lg:grid-cols-12 items-end">
            <div className="lg:col-span-4">
              <SelectField
                label="Supplier / Distributor"
                value={form.supplierId}
                onChange={(v) => {
                  setForm({ ...form, supplierId: v });
                  if (errors.supplierId) setErrors((e) => ({ ...e, supplierId: undefined }));
                }}
                options={supplierOptions}
                placeholder="Select wholesale distributor"
                error={errors.supplierId}
                required
              />
            </div>
            <div className="lg:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Supplier Bill / Invoice #
              </label>
              <input
                placeholder="e.g. INV-8942 (Auto if empty)"
                value={form.billNumber}
                onChange={(e) => setForm({ ...form, billNumber: e.target.value })}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
              />
            </div>
            <div className="lg:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Purchase Date
              </label>
              <input
                type="date"
                value={form.invoiceDate}
                onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
              />
              {errors.invoiceDate && (
                <p className="mt-0.5 text-[11px] text-red-600">{errors.invoiceDate}</p>
              )}
            </div>
            <div className="lg:col-span-3">
              <span className="mb-1 block text-xs font-semibold text-slate-600">
                Payment Terms
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-300 bg-white p-0.5 h-9">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, paymentType: "cash" })}
                  className={`rounded-md text-xs font-bold transition cursor-pointer ${
                    form.paymentType === "cash"
                      ? "bg-emerald-600 text-white shadow-2xs"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  💵 Cash
                </button>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, paymentType: "credit" })}
                  className={`rounded-md text-xs font-bold transition cursor-pointer ${
                    form.paymentType === "credit"
                      ? "bg-amber-600 text-white shadow-2xs"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  📋 Credit
                </button>
              </div>
            </div>
          </div>

          {/* Row 2: Quick Scan Barcode / Search by Name Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-white px-3 sm:px-4 py-2">
            <div ref={gridSearchBoxRef} className="relative flex-1 min-w-[260px] max-w-2xl">
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="purchase-grid-search-input"
                    ref={gridSearchInputRef}
                    value={gridSearchQuery}
                    onFocus={() => {
                      if (gridSearchQuery.trim()) setShowGridSearchSuggest(true);
                    }}
                    onChange={(e) => {
                      setGridSearchQuery(e.target.value);
                      setGridSearchIndex(0);
                      setShowGridSearchSuggest(Boolean(e.target.value.trim()));
                    }}
                    onKeyDown={(e) => {
                      const raw = gridSearchQuery.trim();
                      if (showGridSearchSuggest && gridTopMatches.length > 0) {
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setGridSearchIndex((i) => Math.min(gridTopMatches.length - 1, i + 1));
                          return;
                        }
                        if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setGridSearchIndex((i) => Math.max(0, i - 1));
                          return;
                        }
                        if (e.key === "Escape") {
                          e.preventDefault();
                          setShowGridSearchSuggest(false);
                          return;
                        }
                      }
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      if (!raw) return;

                      const starMatch = raw.match(/^(\d+(?:\.\d+)?)\s*\*\s*(.+)$/);
                      const mult = starMatch ? parseFloat(starMatch[1]) || 1 : 1;
                      const clean = (starMatch ? starMatch[2] : raw).trim();

                      const exactMatch = products.find(
                        (p) =>
                          p.barcode?.toLowerCase() === clean.toLowerCase() ||
                          p.packet_barcode?.toLowerCase() === clean.toLowerCase() ||
                          p.box_barcode?.toLowerCase() === clean.toLowerCase() ||
                          p.sku?.toLowerCase() === clean.toLowerCase()
                      );
                      if (exactMatch) {
                        playScanSound();
                        addProductToGrid(exactMatch, {
                          scannedBarcode: clean,
                          quantity: mult,
                        });
                        toast.success(`Added: ${exactMatch.name}`);
                        return;
                      }

                      if (gridTopMatches[gridSearchIndex]) {
                        addProductToGrid(gridTopMatches[gridSearchIndex], { quantity: mult });
                        toast.success(`Added: ${gridTopMatches[gridSearchIndex].name}`);
                        return;
                      }

                      toast.info(`No product matched "${clean}" — pick from dropdown or create product first.`);
                    }}
                    placeholder="Scan barcode OR type item name (e.g. atta, 12*parle) to add row..."
                    className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50/70 pl-8 pr-8 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
                  />
                  {gridSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setGridSearchQuery("");
                        setShowGridSearchSuggest(false);
                        gridSearchInputRef.current?.focus();
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                      aria-label="Clear product search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setScannerTarget("create");
                    setShowCameraScan(true);
                  }}
                  className="h-9 shrink-0 gap-1.5 border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 font-bold text-xs cursor-pointer"
                >
                  <Camera className="h-4 w-4 text-emerald-700" />
                  <span>Camera Scan</span>
                </Button>
              </div>

              {showGridSearchSuggest && gridSearchQuery.trim().length > 0 && (
                <div className="absolute left-0 top-full z-50 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
                  <div className="flex items-center justify-between border-b bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-500">
                    <span>
                      {gridTopMatches.length > 0
                        ? `${gridTopMatches.length} catalog match${gridTopMatches.length === 1 ? "" : "es"}`
                        : "No catalog match"}
                    </span>
                    <span className="font-normal text-slate-400">↑/↓ select · Enter add</span>
                  </div>
                  {gridTopMatches.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-slate-500">
                      No product matched &ldquo;{gridSearchQuery.trim()}&rdquo;.
                    </div>
                  ) : (
                    <ul className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                      {gridTopMatches.map((p, idx) => (
                        <li key={p.id}>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onMouseEnter={() => setGridSearchIndex(idx)}
                            onClick={() => {
                              const starMatch = gridSearchQuery.trim().match(/^(\d+(?:\.\d+)?)\s*\*\s*(.+)$/);
                              const mult = starMatch ? parseFloat(starMatch[1]) || 1 : 1;
                              addProductToGrid(p, { quantity: mult });
                            }}
                            className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition ${
                              idx === gridSearchIndex ? "bg-emerald-50" : "hover:bg-slate-50"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-bold text-slate-900 text-sm">{p.name}</p>
                              <p className="text-[11px] text-slate-500">
                                {p.barcode ? `#${p.barcode} · ` : ""}
                                Stock: <span className="font-semibold text-slate-700">{p.stock} {p.unit || "pcs"}</span>
                                {p.mrp ? ` · MRP ${formatPrice(p.mrp)}` : ""}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="font-mono font-bold text-emerald-800 text-sm">
                                Buy {formatPrice(p.purchase_price ?? 0)}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                Sell {formatPrice(p.selling_price ?? p.price ?? 0)}
                              </p>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const fresh = newGridRow();
                  setGridRows((prev) => [...prev, fresh]);
                  setTimeout(() => gridRowInputRefs.current[fresh.id]?.focus(), 30);
                }}
                className="h-9 text-xs font-semibold gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Row
              </Button>
              {filledGridRows.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setGridRows([newGridRow()]);
                    gridSearchInputRef.current?.focus();
                  }}
                  className="h-9 text-xs text-slate-500 hover:text-rose-600"
                >
                  Clear Grid
                </Button>
              )}
            </div>
          </div>

          {/* Row 3: Spreadsheet-style Purchase Items Grid */}
          <div className="min-h-[210px] max-h-[430px] overflow-auto">
            <table className="w-full min-w-[960px] border-collapse text-xs sm:text-sm">
              <thead className="sticky top-0 z-10 bg-[#2c5282] text-white">
                <tr className="text-left text-[11px] uppercase tracking-wide">
                  <th className="w-9 border-r border-slate-500 px-2 py-2 text-center">#</th>
                  <th className="min-w-[210px] border-r border-slate-500 px-2 py-2">Product Name</th>
                  <th className="w-36 border-r border-slate-500 px-2 py-2">Barcode</th>
                  <th className="w-20 border-r border-slate-500 px-2 py-2 text-right">Qty</th>
                  <th className="w-28 border-r border-slate-500 px-2 py-2 text-right">Buy Rate (₹)</th>
                  <th className="w-32 border-r border-slate-500 px-2 py-2 text-right bg-emerald-800/70">Line Total (₹)</th>
                  <th className="w-20 border-r border-slate-500 px-2 py-2 text-center">GST %</th>
                  <th className="w-24 border-r border-slate-500 px-2 py-2 text-right">Sell (₹)</th>
                  <th className="w-24 border-r border-slate-500 px-2 py-2 text-right">MRP (₹)</th>
                  <th className="w-28 border-r border-slate-500 px-2 py-2 text-right">Margin</th>
                  {showLotColumns && (
                    <>
                      <th className="w-24 border-r border-slate-500 px-2 py-2">Lot #</th>
                      <th className="w-32 border-r border-slate-500 px-2 py-2">Expiry</th>
                    </>
                  )}
                  <th className="w-9 px-1 py-2" />
                </tr>
              </thead>
              <tbody>
                {gridRows.map((row, idx) => {
                  const metrics = getGridRowMetrics(row);
                  const isActive = activeGridRowId === row.id;
                  return (
                    <tr
                      id={`purchase-grid-row-${row.id}`}
                      key={row.id}
                      className={`border-b border-slate-200 ${
                        isActive ? "bg-amber-50/70" : idx % 2 ? "bg-slate-50/70" : "bg-white"
                      }`}
                    >
                      <td className="border-r border-slate-100 px-1.5 py-1 text-center font-mono text-xs text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="border-r border-slate-100 px-0 py-0.5">
                        <input
                          ref={(el) => {
                            gridRowInputRefs.current[row.id] = el;
                          }}
                          value={row.productName}
                          placeholder="Type product name..."
                          onFocus={(e) => {
                            setActiveGridRowId(row.id);
                            if (row.productName.trim() && !row.productId) {
                              const rect = e.currentTarget.getBoundingClientRect();
                              setRowSuggestState({
                                rowId: row.id,
                                query: row.productName,
                                index: 0,
                                rect: {
                                  top: Math.min(rect.bottom + 2, window.innerHeight - 250),
                                  left: rect.left,
                                  width: Math.min(Math.max(rect.width, 320), window.innerWidth - rect.left - 16),
                                },
                              });
                            }
                          }}
                          onBlur={() => {
                            setTimeout(() => setRowSuggestState((s) => (s?.rowId === row.id ? null : s)), 140);
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateGridRow(row.id, { productName: val, productId: "" });
                            const rect = e.currentTarget.getBoundingClientRect();
                            if (val.trim()) {
                              setRowSuggestState({
                                rowId: row.id,
                                query: val,
                                index: 0,
                                rect: {
                                  top: Math.min(rect.bottom + 2, window.innerHeight - 250),
                                  left: rect.left,
                                  width: Math.min(Math.max(rect.width, 320), window.innerWidth - rect.left - 16),
                                },
                              });
                            } else {
                              setRowSuggestState(null);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (rowSuggestState?.rowId === row.id && gridRowMatches.length > 0) {
                              if (e.key === "ArrowDown") {
                                e.preventDefault();
                                setRowSuggestState((s) =>
                                  s ? { ...s, index: Math.min(gridRowMatches.length - 1, s.index + 1) } : null
                                );
                                return;
                              }
                              if (e.key === "ArrowUp") {
                                e.preventDefault();
                                setRowSuggestState((s) =>
                                  s ? { ...s, index: Math.max(0, s.index - 1) } : null
                                );
                                return;
                              }
                              if (e.key === "Escape") {
                                e.preventDefault();
                                setRowSuggestState(null);
                                return;
                              }
                              if (e.key === "Enter") {
                                e.preventDefault();
                                const pick = gridRowMatches[rowSuggestState.index] || gridRowMatches[0];
                                if (pick) {
                                  addProductToGrid(pick, { targetRowId: row.id });
                                }
                                return;
                              }
                            }
                          }}
                          className={gridCellClass("font-medium text-slate-900")}
                        />
                      </td>
                      <td className="border-r border-slate-100 px-0 py-0.5">
                        <input
                          id={`grid-barcode-${row.id}`}
                          value={row.barcode}
                          placeholder={row.productId ? "Scan/type barcode" : "—"}
                          onFocus={() => setActiveGridRowId(row.id)}
                          onChange={(e) => {
                            const val = e.target.value;
                            const isDiff = Boolean(
                              row.productId && val.trim() && row.masterBarcode && val.trim() !== row.masterBarcode
                            );
                            updateGridRow(row.id, {
                              barcode: val,
                              hasDifferentBarcode: isDiff,
                            });
                          }}
                          onKeyDown={(e) => {
                            if (e.key !== "Enter") return;
                            e.preventDefault();
                            const code = row.barcode.trim();
                            if (code && !row.productId) {
                              const matched = products.find(
                                (p) =>
                                  p.barcode === code ||
                                  p.packet_barcode === code ||
                                  p.box_barcode === code ||
                                  p.sku === code
                              );
                              if (matched) {
                                playScanSound();
                                addProductToGrid(matched, { targetRowId: row.id, scannedBarcode: code });
                                return;
                              }
                            }
                            focusGridCell(`grid-qty-${row.id}`);
                          }}
                          className={gridCellClass("font-mono text-[11px]")}
                        />
                        {row.hasDifferentBarcode && row.productId && (
                          <label className="flex items-center gap-1 px-1.5 pb-0.5 text-[10px] font-semibold text-amber-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.updateMasterBarcode}
                              onChange={(e) =>
                                updateGridRow(row.id, { updateMasterBarcode: e.target.checked })
                              }
                              className="h-3 w-3 rounded border-amber-400 text-emerald-600"
                            />
                            <span>Sync Master</span>
                          </label>
                        )}
                      </td>
                      <td className="border-r border-slate-100 px-0 py-0.5">
                        <input
                          id={`grid-qty-${row.id}`}
                          type="number"
                          step="any"
                          min={0}
                          value={row.productId ? row.quantity : ""}
                          placeholder="1"
                          onFocus={() => setActiveGridRowId(row.id)}
                          onChange={(e) =>
                            updateGridRow(row.id, { quantity: Number(e.target.value) || 0 })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              focusGridCell(`grid-total-${row.id}`);
                            }
                          }}
                          className={gridCellClass("text-right font-bold text-slate-900 tabular-nums")}
                        />
                      </td>
                      <td className="border-r border-slate-100 px-0 py-0.5">
                        <input
                          id={`grid-rate-${row.id}`}
                          type="number"
                          step="0.01"
                          min={0}
                          value={row.productId ? row.purchaseRate || "" : ""}
                          placeholder="0.00"
                          onFocus={() => setActiveGridRowId(row.id)}
                          onChange={(e) =>
                            updateGridRow(row.id, {
                              purchaseRate: Number(e.target.value) || 0,
                              lastEditedField: "rate",
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              focusGridCell(`grid-sell-${row.id}`);
                            }
                          }}
                          className={gridCellClass("text-right font-mono font-semibold text-slate-800 tabular-nums")}
                        />
                      </td>
                      <td className="border-r border-slate-100 px-0 py-0.5 bg-emerald-50/40">
                        <input
                          id={`grid-total-${row.id}`}
                          type="number"
                          step="0.01"
                          min={0}
                          value={row.productId ? row.totalBillAmount || "" : ""}
                          placeholder="From bill"
                          onFocus={() => setActiveGridRowId(row.id)}
                          onChange={(e) =>
                            updateGridRow(row.id, {
                              totalBillAmount: Number(e.target.value) || 0,
                              lastEditedField: "total",
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              gridSearchInputRef.current?.focus();
                              gridSearchInputRef.current?.select();
                            }
                          }}
                          className={gridCellClass("text-right font-mono font-extrabold text-emerald-950 tabular-nums focus:bg-emerald-100")}
                          title="Enter total line amount from bill — unit Buy Rate calculates automatically"
                        />
                      </td>
                      <td className="border-r border-slate-100 px-1 py-0.5">
                        <select
                          value={row.gstPercentage}
                          onFocus={() => setActiveGridRowId(row.id)}
                          onChange={(e) =>
                            updateGridRow(row.id, { gstPercentage: Number(e.target.value) })
                          }
                          className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-center text-xs font-semibold text-slate-700 focus:border-emerald-600 focus:outline-none"
                        >
                          {[0, 5, 12, 18, 28].map((g) => (
                            <option key={g} value={g}>
                              {g}%
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="border-r border-slate-100 px-0 py-0.5">
                        <input
                          id={`grid-sell-${row.id}`}
                          type="number"
                          step="0.01"
                          min={0}
                          value={row.productId ? row.sellingPrice || "" : ""}
                          placeholder="0"
                          onFocus={() => setActiveGridRowId(row.id)}
                          onChange={(e) =>
                            updateGridRow(row.id, { sellingPrice: Number(e.target.value) || 0 })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              focusGridCell(`grid-mrp-${row.id}`);
                            }
                          }}
                          className={gridCellClass("text-right font-mono tabular-nums")}
                        />
                      </td>
                      <td className="border-r border-slate-100 px-0 py-0.5">
                        <input
                          id={`grid-mrp-${row.id}`}
                          type="number"
                          step="0.01"
                          min={0}
                          value={row.productId ? row.mrp || "" : ""}
                          placeholder="0"
                          onFocus={() => setActiveGridRowId(row.id)}
                          onChange={(e) =>
                            updateGridRow(row.id, { mrp: Number(e.target.value) || 0 })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              gridSearchInputRef.current?.focus();
                            }
                          }}
                          className={gridCellClass("text-right font-mono text-slate-600 tabular-nums")}
                        />
                      </td>
                      <td className="border-r border-slate-100 px-2 py-0.5 text-right text-[11px] font-semibold tabular-nums">
                        {row.productId ? (
                          metrics.isLoss ? (
                            <span className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.5 text-rose-700 font-bold">
                              {formatPrice(metrics.profit)}
                            </span>
                          ) : row.sellingPrice > 0 ? (
                            <span className="text-emerald-700">
                              +{formatPrice(metrics.profit)} ({metrics.marginPct}%)
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )
                        ) : null}
                      </td>
                      {showLotColumns && (
                        <>
                          <td className="border-r border-slate-100 px-0 py-0.5">
                            <input
                              value={row.lotNumber}
                              placeholder="Lot #"
                              onFocus={() => setActiveGridRowId(row.id)}
                              onChange={(e) =>
                                updateGridRow(row.id, { lotNumber: e.target.value })
                              }
                              className={gridCellClass("font-mono text-xs")}
                            />
                          </td>
                          <td className="border-r border-slate-100 px-0 py-0.5">
                            <input
                              type="date"
                              value={row.expiryDate}
                              onFocus={() => setActiveGridRowId(row.id)}
                              onChange={(e) =>
                                updateGridRow(row.id, { expiryDate: e.target.value })
                              }
                              className={gridCellClass("text-xs")}
                            />
                          </td>
                        </>
                      )}
                      <td className="px-1 py-0.5 text-center">
                        {row.productId ? (
                          <button
                            type="button"
                            onClick={() =>
                              setGridRows((prev) => {
                                const next = prev.filter((r) => r.id !== row.id);
                                return next.length ? next : [newGridRow()];
                              })
                            }
                            className="rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Remove row"
                            aria-label="Remove row"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Floating Non-Clipped Grid Row Search Dropdown */}
          {rowSuggestState && gridRowMatches.length > 0 && (
            <ul
              style={{
                top: rowSuggestState.rect.top,
                left: rowSuggestState.rect.left,
                width: rowSuggestState.rect.width,
              }}
              className="fixed z-50 max-h-60 overflow-auto rounded-xl border border-slate-200 bg-white shadow-2xl divide-y divide-slate-100"
            >
              {gridRowMatches.map((p, i) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() =>
                      setRowSuggestState((s) => (s ? { ...s, index: i } : null))
                    }
                    onClick={() => {
                      addProductToGrid(p, { targetRowId: rowSuggestState.rowId });
                    }}
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs ${
                      i === rowSuggestState.index ? "bg-amber-50" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-semibold text-slate-900 text-sm">{p.name}</p>
                      <p className="text-[11px] text-slate-500">
                        Stock {p.stock} {p.unit || "pcs"} · MRP {formatPrice(p.mrp ?? p.price ?? 0)}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono font-bold text-emerald-800">
                      Buy {formatPrice(p.purchase_price ?? 0)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Bottom Summary & Save Footer */}
          <div className="grid gap-3 border-t bg-slate-50 px-3 sm:px-4 py-3 lg:grid-cols-[1fr_24rem] items-center">
            <div className="space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {form.paymentType === "cash" ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 font-bold text-emerald-800 border border-emerald-200">
                    ✓ Cash Purchase: Paid on spot (does not add supplier udhaar)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 font-bold text-amber-800 border border-amber-200">
                    • Credit Purchase: Added to supplier outstanding payable balance
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Tip: Edit <strong>Line Total (₹)</strong> directly from the distributor&apos;s bill and single-item <strong>Buy Rate (₹)</strong> calculates automatically.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 shadow-2xs">
              <div className="grid grid-cols-2 gap-x-4 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span>Items / Units</span>
                  <span className="font-bold text-slate-900">
                    {filledGridRows.length} / {gridTotalUnits}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Taxable Base</span>
                  <span className="font-mono font-medium">{formatPrice(gridTaxableSubtotal)}</span>
                </div>
              </div>
              <div className="flex justify-between text-xs text-slate-500 border-t border-slate-100 pt-1">
                <span>Input Tax Credit (CGST + SGST)</span>
                <span className="font-mono font-semibold">{formatPrice(gridTotalGst)}</span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                <span className="text-sm font-extrabold text-[#1a365d]">Grand Total (Incl. GST)</span>
                <span className="font-mono text-lg font-black text-emerald-900">
                  {formatPrice(gridGrandTotal)}
                </span>
              </div>
              <Button
                type="button"
                onClick={() => void handleSavePurchaseBill()}
                loading={saving}
                disabled={saving || filledGridRows.length === 0}
                className="w-full h-10 bg-emerald-700 hover:bg-emerald-800 font-extrabold text-sm gap-1.5 shadow-sm cursor-pointer"
              >
                <span>
                  Save Purchase Bill ({filledGridRows.length} {filledGridRows.length === 1 ? "item" : "items"})
                </span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* PURCHASES LIST TABLE */}
      <ResponsiveTable
        loading={loading}
        data={bills}
        keyExtractor={(b) => b.id}
        emptyMessage="No purchases recorded yet."
        columns={[
          {
            key: "bill",
            header: "Bill #",
            mobilePrimary: true,
            cell: (b) => (
              <div>
                <span className="font-mono font-bold text-slate-900">{b.bill_number}</span>
                <span className="block text-[11px] text-slate-400 sm:hidden">
                  {formatDate(b.invoice_date)}
                </span>
              </div>
            ),
          },
          {
            key: "date",
            header: "Date",
            cell: (b) => formatDate(b.invoice_date),
          },
          {
            key: "supplier",
            header: "Supplier",
            cell: (b) => (
              <span className="font-semibold text-slate-800">
                {b.suppliers?.name ?? "Wholesale Supplier"}
              </span>
            ),
          },
          {
            key: "product",
            header: "Products Inwarded",
            hideOnMobile: true,
            cell: (b) => {
              const items = b.purchase_items ?? [];
              if (items.length === 0) return "—";
              const first = items[0]?.products?.name ?? "Item";
              const rest = items.length - 1;
              return (
                <div className="text-xs">
                  <span className="font-medium text-slate-900">{first}</span>
                  {rest > 0 && (
                    <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 font-bold text-[10px] text-slate-600">
                      +{rest} more
                    </span>
                  )}
                  <span className="block text-[11px] text-slate-400">
                    Total: {items.reduce((acc, i) => acc + i.quantity, 0)} units
                  </span>
                </div>
              );
            },
          },
          {
            key: "payment_type",
            header: "Payment",
            cell: (b) => (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${b.payment_type === "cash"
                    ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                    : "bg-amber-100 text-amber-800 border border-amber-300"
                  }`}
              >
                {b.payment_type === "cash" ? "💵 Cash" : "📋 Credit"}
              </span>
            ),
          },
          {
            key: "total",
            header: "Total Inward Amount",
            cell: (b) => (
              <span className="font-mono font-bold text-emerald-800 dark:text-emerald-400 text-sm">
                {formatPrice(b.total_amount)}
              </span>
            ),
          },
          {
            key: "gst",
            header: "Tax (CGST+SGST)",
            hideOnMobile: true,
            cell: (b) =>
              formatPrice(Number(b.cgst) + Number(b.sgst) + Number(b.igst)),
          },
        ]}
        actions={(b) => (
          <>
            <ActionButton icon={Pencil} label="Edit Purchase" onClick={() => openEdit(b)} variant="primary" />
            <ActionButton icon={Eye} label="View Purchase" onClick={() => setViewBill(b)} />
            <ActionButton icon={Printer} label="Print A4 Voucher" onClick={() => printPurchaseA4(b)} />
            <ActionButton icon={Printer} label="Print Thermal Slip" onClick={() => printPurchase(b)} />
            <ActionButton icon={Trash2} label="Delete Purchase" onClick={() => handleDelete(b.id)} variant="danger" />
          </>
        )}
      />

      {/* VIEW PURCHASE DETAIL MODAL */}
      <Modal
        open={!!viewBill}
        onClose={() => setViewBill(null)}
        title={`Purchase Inward Voucher — ${viewBill?.bill_number ?? ""}`}
        size="xl"
      >
        {viewBill && (
          <div className="space-y-4 text-xs sm:text-sm">
            {/* Header Voucher Card */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 rounded-xl bg-slate-50 p-4 border border-slate-200">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Bill Number</span>
                <span className="font-mono font-bold text-slate-900 text-sm">{viewBill.bill_number}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Invoice Date</span>
                <span className="font-semibold text-slate-800">{formatDate(viewBill.invoice_date)}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Distributor</span>
                <span className="font-bold text-slate-900">{viewBill.suppliers?.name ?? "—"}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Payment Terms</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${viewBill.payment_type === "cash"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                    }`}
                >
                  {viewBill.payment_type === "cash" ? "💵 Cash (Paid)" : "📋 Credit (Udhaar)"}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Amount</span>
                <span className="font-mono font-black text-emerald-800 text-base">{formatPrice(viewBill.total_amount)}</span>
              </div>
            </div>

            {/* Inward Items Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-slate-100 text-left font-bold uppercase text-[10px] text-slate-600">
                    <th className="p-2.5">#</th>
                    <th className="p-2.5">Item Name &amp; Barcode</th>
                    <th className="p-2.5">Lot / Batch</th>
                    <th className="p-2.5 text-right">Qty</th>
                    <th className="p-2.5 text-right">Price (Incl. GST)</th>
                    <th className="p-2.5 text-right">GST %</th>
                    <th className="p-2.5 text-right">GST Amount</th>
                    <th className="p-2.5 text-right">Line Total (Incl. GST)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {viewBill.purchase_items?.map((item, idx) => (
                    <tr key={item.id}>
                      <td className="p-2.5 font-mono text-slate-400">{idx + 1}</td>
                      <td className="p-2.5">
                        <span className="font-bold text-slate-900">{item.products?.name ?? "—"}</span>
                        {item.barcode && (
                          <span className="block font-mono text-[10px] text-slate-400">{item.barcode}</span>
                        )}
                      </td>
                      <td className="p-2.5 font-mono text-slate-600">
                        {item.lot_number || item.batch_number || "—"}
                      </td>
                      <td className="p-2.5 text-right font-bold">{item.quantity}</td>
                      <td className="p-2.5 text-right font-mono font-bold text-emerald-950">{formatPrice(item.purchase_rate)}</td>
                      <td className="p-2.5 text-right text-slate-600">{item.gst_percentage}%</td>
                      <td className="p-2.5 text-right font-mono text-slate-600">{formatPrice(item.gst_amount)}</td>
                      <td className="p-2.5 text-right font-mono font-extrabold text-slate-950">
                        {formatPrice(item.total_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-bold bg-slate-50">
                    <td colSpan={3} className="p-2.5">Total Inward Summary</td>
                    <td className="p-2.5 text-right font-bold">
                      {viewBill.purchase_items?.reduce((acc, i) => acc + i.quantity, 0)}
                    </td>
                    <td colSpan={2} className="p-2.5 text-right font-mono text-slate-600">Taxable: {formatPrice(viewBill.subtotal)}</td>
                    <td className="p-2.5 text-right font-mono text-slate-600">
                      Tax: {formatPrice(Number(viewBill.cgst) + Number(viewBill.sgst))}
                    </td>
                    <td className="p-2.5 text-right font-mono font-black text-emerald-950 text-sm">
                      {formatPrice(viewBill.total_amount)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button onClick={() => printPurchaseA4(viewBill)} variant="outline" className="gap-1.5 font-bold">
                <Printer className="h-4 w-4 text-emerald-600" />
                <span>Print A4 Voucher</span>
              </Button>
              <Button onClick={() => printPurchase(viewBill)} variant="outline" className="gap-1.5 font-bold">
                <Printer className="h-4 w-4" />
                <span>Print Thermal Receipt</span>
              </Button>
              <Button onClick={() => setViewBill(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* EDIT MODAL WITH BIDIRECTIONAL CALCULATOR */}
      <Modal
        open={!!editBill}
        onClose={() => setEditBill(null)}
        title={`Edit Purchase Item — ${editBill?.bill_number ?? ""}`}
        size="lg"
        footer={
          <div className="flex gap-2 justify-end w-full">
            <Button onClick={handleEdit} loading={saving}>
              Update Purchase
            </Button>
            <Button variant="outline" onClick={() => setEditBill(null)}>
              Cancel
            </Button>
          </div>
        }
      >
        {(() => {
          const editProduct = products.find((p) => p.id === editForm.productId);
          return (
            <form
              onSubmit={handleEdit}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
                  e.preventDefault();
                }
              }}
              className="space-y-4 text-xs"
            >
              {/* Product and Supplier selection */}
              <div className="grid gap-3 sm:grid-cols-2">
                <SelectField
                  label="Supplier"
                  value={editForm.supplierId}
                  onChange={(v) => setEditForm({ ...editForm, supplierId: v })}
                  options={supplierOptions}
                  required
                />
                <SelectField
                  label="Product"
                  value={editForm.productId}
                  onChange={(v) => handleProductSelect(v, "edit")}
                  options={productOptions}
                  required
                />
              </div>

              {/* Barcode & Different Barcode Options */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="text-xs font-bold text-slate-800">
                    Barcode (Scan with gun or type &amp; hit Enter)
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setScannerTarget("edit");
                      setShowCameraScan(true);
                    }}
                    className="h-7 text-xs gap-1 border-emerald-300 bg-white"
                  >
                    <Camera className="h-3.5 w-3.5 text-emerald-700" />
                    Scan Camera
                  </Button>
                </div>
                <div className="relative">
                  <ScanBarcode className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="edit-purchase-barcode-input"
                    value={editForm.barcode}
                    onChange={(e) => handleBarcodeChange(e.target.value, "edit")}
                    onKeyDown={(e) => handleBarcodeKeyDown(e, "edit")}
                    placeholder="Scan gun on item barcode..."
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 font-mono text-xs font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                {editProduct && (
                  <div className="mt-2.5 pt-2 border-t border-slate-200 space-y-2">
                    <label className="flex items-center gap-2 text-xs font-bold text-amber-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editForm.hasDifferentBarcode}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setEditForm((f) => ({
                            ...f,
                            hasDifferentBarcode: checked,
                            barcode: checked ? (f.barcode !== editProduct.barcode ? f.barcode : "") : (editProduct.barcode ?? ""),
                          }));
                        }}
                        className="h-4 w-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                      />
                      <Tag className="h-3.5 w-3.5 text-amber-700" />
                      <span>This item has a DIFFERENT / NEW Barcode for this lot</span>
                    </label>

                    {editForm.hasDifferentBarcode && (
                      <div className="ml-6 space-y-1.5">
                        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editForm.updateMasterBarcode}
                            onChange={(e) => setEditForm((f) => ({ ...f, updateMasterBarcode: e.target.checked }))}
                            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                          />
                          <span>Update product's master catalog barcode</span>
                        </label>
                        <p className="text-[10px] text-slate-500">
                          Cashiers at POS will be able to scan this new barcode immediately.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Quantity & Calculations */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-800">Quantity</label>
                  <input
                    id="edit-purchase-qty-input"
                    type="number"
                    step="any"
                    min={1}
                    value={editForm.quantity}
                    onChange={(e) =>
                      setEditForm((f) => recalculatePricing(f, { quantity: Number(e.target.value) }))
                    }
                    className="h-9 w-full rounded border border-slate-300 px-3 font-bold"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-emerald-950">
                    Total Item Bill (₹) <span className="text-[10px] text-emerald-700 font-bold">(Incl. GST)</span>
                  </label>
                  <input
                    id="edit-purchase-total-bill-input"
                    type="number"
                    step="0.01"
                    min={0}
                    value={editForm.totalBillAmount || ""}
                    onChange={(e) =>
                      setEditForm((f) =>
                        recalculatePricing(f, { totalBillAmount: Number(e.target.value) || 0 })
                      )
                    }
                    className="h-9 w-full rounded border-2 border-emerald-500 bg-emerald-50 px-3 font-bold text-right text-emerald-950"
                  />
                  <p className="mt-1 text-[10px] text-slate-500 text-right">
                    Single: ₹{(editForm.quantity > 0 && editForm.totalBillAmount ? (editForm.totalBillAmount / editForm.quantity) : 0).toFixed(2)}/pc
                  </p>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-800">
                    Single Item Price (₹) <span className="text-[10px] text-emerald-700 font-bold">(Incl. GST)</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={editForm.purchaseRate || ""}
                    onChange={(e) =>
                      setEditForm((f) =>
                        recalculatePricing(f, { purchaseRate: Number(e.target.value) || 0 })
                      )
                    }
                    className="h-9 w-full rounded border border-slate-300 px-3 font-bold text-right"
                  />
                </div>
              </div>

              {/* Tax & Retail Rates */}
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block font-semibold text-slate-800">GST %</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editForm.gstPercentage}
                    onChange={(e) =>
                      setEditForm((f) =>
                        recalculatePricing(f, { gstPercentage: Number(e.target.value) || 0 })
                      )
                    }
                    className="h-9 w-full rounded border border-slate-300 px-3 font-bold text-right"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-slate-700">Selling Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={editForm.sellingPrice || ""}
                    onChange={(e) => setEditForm({ ...editForm, sellingPrice: Number(e.target.value) })}
                    className="h-9 w-full rounded border border-slate-300 px-3 text-right"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-slate-700">MRP (₹)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={editForm.mrp || ""}
                    onChange={(e) => setEditForm({ ...editForm, mrp: Number(e.target.value) })}
                    className="h-9 w-full rounded border border-slate-300 px-3 text-right"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-slate-700">Lot Number</label>
                  <input
                    value={editForm.lotNumber}
                    onChange={(e) => setEditForm({ ...editForm, lotNumber: e.target.value })}
                    className="h-9 w-full rounded border border-slate-300 px-3"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-slate-700">Expiry Date</label>
                <input
                  type="date"
                  value={editForm.expiryDate}
                  onChange={(e) => setEditForm({ ...editForm, expiryDate: e.target.value })}
                  className="h-9 w-full rounded border border-slate-300 px-3"
                />
              </div>
            </form>
          );
        })()}
      </Modal>
    </div>
  );
}
