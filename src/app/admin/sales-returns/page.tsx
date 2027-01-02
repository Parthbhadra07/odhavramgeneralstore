"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Printer, RotateCcw, Search, Trash2, X, ArrowRight, FileEdit, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  salesReturnService,
  posService,
  customerService,
  inventoryService,
} from "@/services/erp";
import { orderService } from "@/services/order.service";
import {
  defaultRestockForReason,
  extractSalesReturnMeta,
  type DiffSettlementMethod,
  type ReplacementExchangeItem,
} from "@/utils/sales-return-meta";
import type { Order } from "@/types/database";
import type {
  SalesReturn,
  Customer,
  ErpProduct,
  PosSale,
  SalesReturnReason,
  SalesReturnType,
} from "@/types/erp";
import {
  SALES_RETURN_REASONS,
  SALES_RETURN_REASON_LABELS,
  SALES_RETURN_TYPES,
  SALES_RETURN_TYPE_LABELS,
  REFUND_METHODS,
  REFUND_METHOD_LABELS,
} from "@/lib/erp/constants";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/admin/action-button";
import { formatPrice, formatDate } from "@/utils/format";
import { printSystematicDocument } from "@/utils/document-print";

const emptyForm = {
  sourceType: "pos" as "pos" | "order",
  posSaleId: "",
  orderId: "",
  customerId: "",
  customerName: "",
  customerMobile: "",
  returnDate: new Date().toISOString().slice(0, 10),
  reason: "customer_return" as SalesReturnReason,
  returnType: "refund" as SalesReturnType,
  reasonNotes: "",
  productId: "",
  productName: "",
  quantity: 1,
  rate: 0,
  createRefund: true,
  refundMethod: "cash" as "cash" | "upi" | "bank_transfer" | "store_credit",
  restockReturned: true,
  diffSettlementMethod: "cash" as DiffSettlementMethod,
};

interface SalesReturnGridRow {
  id: string;
  existingItemId?: string;
  productId: string;
  productName: string;
  lotId?: string;
  barcode: string;
  quantity: number;
  rate: number;
  lineTotal: number;
  lastEdited: "rate" | "total";
}

function newSalesReturnRow(): SalesReturnGridRow {
  return {
    id: `sret-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId: "",
    productName: "",
    barcode: "",
    quantity: 1,
    rate: 0,
    lineTotal: 0,
    lastEdited: "rate",
  };
}

function recalcSalesReturnRow(
  row: SalesReturnGridRow,
  changes: Partial<SalesReturnGridRow>
): SalesReturnGridRow {
  const updated = { ...row, ...changes };
  const qty = updated.quantity > 0 ? updated.quantity : 1;
  if (
    changes.lineTotal !== undefined ||
    (changes.quantity !== undefined && updated.lastEdited === "total")
  ) {
    const rate = Math.round(((updated.lineTotal || 0) / qty) * 100) / 100;
    return {
      ...updated,
      rate,
      lastEdited: changes.lineTotal !== undefined ? "total" : updated.lastEdited,
    };
  }
  if (
    changes.rate !== undefined ||
    (changes.quantity !== undefined && updated.lastEdited === "rate")
  ) {
    const lineTotal = Math.round((updated.rate || 0) * qty * 100) / 100;
    return {
      ...updated,
      lineTotal,
      lastEdited: changes.rate !== undefined ? "rate" : updated.lastEdited,
    };
  }
  return updated;
}

function srCellClass(extra = "") {
  return `h-8 w-full border-0 bg-transparent px-2 text-xs sm:text-sm outline-none focus:bg-amber-50 ${extra}`;
}

export default function SalesReturnsPage() {
  const [returns, setReturns] = useState<SalesReturn[]>([]);
  const [posSales, setPosSales] = useState<PosSale[]>([]);
  const [onlineOrders, setOnlineOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<ErpProduct[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [gridRows, setGridRows] = useState<SalesReturnGridRow[]>([newSalesReturnRow()]);
  const [replacementItems, setReplacementItems] = useState<ReplacementExchangeItem[]>([]);
  const [repSearch, setRepSearch] = useState("");
  const [showRepSuggest, setShowRepSuggest] = useState(false);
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
  const [editLookupMatches, setEditLookupMatches] = useState<SalesReturn[]>([]);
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
    salesReturnService.list().then(setReturns);
    posService.list({ limit: 200 }).then((loaded) => {
      setPosSales((prev) => {
        const loadedIds = new Set(loaded.map((s) => s.id));
        const extra = prev.filter((s) => !loadedIds.has(s.id));
        return [...extra, ...loaded];
      });
    });
    orderService.getAll().then((o) => setOnlineOrders(o.slice(0, 100))).catch(() => {});
    customerService.list().then(setCustomers);
    inventoryService.listProducts().then(setProducts);
  };

  useEffect(() => {
    load();
    const targetSaleId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("posSaleId")
        : null;
    if (!targetSaleId) return;
    posService.getById(targetSaleId).then((sale) => {
      if (!sale) return;
      setPosSales((prev) => (prev.some((s) => s.id === sale.id) ? prev : [sale, ...prev]));
      setForm((prev) => ({
        ...prev,
        sourceType: "pos",
        posSaleId: sale.id,
        customerId: sale.customer_id ?? "",
        customerName: sale.customer_name ?? "",
        customerMobile: sale.customer_mobile ?? "",
        ...(sale.payment_method === "credit" ? { returnType: "store_credit" } : {}),
      }));
      setShowForm(true);
    });
  }, []);

  const selectedPos = posSales.find((s) => s.id === form.posSaleId);
  const posItems = selectedPos?.pos_sale_items ?? [];
  const selectedOrder = onlineOrders.find((o) => o.id === form.orderId);
  const orderItems = selectedOrder?.order_items ?? [];

  const matchProducts = (raw: string) => {
    const clean = raw.trim().toLowerCase();
    if (!clean) return [];
    const tokens = clean.split(/\s+/).filter(Boolean);
    const exact = products.filter(
      (p) => p.barcode?.toLowerCase() === clean || p.sku?.toLowerCase() === clean
    );
    const rest = products.filter((p) => {
      if (exact.some((e) => e.id === p.id)) return false;
      const hay = `${p.name} ${p.brand || ""} ${p.barcode || ""} ${p.sku || ""}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
    return [...exact, ...rest].slice(0, 12);
  };

  const topMatches = matchProducts(topSearch);
  const repMatches = matchProducts(repSearch);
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

  const focusSrCell = (id: string) => {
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
      lotId?: string | null;
      barcode?: string | null;
      quantity?: number;
      rate: number;
    },
    options?: { targetRowId?: string }
  ) => {
    const qty = item.quantity && item.quantity > 0 ? item.quantity : 1;
    const rate = Number(item.rate || 0);
    let affectedId = options?.targetRowId || "";

    setGridRows((prev) => {
      if (!options?.targetRowId) {
        const existing = prev.find((r) => r.productId === item.productId);
        if (existing) {
          affectedId = existing.id;
          return prev.map((r) =>
            r.id === existing.id
              ? recalcSalesReturnRow(r, { quantity: (r.quantity || 0) + qty })
              : r
          );
        }
      }

      const emptyTarget =
        options?.targetRowId || prev.find((r) => !r.productId)?.id || "";
      const patch: Partial<SalesReturnGridRow> = {
        productId: item.productId,
        productName: item.productName,
        lotId: item.lotId ?? undefined,
        barcode: item.barcode ?? "",
        quantity: qty,
        rate,
        lineTotal: Math.round(rate * qty * 100) / 100,
        lastEdited: "rate",
      };

      let next: SalesReturnGridRow[];
      if (emptyTarget && prev.some((r) => r.id === emptyTarget)) {
        affectedId = emptyTarget;
        next = prev.map((r) => (r.id === emptyTarget ? { ...r, ...patch } : r));
      } else {
        const created = { ...newSalesReturnRow(), ...patch };
        affectedId = created.id;
        next = [...prev, created];
      }
      if (next.every((r) => Boolean(r.productId))) {
        next = [...next, newSalesReturnRow()];
      }
      return next;
    });

    setActiveRowId(affectedId);
    setRowSuggestState(null);
    setShowTopSuggest(false);
    setTopSearch("");
    queueMicrotask(() => {
      if (affectedId) focusSrCell(`sr-qty-${affectedId}`);
    });
  };

  const resetReturnForm = (closeAfter = true) => {
    setEditingReturnId(null);
    setEditingReturnNumber(null);
    setForm({ ...emptyForm, returnDate: new Date().toISOString().slice(0, 10) });
    setGridRows([newSalesReturnRow()]);
    setReplacementItems([]);
    setRepSearch("");
    setShowRepSuggest(false);
    setTopSearch("");
    setShowTopSuggest(false);
    setRowSuggestState(null);
    if (closeAfter) setShowForm(false);
  };

  const loadSalesReturnIntoForm = async (returnId: string) => {
    setLoadingReturnToForm(true);
    setEditLookupError("");
    try {
      const fullRet = await salesReturnService.getById(returnId);
      if (!fullRet) {
        setEditLookupError("Sales return not found.");
        return;
      }

      const items = fullRet.sales_return_items ?? [];
      const mappedRows: SalesReturnGridRow[] = items.map((item) => {
        const qty = Number(item.quantity) || 1;
        const rate = Number(item.rate) || 0;
        return {
          id: `sret-edit-${item.id}`,
          existingItemId: item.id,
          productId: item.product_id,
          productName: item.product_name,
          lotId: item.lot_id ?? undefined,
          barcode: item.barcode ?? "",
          quantity: qty,
          rate,
          lineTotal: Math.round(rate * qty * 100) / 100,
          lastEdited: "rate",
        };
      });

      const parsedMeta = extractSalesReturnMeta(fullRet.notes, fullRet.reason);

      setEditingReturnId(fullRet.id);
      setEditingReturnNumber(fullRet.return_number);
      setForm({
        ...emptyForm,
        sourceType: fullRet.order_id && !fullRet.pos_sale_id ? "order" : "pos",
        posSaleId: fullRet.pos_sale_id ?? "",
        orderId: fullRet.order_id ?? "",
        customerId: fullRet.customer_id ?? "",
        customerName: fullRet.customer_name ?? fullRet.customers?.name ?? "",
        customerMobile: fullRet.customer_mobile ?? fullRet.customers?.mobile ?? "",
        returnDate: fullRet.return_date
          ? String(fullRet.return_date).slice(0, 10)
          : new Date().toISOString().slice(0, 10),
        reason: fullRet.reason,
        returnType: fullRet.return_type,
        reasonNotes: fullRet.reason_notes ?? "",
        createRefund: fullRet.return_type === "refund",
        restockReturned: parsedMeta.meta.restockReturned,
        diffSettlementMethod: parsedMeta.meta.diffSettlementMethod ?? "cash",
      });
      setReplacementItems(parsedMeta.meta.replacementItems);
      setGridRows([...mappedRows, newSalesReturnRow()]);
      setTopSearch("");
      setShowTopSuggest(false);
      setRowSuggestState(null);
      setShowForm(true);
      setShowEditLookupModal(false);

      toast.success(`Loaded Sales Return #${fullRet.return_number} for editing in grid`);
      setTimeout(() => {
        formRef.current?.scrollIntoView({ behavior: "smooth" });
        topSearchInputRef.current?.focus();
      }, 100);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load sales return";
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
      setEditLookupError(`No sales return found matching "${editLookupDigits.trim()}".`);
      return;
    }
    if (matches.length === 1) {
      await loadSalesReturnIntoForm(matches[0].id);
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
            if (chosen) void loadSalesReturnIntoForm(chosen.id);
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
    const filled = gridRows.filter((r) => Boolean(r.productId));
    if (filled.length === 0) {
      toast.error("Add at least one returned item to the grid");
      topSearchInputRef.current?.focus();
      return;
    }
    for (const r of filled) {
      if (r.quantity <= 0) {
        toast.error(`Enter valid quantity for ${r.productName}`);
        focusSrCell(`sr-qty-${r.id}`);
        return;
      }
    }

    const matchedCust =
      customers.find((c) => c.id === form.customerId) ||
      customers.find(
        (c) =>
          (form.customerMobile.trim() && c.mobile === form.customerMobile.trim()) ||
          (form.customerName.trim() &&
            c.name.toLowerCase() === form.customerName.trim().toLowerCase())
      );

    setSaving(true);
    try {
      const cleanedReplacement =
        form.returnType === "replacement"
          ? replacementItems.filter((it) => it.productId && Number(it.quantity) > 0)
          : [];

      if (editingReturnId) {
        await salesReturnService.replaceReturn({
          returnId: editingReturnId,
          customerId: matchedCust?.id || form.customerId || null,
          customerName: form.customerName.trim() || matchedCust?.name || null,
          customerMobile: form.customerMobile.trim() || matchedCust?.mobile || null,
          orderId: form.sourceType === "order" ? form.orderId.trim() || null : null,
          posSaleId: form.sourceType === "pos" ? form.posSaleId || null : null,
          returnDate: form.returnDate,
          reason: form.reason,
          returnType: form.returnType,
          reasonNotes: form.reasonNotes.trim() || null,
          refundMethod: form.refundMethod,
          restockReturned: form.restockReturned,
          replacementItems: cleanedReplacement,
          diffSettlementMethod: form.diffSettlementMethod,
          items: filled.map((r) => ({
            existingItemId: r.existingItemId,
            productId: r.productId,
            productName: r.productName,
            lotId: r.lotId || null,
            barcode: r.barcode || null,
            quantity: r.quantity,
            rate: r.rate,
          })),
        });
        toast.success(
          `Sales return #${editingReturnNumber} updated (${filled.length} items) — stock & ledger synced!`
        );
      } else {
        await salesReturnService.create({
          customerId: matchedCust?.id || form.customerId || undefined,
          customerName: form.customerName.trim() || matchedCust?.name || undefined,
          customerMobile: form.customerMobile.trim() || matchedCust?.mobile || undefined,
          orderId: form.sourceType === "order" ? form.orderId.trim() || undefined : undefined,
          posSaleId: form.sourceType === "pos" ? form.posSaleId || undefined : undefined,
          returnDate: form.returnDate,
          reason: form.reason,
          returnType: form.returnType,
          reasonNotes: form.reasonNotes.trim() || undefined,
          createRefund: form.returnType === "refund",
          refundMethod: form.refundMethod,
          restockReturned: form.restockReturned,
          replacementItems: cleanedReplacement,
          diffSettlementMethod: form.diffSettlementMethod,
          items: filled.map((r) => ({
            productId: r.productId,
            productName: r.productName,
            lotId: r.lotId || undefined,
            barcode: r.barcode || undefined,
            quantity: r.quantity,
            rate: r.rate,
          })),
        });
        toast.success(`Sales return saved (${filled.length} items) — stock & accounts updated`);
      }

      resetReturnForm(true);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (ret: SalesReturn) => {
    if (
      !confirm(
        `Delete sales return ${ret.return_number}?\n\nRestored stock (${formatPrice(
          ret.total_amount
        )}) and any linked customer credit/refund will be reversed.`
      )
    ) {
      return;
    }
    try {
      await salesReturnService.delete(ret.id);
      toast.success(`Sales return ${ret.return_number} deleted — stock adjusted`);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete sales return");
    }
  };

  const openEdit = (ret: SalesReturn) => {
    void loadSalesReturnIntoForm(ret.id);
  };

  const printSalesReturn = (r: SalesReturn) => {
    const items = r.sales_return_items ?? [];
    const { meta } = extractSalesReturnMeta(r.notes, r.reason);
    const replacementTotal = meta.replacementItems.reduce(
      (s, it) => s + Number(it.rate || 0) * Number(it.quantity || 0),
      0
    );
    const rows = [
      ...(items.length > 0
        ? items
        : [
            {
              product_name: "Returned Merchandise",
              quantity: 1,
              rate: r.total_amount,
            },
          ]
      ).map((it, idx) => ({
        cells: [
          idx + 1,
          `${it.product_name || "Item"}${meta.restockReturned ? "" : " (Damaged/Non-Sellable)"}`,
          `${it.quantity} units`,
          formatPrice(Number(it.rate || 0)),
          formatPrice(Number(it.quantity || 1) * Number(it.rate || 0)),
        ],
      })),
      ...meta.replacementItems.map((rep, idx) => ({
        cells: [
          `EX-${idx + 1}`,
          `Replacement Given: ${rep.productName}`,
          `${rep.quantity} units`,
          formatPrice(Number(rep.rate || 0)),
          formatPrice(Number(rep.quantity || 1) * Number(rep.rate || 0)),
        ],
      })),
    ];

    printSystematicDocument(
      {
        docTitle:
          r.return_type === "replacement"
            ? "SALES REPLACEMENT / EXCHANGE NOTE"
            : "SALES RETURN CREDIT NOTE",
        docBadge:
          r.return_type === "replacement"
            ? "PRODUCT REPLACEMENT COPY"
            : "CUSTOMER CREDIT / REFUND COPY",
        docNumber: r.return_number,
        docDate: formatDate(r.return_date),
        partyTitle: "Customer Details",
        partyDetails: {
          name: r.customer_name ?? r.customers?.name ?? "Walk-in Customer",
          mobile: r.customer_mobile ?? r.customers?.mobile ?? undefined,
        },
        metadata: [
          { label: "Return Reason", value: SALES_RETURN_REASON_LABELS[r.reason] ?? r.reason },
          { label: "Return Type", value: SALES_RETURN_TYPE_LABELS[r.return_type] ?? r.return_type },
          { label: "Stock Restored?", value: meta.restockReturned ? "Yes (Sellable)" : "No (Damaged / Scrap)" },
          { label: "Original Bill / Order", value: r.pos_sale_id ? `POS Bill #${r.pos_sale_id.slice(0, 8)}` : r.order_id ? `Online Order #${r.order_id.slice(0, 8)}` : "Direct Counter Return" },
          { label: "Notes", value: r.reason_notes || (meta.restockReturned ? "Customer returned item in good condition" : "Returned damaged / expired item") },
        ],
        columns: [
          { header: "#", width: "44px", align: "center" },
          { header: "Product / Item Particulars", align: "left" },
          { header: "Qty", align: "right" },
          { header: "Rate", align: "right" },
          { header: "Value", align: "right" },
        ],
        rows,
        summaryRows:
          r.return_type === "replacement" && meta.replacementItems.length > 0
            ? [
                { label: "Returned Goods Value", value: formatPrice(r.total_amount) },
                { label: "Replacement Goods Issued", value: formatPrice(replacementTotal) },
                {
                  label: "Net Balance Difference",
                  value: formatPrice(Math.round((replacementTotal - r.total_amount) * 100) / 100),
                  isBold: true,
                  isHighlight: true,
                },
              ]
            : [
                { label: "Total Credit / Refund Amount", value: formatPrice(r.total_amount), isBold: true, isHighlight: true },
              ],
        notes: [
          meta.restockReturned
            ? "Returned items have been inspected and restored back to sellable store inventory."
            : "Returned items marked damaged/expired and excluded from sellable inventory.",
          r.return_type === "replacement"
            ? "Replacement item(s) issued to customer against returned merchandise."
            : "Credit amount settled via refund disbursement or customer ledger balance.",
        ],
        signatories: ["Customer Signature", "Store Cashier", "Manager Authorization"],
      },
      `Sales-Return-${r.return_number}`
    );
  };

  const printSalesReturnsRegister = () => {
    printSystematicDocument(
      {
        docTitle: "SALES RETURNS AUDIT REGISTER",
        docBadge: "AUDIT & ACCOUNTS COPY",
        docDate: new Date().toLocaleDateString("en-IN", { dateStyle: "medium" }),
        columns: [
          { header: "#", width: "35px", align: "center" },
          { header: "Return #", align: "left" },
          { header: "Date", align: "left" },
          { header: "Customer", align: "left" },
          { header: "Reason", align: "left" },
          { header: "Type", align: "left" },
          { header: "Amount", align: "right" },
        ],
        rows: returns.map((r, idx) => ({
          cells: [
            idx + 1,
            r.return_number,
            formatDate(r.return_date),
            r.customer_name ?? r.customers?.name ?? "Walk-in",
            SALES_RETURN_REASON_LABELS[r.reason] ?? r.reason,
            SALES_RETURN_TYPE_LABELS[r.return_type] ?? r.return_type,
            formatPrice(r.total_amount),
          ],
        })),
        summaryRows: [
          { label: "Total Return Entries", value: `${returns.length} records`, isBold: true },
          { label: "Total Returned Value", value: formatPrice(returns.reduce((acc, r) => acc + Number(r.total_amount || 0), 0)), isBold: true, isHighlight: true },
        ],
        notes: [
          "Complete ledger of customer returns, stock restorations, and issued credit notes.",
        ],
      },
      "Sales-Returns-Register"
    );
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Sales Returns</h1>
          <p className="text-sm text-gray-600">Customer returns, refunds &amp; credit notes</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {returns.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={printSalesReturnsRegister}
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
              <RotateCcw className="h-4 w-4 text-amber-300 shrink-0" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm sm:text-base font-bold tracking-wide">
                    {editingReturnId
                      ? `Edit Sales Return #${editingReturnNumber}`
                      : "Sales Return / Credit Note Grid"}
                  </h2>
                  {editingReturnId && (
                    <span className="rounded bg-amber-400 px-2 py-0.5 text-[10px] font-black text-slate-950">
                      EDITING IN TAB
                    </span>
                  )}
                </div>
                <p className="hidden sm:block text-[11px] text-slate-300">
                  Pick a bill item or search product by name/barcode → Qty ↵ → Rate ↵ → Save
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
            <label className="font-semibold text-slate-600 lg:col-span-2">
              Source
              <select
                className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-medium text-slate-800"
                value={form.sourceType}
                onChange={(e) =>
                  setForm({ ...form, sourceType: e.target.value as "pos" | "order" })
                }
              >
                <option value="pos">POS Bill</option>
                <option value="order">Online Order</option>
              </select>
            </label>

            {form.sourceType === "pos" ? (
              <label className="font-semibold text-slate-600 lg:col-span-3">
                POS Bill Reference
                <select
                  className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800"
                  value={form.posSaleId}
                  onChange={(e) => {
                    const sale = posSales.find((s) => s.id === e.target.value);
                    setForm({
                      ...form,
                      posSaleId: e.target.value,
                      customerId: sale?.customer_id ?? "",
                      customerName: sale?.customer_name ?? "",
                      customerMobile: sale?.customer_mobile ?? "",
                      ...(sale?.payment_method === "credit" ? { returnType: "store_credit" } : {}),
                    });
                  }}
                >
                  <option value="">Direct Counter Return (No Bill)</option>
                  {posSales
                    .filter((s) => s.sale_status === "completed")
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.bill_number} — {formatPrice(s.total_amount)}
                        {s.payment_method === "credit" ? " [Credit]" : ""}
                        {s.customer_name ? ` (${s.customer_name})` : ""}
                      </option>
                    ))}
                </select>
              </label>
            ) : (
              <label className="font-semibold text-slate-600 lg:col-span-3">
                Online Order Reference
                <select
                  className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800"
                  value={form.orderId}
                  onChange={(e) => {
                    const ord = onlineOrders.find((o) => o.id === e.target.value);
                    setForm({
                      ...form,
                      orderId: e.target.value,
                      customerName: ord?.customer_name ?? "",
                      customerMobile: ord?.customer_phone ?? "",
                    });
                  }}
                >
                  <option value="">Select Online Order...</option>
                  {onlineOrders
                    .filter((o) => o.order_status !== "cancelled")
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.order_number} — {formatPrice(o.total_amount)}
                        {o.customer_name ? ` (${o.customer_name})` : ""}
                      </option>
                    ))}
                </select>
              </label>
            )}

            <label className="font-semibold text-slate-600 lg:col-span-2">
              Customer Name
              <input
                placeholder="Customer name"
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
              />
            </label>

            <label className="font-semibold text-slate-600 lg:col-span-2">
              Mobile
              <input
                placeholder="10-digit mobile"
                value={form.customerMobile}
                onChange={(e) => setForm({ ...form, customerMobile: e.target.value })}
                className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
              />
            </label>

            <label className="font-semibold text-slate-600 lg:col-span-1">
              Date
              <input
                type="date"
                value={form.returnDate}
                onChange={(e) => setForm({ ...form, returnDate: e.target.value })}
                className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
              />
            </label>

            <label className="font-semibold text-slate-600 lg:col-span-1">
              Reason
              <select
                className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-1.5 text-xs"
                value={form.reason}
                onChange={(e) => {
                  const nextReason = e.target.value as typeof form.reason;
                  setForm({
                    ...form,
                    reason: nextReason,
                    restockReturned: defaultRestockForReason(nextReason),
                  });
                }}
              >
                {SALES_RETURN_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {SALES_RETURN_REASON_LABELS[r]}
                  </option>
                ))}
              </select>
            </label>

            <label className="font-semibold text-slate-600 lg:col-span-1">
              Type
              <select
                className="mt-0.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-1.5 text-xs"
                value={form.returnType}
                onChange={(e) =>
                  setForm({ ...form, returnType: e.target.value as typeof form.returnType })
                }
              >
                {SALES_RETURN_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {SALES_RETURN_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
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
                      addItemToReturnGrid({
                        productId: pick.id,
                        productName: pick.name,
                        barcode: pick.barcode,
                        quantity: 1,
                        rate: Number(pick.selling_price ?? pick.price ?? 0),
                      });
                    }
                  }}
                  placeholder="Scan barcode OR search product by name to add return row..."
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50/70 pl-8 pr-8 text-sm focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-600"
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
                                  rate: Number(p.selling_price ?? p.price ?? 0),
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
                              <span className="shrink-0 font-mono font-bold text-[#1a365d]">
                                {formatPrice(p.selling_price ?? p.price ?? 0)}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <label
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 h-9 text-xs font-semibold text-slate-700 cursor-pointer"
                  title="Uncheck if returned items are damaged/expired and cannot be resold"
                >
                  <input
                    type="checkbox"
                    checked={form.restockReturned}
                    onChange={(e) =>
                      setForm({ ...form, restockReturned: e.target.checked })
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                  />
                  <span>Restock to Sellable Inventory</span>
                </label>
                {form.returnType === "refund" && (
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <span>Refund Mode:</span>
                    <select
                      value={form.refundMethod}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          refundMethod: e.target.value as
                            | "cash"
                            | "upi"
                            | "bank_transfer"
                            | "store_credit",
                        })
                      }
                      className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800"
                    >
                      {REFUND_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {REFUND_METHOD_LABELS[m]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <input
                  placeholder="Optional return notes..."
                  value={form.reasonNotes}
                  onChange={(e) => setForm({ ...form, reasonNotes: e.target.value })}
                  className="h-9 w-48 sm:w-60 rounded-lg border border-slate-300 px-2.5 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const fresh = newSalesReturnRow();
                    setGridRows((prev) => [...prev, fresh]);
                    setTimeout(() => rowInputRefs.current[fresh.id]?.focus(), 30);
                  }}
                  className="h-9 text-xs gap-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Row
                </Button>
              </div>
            </div>

            {form.sourceType === "order" && orderItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                <span className="font-bold text-slate-600 mr-1">
                  Order Items ({selectedOrder?.order_number}):
                </span>
                {orderItems.map((it) => {
                  const prodName = it.products?.name ?? `Product`;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() =>
                        addItemToReturnGrid({
                          productId: it.product_id,
                          productName: prodName,
                          barcode: it.products?.barcode ?? undefined,
                          quantity: 1,
                          rate: Number(it.price ?? 0),
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                    >
                      <span>+ {prodName}</span>
                      <span className="text-emerald-700">
                        ({it.quantity} @ {formatPrice(it.price)})
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {posItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                <span className="font-bold text-slate-600 mr-1">
                  Bill Items ({selectedPos?.bill_number}):
                </span>
                {posItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() =>
                      addItemToReturnGrid({
                        productId: it.product_id,
                        productName: it.product_name,
                        lotId: (it as { lot_id?: string | null }).lot_id ?? undefined,
                        barcode: it.barcode,
                        quantity: 1,
                        rate: Number(it.rate ?? 0),
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-900 hover:bg-blue-100 cursor-pointer"
                  >
                    <span>+ {it.product_name}</span>
                    <span className="text-blue-700">
                      ({it.quantity} @ {formatPrice(it.rate)})
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Grid Table */}
          <div className="min-h-[180px] max-h-[360px] overflow-auto">
            <table className="w-full min-w-[680px] border-collapse text-xs sm:text-sm">
              <thead className="sticky top-0 z-10 bg-[#2c5282] text-white">
                <tr className="text-left text-[11px] uppercase tracking-wide">
                  <th className="w-10 border-r border-slate-500 px-2 py-2 text-center">#</th>
                  <th className="min-w-[230px] border-r border-slate-500 px-2 py-2">Returned Item</th>
                  <th className="w-36 border-r border-slate-500 px-2 py-2">Barcode</th>
                  <th className="w-24 border-r border-slate-500 px-2 py-2 text-right">Return Qty</th>
                  <th className="w-28 border-r border-slate-500 px-2 py-2 text-right">Rate (₹)</th>
                  <th className="w-32 border-r border-slate-500 px-2 py-2 text-right">Refund / Line (₹)</th>
                  <th className="w-10 px-1 py-2" />
                </tr>
              </thead>
              <tbody>
                {gridRows.map((row, idx) => (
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
                                    rate: Number(pick.selling_price ?? pick.price ?? 0),
                                  },
                                  { targetRowId: row.id }
                                );
                              }
                              return;
                            }
                          }
                        }}
                        className={srCellClass("font-medium text-slate-900")}
                      />
                    </td>
                    <td className="border-r border-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-500">
                      {row.barcode || "—"}
                    </td>
                    <td className="border-r border-slate-100 px-0 py-0.5">
                      <input
                        id={`sr-qty-${row.id}`}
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
                                ? recalcSalesReturnRow(r, { quantity: Number(e.target.value) || 0 })
                                : r
                            )
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            focusSrCell(`sr-rate-${row.id}`);
                          }
                        }}
                        className={srCellClass("text-right font-bold tabular-nums")}
                      />
                    </td>
                    <td className="border-r border-slate-100 px-0 py-0.5">
                      <input
                        id={`sr-rate-${row.id}`}
                        type="number"
                        step="0.01"
                        min={0}
                        value={row.productId ? row.rate || "" : ""}
                        placeholder="0.00"
                        onFocus={() => setActiveRowId(row.id)}
                        onChange={(e) =>
                          setGridRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? recalcSalesReturnRow(r, {
                                    rate: Number(e.target.value) || 0,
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
                        className={srCellClass("text-right font-mono tabular-nums")}
                      />
                    </td>
                    <td className="border-r border-slate-100 px-0 py-0.5 bg-amber-50/40">
                      <input
                        id={`sr-total-${row.id}`}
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
                                ? recalcSalesReturnRow(r, {
                                    lineTotal: Number(e.target.value) || 0,
                                    lastEdited: "total",
                                  })
                                : r
                            )
                          )
                        }
                        className={srCellClass("text-right font-mono font-bold text-[#1a365d] tabular-nums")}
                      />
                    </td>
                    <td className="px-1 py-0.5 text-center">
                      {row.productId ? (
                        <button
                          type="button"
                          onClick={() =>
                            setGridRows((prev) => {
                              const next = prev.filter((r) => r.id !== row.id);
                              return next.length ? next : [newSalesReturnRow()];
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
                ))}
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
                          rate: Number(p.selling_price ?? p.price ?? 0),
                        },
                        { targetRowId: rowSuggestState.rowId }
                      )
                    }
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs ${
                      i === rowSuggestState.index ? "bg-amber-50" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <p className="font-semibold text-slate-900 truncate">{p.name}</p>
                      <p className="text-[11px] text-slate-500">
                        Stock: {p.stock} {p.unit || "pcs"}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono font-bold text-[#1a365d]">
                      {formatPrice(p.selling_price ?? p.price ?? 0)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Replacement Items Given to Customer (when returnType === "replacement") */}
          {form.returnType === "replacement" && (
            <div className="border-t border-indigo-200 bg-indigo-50/40 px-4 py-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-indigo-950">
                    Replacement Item(s) Issued to Customer
                  </h3>
                  <p className="text-[11px] text-indigo-700">
                    These products are deducted from store inventory as the exchange given out.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const filled = gridRows.filter((r) => r.productId);
                      setReplacementItems(
                        filled.map((r) => ({
                          productId: r.productId,
                          productName: r.productName,
                          barcode: r.barcode || null,
                          quantity: r.quantity,
                          rate: r.rate,
                        }))
                      );
                    }}
                    className="h-8 text-xs bg-white border-indigo-300 text-indigo-800 hover:bg-indigo-100"
                  >
                    Same as Returned Items (1-to-1)
                  </Button>
                </div>
              </div>

              <div className="relative max-w-md">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={repSearch}
                  onFocus={() => {
                    if (repSearch.trim()) setShowRepSuggest(true);
                  }}
                  onBlur={() => setTimeout(() => setShowRepSuggest(false), 150)}
                  onChange={(e) => {
                    setRepSearch(e.target.value);
                    setShowRepSuggest(Boolean(e.target.value.trim()));
                  }}
                  placeholder="Search replacement product to hand out..."
                  className="h-8 w-full rounded-lg border border-indigo-200 bg-white pl-8 pr-3 text-xs focus:border-indigo-500 focus:outline-none"
                />
                {showRepSuggest && repMatches.length > 0 && (
                  <ul className="absolute left-0 top-full z-50 mt-1 max-h-52 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl divide-y divide-slate-100">
                    {repMatches.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setReplacementItems((prev) => {
                              const idx = prev.findIndex((x) => x.productId === p.id);
                              if (idx >= 0) {
                                return prev.map((x, i) =>
                                  i === idx ? { ...x, quantity: x.quantity + 1 } : x
                                );
                              }
                              return [
                                ...prev,
                                {
                                  productId: p.id,
                                  productName: p.name,
                                  barcode: p.barcode ?? null,
                                  quantity: 1,
                                  rate: Number(p.selling_price ?? p.price ?? 0),
                                },
                              ];
                            });
                            setRepSearch("");
                            setShowRepSuggest(false);
                          }}
                          className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-indigo-50"
                        >
                          <span className="font-medium text-slate-900 truncate pr-2">{p.name}</span>
                          <span className="font-mono font-bold text-indigo-800 shrink-0">
                            {formatPrice(p.selling_price ?? p.price ?? 0)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {replacementItems.length > 0 ? (
                <div className="space-y-1.5">
                  {replacementItems.map((rep, idx) => (
                    <div
                      key={`${rep.productId}-${idx}`}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs"
                    >
                      <span className="flex-1 min-w-[160px] font-semibold text-slate-900">
                        {rep.productName}
                      </span>
                      <label className="flex items-center gap-1 text-slate-600">
                        Qty:
                        <input
                          type="number"
                          step="any"
                          min={0.01}
                          value={rep.quantity}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setReplacementItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, quantity: val } : x))
                            );
                          }}
                          className="h-7 w-16 rounded border border-slate-300 px-1.5 text-right font-bold"
                        />
                      </label>
                      <label className="flex items-center gap-1 text-slate-600">
                        Rate:
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={rep.rate}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setReplacementItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, rate: val } : x))
                            );
                          }}
                          className="h-7 w-20 rounded border border-slate-300 px-1.5 text-right font-mono"
                        />
                      </label>
                      <span className="w-20 text-right font-mono font-bold text-indigo-900">
                        {formatPrice(rep.quantity * rep.rate)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setReplacementItems((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="rounded p-1 text-rose-600 hover:bg-rose-50"
                        aria-label="Remove replacement item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  {(() => {
                    const retTot = gridRows
                      .filter((r) => r.productId)
                      .reduce((s, r) => s + Number(r.lineTotal || r.rate * r.quantity || 0), 0);
                    const repTot = replacementItems.reduce(
                      (s, it) => s + Number(it.quantity || 0) * Number(it.rate || 0),
                      0
                    );
                    const diff = Math.round((repTot - retTot) * 100) / 100;
                    if (Math.abs(diff) < 0.01) {
                      return (
                        <p className="text-xs font-semibold text-emerald-700">
                          Even Exchange ({formatPrice(retTot)} returned vs {formatPrice(repTot)} issued) — Net difference ₹0
                        </p>
                      );
                    }
                    return (
                      <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
                        <span className="font-bold text-indigo-950">
                          {diff > 0
                            ? `Customer Pays Difference: +${formatPrice(diff)}`
                            : `Balance to Return to Customer: ${formatPrice(Math.abs(diff))}`}
                        </span>
                        <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                          Difference Mode:
                          <select
                            value={form.diffSettlementMethod}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                diffSettlementMethod: e.target.value as DiffSettlementMethod,
                              })
                            }
                            className="h-7 rounded border border-slate-300 bg-white px-2 text-xs"
                          >
                            <option value="cash">Cash</option>
                            <option value="upi">UPI</option>
                            <option value="card">Card</option>
                            {diff > 0 ? (
                              <option value="credit">Add to Customer Khata (Credit)</option>
                            ) : (
                              <option value="store_credit">Adjust Customer Khata (Store Credit)</option>
                            )}
                          </select>
                        </label>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <p className="text-[11px] text-amber-700 font-medium">
                  No replacement item selected yet — click &ldquo;Same as Returned Items&rdquo; or search a product above to deduct replacement stock.
                </p>
              )}
            </div>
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
                {form.returnType === "replacement"
                  ? "Exchange stock & net balance sync immediately on save."
                  : "Stock, ledger, profit & refund reflect immediately on save."}
              </span>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-right">
                <span className="block text-[11px] font-semibold uppercase text-slate-500">
                  Total Return Credit
                </span>
                <span className="font-mono text-lg font-black text-[#1a365d]">
                  {formatPrice(
                    gridRows
                      .filter((r) => r.productId)
                      .reduce((s, r) => s + Number(r.lineTotal || r.rate * r.quantity || 0), 0)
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
                    ? `Update Sales Return (${gridRows.filter((r) => r.productId).length} items)`
                    : `Save Sales Return (${gridRows.filter((r) => r.productId).length} items)`}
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
                <th>Customer</th>
                <th>Reason</th>
                <th>Type</th>
                <th>Amount</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {returns.map((r) => (
                <tr key={r.id} className="transition-colors hover:bg-gray-50/80">
                  <td className="p-3 font-mono font-medium text-slate-900">{r.return_number}</td>
                  <td className="p-3 text-gray-600">{formatDate(r.return_date)}</td>
                  <td className="p-3 font-medium">{r.customer_name ?? r.customers?.name ?? "—"}</td>
                  <td className="p-3 text-gray-600">
                    {SALES_RETURN_REASON_LABELS[r.reason] ?? r.reason}
                  </td>
                  <td className="p-3 text-gray-600">
                    {SALES_RETURN_TYPE_LABELS[r.return_type] ?? r.return_type}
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
                        label="Print Credit Note"
                        icon={Printer}
                        onClick={() => printSalesReturn(r)}
                      />
                      <ActionButton
                        label="Delete return"
                        icon={Trash2}
                        onClick={() => void handleDelete(r)}
                        variant="danger"
                      />
                    </div>
                  </td>
                </tr>
              ))}
              {returns.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-10 text-center text-gray-500">
                    No sales returns recorded yet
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
                    Open Sales Return to Edit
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
                      onClick={() => void loadSalesReturnIntoForm(m.id)}
                      className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-xs transition ${
                        idx === editLookupIndex
                          ? "bg-amber-50 ring-1 ring-inset ring-amber-400"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-slate-900">{m.return_number}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {formatDate(m.return_date)} · {m.customer_name ?? m.customers?.name ?? "Customer"}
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
