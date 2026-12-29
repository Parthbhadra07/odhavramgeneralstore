"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Printer, Search, Trash2, Undo2, X, ArrowRight, FileEdit, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  purchaseReturnService,
  purchaseService,
  supplierService,
  lotService,
  inventoryService,
} from "@/services/erp";
import type {
  PurchaseBill,
  PurchaseReturn,
  Supplier,
  PurchaseReturnReason,
  ErpProduct,
  ProductLot,
} from "@/types/erp";
import {
  PURCHASE_RETURN_REASONS,
  PURCHASE_RETURN_REASON_LABELS,
} from "@/lib/erp/constants";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/admin/action-button";
import { formatPrice, formatDate } from "@/utils/format";
import { printSystematicDocument } from "@/utils/document-print";

const emptyForm = {
  supplierId: "",
  purchaseBillId: "",
  returnDate: new Date().toISOString().slice(0, 10),
  reason: "damage" as PurchaseReturnReason,
  reasonNotes: "",
  productId: "",
  lotId: "",
  quantity: 1,
  purchaseRate: 0,
  productName: "",
  barcode: "",
  lotNumber: "",
  batchNumber: "",
};

interface PurchaseReturnGridRow {
  id: string;
  existingItemId?: string;
  productId: string;
  productName: string;
  lotId: string;
  barcode: string;
  lotNumber: string;
  batchNumber: string;
  quantity: number;
  purchaseRate: number;
  lineTotal: number;
  lastEdited: "rate" | "total";
}

function newPurchaseReturnRow(): PurchaseReturnGridRow {
  return {
    id: `pret-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId: "",
    productName: "",
    lotId: "",
    barcode: "",
    lotNumber: "",
    batchNumber: "",
    quantity: 1,
    purchaseRate: 0,
    lineTotal: 0,
    lastEdited: "rate",
  };
}

function recalcPurchaseReturnRow(
  row: PurchaseReturnGridRow,
  changes: Partial<PurchaseReturnGridRow>
): PurchaseReturnGridRow {
  const updated = { ...row, ...changes };
  const qty = updated.quantity > 0 ? updated.quantity : 1;
  if (
    changes.lineTotal !== undefined ||
    (changes.quantity !== undefined && updated.lastEdited === "total")
  ) {
    const rate = Math.round(((updated.lineTotal || 0) / qty) * 100) / 100;
    return {
      ...updated,
      purchaseRate: rate,
      lastEdited: changes.lineTotal !== undefined ? "total" : updated.lastEdited,
    };
  }
  if (
    changes.purchaseRate !== undefined ||
    (changes.quantity !== undefined && updated.lastEdited === "rate")
  ) {
    const lineTotal = Math.round((updated.purchaseRate || 0) * qty * 100) / 100;
    return {
      ...updated,
      lineTotal,
      lastEdited: changes.purchaseRate !== undefined ? "rate" : updated.lastEdited,
    };
  }
  return updated;
}

function prCellClass(extra = "") {
  return `h-8 w-full border-0 bg-transparent px-2 text-xs sm:text-sm outline-none focus:bg-amber-50 ${extra}`;
}

export default function PurchaseReturnsPage() {
  const [returns, setReturns] = useState<PurchaseReturn[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [bills, setBills] = useState<PurchaseBill[]>([]);
  const [lots, setLots] = useState<ProductLot[]>([]);
  const [products, setProducts] = useState<ErpProduct[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [gridRows, setGridRows] = useState<PurchaseReturnGridRow[]>([newPurchaseReturnRow()]);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [topSearch, setTopSearch] = useState("");
  const [topSearchIdx, setTopSearchIdx] = useState(0);
  const [showTopSuggest, setShowTopSuggest] = useState(false);
  const [rowSuggestState, setRowSuggestState] = useState<{
    rowId: string;
    query: string;
    index: number;
    rect: { top: number; left: number; width: number };
  } | null>(null);

  const [editingReturnId, setEditingReturnId] = useState<string | null>(null);
  const [editingReturnNumber, setEditingReturnNumber] = useState<string | null>(null);
  const [showEditLookupModal, setShowEditLookupModal] = useState(false);
  const [editLookupDigits, setEditLookupDigits] = useState("");
  const [editLookupMatches, setEditLookupMatches] = useState<PurchaseReturn[]>([]);
  const [editLookupIndex, setEditLookupIndex] = useState(0);
  const [editLookupError, setEditLookupError] = useState("");
  const [loadingReturnToForm, setLoadingReturnToForm] = useState(false);
  const [saving, setSaving] = useState(false);

  const formRef = useRef<HTMLDivElement>(null);
  const topSearchInputRef = useRef<HTMLInputElement>(null);
  const topSearchBoxRef = useRef<HTMLDivElement>(null);
  const rowInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const editLookupInputRef = useRef<HTMLInputElement>(null);

  const load = () => {
    purchaseReturnService.list().then(setReturns);
    supplierService.list().then(setSuppliers);
    purchaseService.list().then(setBills);
    lotService.listAll().then(setLots);
    inventoryService.listProducts().then(setProducts);
  };

  useEffect(() => {
    load();
  }, []);

  const selectedBill = bills.find((b) => b.id === form.purchaseBillId);
  const billItems = selectedBill?.purchase_items ?? [];

  const matchProducts = (raw: string) => {
    const clean = raw.trim().toLowerCase();
    if (!clean) return [];
    const tokens = clean.split(/\s+/).filter(Boolean);
    const exactLot = lots.filter((l) => l.barcode?.toLowerCase() === clean);
    const exactProd = products.filter(
      (p) =>
        p.barcode?.toLowerCase() === clean ||
        p.sku?.toLowerCase() === clean ||
        exactLot.some((l) => l.product_id === p.id)
    );
    const rest = products.filter((p) => {
      if (exactProd.some((e) => e.id === p.id)) return false;
      const hay = `${p.name} ${p.brand || ""} ${p.barcode || ""} ${p.sku || ""}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
    return [...exactProd, ...rest].slice(0, 12);
  };

  const topMatches = matchProducts(topSearch);
  const rowMatches = rowSuggestState ? matchProducts(rowSuggestState.query) : [];

  useEffect(() => {
    if (!showTopSuggest) return;
    const onDown = (e: MouseEvent) => {
      if (topSearchBoxRef.current && !topSearchBoxRef.current.contains(e.target as Node)) {
        setShowTopSuggest(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [showTopSuggest]);

  const focusPrCell = (id: string) => {
    requestAnimationFrame(() => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      if (!el) return;
      el.focus();
      el.select();
    });
  };

  const addItemToReturnGrid = (
    item: {
      productId: string;
      productName: string;
      lotId?: string;
      barcode?: string | null;
      lotNumber?: string | null;
      batchNumber?: string | null;
      quantity?: number;
      purchaseRate: number;
    },
    options?: { targetRowId?: string }
  ) => {
    const qty = item.quantity && item.quantity > 0 ? item.quantity : 1;
    const rate = Number(item.purchaseRate || 0);
    const matchingLot =
      (item.lotId && lots.find((l) => l.id === item.lotId)) ||
      lots.find((l) => l.product_id === item.productId && Number(l.current_stock) > 0) ||
      lots.find((l) => l.product_id === item.productId);

    const lotId = item.lotId ?? matchingLot?.id ?? "";
    const barcode = item.barcode ?? matchingLot?.barcode ?? "";
    const lotNumber = item.lotNumber ?? matchingLot?.lot_number ?? "";
    const batchNumber = item.batchNumber ?? matchingLot?.batch_number ?? "";
    let affectedId = options?.targetRowId || "";

    setGridRows((prev) => {
      if (!options?.targetRowId) {
        const existing = prev.find(
          (r) => r.productId === item.productId && (r.lotId || "") === lotId
        );
        if (existing) {
          affectedId = existing.id;
          return prev.map((r) =>
            r.id === existing.id
              ? recalcPurchaseReturnRow(r, { quantity: (r.quantity || 0) + qty })
              : r
          );
        }
      }

      const emptyTarget =
        options?.targetRowId || prev.find((r) => !r.productId)?.id || "";
      const patch: Partial<PurchaseReturnGridRow> = {
        productId: item.productId,
        productName: item.productName,
        lotId,
        barcode,
        lotNumber,
        batchNumber,
        quantity: qty,
        purchaseRate: rate,
        lineTotal: Math.round(rate * qty * 100) / 100,
        lastEdited: "rate",
      };

      let next: PurchaseReturnGridRow[];
      if (emptyTarget && prev.some((r) => r.id === emptyTarget)) {
        affectedId = emptyTarget;
        next = prev.map((r) => (r.id === emptyTarget ? { ...r, ...patch } : r));
      } else {
        const created = { ...newPurchaseReturnRow(), ...patch };
        affectedId = created.id;
        next = [...prev, created];
      }
      if (next.every((r) => Boolean(r.productId))) {
        next = [...next, newPurchaseReturnRow()];
      }
      return next;
    });

    setActiveRowId(affectedId);
    setRowSuggestState(null);
    setShowTopSuggest(false);
    setTopSearch("");
    queueMicrotask(() => {
      if (affectedId) focusPrCell(`pr-qty-${affectedId}`);
    });
  };

  const resetReturnForm = (closeAfter = true) => {
    setEditingReturnId(null);
    setEditingReturnNumber(null);
    setForm({ ...emptyForm, returnDate: new Date().toISOString().slice(0, 10) });
    setGridRows([newPurchaseReturnRow()]);
    setTopSearch("");
    setShowTopSuggest(false);
    setRowSuggestState(null);
    if (closeAfter) setShowForm(false);
  };

  const loadPurchaseReturnIntoForm = async (returnId: string) => {
    setLoadingReturnToForm(true);
    setEditLookupError("");
    try {
      const fullRet = await purchaseReturnService.getById(returnId);
      if (!fullRet) {
        setEditLookupError("Purchase return not found.");
        return;
      }

      const items = fullRet.purchase_return_items ?? [];
      const mappedRows: PurchaseReturnGridRow[] = items.map((item) => {
        const qty = Number(item.quantity) || 1;
        const rate = Number(item.purchase_rate) || 0;
        return {
          id: `pret-edit-${item.id}`,
          existingItemId: item.id,
          productId: item.product_id,
          productName: item.product_name,
          lotId: item.lot_id ?? "",
          barcode: item.barcode ?? "",
          lotNumber: item.lot_number ?? "",
          batchNumber: item.batch_number ?? "",
          quantity: qty,
          purchaseRate: rate,
          lineTotal: Math.round(rate * qty * 100) / 100,
          lastEdited: "rate",
        };
      });

      setEditingReturnId(fullRet.id);
      setEditingReturnNumber(fullRet.return_number);
      setForm({
        ...emptyForm,
        supplierId: fullRet.supplier_id,
        purchaseBillId: fullRet.purchase_bill_id ?? "",
        returnDate: fullRet.return_date
          ? String(fullRet.return_date).slice(0, 10)
          : new Date().toISOString().slice(0, 10),
        reason: fullRet.reason,
        reasonNotes: fullRet.reason_notes ?? "",
      });
      setGridRows([...mappedRows, newPurchaseReturnRow()]);
      setTopSearch("");
      setShowTopSuggest(false);
      setRowSuggestState(null);
      setShowForm(true);
      setShowEditLookupModal(false);

      toast.success(`Loaded Purchase Return #${fullRet.return_number} for editing in grid`);
      setTimeout(() => {
        formRef.current?.scrollIntoView({ behavior: "smooth" });
        topSearchInputRef.current?.focus();
      }, 100);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load purchase return";
      setEditLookupError(msg);
      toast.error(msg);
    } finally {
      setLoadingReturnToForm(false);
    }
  };

  const openEditLookup = () => {
    setEditLookupDigits("");
    setEditLookupMatches([]);
    setEditLookupError("");
    setEditLookupIndex(0);
    setShowEditLookupModal(true);
    setTimeout(() => {
      editLookupInputRef.current?.focus();
      editLookupInputRef.current?.select();
    }, 40);
  };

  const handleFindReturnToEdit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const raw = editLookupDigits.trim().toLowerCase();
    if (!raw) {
      setEditLookupError("Enter return number or last digits.");
      return;
    }
    const cleanDigits = raw.replace(/\D/g, "");
    const exact = returns.filter((r) => r.return_number.toLowerCase() === raw);
    const matches =
      exact.length > 0
        ? exact
        : returns.filter((r) => {
            const rn = r.return_number.toLowerCase();
            if (rn.endsWith(raw) || rn.includes(raw)) return true;
            if (cleanDigits) {
              const rDigits = rn.replace(/\D/g, "");
              return rDigits.endsWith(cleanDigits) || rDigits.includes(cleanDigits);
            }
            return false;
          });

    if (matches.length === 0) {
      setEditLookupMatches([]);
      setEditLookupError(`No purchase return found matching "${editLookupDigits.trim()}".`);
      return;
    }
    if (matches.length === 1) {
      await loadPurchaseReturnIntoForm(matches[0].id);
      return;
    }
    setEditLookupError("");
    setEditLookupIndex(0);
    setEditLookupMatches(matches.slice(0, 15));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showEditLookupModal) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setShowEditLookupModal(false);
        } else if (editLookupMatches.length > 1) {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setEditLookupIndex((i) => Math.min(editLookupMatches.length - 1, i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setEditLookupIndex((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter" && document.activeElement !== editLookupInputRef.current) {
            e.preventDefault();
            const chosen = editLookupMatches[editLookupIndex];
            if (chosen) void loadPurchaseReturnIntoForm(chosen.id);
          }
        }
        return;
      }

      if (e.altKey && (e.key === "g" || e.key === "G")) {
        e.preventDefault();
        openEditLookup();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showEditLookupModal, editLookupMatches, editLookupIndex, returns]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!form.supplierId) {
      toast.error("Select a supplier first");
      return;
    }
    const filled = gridRows.filter((r) => Boolean(r.productId));
    if (filled.length === 0) {
      toast.error("Add at least one item to return in the grid");
      topSearchInputRef.current?.focus();
      return;
    }
    for (const r of filled) {
      if (r.quantity <= 0) {
        toast.error(`Enter valid return quantity for ${r.productName}`);
        focusPrCell(`pr-qty-${r.id}`);
        return;
      }
    }

    setSaving(true);
    try {
      if (editingReturnId) {
        await purchaseReturnService.replaceReturn({
          returnId: editingReturnId,
          supplierId: form.supplierId,
          purchaseBillId: form.purchaseBillId || null,
          returnDate: form.returnDate,
          reason: form.reason,
          reasonNotes: form.reasonNotes.trim() || null,
          items: filled.map((r) => ({
            existingItemId: r.existingItemId,
            productId: r.productId,
            productName: r.productName,
            lotId: r.lotId || null,
            barcode: r.barcode || null,
            lotNumber: r.lotNumber || null,
            batchNumber: r.batchNumber || null,
            quantity: r.quantity,
            purchaseRate: r.purchaseRate,
          })),
        });
        toast.success(
          `Purchase return #${editingReturnNumber} updated (${filled.length} items) — stock adjusted!`
        );
      } else {
        await purchaseReturnService.create({
          supplierId: form.supplierId,
          purchaseBillId: form.purchaseBillId || undefined,
          returnDate: form.returnDate,
          reason: form.reason,
          reasonNotes: form.reasonNotes.trim() || undefined,
          items: filled.map((r) => ({
            productId: r.productId,
            productName: r.productName,
            lotId: r.lotId || undefined,
            barcode: r.barcode || undefined,
            lotNumber: r.lotNumber || undefined,
            batchNumber: r.batchNumber || undefined,
            quantity: r.quantity,
            purchaseRate: r.purchaseRate,
          })),
        });
        toast.success(`Purchase return saved (${filled.length} items) — stock reduced`);
      }

      resetReturnForm(true);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (ret: PurchaseReturn) => {
    void loadPurchaseReturnIntoForm(ret.id);
  };

  const handleDelete = async (ret: PurchaseReturn) => {
    if (
      !confirm(
        `Delete purchase return ${ret.return_number}?\n\nReturned items (${formatPrice(
          ret.total_amount
        )}) will be safely restored back into warehouse inventory.`
      )
    ) {
      return;
    }
    try {
      await purchaseReturnService.delete(ret.id);
      toast.success(`Purchase return ${ret.return_number} deleted — stock restored!`);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete return");
    }
  };

  const printPurchaseReturn = (r: PurchaseReturn) => {
    const items = r.purchase_return_items ?? [];
    printSystematicDocument(
      {
        docTitle: "PURCHASE RETURN DEBIT NOTE",
        docBadge: "SUPPLIER DEBIT COPY",
        docNumber: r.return_number,
        docDate: formatDate(r.return_date),
        partyTitle: "Supplier / Distributor Details",
        partyDetails: {
          name: r.suppliers?.name ?? "Wholesale Supplier",
          mobile: r.suppliers?.mobile ?? undefined,
          address: r.suppliers?.address ?? undefined,
          gstin: r.suppliers?.gst_number ?? undefined,
        },
        metadata: [
          { label: "Return Reason", value: PURCHASE_RETURN_REASON_LABELS[r.reason] ?? r.reason },
          { label: "Purchase Bill Ref", value: r.purchase_bills?.bill_number ?? "Direct Inward Return" },
          { label: "Notes", value: r.reason_notes || "Debit adjustment against supplier balance" },
        ],
        columns: [
          { header: "#", width: "40px", align: "center" },
          { header: "Product / Item Description", align: "left" },
          { header: "Barcode / Batch", align: "left" },
          { header: "Return Qty", align: "right" },
          { header: "Purchase Rate", align: "right" },
          { header: "Debit Amount", align: "right" },
        ],
        rows: (items.length > 0 ? items : [{
          product_name: "Returned Merchandise",
          quantity: 1,
          purchase_rate: r.total_amount,
          barcode: "",
          batch_number: "",
        }]).map((it, idx) => ({
          cells: [
            idx + 1,
            it.product_name || (it as unknown as { products?: { name?: string } }).products?.name || "Item",
            [it.barcode ? `Barcode: ${it.barcode}` : "", it.batch_number ? `Batch: ${it.batch_number}` : ""].filter(Boolean).join(" · ") || "—",
            `${it.quantity} units`,
            formatPrice(Number(it.purchase_rate || 0)),
            formatPrice(Number(it.quantity || 1) * Number(it.purchase_rate || 0)),
          ],
        })),
        summaryRows: [
          { label: "Total Return Value", value: formatPrice(r.total_amount), isBold: true, isHighlight: true },
        ],
        notes: [
          "Goods returned due to reason cited above and deducted from physical store inventory.",
          "Kindly credit the net debit note amount against our purchase account ledger or issue replacement goods.",
        ],
        signatories: ["Storekeeper Sign", "Supplier Carrier / Transporter", "Authorized Signatory"],
      },
      `Purchase-Return-${r.return_number}`
    );
  };

  const printReturnsRegister = () => {
    printSystematicDocument(
      {
        docTitle: "PURCHASE RETURNS AUDIT REGISTER",
        docBadge: "AUDIT & ACCOUNTS COPY",
        docDate: new Date().toLocaleDateString("en-IN", { dateStyle: "medium" }),
        columns: [
          { header: "#", width: "35px", align: "center" },
          { header: "Return #", align: "left" },
          { header: "Date", align: "left" },
          { header: "Supplier / Distributor", align: "left" },
          { header: "Return Reason", align: "left" },
          { header: "Debit Amount", align: "right" },
        ],
        rows: returns.map((r, idx) => ({
          cells: [
            idx + 1,
            r.return_number,
            formatDate(r.return_date),
            r.suppliers?.name ?? "—",
            PURCHASE_RETURN_REASON_LABELS[r.reason] ?? r.reason,
            formatPrice(r.total_amount),
          ],
        })),
        summaryRows: [
          { label: "Total Return Entries", value: `${returns.length} returns`, isBold: true },
          { label: "Total Debit Turnover", value: formatPrice(returns.reduce((acc, r) => acc + Number(r.total_amount || 0), 0)), isBold: true, isHighlight: true },
        ],
        notes: [
          "Complete log of all goods returned to suppliers.",
          "Verified for tax debit note adjustments.",
        ],
      },
      "Purchase-Returns-Register"
    );
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Purchase Returns</h1>
          <p className="text-sm text-gray-600">Return goods back to supplier &amp; issue debit notes</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {returns.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={printReturnsRegister}
              className="gap-1.5 font-bold"
            >
              <Printer className="h-4 w-4 text-emerald-600" />
              <span>Print Returns Register</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={openEditLookup}
            className="gap-1.5 font-bold"
          >
            <FileEdit className="h-4 w-4 text-amber-600" />
            <span>Edit Return (Alt+G)</span>
          </Button>
          <Button
            onClick={() => {
              if (showForm && !editingReturnId) {
                resetReturnForm(true);
              } else {
                resetReturnForm(false);
                setShowForm(true);
                setTimeout(() => topSearchInputRef.current?.focus(), 60);
              }
            }}
          >
            <Plus className="mr-1 h-4 w-4" />
            Create Return
          </Button>
        </div>
      </div>

      {showForm && (
        <div
          ref={formRef}
          className="mb-6 flex flex-col overflow-hidden rounded-xl border border-slate-700 bg-white shadow-md"
        >
          <header className="flex flex-wrap items-center justify-between gap-2 bg-[#1a365d] px-4 py-2 text-white">
            <div className="flex items-center gap-2.5">
              <Undo2 className="h-4 w-4 text-rose-300 shrink-0" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm sm:text-base font-bold tracking-wide">
                    {editingReturnId
                      ? `Edit Purchase Return #${editingReturnNumber}`
                      : "Purchase Return / Debit Note Grid"}
                  </h2>
                  {editingReturnId && (
                    <span className="rounded bg-amber-400 px-2 py-0.5 text-[10px] font-black text-slate-950">
                      EDITING IN TAB
                    </span>
                  )}
                </div>
                <p className="hidden sm:block text-[11px] text-slate-300">
                  Pick supplier bill item or search product/barcode → Qty ↵ → Rate ↵ → Save
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={openEditLookup}
                className="h-7 text-xs border-slate-500 bg-slate-800/80 text-slate-200 hover:bg-slate-700 hover:text-white"
              >
                <FileEdit className="mr-1 h-3.5 w-3.5 text-amber-300" />
                Edit Return (Alt+G)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => resetReturnForm(true)}
                className="h-7 text-xs border-slate-500 bg-slate-800/80 text-slate-200 hover:bg-rose-600 hover:border-rose-500 hover:text-white"
              >
                <X className="mr-1 h-3.5 w-3.5" />
                {editingReturnId ? "Cancel Edit" : "Close"}
              </Button>
            </div>
          </header>

          {/* Header Strip */}
          <div className="grid gap-2 border-b bg-slate-50 px-3 sm:px-4 py-2.5 sm:grid-cols-2 lg:grid-cols-12 items-end text-xs">
            <label className="font-semibold text-slate-600 lg:col-span-3">
              Supplier / Distributor *
              <select
                className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-medium text-slate-800"
                value={form.supplierId}
                onChange={(e) => setForm({ ...form, supplierId: e.target.value, purchaseBillId: "" })}
                required
              >
                <option value="">Select supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="font-semibold text-slate-600 lg:col-span-3">
              Original Purchase Bill
              <select
                className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800"
                value={form.purchaseBillId}
                onChange={(e) => {
                  const bill = bills.find((b) => b.id === e.target.value);
                  setForm({
                    ...form,
                    purchaseBillId: e.target.value,
                    supplierId: bill?.supplier_id ?? form.supplierId,
                  });
                }}
              >
                <option value="">Direct Supplier Return (Optional)</option>
                {bills
                  .filter((b) => !form.supplierId || b.supplier_id === form.supplierId)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bill_number} — {formatDate(b.invoice_date)} ({formatPrice(b.total_amount)})
                    </option>
                  ))}
              </select>
            </label>

            <label className="font-semibold text-slate-600 lg:col-span-2">
              Return Date
              <input
                type="date"
                value={form.returnDate}
                onChange={(e) => setForm({ ...form, returnDate: e.target.value })}
                className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
              />
            </label>

            <label className="font-semibold text-slate-600 lg:col-span-2">
              Return Reason
              <select
                className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
                value={form.reason}
                onChange={(e) =>
                  setForm({ ...form, reason: e.target.value as typeof form.reason })
                }
              >
                {PURCHASE_RETURN_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {PURCHASE_RETURN_REASON_LABELS[r]}
                  </option>
                ))}
              </select>
            </label>

            <label className="font-semibold text-slate-600 lg:col-span-2">
              Notes
              <input
                placeholder="Reason notes"
                value={form.reasonNotes}
                onChange={(e) => setForm({ ...form, reasonNotes: e.target.value })}
                className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
              />
            </label>
          </div>

          {/* Search & Quick Bill Items Strip */}
          <div className="space-y-2 border-b bg-white px-3 sm:px-4 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div ref={topSearchBoxRef} className="relative flex-1 min-w-[260px] max-w-xl">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={topSearchInputRef}
                  value={topSearch}
                  onFocus={() => {
                    if (topSearch.trim()) setShowTopSuggest(true);
                  }}
                  onChange={(e) => {
                    setTopSearch(e.target.value);
                    setTopSearchIdx(0);
                    setShowTopSuggest(Boolean(e.target.value.trim()));
                  }}
                  onKeyDown={(e) => {
                    if (showTopSuggest && topMatches.length > 0) {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setTopSearchIdx((i) => Math.min(topMatches.length - 1, i + 1));
                        return;
                      }
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setTopSearchIdx((i) => Math.max(0, i - 1));
                        return;
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setShowTopSuggest(false);
                        return;
                      }
                    }
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    const pick = topMatches[topSearchIdx] || topMatches[0];
                    if (pick) {
                      const clean = topSearch.trim().toLowerCase();
                      const lot = lots.find(
                        (l) =>
                          l.product_id === pick.id &&
                          (l.barcode?.toLowerCase() === clean || Number(l.current_stock) > 0)
                      );
                      addItemToReturnGrid({
                        productId: pick.id,
                        productName: pick.name,
                        lotId: lot?.id,
                        barcode: lot?.barcode ?? pick.barcode,
                        lotNumber: lot?.lot_number ?? undefined,
                        batchNumber: lot?.batch_number ?? undefined,
                        quantity: 1,
                        purchaseRate: Number(lot?.purchase_price ?? pick.purchase_price ?? 0),
                      });
                    }
                  }}
                  placeholder="Scan lot/product barcode OR search product by name to return..."
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50/70 pl-8 pr-8 text-sm focus:border-rose-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-rose-600"
                />
                {showTopSuggest && topSearch.trim() && (
                  <div className="absolute left-0 top-full z-50 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
                    {topMatches.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-slate-500">
                        No product matched &ldquo;{topSearch.trim()}&rdquo;
                      </div>
                    ) : (
                      <ul className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                        {topMatches.map((p, idx) => (
                          <li key={p.id}>
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onMouseEnter={() => setTopSearchIdx(idx)}
                              onClick={() =>
                                addItemToReturnGrid({
                                  productId: p.id,
                                  productName: p.name,
                                  barcode: p.barcode,
                                  quantity: 1,
                                  purchaseRate: Number(p.purchase_price ?? 0),
                                })
                              }
                              className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs ${
                                idx === topSearchIdx ? "bg-amber-50" : "hover:bg-slate-50"
                              }`}
                            >
                              <div className="min-w-0 pr-2">
                                <p className="font-semibold text-slate-900 text-sm truncate">
                                  {p.name}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  Stock: {p.stock} {p.unit || "pcs"}
                                  {p.barcode ? ` · #${p.barcode}` : ""}
                                </p>
                              </div>
                              <span className="shrink-0 font-mono font-bold text-slate-800">
                                Buy {formatPrice(p.purchase_price ?? 0)}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const fresh = newPurchaseReturnRow();
                  setGridRows((prev) => [...prev, fresh]);
                  setTimeout(() => rowInputRefs.current[fresh.id]?.focus(), 30);
                }}
                className="h-9 text-xs gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Row
              </Button>
            </div>

            {billItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                <span className="font-bold text-slate-600 mr-1">
                  Bill Items ({selectedBill?.bill_number}):
                </span>
                {billItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() =>
                      addItemToReturnGrid({
                        productId: it.product_id,
                        productName: it.products?.name ?? "Product",
                        barcode: it.barcode,
                        lotNumber: it.lot_number,
                        batchNumber: it.batch_number,
                        quantity: 1,
                        purchaseRate: Number(it.purchase_rate ?? 0),
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                  >
                    <span>+ {it.products?.name ?? "Product"}</span>
                    <span className="text-emerald-700">
                      ({it.quantity} @ {formatPrice(it.purchase_rate)})
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Grid Table */}
          <div className="min-h-[180px] max-h-[360px] overflow-auto">
            <table className="w-full min-w-[760px] border-collapse text-xs sm:text-sm">
              <thead className="sticky top-0 z-10 bg-[#2c5282] text-white">
                <tr className="text-left text-[11px] uppercase tracking-wide">
                  <th className="w-10 border-r border-slate-500 px-2 py-2 text-center">#</th>
                  <th className="min-w-[220px] border-r border-slate-500 px-2 py-2">Returned Product</th>
                  <th className="w-48 border-r border-slate-500 px-2 py-2">Lot / Barcode</th>
                  <th className="w-24 border-r border-slate-500 px-2 py-2 text-right">Return Qty</th>
                  <th className="w-28 border-r border-slate-500 px-2 py-2 text-right">Buy Rate (₹)</th>
                  <th className="w-32 border-r border-slate-500 px-2 py-2 text-right">Debit Line (₹)</th>
                  <th className="w-10 px-1 py-2" />
                </tr>
              </thead>
              <tbody>
                {gridRows.map((row, idx) => {
                  const prodLots = row.productId
                    ? lots.filter((l) => l.product_id === row.productId)
                    : [];
                  return (
                    <tr
                      key={row.id}
                      className={`border-b border-slate-200 ${
                        activeRowId === row.id ? "bg-amber-50/70" : idx % 2 ? "bg-slate-50/70" : "bg-white"
                      }`}
                    >
                      <td className="border-r border-slate-100 px-2 py-1 text-center font-mono text-xs text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="border-r border-slate-100 px-0 py-0.5">
                        <input
                          ref={(el) => {
                            rowInputRefs.current[row.id] = el;
                          }}
                          value={row.productName}
                          placeholder="Type product name..."
                          onFocus={() => setActiveRowId(row.id)}
                          onBlur={() => {
                            setTimeout(() => setRowSuggestState((s) => (s?.rowId === row.id ? null : s)), 140);
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            setGridRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, productName: val, productId: "" } : r
                              )
                            );
                            const rect = e.currentTarget.getBoundingClientRect();
                            if (val.trim()) {
                              setRowSuggestState({
                                rowId: row.id,
                                query: val,
                                index: 0,
                                rect: {
                                  top: Math.min(rect.bottom + 2, window.innerHeight - 240),
                                  left: rect.left,
                                  width: Math.min(Math.max(rect.width, 300), window.innerWidth - rect.left - 16),
                                },
                              });
                            } else {
                              setRowSuggestState(null);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (rowSuggestState?.rowId === row.id && rowMatches.length > 0) {
                              if (e.key === "ArrowDown") {
                                e.preventDefault();
                                setRowSuggestState((s) =>
                                  s ? { ...s, index: Math.min(rowMatches.length - 1, s.index + 1) } : null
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
                                const pick = rowMatches[rowSuggestState.index] || rowMatches[0];
                                if (pick) {
                                  addItemToReturnGrid(
                                    {
                                      productId: pick.id,
                                      productName: pick.name,
                                      barcode: pick.barcode,
                                      quantity: 1,
                                      purchaseRate: Number(pick.purchase_price ?? 0),
                                    },
                                    { targetRowId: row.id }
                                  );
                                }
                                return;
                              }
                            }
                          }}
                          className={prCellClass("font-medium text-slate-900")}
                        />
                      </td>
                      <td className="border-r border-slate-100 px-1 py-0.5">
                        {row.productId && prodLots.length > 0 ? (
                          <select
                            value={row.lotId}
                            onFocus={() => setActiveRowId(row.id)}
                            onChange={(e) => {
                              const lot = prodLots.find((l) => l.id === e.target.value);
                              setGridRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id
                                    ? recalcPurchaseReturnRow(r, {
                                        lotId: e.target.value,
                                        barcode: lot?.barcode ?? r.barcode,
                                        lotNumber: lot?.lot_number ?? "",
                                        batchNumber: lot?.batch_number ?? "",
                                        purchaseRate:
                                          lot?.purchase_price != null
                                            ? Number(lot.purchase_price)
                                            : r.purchaseRate,
                                      })
                                    : r
                                )
                              );
                            }}
                            className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-[11px] font-mono text-slate-700"
                          >
                            <option value="">No specific lot</option>
                            {prodLots.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.barcode} ({l.current_stock} left)
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="px-1.5 font-mono text-[11px] text-slate-400">
                            {row.barcode || "—"}
                          </span>
                        )}
                      </td>
                      <td className="border-r border-slate-100 px-0 py-0.5">
                        <input
                          id={`pr-qty-${row.id}`}
                          type="number"
                          step="any"
                          min={0}
                          value={row.productId ? row.quantity : ""}
                          placeholder="1"
                          onFocus={() => setActiveRowId(row.id)}
                          onChange={(e) =>
                            setGridRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? recalcPurchaseReturnRow(r, {
                                      quantity: Number(e.target.value) || 0,
                                    })
                                  : r
                              )
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              focusPrCell(`pr-rate-${row.id}`);
                            }
                          }}
                          className={prCellClass("text-right font-bold tabular-nums")}
                        />
                      </td>
                      <td className="border-r border-slate-100 px-0 py-0.5">
                        <input
                          id={`pr-rate-${row.id}`}
                          type="number"
                          step="0.01"
                          min={0}
                          value={row.productId ? row.purchaseRate || "" : ""}
                          placeholder="0.00"
                          onFocus={() => setActiveRowId(row.id)}
                          onChange={(e) =>
                            setGridRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? recalcPurchaseReturnRow(r, {
                                      purchaseRate: Number(e.target.value) || 0,
                                      lastEdited: "rate",
                                    })
                                  : r
                              )
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              topSearchInputRef.current?.focus();
                            }
                          }}
                          className={prCellClass("text-right font-mono tabular-nums")}
                        />
                      </td>
                      <td className="border-r border-slate-100 px-0 py-0.5 bg-rose-50/40">
                        <input
                          id={`pr-total-${row.id}`}
                          type="number"
                          step="0.01"
                          min={0}
                          value={row.productId ? row.lineTotal || "" : ""}
                          placeholder="0.00"
                          onFocus={() => setActiveRowId(row.id)}
                          onChange={(e) =>
                            setGridRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? recalcPurchaseReturnRow(r, {
                                      lineTotal: Number(e.target.value) || 0,
                                      lastEdited: "total",
                                    })
                                  : r
                              )
                            )
                          }
                          className={prCellClass("text-right font-mono font-bold text-rose-900 tabular-nums")}
                        />
                      </td>
                      <td className="px-1 py-0.5 text-center">
                        {row.productId ? (
                          <button
                            type="button"
                            onClick={() =>
                              setGridRows((prev) => {
                                const next = prev.filter((r) => r.id !== row.id);
                                return next.length ? next : [newPurchaseReturnRow()];
                              })
                            }
                            className="rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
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

          {rowSuggestState && rowMatches.length > 0 && (
            <ul
              style={{
                top: rowSuggestState.rect.top,
                left: rowSuggestState.rect.left,
                width: rowSuggestState.rect.width,
              }}
              className="fixed z-50 max-h-56 overflow-auto rounded-xl border border-slate-200 bg-white shadow-2xl divide-y divide-slate-100"
            >
              {rowMatches.map((p, i) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() =>
                      setRowSuggestState((s) => (s ? { ...s, index: i } : null))
                    }
                    onClick={() =>
                      addItemToReturnGrid(
                        {
                          productId: p.id,
                          productName: p.name,
                          barcode: p.barcode,
                          quantity: 1,
                          purchaseRate: Number(p.purchase_price ?? 0),
                        },
                        { targetRowId: rowSuggestState.rowId }
                      )
                    }
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs ${
                      i === rowSuggestState.index ? "bg-amber-50" : "hover:bg-slate-50"
                    }`}
                  >
                    <span className="font-semibold text-slate-900 truncate pr-2">{p.name}</span>
                    <span className="shrink-0 font-mono font-bold text-slate-800">
                      Buy {formatPrice(p.purchase_price ?? 0)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-slate-50 px-4 py-3">
            <div className="text-xs text-slate-600">
              <span>
                Items: <strong>{gridRows.filter((r) => r.productId).length}</strong> · Qty:{" "}
                <strong>
                  {Math.round(
                    gridRows
                      .filter((r) => r.productId)
                      .reduce((s, r) => s + Number(r.quantity || 0), 0) * 1000
                  ) / 1000}
                </strong>
              </span>
              <span className="ml-3 text-slate-500">
                Stock will automatically be reduced upon saving.
              </span>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-right">
                <span className="block text-[11px] font-semibold uppercase text-slate-500">
                  Total Debit Note Value
                </span>
                <span className="font-mono text-lg font-black text-rose-800">
                  {formatPrice(
                    gridRows
                      .filter((r) => r.productId)
                      .reduce(
                        (s, r) =>
                          s + Number(r.lineTotal || r.purchaseRate * r.quantity || 0),
                        0
                      )
                  )}
                </span>
              </div>
              <Button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={saving || gridRows.filter((r) => r.productId).length === 0}
                className={`h-10 gap-1.5 font-bold cursor-pointer ${
                  editingReturnId ? "bg-amber-600 hover:bg-amber-700 text-white" : ""
                }`}
              >
                <span>
                  {editingReturnId
                    ? `Update Purchase Return (${gridRows.filter((r) => r.productId).length} items)`
                    : `Save Purchase Return (${gridRows.filter((r) => r.productId).length} items)`}
                </span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm flex flex-col">
        <div className="overflow-x-auto max-h-[calc(100vh-270px)] min-h-[300px] overflow-y-auto overscroll-contain scrollbar-thin scrollbar-thumb-gray-300 hover:scrollbar-thumb-gray-400">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 z-10 border-b border-gray-200 bg-gray-50/95 backdrop-blur-xs text-left shadow-2xs font-semibold text-gray-700">
              <tr>
                <th className="p-3 text-left">Return #</th>
                <th>Date</th>
                <th>Supplier</th>
                <th>Reason</th>
                <th>Amount</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {returns.map((r) => (
                <tr key={r.id} className="transition-colors hover:bg-gray-50/80">
                  <td className="p-3 font-mono font-medium text-slate-900">{r.return_number}</td>
                  <td className="p-3 text-gray-600">{formatDate(r.return_date)}</td>
                  <td className="p-3 font-medium">{r.suppliers?.name ?? "—"}</td>
                  <td className="p-3 text-gray-600">
                    {PURCHASE_RETURN_REASON_LABELS[r.reason] ?? r.reason}
                  </td>
                  <td className="p-3 font-bold text-slate-900">{formatPrice(r.total_amount)}</td>
                  <td className="p-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <ActionButton
                        label="Edit return"
                        icon={Pencil}
                        onClick={() => openEdit(r)}
                      />
                      <ActionButton
                        label="Print Debit Note"
                        icon={Printer}
                        onClick={() => printPurchaseReturn(r)}
                      />
                      <ActionButton
                        label="Delete return"
                        icon={Trash2}
                        onClick={() => handleDelete(r)}
                        variant="danger"
                      />
                    </div>
                  </td>
                </tr>
              ))}
              {returns.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-gray-500">
                    No purchase returns recorded yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-gray-200/80 bg-gray-50/90 px-4 py-2 text-[11px] text-gray-500 font-medium shrink-0">
          <span>Showing <strong>{returns.length}</strong> return record(s)</span>
          <span className="text-gray-400">Scroll inside table to view all items</span>
        </div>
      </div>

      {/* IN-TAB EDIT RETURN BY NUMBER MODAL (Alt+G) */}
      {showEditLookupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <FileEdit className="h-5 w-5 text-amber-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Open Purchase Return to Edit
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Enter return number or last digits (loads directly into grid)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEditLookupModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleFindReturnToEdit} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={editLookupInputRef}
                  type="text"
                  value={editLookupDigits}
                  onChange={(e) => {
                    setEditLookupDigits(e.target.value);
                    setEditLookupError("");
                  }}
                  placeholder="Return number or last digits..."
                  className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 font-mono text-sm font-bold text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  autoFocus
                />
              </div>
              <Button type="submit" disabled={loadingReturnToForm}>
                {loadingReturnToForm ? <Loader2 className="h-4 w-4 animate-spin" /> : "Find"}
              </Button>
            </form>

            {editLookupError && (
              <p className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">
                {editLookupError}
              </p>
            )}

            {editLookupMatches.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Matching Returns ({editLookupMatches.length}) — ↑/↓ &amp; Enter to edit
                </p>
                <div className="max-h-56 overflow-y-auto divide-y rounded-xl border border-slate-200">
                  {editLookupMatches.map((m, idx) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={loadingReturnToForm}
                      onClick={() => void loadPurchaseReturnIntoForm(m.id)}
                      className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-xs transition ${
                        idx === editLookupIndex
                          ? "bg-amber-50 ring-1 ring-inset ring-amber-400"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-slate-900">{m.return_number}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {formatDate(m.return_date)} · {m.suppliers?.name ?? "Supplier"}
                        </p>
                      </div>
                      <span className="ml-3 font-bold text-slate-900">
                        {formatPrice(m.total_amount)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
