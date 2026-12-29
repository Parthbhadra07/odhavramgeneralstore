"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Banknote,
  Building2,
  FileEdit,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supplierService } from "@/services/erp";
import type { SupplierPayment, SupplierWithStats } from "@/types/erp";
import { Button } from "@/components/ui/button";
import { ResponsiveTable } from "@/components/admin/responsive-table";
import { ActionButton } from "@/components/admin/action-button";
import { formatDate, formatPrice } from "@/utils/format";
import { printSystematicDocument } from "@/utils/document-print";
import { printSupplierPaymentReceipt } from "@/utils/supplier-payment-receipt";

type PaymentWithSupplier = SupplierPayment & {
  suppliers?: {
    id: string;
    name: string;
    mobile?: string | null;
    gst_number?: string | null;
    address?: string | null;
    outstanding_amount?: number;
  } | null;
};

type SupplierBillWithBalance = {
  id: string;
  bill_number: string;
  invoice_date: string;
  total_amount: number;
  payment_type?: string;
  notes?: string | null;
  paidAmount: number;
  pendingAmount: number;
  isFullySettled: boolean;
};

interface PaymentVoucherRow {
  id: string;
  supplierId: string;
  purchaseBillId: string;
  referenceNumber: string;
  notes: string;
  amount: number;
}

function newVoucherRow(): PaymentVoucherRow {
  return {
    id: `payrow-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    supplierId: "",
    purchaseBillId: "",
    referenceNumber: "",
    notes: "",
    amount: 0,
  };
}

function voucherCellClass(extra = "") {
  return `h-8 w-full border-0 bg-transparent px-2 text-xs sm:text-sm outline-none focus:bg-amber-50 ${extra}`;
}

export default function SupplierPaymentsPage() {
  const [suppliers, setSuppliers] = useState<SupplierWithStats[]>([]);
  const [payments, setPayments] = useState<PaymentWithSupplier[]>([]);
  const [billsBySupplier, setBillsBySupplier] = useState<
    Record<string, SupplierBillWithBalance[]>
  >({});
  const [loadingBillsMap, setLoadingBillsMap] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Tally F5 Voucher Header State
  const [voucherDate, setVoucherDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [accountMode, setAccountMode] = useState<
    "cash" | "upi" | "bank_transfer" | "cheque"
  >("cash");
  const [voucherNarration, setVoucherNarration] = useState("");
  const [rows, setRows] = useState<PaymentVoucherRow[]>([newVoucherRow()]);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);

  // In-Tab Edit Voucher State
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [editingRefLabel, setEditingRefLabel] = useState<string | null>(null);
  const [showEditLookupModal, setShowEditLookupModal] = useState(false);
  const [editLookupQuery, setEditLookupQuery] = useState("");
  const [editLookupMatches, setEditLookupMatches] = useState<PaymentWithSupplier[]>([]);
  const [editLookupIndex, setEditLookupIndex] = useState(0);
  const [editLookupError, setEditLookupError] = useState("");

  // Register Filter
  const [filterSupplierId, setFilterSupplierId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [lastReceipt, setLastReceipt] = useState<{
    payment: PaymentWithSupplier;
    supplier: SupplierWithStats;
  } | null>(null);

  const voucherRef = useRef<HTMLDivElement>(null);
  const editLookupInputRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [suppList, payList] = await Promise.all([
        supplierService.listWithStats(),
        supplierService.listAllPayments(),
      ]);
      setSuppliers(suppList);
      setPayments(payList);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load supplier payments");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const ensureSupplierBillsLoaded = async (supplierId: string) => {
    if (!supplierId || billsBySupplier[supplierId]) return;
    setLoadingBillsMap((m) => ({ ...m, [supplierId]: true }));
    try {
      const bills = await supplierService.getSupplierBillsWithBalances(supplierId);
      setBillsBySupplier((prev) => ({ ...prev, [supplierId]: bills }));
    } catch {
      setBillsBySupplier((prev) => ({ ...prev, [supplierId]: [] }));
    } finally {
      setLoadingBillsMap((m) => ({ ...m, [supplierId]: false }));
    }
  };

  const resetVoucher = () => {
    setEditingPaymentId(null);
    setEditingRefLabel(null);
    setVoucherDate(new Date().toISOString().slice(0, 10));
    setAccountMode("cash");
    setVoucherNarration("");
    setRows([newVoucherRow()]);
    setActiveRowId(null);
  };

  const focusCell = (id: string) => {
    requestAnimationFrame(() => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      if (!el) return;
      el.focus();
      el.select();
    });
  };

  const updateRow = (rowId: string, patch: Partial<PaymentVoucherRow>) => {
    setRows((prev) => {
      const next = prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r));
      if (!editingPaymentId && next.every((r) => Boolean(r.supplierId))) {
        return [...next, newVoucherRow()];
      }
      return next;
    });
  };

  const handleRowSupplierSelect = (rowId: string, supplierId: string) => {
    const supp = suppliers.find((s) => s.id === supplierId);
    const defaultAmt =
      supp && Number(supp.outstanding_amount || 0) > 0
        ? Number(supp.outstanding_amount)
        : 0;
    updateRow(rowId, {
      supplierId,
      purchaseBillId: "",
      referenceNumber: "",
      notes: defaultAmt > 0 ? "On-account balance payment" : "",
      amount: defaultAmt,
    });
    if (supplierId) {
      void ensureSupplierBillsLoaded(supplierId);
      setActiveRowId(rowId);
    }
  };

  const handleRowBillSelect = (
    rowId: string,
    supplierId: string,
    billId: string
  ) => {
    const bills = billsBySupplier[supplierId] || [];
    if (!billId) {
      const supp = suppliers.find((s) => s.id === supplierId);
      updateRow(rowId, {
        purchaseBillId: "",
        referenceNumber: "",
        notes: "On-account payment",
        amount:
          supp && Number(supp.outstanding_amount || 0) > 0
            ? Number(supp.outstanding_amount)
            : 0,
      });
      return;
    }

    const bill = bills.find((b) => b.id === billId);
    if (bill) {
      const amt = bill.pendingAmount > 0 ? bill.pendingAmount : Number(bill.total_amount);
      updateRow(rowId, {
        purchaseBillId: bill.id,
        referenceNumber: `Bill #${bill.bill_number}`,
        notes: `Settlement for Bill #${bill.bill_number}`,
        amount: amt,
      });
    }
  };

  const loadPaymentIntoVoucher = async (payment: PaymentWithSupplier) => {
    setEditingPaymentId(payment.id);
    setEditingRefLabel(
      payment.reference_number || payment.suppliers?.name || payment.id.slice(0, 8)
    );
    setVoucherDate(
      payment.payment_date
        ? String(payment.payment_date).slice(0, 10)
        : new Date().toISOString().slice(0, 10)
    );
    const mode = payment.payment_method;
    setAccountMode(
      mode === "cash" ||
        mode === "upi" ||
        mode === "bank_transfer" ||
        mode === "cheque"
        ? mode
        : "cash"
    );
    setVoucherNarration("");

    const loadedRow: PaymentVoucherRow = {
      id: `payrow-edit-${payment.id}`,
      supplierId: payment.supplier_id,
      purchaseBillId: payment.purchase_bill_id || "",
      referenceNumber: payment.reference_number || "",
      notes: payment.notes || "",
      amount: Number(payment.amount) || 0,
    };
    setRows([loadedRow]);
    setActiveRowId(loadedRow.id);
    setShowEditLookupModal(false);

    if (payment.supplier_id) {
      await ensureSupplierBillsLoaded(payment.supplier_id);
    }

    toast.success(`Loaded Payment Voucher (${payment.suppliers?.name || "Supplier"}) into Tally Grid`);
    setTimeout(() => {
      voucherRef.current?.scrollIntoView({ behavior: "smooth" });
      focusCell(`pay-amt-${loadedRow.id}`);
    }, 80);
  };

  const openEditLookup = () => {
    setEditLookupQuery("");
    setEditLookupMatches([]);
    setEditLookupError("");
    setEditLookupIndex(0);
    setShowEditLookupModal(true);
    setTimeout(() => {
      editLookupInputRef.current?.focus();
      editLookupInputRef.current?.select();
    }, 40);
  };

  const handleFindPaymentToEdit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = editLookupQuery.trim().toLowerCase();
    if (!q) {
      setEditLookupError("Enter supplier name, bill #, reference #, or amount.");
      return;
    }

    const matches = payments.filter((p) => {
      const hay = `${p.suppliers?.name || ""} ${p.reference_number || ""} ${p.amount} ${p.payment_method || ""} ${p.notes || ""}`.toLowerCase();
      return hay.includes(q);
    });

    if (matches.length === 0) {
      setEditLookupMatches([]);
      setEditLookupError(`No payment voucher matched "${editLookupQuery.trim()}".`);
      return;
    }
    if (matches.length === 1) {
      void loadPaymentIntoVoucher(matches[0]);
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
            if (chosen) void loadPaymentIntoVoucher(chosen);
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
  }, [showEditLookupModal, editLookupMatches, editLookupIndex, payments]);

  const filledRows = rows.filter((r) => Boolean(r.supplierId) && Number(r.amount) > 0);
  const voucherTotal = filledRows.reduce((s, r) => s + Number(r.amount || 0), 0);

  const handleSaveVoucher = async (andPrint = true) => {
    if (filledRows.length === 0) {
      toast.error("Select at least one supplier and enter payment amount > 0");
      return;
    }

    setSaving(true);
    try {
      if (editingPaymentId) {
        const row = filledRows[0];
        const suppBills = billsBySupplier[row.supplierId] || [];
        const matchedBill = suppBills.find((b) => b.id === row.purchaseBillId);
        const targetSupplier = suppliers.find((s) => s.id === row.supplierId);

        const updated = await supplierService.updatePayment({
          paymentId: editingPaymentId,
          supplierId: row.supplierId,
          amount: row.amount,
          paymentMethod: accountMode,
          paymentDate: voucherDate,
          referenceNumber:
            row.referenceNumber.trim() ||
            (matchedBill ? `Bill #${matchedBill.bill_number}` : null),
          notes:
            row.notes.trim() ||
            voucherNarration.trim() ||
            (matchedBill ? `Settlement for Bill #${matchedBill.bill_number}` : null),
          purchaseBillId: row.purchaseBillId || null,
        });

        toast.success(`Payment voucher updated (${formatPrice(row.amount)}) — supplier balance synced!`);
        if (andPrint && targetSupplier) {
          printSupplierPaymentReceipt(updated, targetSupplier);
        }
        if (targetSupplier) {
          setLastReceipt({
            payment: updated as PaymentWithSupplier,
            supplier: targetSupplier,
          });
        }
      } else {
        let lastCreated: PaymentWithSupplier | null = null;
        let lastSupp: SupplierWithStats | undefined;

        for (const row of filledRows) {
          const suppBills = billsBySupplier[row.supplierId] || [];
          const matchedBill = suppBills.find((b) => b.id === row.purchaseBillId);
          const created = await supplierService.recordPayment({
            supplierId: row.supplierId,
            amount: row.amount,
            paymentMethod: accountMode,
            paymentDate: voucherDate,
            referenceNumber:
              row.referenceNumber.trim() ||
              (matchedBill ? `Bill #${matchedBill.bill_number}` : undefined),
            notes:
              row.notes.trim() ||
              voucherNarration.trim() ||
              (matchedBill ? `Settlement for Bill #${matchedBill.bill_number}` : undefined),
            purchaseBillId: row.purchaseBillId || undefined,
          });
          lastCreated = created as PaymentWithSupplier;
          lastSupp = suppliers.find((s) => s.id === row.supplierId);
        }

        toast.success(
          `Saved ${filledRows.length} payment ${
            filledRows.length === 1 ? "entry" : "entries"
          } (${formatPrice(voucherTotal)})`
        );

        if (andPrint && lastCreated && lastSupp) {
          printSupplierPaymentReceipt(lastCreated, lastSupp);
        }
        if (lastCreated && lastSupp) {
          setLastReceipt({
            payment: lastCreated,
            supplier: lastSupp,
          });
        }
      }

      setBillsBySupplier({});
      resetVoucher();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save payment voucher");
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePayment = async (paymentId?: string, amount?: number) => {
    if (!paymentId) {
      toast.error("Payment ID not found");
      return;
    }
    if (
      !confirm(
        `Delete this payment receipt of ${formatPrice(amount || 0)}?\n\nThis will restore ${formatPrice(
          amount || 0
        )} back to the supplier's outstanding payable balance.`
      )
    ) {
      return;
    }
    try {
      await supplierService.deletePayment(paymentId);
      toast.success("Payment receipt deleted and supplier balance restored");
      if (lastReceipt?.payment?.id === paymentId) setLastReceipt(null);
      if (editingPaymentId === paymentId) resetVoucher();
      setBillsBySupplier({});
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete payment receipt");
    }
  };

  const activeRow =
    rows.find((r) => r.id === activeRowId) ||
    rows.find((r) => Boolean(r.supplierId)) ||
    null;
  const activeSupplier = activeRow
    ? suppliers.find((s) => s.id === activeRow.supplierId)
    : undefined;
  const activeSupplierBills = activeRow?.supplierId
    ? (billsBySupplier[activeRow.supplierId] || []).filter((b) => !b.isFullySettled)
    : [];

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payments.filter((p) => {
      if (filterSupplierId && p.supplier_id !== filterSupplierId) return false;
      if (!q) return true;
      const hay = `${p.suppliers?.name || ""} ${p.reference_number || ""} ${p.payment_method || ""} ${p.notes || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [payments, filterSupplierId, searchQuery]);

  const totalOutstanding = suppliers.reduce(
    (s, x) => s + Number(x.outstanding_amount || 0),
    0
  );
  const dueSuppliersCount = suppliers.filter(
    (x) => Number(x.outstanding_amount || 0) > 0.01
  ).length;
  const totalFilteredPaid = filteredPayments.reduce(
    (s, p) => s + Number(p.amount || 0),
    0
  );

  const printPaymentsRegister = () => {
    if (filteredPayments.length === 0) {
      toast.error("No payments to print");
      return;
    }
    printSystematicDocument({
      docTitle: "SUPPLIER PAYMENTS DISBURSEMENT REGISTER",
      docBadge: "ACCOUNTS PAYMENT AUDIT",
      docNumber: `SUPP-PAY-${new Date().toISOString().slice(0, 10)}`,
      metadata: [
        { label: "Payments Count", value: filteredPayments.length },
        { label: "Total Disbursed", value: formatPrice(totalFilteredPaid) },
        { label: "Remaining Payables", value: formatPrice(totalOutstanding) },
      ],
      columns: [
        { header: "Date", width: "14%" },
        { header: "Supplier / Vendor", width: "26%" },
        { header: "Mode", width: "14%", align: "center" },
        { header: "Reference #", width: "20%" },
        { header: "Notes", width: "12%" },
        { header: "Amount", width: "14%", align: "right" },
      ],
      rows: filteredPayments.map((p) => ({
        cells: [
          formatDate(p.payment_date),
          p.suppliers?.name || "Supplier",
          (p.payment_method || "cash").toUpperCase(),
          p.reference_number || "—",
          p.notes || "—",
          formatPrice(p.amount),
        ],
      })),
      summaryRows: [
        {
          label: "Total Payments Disbursed",
          value: formatPrice(totalFilteredPaid),
          isBold: true,
          isHighlight: true,
        },
        {
          label: "Total Remaining Supplier Outstanding",
          value: formatPrice(totalOutstanding),
        },
      ],
      signatories: ["Accounts Clerk", "Store Proprietor"],
    });
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Top Page Title Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="admin-page-title">Supplier Payments</h1>
            <span className="rounded bg-[#1a365d] px-2 py-0.5 font-mono text-[11px] font-bold text-amber-300">
              F5 : PAYMENT VOUCHER
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-gray-600">
            Tally-style payment entry grid — settle bills or pay on account, and edit existing vouchers in tab
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/admin/suppliers">
            <Button type="button" variant="outline" className="gap-1.5 font-bold">
              <Building2 className="h-4 w-4 text-slate-600" />
              <span>Supplier Ledgers</span>
            </Button>
          </Link>
          <Button
            type="button"
            variant="outline"
            onClick={openEditLookup}
            className="gap-1.5 font-bold"
          >
            <FileEdit className="h-4 w-4 text-amber-600" />
            <span>Edit Payment (Alt+G)</span>
          </Button>
          {filteredPayments.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={printPaymentsRegister}
              className="gap-1.5 font-bold"
            >
              <Printer className="h-4 w-4 text-emerald-600" />
              <span>Print Register</span>
            </Button>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="admin-card p-3.5 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-500">Total Payables Due</p>
            <p className="mt-0.5 text-lg font-black text-amber-700 font-mono">
              {formatPrice(totalOutstanding)}
            </p>
          </div>
          <Wallet className="h-6 w-6 text-amber-500/80" />
        </div>
        <div className="admin-card p-3.5 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-500">Suppliers With Dues</p>
            <p className="mt-0.5 text-lg font-black text-slate-900">
              {dueSuppliersCount}{" "}
              <span className="text-xs font-medium text-slate-500">of {suppliers.length}</span>
            </p>
          </div>
          <Building2 className="h-6 w-6 text-blue-500/80" />
        </div>
        <div className="admin-card p-3.5 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-500">Recorded Payments Shown</p>
            <p className="mt-0.5 text-lg font-black text-emerald-700 font-mono">
              {formatPrice(totalFilteredPaid)}
            </p>
          </div>
          <Banknote className="h-6 w-6 text-emerald-500/80" />
        </div>
      </div>

      {/* TALLY F5 PAYMENT VOUCHER GRID */}
      <div
        ref={voucherRef}
        className="flex flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#fffef7] shadow-md"
      >
        {/* Tally Top Dark Title Ribbon */}
        <header className="flex flex-wrap items-center justify-between gap-2 bg-[#1a365d] px-4 py-2 text-white">
          <div className="flex items-center gap-2.5">
            <span className="rounded bg-amber-400 px-2 py-0.5 font-mono text-xs font-black text-slate-950">
              Payment (F5)
            </span>
            <h2 className="text-sm sm:text-base font-bold tracking-wide">
              {editingPaymentId
                ? `Edit Payment Voucher (${editingRefLabel || ""})`
                : "Supplier Payment Voucher Grid"}
            </h2>
            {editingPaymentId && (
              <span className="rounded bg-emerald-400 px-2 py-0.5 text-[10px] font-black text-slate-950">
                EDITING IN TAB
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {lastReceipt && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  printSupplierPaymentReceipt(lastReceipt.payment, lastReceipt.supplier)
                }
                className="h-7 text-xs border-emerald-400/60 bg-emerald-950/60 text-emerald-200 hover:bg-emerald-800 hover:text-white gap-1"
              >
                <Printer className="h-3 w-3" />
                <span>Reprint Last ({formatPrice(lastReceipt.payment.amount)})</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={openEditLookup}
              className="h-7 text-xs border-slate-500 bg-slate-800/80 text-slate-200 hover:bg-slate-700 hover:text-white"
            >
              <FileEdit className="mr-1 h-3.5 w-3.5 text-amber-300" />
              Edit Voucher (Alt+G)
            </Button>
            {editingPaymentId && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={resetVoucher}
                className="h-7 text-xs border-rose-400 bg-rose-700 text-white hover:bg-rose-800"
              >
                <X className="mr-1 h-3.5 w-3.5" />
                Cancel Edit
              </Button>
            )}
          </div>
        </header>

        {/* Tally Voucher Header Controls (Account Credit + Date + Voucher Info) */}
        <div className="grid gap-3 border-b border-amber-200/80 bg-[#f6f1d9] px-4 py-2.5 sm:grid-cols-12 items-center text-xs">
          <div className="sm:col-span-5 flex items-center gap-2">
            <span className="font-bold text-slate-700 shrink-0 w-24">Account (Cr):</span>
            <select
              value={accountMode}
              onChange={(e) =>
                setAccountMode(
                  e.target.value as "cash" | "upi" | "bank_transfer" | "cheque"
                )
              }
              className="h-8 flex-1 rounded border border-amber-300 bg-white px-2.5 text-xs font-bold text-slate-900 focus:border-[#1a365d] focus:outline-none"
            >
              <option value="cash">Cash-in-Hand (Cash)</option>
              <option value="upi">UPI / Bank QR</option>
              <option value="bank_transfer">Bank Account (NEFT / IMPS / RTGS)</option>
              <option value="cheque">Bank Cheque Issue</option>
            </select>
          </div>

          <div className="sm:col-span-4 flex items-center gap-2">
            <span className="font-bold text-slate-700 shrink-0">Payment Date:</span>
            <input
              type="date"
              value={voucherDate}
              onChange={(e) => setVoucherDate(e.target.value)}
              className="h-8 rounded border border-amber-300 bg-white px-2 font-mono text-xs font-bold text-slate-900 focus:border-[#1a365d] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-3 flex items-center justify-end gap-2 text-[11px] font-bold text-[#1a365d]">
            <span>Voucher Mode:</span>
            <span className="rounded border border-[#1a365d]/30 bg-white px-2 py-0.5 font-mono">
              {editingPaymentId ? "Alter Voucher" : "Single / Multi Entry"}
            </span>
          </div>
        </div>

        {/* Tally Particulars Grid */}
        <div className="overflow-x-auto bg-white">
          <table className="w-full min-w-[920px] border-collapse text-xs">
            <thead>
              <tr className="border-b-2 border-[#1a365d] bg-[#edf2f7] text-[11px] font-extrabold uppercase tracking-wider text-[#1a365d]">
                <th className="w-9 border-r border-slate-300 px-2 py-2 text-center">#</th>
                <th className="min-w-[230px] border-r border-slate-300 px-2 py-2 text-left">
                  Particulars — Supplier / Party (Dr)
                </th>
                <th className="w-28 border-r border-slate-300 px-2 py-2 text-right">
                  Cur Bal (Due)
                </th>
                <th className="min-w-[210px] border-r border-slate-300 px-2 py-2 text-left">
                  Agst Ref (Purchase Bill / On Account)
                </th>
                <th className="w-40 border-r border-slate-300 px-2 py-2 text-left">
                  Ref # (UTR / Chq)
                </th>
                <th className="w-44 border-r border-slate-300 px-2 py-2 text-left">
                  Remarks / Narration
                </th>
                <th className="w-36 border-r border-slate-300 px-2 py-2 text-right bg-emerald-50/70">
                  Amount (₹)
                </th>
                <th className="w-9 px-1 py-2 text-center"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                const supp = suppliers.find((s) => s.id === row.supplierId);
                const suppBills = billsBySupplier[row.supplierId] || [];
                const isLoadingSuppBills = Boolean(loadingBillsMap[row.supplierId]);
                const curBal = Number(supp?.outstanding_amount ?? 0);

                return (
                  <tr
                    key={row.id}
                    onClick={() => setActiveRowId(row.id)}
                    className={`border-b border-slate-200 transition-colors ${
                      activeRowId === row.id
                        ? "bg-amber-50/60"
                        : idx % 2 === 1
                        ? "bg-slate-50/40"
                        : "bg-white"
                    }`}
                  >
                    <td className="border-r border-slate-200 px-2 py-1 text-center font-mono text-slate-400">
                      {idx + 1}
                    </td>

                    <td className="border-r border-slate-200 px-1 py-0.5">
                      <select
                        value={row.supplierId}
                        onFocus={() => setActiveRowId(row.id)}
                        onChange={(e) => handleRowSupplierSelect(row.id, e.target.value)}
                        className="h-8 w-full border-0 bg-transparent px-1 text-xs sm:text-sm font-semibold text-slate-900 focus:bg-amber-50 focus:outline-none"
                      >
                        <option value="">Select Supplier Ledger...</option>
                        {suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                            {Number(s.outstanding_amount || 0) > 0
                              ? ` (Due: ${formatPrice(s.outstanding_amount)})`
                              : " (Settled)"}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="border-r border-slate-200 px-2 py-1 text-right font-mono tabular-nums">
                      {supp ? (
                        <span
                          className={
                            curBal > 0 ? "font-bold text-amber-800" : "text-emerald-700 font-semibold"
                          }
                        >
                          {formatPrice(curBal)}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>

                    <td className="border-r border-slate-200 px-1 py-0.5">
                      <select
                        value={row.purchaseBillId}
                        disabled={!row.supplierId || isLoadingSuppBills}
                        onFocus={() => setActiveRowId(row.id)}
                        onChange={(e) =>
                          handleRowBillSelect(row.id, row.supplierId, e.target.value)
                        }
                        className="h-8 w-full border-0 bg-transparent px-1 text-xs text-slate-800 focus:bg-amber-50 focus:outline-none disabled:text-slate-400"
                      >
                        <option value="">
                          {isLoadingSuppBills ? "Loading bills..." : "On Account (General Due)"}
                        </option>
                        {suppBills.map((b) => (
                          <option key={b.id} value={b.id}>
                            Agst #{b.bill_number} ({formatDate(b.invoice_date)}) — Due:{" "}
                            {formatPrice(b.pendingAmount)} {b.isFullySettled ? "✓" : ""}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="border-r border-slate-200 px-0 py-0.5">
                      <input
                        id={`pay-ref-${row.id}`}
                        type="text"
                        value={row.referenceNumber}
                        placeholder="Bill # / UTR / Cheque"
                        onFocus={() => setActiveRowId(row.id)}
                        onChange={(e) =>
                          updateRow(row.id, { referenceNumber: e.target.value })
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            focusCell(`pay-amt-${row.id}`);
                          }
                        }}
                        className={voucherCellClass("font-mono")}
                      />
                    </td>

                    <td className="border-r border-slate-200 px-0 py-0.5">
                      <input
                        type="text"
                        value={row.notes}
                        placeholder="Remarks..."
                        onFocus={() => setActiveRowId(row.id)}
                        onChange={(e) => updateRow(row.id, { notes: e.target.value })}
                        className={voucherCellClass()}
                      />
                    </td>

                    <td className="border-r border-slate-200 px-0 py-0.5 bg-emerald-50/40">
                      <input
                        id={`pay-amt-${row.id}`}
                        type="number"
                        step="0.01"
                        min={0}
                        value={row.amount || ""}
                        placeholder="0.00"
                        onFocus={() => setActiveRowId(row.id)}
                        onChange={(e) =>
                          updateRow(row.id, { amount: Math.max(0, Number(e.target.value) || 0) })
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const nextRow = rows[idx + 1];
                            if (nextRow) {
                              setActiveRowId(nextRow.id);
                            } else if (!editingPaymentId) {
                              const created = newVoucherRow();
                              setRows((prev) => [...prev, created]);
                              setActiveRowId(created.id);
                            }
                          }
                        }}
                        className={voucherCellClass(
                          "text-right font-mono font-black text-emerald-900 tabular-nums focus:bg-emerald-100"
                        )}
                      />
                    </td>

                    <td className="px-1 py-0.5 text-center">
                      {rows.length > 1 && row.supplierId && !editingPaymentId ? (
                        <button
                          type="button"
                          onClick={() =>
                            setRows((prev) => {
                              const next = prev.filter((x) => x.id !== row.id);
                              return next.length > 0 ? next : [newVoucherRow()];
                            })
                          }
                          className="rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Remove row"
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

        {/* Pending Bill Quick-Pick Chips for Active Supplier Row */}
        {activeRow && activeSupplier && (
          <div className="flex flex-wrap items-center gap-2 border-t border-amber-200 bg-amber-50/70 px-4 py-2 text-xs">
            <span className="font-bold text-slate-700">
              {activeSupplier.name} Quick Fill:
            </span>
            {Number(activeSupplier.outstanding_amount || 0) > 0 && (
              <button
                type="button"
                onClick={() =>
                  updateRow(activeRow.id, {
                    purchaseBillId: "",
                    amount: Number(activeSupplier.outstanding_amount),
                    notes: "Full outstanding balance settlement",
                  })
                }
                className="rounded border border-emerald-300 bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
              >
                Full Due ({formatPrice(activeSupplier.outstanding_amount)})
              </button>
            )}
            {activeSupplierBills.slice(0, 5).map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() =>
                  handleRowBillSelect(activeRow.id, activeSupplier.id, b.id)
                }
                className={`rounded border px-2 py-0.5 text-[11px] font-semibold transition cursor-pointer ${
                  activeRow.purchaseBillId === b.id
                    ? "border-[#1a365d] bg-[#1a365d] text-white"
                    : "border-amber-300 bg-white text-slate-800 hover:bg-amber-100"
                }`}
              >
                #{b.bill_number} ({formatPrice(b.pendingAmount)})
              </button>
            ))}
            {!editingPaymentId && (
              <button
                type="button"
                onClick={() => {
                  const created = newVoucherRow();
                  setRows((prev) => [...prev, created]);
                  setActiveRowId(created.id);
                }}
                className="ml-auto inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>Add Row</span>
              </button>
            )}
          </div>
        )}

        {/* Tally Narration & Totals Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-300 bg-[#f6f1d9] px-4 py-3">
          <div className="flex-1 min-w-[240px] max-w-xl">
            <label className="text-[11px] font-bold text-slate-700 block mb-0.5">
              Voucher Narration
            </label>
            <input
              type="text"
              value={voucherNarration}
              onChange={(e) => setVoucherNarration(e.target.value)}
              placeholder="Being amount paid towards supplier purchase bill(s)..."
              className="h-8 w-full rounded border border-amber-300 bg-white px-2.5 text-xs text-slate-800 focus:border-[#1a365d] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="text-right">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                Voucher Total ({filledRows.length}{" "}
                {filledRows.length === 1 ? "entry" : "entries"})
              </span>
              <span className="font-mono text-xl font-black text-[#1a365d]">
                {formatPrice(voucherTotal)}
              </span>
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={saving || filledRows.length === 0}
              onClick={() => void handleSaveVoucher(false)}
              className="h-9 border-slate-400 bg-white font-bold text-xs text-slate-800 hover:bg-slate-100 cursor-pointer"
            >
              {editingPaymentId ? "Update Only" : "Save Only"}
            </Button>

            <Button
              type="button"
              loading={saving}
              disabled={saving || filledRows.length === 0}
              onClick={() => void handleSaveVoucher(true)}
              className={`h-9 font-extrabold text-xs gap-1.5 shadow-sm cursor-pointer ${
                editingPaymentId
                  ? "bg-amber-600 hover:bg-amber-700 text-white"
                  : "bg-emerald-700 hover:bg-emerald-800 text-white"
              }`}
            >
              <Receipt className="h-4 w-4" />
              <span>
                {editingPaymentId ? "Update & Print Receipt" : "Save & Print Receipt"}
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* PAYMENT HISTORY & RECEIPTS REGISTER */}
      <div className="admin-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">
            Payment Vouchers &amp; Receipts ({filteredPayments.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterSupplierId}
              onChange={(e) => setFilterSupplierId(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-emerald-600 focus:outline-none"
            >
              <option value="">All Suppliers</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ref # / mode / supplier..."
                className="h-9 w-56 rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 text-xs focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <ResponsiveTable
          loading={loading}
          data={filteredPayments}
          keyExtractor={(p) => p.id}
          emptyMessage="No supplier payments recorded yet."
          columns={[
            {
              key: "date",
              header: "Date",
              cell: (p) => formatDate(p.payment_date),
            },
            {
              key: "supplier",
              header: "Supplier",
              mobilePrimary: true,
              cell: (p) => (
                <span className="font-semibold text-slate-900">
                  {p.suppliers?.name || "Supplier"}
                </span>
              ),
            },
            {
              key: "mode",
              header: "Mode",
              cell: (p) => (
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold uppercase text-slate-700">
                  {p.payment_method || "cash"}
                </span>
              ),
            },
            {
              key: "ref",
              header: "Reference / Notes",
              cell: (p) => (
                <div className="text-xs">
                  <span className="font-mono font-medium text-slate-800">
                    {p.reference_number || "—"}
                  </span>
                  {p.notes && (
                    <span className="block text-[11px] text-slate-500">{p.notes}</span>
                  )}
                </div>
              ),
            },
            {
              key: "amount",
              header: "Amount Paid",
              cell: (p) => (
                <span className="font-mono font-bold text-emerald-700">
                  {formatPrice(p.amount)}
                </span>
              ),
            },
          ]}
          actions={(p) => {
            const supp =
              suppliers.find((s) => s.id === p.supplier_id) ||
              (p.suppliers
                ? {
                    name: p.suppliers.name,
                    mobile: p.suppliers.mobile ?? null,
                    gst_number: p.suppliers.gst_number ?? null,
                    address: p.suppliers.address ?? null,
                    outstanding_amount: Number(p.suppliers.outstanding_amount ?? 0),
                  }
                : null);

            return (
              <>
                <ActionButton
                  icon={Pencil}
                  label="Edit Payment"
                  onClick={() => void loadPaymentIntoVoucher(p)}
                />
                <ActionButton
                  icon={Printer}
                  label="Print Receipt"
                  onClick={() =>
                    printSupplierPaymentReceipt(
                      p,
                      supp,
                      supp ? Number(supp.outstanding_amount ?? 0) : 0
                    )
                  }
                  variant="primary"
                />
                <ActionButton
                  icon={Trash2}
                  label="Delete Receipt"
                  onClick={() => void handleDeletePayment(p.id, Number(p.amount))}
                  variant="danger"
                />
              </>
            );
          }}
        />
      </div>

      {/* EDIT PAYMENT LOOKUP MODAL (Alt+G) */}
      {showEditLookupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <FileEdit className="h-5 w-5 text-amber-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Open Payment Voucher to Edit
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Search supplier name, bill ref, or amount (loads into Tally grid)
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

            <form onSubmit={handleFindPaymentToEdit} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={editLookupInputRef}
                  type="text"
                  value={editLookupQuery}
                  onChange={(e) => {
                    setEditLookupQuery(e.target.value);
                    setEditLookupError("");
                  }}
                  placeholder="Supplier name, ref #, or amount..."
                  className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm font-semibold text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  autoFocus
                />
              </div>
              <Button type="submit">Find</Button>
            </form>

            {editLookupError && (
              <p className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">
                {editLookupError}
              </p>
            )}

            {editLookupMatches.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Matching Vouchers ({editLookupMatches.length}) — ↑/↓ &amp; Enter to edit
                </p>
                <div className="max-h-56 overflow-y-auto divide-y rounded-xl border border-slate-200">
                  {editLookupMatches.map((m, idx) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => void loadPaymentIntoVoucher(m)}
                      className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-xs transition ${
                        idx === editLookupIndex
                          ? "bg-amber-50 ring-1 ring-inset ring-amber-400"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          {m.suppliers?.name || "Supplier"}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {formatDate(m.payment_date)} · {m.reference_number || m.payment_method}
                        </p>
                      </div>
                      <span className="ml-3 font-mono font-bold text-emerald-700 shrink-0">
                        {formatPrice(m.amount)}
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
