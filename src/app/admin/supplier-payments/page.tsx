"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Banknote,
  Building2,
  Calendar,
  CheckCircle2,
  FileEdit,
  FileText,
  Hash,
  Pencil,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supplierService } from "@/services/erp";
import type { SupplierPayment, SupplierWithStats } from "@/types/erp";
import { APP_NAME } from "@/lib/constants";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { Button } from "@/components/ui/button";
import { ResponsiveTable } from "@/components/admin/responsive-table";
import { ActionButton } from "@/components/admin/action-button";
import { formatDateOnly, formatPrice } from "@/utils/format";
import { printSystematicDocument } from "@/utils/document-print";
import { numberToIndianWords } from "@/utils/agency-invoice-print";
import {
  generatePhysicalSupplierReceiptSlipDocument,
  parseSupplierReceiptMeta,
  printPhysicalSupplierReceiptSlip,
  printSupplierPaymentBothReceipts,
  printSupplierPaymentReceipt,
  serializeSupplierReceiptNotes,
  serializeSupplierReceiptReference,
  type SupplierReceiptPaymentInput,
} from "@/utils/supplier-payment-receipt";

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

type PaymentMode = "cash" | "cheque" | "upi" | "bank_transfer";

interface ReceiptFormState {
  supplierId: string;
  receiptNo: string;
  paymentDate: string;
  paidBy: string;
  amount: string;
  paymentMethod: PaymentMode;
  instrumentNo: string;
  purchaseBillId: string;
  billNo: string;
  billDate: string;
  remarks: string;
}

function createInitialForm(storeName: string): ReceiptFormState {
  return {
    supplierId: "",
    receiptNo: "",
    paymentDate: new Date().toISOString().slice(0, 10),
    paidBy: storeName,
    amount: "",
    paymentMethod: "cash",
    instrumentNo: "Cash",
    purchaseBillId: "",
    billNo: "",
    billDate: "",
    remarks: "",
  };
}

export default function SupplierPaymentsPage() {
  const { settings } = useStoreSettings();
  const defaultStoreName = settings?.store_name || APP_NAME;

  const [suppliers, setSuppliers] = useState<SupplierWithStats[]>([]);
  const [payments, setPayments] = useState<PaymentWithSupplier[]>([]);
  const [supplierBills, setSupplierBills] = useState<SupplierBillWithBalance[]>([]);
  const [loadingBills, setLoadingBills] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<ReceiptFormState>(() =>
    createInitialForm(APP_NAME)
  );

  useEffect(() => {
    if (!settings?.store_name) return;
    setForm((prev) =>
      !prev.paidBy || prev.paidBy === APP_NAME
        ? { ...prev, paidBy: settings.store_name }
        : prev
    );
  }, [settings?.store_name]);

  // In-Tab Edit Mode State
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [editingOriginalAmount, setEditingOriginalAmount] = useState<number>(0);
  const [editingOriginalSupplierId, setEditingOriginalSupplierId] = useState<string>("");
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

  const formCardRef = useRef<HTMLDivElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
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

  const fetchSupplierBills = async (supplierId: string) => {
    if (!supplierId) {
      setSupplierBills([]);
      return;
    }
    setLoadingBills(true);
    try {
      const bills = await supplierService.getSupplierBillsWithBalances(supplierId);
      setSupplierBills(bills);
    } catch {
      setSupplierBills([]);
    } finally {
      setLoadingBills(false);
    }
  };

  const resetForm = () => {
    setEditingPaymentId(null);
    setEditingOriginalAmount(0);
    setEditingOriginalSupplierId("");
    setForm(createInitialForm(defaultStoreName));
    setSupplierBills([]);
  };

  const handleSupplierSelect = (supplierId: string) => {
    const supp = suppliers.find((s) => s.id === supplierId);
    const due =
      supp && Number(supp.outstanding_amount || 0) > 0
        ? String(supp.outstanding_amount)
        : "";
    setForm((prev) => ({
      ...prev,
      supplierId,
      purchaseBillId: "",
      billNo: "",
      billDate: "",
      amount: editingPaymentId ? prev.amount : due,
    }));
    void fetchSupplierBills(supplierId);
  };

  const handleBillDropdownSelect = (billId: string) => {
    if (!billId) {
      const supp = suppliers.find((s) => s.id === form.supplierId);
      setForm((prev) => ({
        ...prev,
        purchaseBillId: "",
        billNo: "",
        billDate: "",
        amount:
          !editingPaymentId && supp && Number(supp.outstanding_amount || 0) > 0
            ? String(supp.outstanding_amount)
            : prev.amount,
      }));
      return;
    }

    const bill = supplierBills.find((b) => b.id === billId);
    if (!bill) return;
    const amt = bill.pendingAmount > 0 ? bill.pendingAmount : Number(bill.total_amount);
    setForm((prev) => ({
      ...prev,
      purchaseBillId: bill.id,
      billNo: bill.bill_number,
      billDate: bill.invoice_date ? String(bill.invoice_date).slice(0, 10) : "",
      amount: String(amt),
    }));
  };

  const handleModeChange = (mode: PaymentMode) => {
    setForm((prev) => {
      const wasDefaultCash = prev.instrumentNo === "Cash" || prev.instrumentNo === "";
      return {
        ...prev,
        paymentMethod: mode,
        instrumentNo:
          mode === "cash"
            ? wasDefaultCash || prev.instrumentNo === "UPI" || prev.instrumentNo === "NEFT"
              ? "Cash"
              : prev.instrumentNo
            : prev.instrumentNo === "Cash"
            ? ""
            : prev.instrumentNo,
      };
    });
  };

  const loadPaymentIntoForm = async (payment: PaymentWithSupplier) => {
    const parsed = parseSupplierReceiptMeta(payment);
    const mode: PaymentMode =
      payment.payment_method === "cash" ||
      payment.payment_method === "cheque" ||
      payment.payment_method === "upi" ||
      payment.payment_method === "bank_transfer"
        ? payment.payment_method
        : "cash";

    setEditingPaymentId(payment.id);
    setEditingOriginalAmount(Number(payment.amount) || 0);
    setEditingOriginalSupplierId(payment.supplier_id);

    setForm({
      supplierId: payment.supplier_id,
      receiptNo: parsed.receiptNo,
      paymentDate: payment.payment_date
        ? String(payment.payment_date).slice(0, 10)
        : new Date().toISOString().slice(0, 10),
      paidBy: parsed.paidBy || defaultStoreName,
      amount: String(Number(payment.amount) || 0),
      paymentMethod: mode,
      instrumentNo: parsed.instrumentNo || (mode === "cash" ? "Cash" : ""),
      purchaseBillId: payment.purchase_bill_id || "",
      billNo: parsed.billNo,
      billDate: parsed.billDate,
      remarks: parsed.remarks,
    });

    setShowEditLookupModal(false);
    await fetchSupplierBills(payment.supplier_id);

    toast.success(
      `Loaded Receipt ${parsed.receiptNo ? `#${parsed.receiptNo} ` : ""}(${
        payment.suppliers?.name || "Supplier"
      }) for editing`
    );

    setTimeout(() => {
      formCardRef.current?.scrollIntoView({ behavior: "smooth" });
      amountInputRef.current?.focus();
      amountInputRef.current?.select();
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
      setEditLookupError("Enter receipt #, bill #, supplier name, or amount.");
      return;
    }

    const matches = payments.filter((p) => {
      const hay = `${p.suppliers?.name || ""} ${p.reference_number || ""} ${p.amount} ${p.payment_method || ""} ${p.notes || ""}`.toLowerCase();
      return hay.includes(q);
    });

    if (matches.length === 0) {
      setEditLookupMatches([]);
      setEditLookupError(`No payment receipt matched "${editLookupQuery.trim()}".`);
      return;
    }
    if (matches.length === 1) {
      void loadPaymentIntoForm(matches[0]);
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
            if (chosen) void loadPaymentIntoForm(chosen);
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

  const numericAmount = Math.max(0, Number(form.amount) || 0);
  const amountInWords = numberToIndianWords(numericAmount);
  const selectedSupplier = suppliers.find((s) => s.id === form.supplierId);
  const unpaidSupplierBills = supplierBills.filter((b) => !b.isFullySettled);

  const currentSupplierDue = Number(selectedSupplier?.outstanding_amount ?? 0);
  const effectiveBeforeEdit =
    editingPaymentId && editingOriginalSupplierId === form.supplierId
      ? currentSupplierDue + editingOriginalAmount
      : currentSupplierDue;
  const projectedBalanceAfter = Math.max(0, effectiveBeforeEdit - numericAmount);

  // Build exact payment object shared between the Live Preview iframe and Printed Slip
  const livePreviewPayment: SupplierReceiptPaymentInput = useMemo(() => {
    const ref = serializeSupplierReceiptReference({
      receiptNo: form.receiptNo,
      billNo: form.billNo,
    });
    const notes = serializeSupplierReceiptNotes({
      receiptNo: form.receiptNo,
      paidBy: form.paidBy,
      instrumentNo:
        form.instrumentNo ||
        (form.paymentMethod === "cash" ? "Cash" : form.paymentMethod.toUpperCase()),
      billNo: form.billNo,
      billDate: form.billDate,
      remarks: form.remarks,
    });
    return {
      amount: numericAmount,
      payment_method: form.paymentMethod,
      payment_date: form.paymentDate,
      reference_number: ref,
      notes,
      purchase_bill_id: form.purchaseBillId || null,
    };
  }, [form, numericAmount]);

  const liveSlipHtml = useMemo(() => {
    return generatePhysicalSupplierReceiptSlipDocument(
      livePreviewPayment,
      selectedSupplier ?? {
        name: "SUPPLIER / AGENCY NAME",
        address: "Supplier address will appear here",
        mobile: "",
        outstanding_amount: 0,
      }
    );
  }, [livePreviewPayment, selectedSupplier]);

  const handleSavePayment = async (
    printMode: "none" | "slip" | "voucher" | "both"
  ) => {
    if (!form.supplierId) {
      toast.error("Please select the Supplier / Agency");
      return;
    }
    if (numericAmount <= 0) {
      toast.error("Please enter payment amount (Rs.) greater than 0");
      amountInputRef.current?.focus();
      return;
    }

    const referenceNumber = serializeSupplierReceiptReference({
      receiptNo: form.receiptNo,
      billNo: form.billNo,
    });
    const structuredNotes = serializeSupplierReceiptNotes({
      receiptNo: form.receiptNo,
      paidBy: form.paidBy,
      instrumentNo:
        form.instrumentNo ||
        (form.paymentMethod === "cash" ? "Cash" : form.paymentMethod.toUpperCase()),
      billNo: form.billNo,
      billDate: form.billDate,
      remarks: form.remarks,
    });

    setSaving(true);
    try {
      let savedPayment: SupplierPayment;
      if (editingPaymentId) {
        savedPayment = await supplierService.updatePayment({
          paymentId: editingPaymentId,
          supplierId: form.supplierId,
          amount: numericAmount,
          paymentMethod: form.paymentMethod,
          paymentDate: form.paymentDate,
          referenceNumber,
          notes: structuredNotes,
          purchaseBillId: form.purchaseBillId || null,
        });
        toast.success(`Payment Receipt updated (${formatPrice(numericAmount)})`);
      } else {
        savedPayment = await supplierService.recordPayment({
          supplierId: form.supplierId,
          amount: numericAmount,
          paymentMethod: form.paymentMethod,
          paymentDate: form.paymentDate,
          referenceNumber: referenceNumber || undefined,
          notes: structuredNotes || undefined,
          purchaseBillId: form.purchaseBillId || undefined,
        });
        toast.success(`Saved Payment Receipt of ${formatPrice(numericAmount)}`);
      }

      if (selectedSupplier) {
        if (printMode === "slip") {
          printPhysicalSupplierReceiptSlip(savedPayment, selectedSupplier);
        } else if (printMode === "voucher") {
          printSupplierPaymentReceipt(
            savedPayment,
            selectedSupplier,
            projectedBalanceAfter
          );
        } else if (printMode === "both") {
          printSupplierPaymentBothReceipts(
            savedPayment,
            selectedSupplier,
            projectedBalanceAfter
          );
        }

        setLastReceipt({
          payment: savedPayment as PaymentWithSupplier,
          supplier: selectedSupplier,
        });
      }

      resetForm();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save payment receipt");
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePayment = async (paymentId?: string, amount?: number) => {
    if (!paymentId) return;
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
      if (editingPaymentId === paymentId) resetForm();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete receipt");
    }
  };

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
      docTitle: "SUPPLIER PAYMENTS RECEIPT REGISTER",
      docBadge: "ACCOUNTS PAYMENT AUDIT",
      docNumber: `SUPP-PAY-${new Date().toISOString().slice(0, 10)}`,
      metadata: [
        { label: "Total Receipts", value: filteredPayments.length },
        { label: "Total Paid", value: formatPrice(totalFilteredPaid) },
        { label: "Remaining Payables", value: formatPrice(totalOutstanding) },
      ],
      columns: [
        { header: "Date", width: "13%" },
        { header: "Supplier / Agency", width: "24%" },
        { header: "Receipt #", width: "12%" },
        { header: "Bill #", width: "14%" },
        { header: "Cash / Chq No.", width: "21%" },
        { header: "Amount", width: "16%", align: "right" },
      ],
      rows: filteredPayments.map((p) => {
        const meta = parseSupplierReceiptMeta(p);
        return {
          cells: [
            formatDateOnly(p.payment_date),
            p.suppliers?.name || "Supplier",
            meta.receiptNo || "—",
            meta.billNo || "On Account",
            meta.instrumentNo || (p.payment_method || "cash").toUpperCase(),
            formatPrice(p.amount),
          ],
        };
      }),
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
    <div className="space-y-6 pb-12">
      {/* Top Page Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="admin-page-title">Supplier Payments</h1>
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
              Receipt Voucher
            </span>
          </div>
          <p className="mt-1 text-sm text-gray-600">
            Record one supplier payment receipt at a time with clean fields, identical live slip preview &amp; printable formats for both receipts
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
            <span>Edit Receipt (Alt+G)</span>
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

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="admin-card p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase text-slate-500">Total Payables Due</p>
            <p className="mt-1 text-xl font-black text-amber-700 font-mono">
              {formatPrice(totalOutstanding)}
            </p>
          </div>
          <Wallet className="h-7 w-7 text-amber-500/80" />
        </div>
        <div className="admin-card p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase text-slate-500">Suppliers With Dues</p>
            <p className="mt-1 text-xl font-black text-slate-900">
              {dueSuppliersCount}{" "}
              <span className="text-xs font-medium text-slate-500">of {suppliers.length}</span>
            </p>
          </div>
          <Building2 className="h-7 w-7 text-blue-500/80" />
        </div>
        <div className="admin-card p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase text-slate-500">Total Recorded Payments</p>
            <p className="mt-1 text-xl font-black text-emerald-700 font-mono">
              {formatPrice(totalFilteredPaid)}
            </p>
          </div>
          <Banknote className="h-7 w-7 text-emerald-500/80" />
        </div>
      </div>

      {/* MAIN 2-COLUMN WORKSPACE: ROOMY CLEAN RECEIPT ENTRY FORM (LEFT) + IDENTICAL LIVE PRINTABLE RECEIPT SLIP PREVIEW (RIGHT) */}
      <div ref={formCardRef} className="grid gap-6 xl:grid-cols-12 items-start">
        {/* LEFT: Clean Roomy Receipt Entry Card */}
        <div className="xl:col-span-7 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div
            className={`flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-white ${
              editingPaymentId ? "bg-amber-700" : "bg-[#1a365d]"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Receipt className="h-5 w-5 text-amber-300 shrink-0" />
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {editingPaymentId
                    ? `Edit Supplier Receipt ${form.receiptNo ? `#${form.receiptNo}` : ""}`
                    : "Record Supplier Payment Receipt"}
                </h2>
                <p className="text-[11px] text-white/80">
                  Enter details matching your physical supplier payment slip
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {lastReceipt && !editingPaymentId && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    printSupplierPaymentBothReceipts(
                      lastReceipt.payment,
                      lastReceipt.supplier
                    )
                  }
                  className="h-8 border-emerald-300/50 bg-emerald-950/40 text-xs font-semibold text-emerald-100 hover:bg-emerald-800 hover:text-white gap-1"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print Last (Both)</span>
                </Button>
              )}
              {(editingPaymentId || form.supplierId || form.amount || form.receiptNo) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={resetForm}
                  className="h-8 border-white/30 bg-white/10 text-xs font-semibold text-white hover:bg-white/20 gap-1"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{editingPaymentId ? "Cancel Edit" : "Clear"}</span>
                </Button>
              )}
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            {/* Section 1: Agency + Receipt No + Receipt Date */}
            <div className="grid gap-4 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Building2 className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Supplier / Agency Name *</span>
                </label>
                <select
                  value={form.supplierId}
                  onChange={(e) => handleSupplierSelect(e.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  required
                >
                  <option value="">Choose supplier / agency...</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}{" "}
                      {Number(s.outstanding_amount || 0) > 0
                        ? `(Due: ${formatPrice(s.outstanding_amount)})`
                        : "(Settled)"}
                    </option>
                  ))}
                </select>
                {selectedSupplier && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    {selectedSupplier.mobile && <span>Mob: {selectedSupplier.mobile}</span>}
                    <span className="font-bold text-amber-700">
                      Current Due: {formatPrice(currentSupplierDue)}
                    </span>
                  </div>
                )}
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Hash className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Receipt No.</span>
                </label>
                <input
                  type="text"
                  value={form.receiptNo}
                  onChange={(e) => setForm({ ...form, receiptNo: e.target.value })}
                  placeholder="e.g. 4184"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm font-bold text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Calendar className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Receipt Date *</span>
                </label>
                <input
                  type="date"
                  value={form.paymentDate}
                  onChange={(e) => setForm({ ...form, paymentDate: e.target.value })}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            {/* Section 2: Received With Thanks From + Amount Rs. + Mode */}
            <div className="grid gap-4 sm:grid-cols-12 items-start">
              <div className="sm:col-span-5">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <UserCheck className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Received With Thanks From</span>
                </label>
                <input
                  type="text"
                  value={form.paidBy}
                  onChange={(e) => setForm({ ...form, paidBy: e.target.value })}
                  placeholder="e.g. Odhavram General Store"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="mb-1.5 block text-xs font-bold text-emerald-800">
                  Amount Paid — Rs. (₹) *
                </label>
                <input
                  ref={amountInputRef}
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  placeholder="4496"
                  className="h-11 w-full rounded-xl border-2 border-emerald-500 bg-emerald-50/60 px-3 font-mono text-lg font-black text-emerald-950 focus:border-emerald-700 focus:bg-white focus:outline-none"
                />
                {selectedSupplier && currentSupplierDue > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          amount: String(effectiveBeforeEdit),
                        }))
                      }
                      className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-200 cursor-pointer"
                    >
                      Full Due ({formatPrice(effectiveBeforeEdit)})
                    </button>
                    {effectiveBeforeEdit > 20 && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            amount: String(Math.round((effectiveBeforeEdit / 2) * 100) / 100),
                          }))
                        }
                        className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                      >
                        50% ({formatPrice(Math.round((effectiveBeforeEdit / 2) * 100) / 100)})
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Payment Mode
                </label>
                <select
                  value={form.paymentMethod}
                  onChange={(e) => handleModeChange(e.target.value as PaymentMode)}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                  <option value="cash">Cash</option>
                  <option value="cheque">Cheque</option>
                  <option value="upi">UPI / QR</option>
                  <option value="bank_transfer">Bank / NEFT</option>
                </select>
              </div>
            </div>

            {/* Live Rupees in Words Box */}
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 px-3.5 py-2.5 text-xs">
              <span className="font-bold uppercase tracking-wide text-indigo-800 mr-2">
                Rupees:
              </span>
              <span className="font-semibold italic text-slate-800">
                {numericAmount > 0 ? amountInWords : "Enter Rs. amount above..."}
              </span>
            </div>

            {/* Section 3: Cash/Cheque No + Select Bill + Manual Bill No & Bill Date */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    Cash / Cheque No. / UTR Reference
                  </label>
                  <input
                    type="text"
                    value={form.instrumentNo}
                    onChange={(e) => setForm({ ...form, instrumentNo: e.target.value })}
                    placeholder={
                      form.paymentMethod === "cash"
                        ? "Cash"
                        : form.paymentMethod === "cheque"
                        ? "e.g. Cheque #482190 (SBI)"
                        : "e.g. UPI / UTR Ref #"
                    }
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-indigo-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-6">
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    Link Purchase Bill (Optional)
                  </label>
                  <select
                    value={form.purchaseBillId}
                    disabled={!form.supplierId || loadingBills}
                    onChange={(e) => handleBillDropdownSelect(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm text-slate-800 focus:border-indigo-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    <option value="">
                      {loadingBills
                        ? "Loading supplier bills..."
                        : "On Account / Paper Bill Entry"}
                    </option>
                    {supplierBills.map((b) => (
                      <option key={b.id} value={b.id}>
                        Bill #{b.bill_number} ({formatDateOnly(b.invoice_date)}) — Due:{" "}
                        {formatPrice(b.pendingAmount)} {b.isFullySettled ? "✓ Paid" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    Bill No.
                  </label>
                  <input
                    type="text"
                    value={form.billNo}
                    onChange={(e) => setForm({ ...form, billNo: e.target.value })}
                    placeholder="Paper or system Bill #"
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    Bill Date
                  </label>
                  <input
                    type="date"
                    value={form.billDate}
                    onChange={(e) => setForm({ ...form, billDate: e.target.value })}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    Collector / Remarks
                  </label>
                  <input
                    type="text"
                    value={form.remarks}
                    onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                    placeholder="Collector sign / note"
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                  />
                </div>
              </div>

              {unpaidSupplierBills.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/80">
                  <span className="text-[11px] font-bold text-slate-500 mr-1">
                    Unpaid Bills:
                  </span>
                  {unpaidSupplierBills.slice(0, 6).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => handleBillDropdownSelect(b.id)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                        form.purchaseBillId === b.id
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-slate-300 bg-white text-slate-700 hover:border-indigo-400 hover:bg-indigo-50"
                      }`}
                    >
                      #{b.bill_number} · {formatPrice(b.pendingAmount)}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Footer Balance Preview & Save + Dual Receipt Print Actions */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4">
              <div className="text-xs space-y-0.5">
                {selectedSupplier ? (
                  <>
                    <div className="text-slate-500">
                      Balance before:{" "}
                      <strong className="text-slate-800">
                        {formatPrice(effectiveBeforeEdit)}
                      </strong>
                    </div>
                    <div className="text-sm font-bold text-slate-900">
                      Remaining due after payment:{" "}
                      <span
                        className={
                          projectedBalanceAfter > 0
                            ? "text-amber-700 font-mono"
                            : "text-emerald-700 font-mono"
                        }
                      >
                        {formatPrice(projectedBalanceAfter)}
                      </span>
                    </div>
                  </>
                ) : (
                  <span className="text-slate-400">
                    Select a supplier to see live balance impact
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => void handleSavePayment("none")}
                  className="h-10 px-3.5 text-xs font-bold cursor-pointer"
                >
                  {editingPaymentId ? "Update Only" : "Save Only"}
                </Button>
                <Button
                  type="button"
                  loading={saving}
                  disabled={saving}
                  onClick={() => void handleSavePayment("slip")}
                  className="h-10 px-4 bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold gap-1.5 cursor-pointer"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  <span>{editingPaymentId ? "Update & Print Slip" : "Save & Print Slip"}</span>
                </Button>
                <Button
                  type="button"
                  loading={saving}
                  disabled={saving}
                  onClick={() => void handleSavePayment("both")}
                  className={`h-10 px-4 text-xs font-extrabold gap-1.5 shadow-sm cursor-pointer ${
                    editingPaymentId
                      ? "bg-amber-600 hover:bg-amber-700 text-white"
                      : "bg-emerald-700 hover:bg-emerald-800 text-white"
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{editingPaymentId ? "Update & Print Both" : "Save & Print Both"}</span>
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT: 100% Identical Live Printable Receipt Preview + Print Both Options */}
        <div className="xl:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-slate-100/90 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700 block">
                  Live Physical Receipt Card Preview
                </span>
                <span className="text-[11px] text-slate-500">
                  Matches printed Receipt Slip &bull; Print Slip, Voucher, or Both
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!selectedSupplier}
                  onClick={() =>
                    printPhysicalSupplierReceiptSlip(livePreviewPayment, selectedSupplier)
                  }
                  className="h-8 bg-white border-indigo-300 text-indigo-800 hover:bg-indigo-50 text-[11px] font-bold gap-1 cursor-pointer"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  <span>Print Slip</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!selectedSupplier}
                  onClick={() =>
                    printSupplierPaymentReceipt(
                      livePreviewPayment,
                      selectedSupplier,
                      projectedBalanceAfter
                    )
                  }
                  className="h-8 bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50 text-[11px] font-bold gap-1 cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Print Voucher</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!selectedSupplier}
                  onClick={() =>
                    printSupplierPaymentBothReceipts(
                      livePreviewPayment,
                      selectedSupplier,
                      projectedBalanceAfter
                    )
                  }
                  className="h-8 bg-[#1a365d] hover:bg-slate-800 text-white text-[11px] font-bold gap-1 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print Both</span>
                </Button>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-md">
              <iframe
                title="Live Supplier Payment Receipt Preview"
                srcDoc={liveSlipHtml}
                sandbox=""
                className="h-[345px] w-full border-0 bg-white"
              />
            </div>
          </div>
        </div>
      </div>

      {/* RECORDED SUPPLIER PAYMENT RECEIPTS TABLE */}
      <div className="admin-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">
            Recorded Supplier Payment Receipts ({filteredPayments.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterSupplierId}
              onChange={(e) => setFilterSupplierId(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-indigo-600 focus:outline-none"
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
                placeholder="Search receipt #, bill #, supplier..."
                className="h-9 w-60 rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 text-xs focus:border-indigo-600 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <ResponsiveTable
          loading={loading}
          data={filteredPayments}
          keyExtractor={(p) => p.id}
          emptyMessage="No supplier payment receipts recorded yet."
          columns={[
            {
              key: "date",
              header: "Receipt Date",
              cell: (p) => formatDateOnly(p.payment_date),
            },
            {
              key: "receiptNo",
              header: "Receipt #",
              cell: (p) => {
                const meta = parseSupplierReceiptMeta(p);
                return (
                  <span className="font-mono font-bold text-indigo-800">
                    {meta.receiptNo ? `#${meta.receiptNo}` : "—"}
                  </span>
                );
              },
            },
            {
              key: "supplier",
              header: "Supplier / Agency",
              mobilePrimary: true,
              cell: (p) => (
                <div>
                  <span className="font-semibold text-slate-900">
                    {p.suppliers?.name || "Supplier"}
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    Paid by: {parseSupplierReceiptMeta(p).paidBy}
                  </span>
                </div>
              ),
            },
            {
              key: "bill",
              header: "Bill No. & Date",
              cell: (p) => {
                const meta = parseSupplierReceiptMeta(p);
                return (
                  <div className="text-xs">
                    <span className="font-mono font-medium text-slate-800">
                      {meta.billNo ? `Bill #${meta.billNo}` : "On Account"}
                    </span>
                    {meta.billDate && (
                      <span className="block text-[11px] text-slate-500">
                        {formatDateOnly(meta.billDate)}
                      </span>
                    )}
                  </div>
                );
              },
            },
            {
              key: "mode",
              header: "Cash / Cheque No.",
              cell: (p) => {
                const meta = parseSupplierReceiptMeta(p);
                return (
                  <div className="text-xs">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold uppercase text-slate-700">
                      {meta.instrumentNo || p.payment_method || "cash"}
                    </span>
                    {meta.remarks && (
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        {meta.remarks}
                      </span>
                    )}
                  </div>
                );
              },
            },
            {
              key: "amount",
              header: "Amount (Rs.)",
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
                  label="Edit Receipt"
                  onClick={() => void loadPaymentIntoForm(p)}
                />
                <ActionButton
                  icon={Receipt}
                  label="Print Live Slip"
                  onClick={() => printPhysicalSupplierReceiptSlip(p, supp)}
                  variant="primary"
                />
                <ActionButton
                  icon={FileText}
                  label="Print Voucher"
                  onClick={() =>
                    printSupplierPaymentReceipt(
                      p,
                      supp,
                      supp ? Number(supp.outstanding_amount ?? 0) : 0
                    )
                  }
                />
                <ActionButton
                  icon={Printer}
                  label="Print Both"
                  onClick={() =>
                    printSupplierPaymentBothReceipts(
                      p,
                      supp,
                      supp ? Number(supp.outstanding_amount ?? 0) : 0
                    )
                  }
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

      {/* EDIT RECEIPT LOOKUP MODAL (Alt+G) */}
      {showEditLookupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <FileEdit className="h-5 w-5 text-amber-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Open Receipt to Edit
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Search by Receipt #, Bill #, Supplier name, or Rs. amount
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
                  placeholder="Receipt #4184, supplier name, or Rs..."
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
                  Matching Receipts ({editLookupMatches.length}) — ↑/↓ &amp; Enter to edit
                </p>
                <div className="max-h-56 overflow-y-auto divide-y rounded-xl border border-slate-200">
                  {editLookupMatches.map((m, idx) => {
                    const meta = parseSupplierReceiptMeta(m);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => void loadPaymentIntoForm(m)}
                        className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-xs transition ${
                          idx === editLookupIndex
                            ? "bg-amber-50 ring-1 ring-inset ring-amber-400"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 truncate">
                            {m.suppliers?.name || "Supplier"}
                            {meta.receiptNo ? ` · #${meta.receiptNo}` : ""}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {formatDateOnly(m.payment_date)} ·{" "}
                            {meta.billNo ? `Bill #${meta.billNo}` : meta.instrumentNo}
                          </p>
                        </div>
                        <span className="ml-3 font-mono font-bold text-emerald-700 shrink-0">
                          {formatPrice(m.amount)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
