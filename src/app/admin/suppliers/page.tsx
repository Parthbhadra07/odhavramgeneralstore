"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Banknote,
  Building2,
  Eye,
  LayoutGrid,
  List,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supplierService } from "@/services/erp";
import type { SupplierWithStats } from "@/types/erp";
import { detectStateFromGstin } from "@/utils/supplier-meta";
import { Button } from "@/components/ui/button";
import { ResponsiveTable } from "@/components/admin/responsive-table";
import { ActionButton } from "@/components/admin/action-button";
import { AdminFab } from "@/components/admin/admin-fab";
import { Modal } from "@/components/admin/modal";
import { formatPrice, formatDate } from "@/utils/format";
import { printSystematicDocument } from "@/utils/document-print";
import { printSupplierPaymentReceipt } from "@/utils/supplier-payment-receipt";

interface SupplierFormState {
  name: string;
  mobile: string;
  alt_mobile: string;
  gst_number: string;
  fssai_number: string;
  state: string;
  state_code: string;
  salesman_name: string;
  salesman_mobile: string;
  email: string;
  address: string;
}

const emptyForm: SupplierFormState = {
  name: "",
  mobile: "",
  alt_mobile: "",
  gst_number: "",
  fssai_number: "",
  state: "Gujarat",
  state_code: "24",
  salesman_name: "",
  salesman_mobile: "",
  email: "",
  address: "",
};

const gridInputClass =
  "h-9 w-full border-0 bg-transparent px-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:bg-amber-50/80";

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<SupplierWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [searchQuery, setSearchQuery] = useState("");
  const [ledgerSupplier, setLedgerSupplier] = useState<SupplierWithStats | null>(null);
  const [ledger, setLedger] = useState<
    {
      date: string;
      type: string;
      reference: string;
      debit: number;
      credit: number;
      paymentId?: string;
      paymentMethod?: string;
      notes?: string | null;
    }[]
  >([]);
  const [form, setForm] = useState<SupplierFormState>(emptyForm);

  const formRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const fetchSuppliers = async () => {
    try {
      const list = await supplierService.listWithStats();
      setSuppliers(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchSuppliers();
  }, []);

  const filteredSuppliers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter((s) =>
      [
        s.name,
        s.mobile,
        s.alt_mobile,
        s.gst_number,
        s.fssai_number,
        s.state,
        s.state_code,
        s.salesman_name,
        s.salesman_mobile,
        s.address,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [suppliers, searchQuery]);

  const openAddForm = () => {
    setEditingId(null);
    setForm(emptyForm);
    setShowForm(true);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth" });
      nameInputRef.current?.focus();
    }, 80);
  };

  const openEditForm = (s: SupplierWithStats) => {
    setEditingId(s.id);
    setForm({
      name: s.name || "",
      mobile: s.mobile || "",
      alt_mobile: s.alt_mobile || "",
      gst_number: s.gst_number || "",
      fssai_number: s.fssai_number || "",
      state: s.state || "",
      state_code: s.state_code || "",
      salesman_name: s.salesman_name || "",
      salesman_mobile: s.salesman_mobile || "",
      email: s.email || "",
      address: s.address || "",
    });
    setShowForm(true);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth" });
      nameInputRef.current?.focus();
    }, 80);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error("Supplier / Agency name is required");
      nameInputRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      await supplierService.upsert({
        ...(editingId ? { id: editingId } : {}),
        name: form.name.trim(),
        mobile: form.mobile.trim() || null,
        alt_mobile: form.alt_mobile.trim() || null,
        gst_number: form.gst_number.trim().toUpperCase() || null,
        fssai_number: form.fssai_number.trim() || null,
        state: form.state.trim() || null,
        state_code: form.state_code.trim() || null,
        salesman_name: form.salesman_name.trim() || null,
        salesman_mobile: form.salesman_mobile.trim() || null,
        email: form.email.trim() || null,
        address: form.address.trim() || null,
      });
      toast.success(editingId ? "Supplier updated" : "Supplier added");
      setForm(emptyForm);
      setEditingId(null);
      setShowForm(false);
      await fetchSuppliers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save supplier");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSupplier = async (s: SupplierWithStats) => {
    if (
      !confirm(
        `Delete supplier "${s.name}"?\n\nOnly suppliers with no linked purchase bills, payments, or purchase returns can be deleted.`
      )
    ) {
      return;
    }
    try {
      await supplierService.delete(s.id);
      toast.success(`Supplier "${s.name}" deleted`);
      if (editingId === s.id) {
        setEditingId(null);
        setShowForm(false);
      }
      if (ledgerSupplier?.id === s.id) {
        setLedgerSupplier(null);
      }
      await fetchSuppliers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete supplier");
    }
  };

  const viewLedger = async (supplier: SupplierWithStats) => {
    const syncedBalance = await supplierService
      .syncSupplierOutstanding(supplier.id)
      .catch(() => supplier.outstanding_amount);
    const updatedSupplier = { ...supplier, outstanding_amount: syncedBalance };
    setLedgerSupplier(updatedSupplier);
    setSuppliers((prev) =>
      prev.map((s) =>
        s.id === supplier.id ? { ...s, outstanding_amount: syncedBalance } : s
      )
    );
    const entries = await supplierService.getLedger(supplier.id);
    setLedger(entries);
  };

  const printSuppliersRegister = () => {
    if (suppliers.length === 0) {
      toast.error("No suppliers found to print.");
      return;
    }
    const totalOutstanding = suppliers.reduce((s, x) => s + (x.outstanding_amount || 0), 0);
    const totalPurchases = suppliers.reduce((s, x) => s + (x.total_purchases || 0), 0);

    printSystematicDocument({
      docTitle: "SUPPLIERS DIRECTORY & OUTSTANDING AUDIT STATEMENT",
      docBadge: "ACCOUNTS AUDIT COPY",
      docNumber: `SUPP-REG-${new Date().toISOString().slice(0, 10)}`,
      metadata: [
        { label: "Total Registered Suppliers", value: suppliers.length },
        { label: "Total Outstanding Due", value: formatPrice(totalOutstanding) },
        { label: "Lifetime Total Purchases", value: formatPrice(totalPurchases) },
        { label: "Generated Date", value: formatDate(new Date().toISOString()) },
      ],
      columns: [
        { header: "Supplier / Agency", width: "22%" },
        { header: "Ph. No.", width: "14%" },
        { header: "GSTIN / State", width: "18%" },
        { header: "Salesman / Contact", width: "18%" },
        { header: "Total Purchases", align: "right", width: "14%" },
        { header: "Outstanding Due", align: "right", width: "14%" },
      ],
      rows: suppliers.map((s) => ({
        cells: [
          s.name,
          [s.mobile, s.alt_mobile].filter(Boolean).join(" / ") || "—",
          [s.gst_number, s.state ? `${s.state}${s.state_code ? ` (${s.state_code})` : ""}` : null]
            .filter(Boolean)
            .join(" · ") || "—",
          [s.salesman_name, s.salesman_mobile].filter(Boolean).join(" / ") || "—",
          formatPrice(s.total_purchases),
          s.outstanding_amount > 0 ? formatPrice(s.outstanding_amount) : "Settled",
        ],
      })),
      summaryRows: [
        { label: "Total Suppliers", value: String(suppliers.length) },
        {
          label: "Total Outstanding Due to Suppliers",
          value: formatPrice(totalOutstanding),
          isBold: true,
          isHighlight: true,
        },
        { label: "Total Purchases Value", value: formatPrice(totalPurchases) },
      ],
      notes: ["Official Odhavram General Store Supplier / Vendor Audit Register."],
      signatories: ["Accounts Clerk", "Store Proprietor"],
    });
  };

  const printSupplierLedger = () => {
    if (!ledgerSupplier) return;
    const totalDebit = ledger.reduce((s, e) => s + (e.debit || 0), 0);
    const totalCredit = ledger.reduce((s, e) => s + (e.credit || 0), 0);

    printSystematicDocument({
      docTitle: "SUPPLIER ACCOUNT STATEMENT / VENDOR LEDGER",
      docBadge: "OFFICIAL AUDIT COPY",
      docNumber: `SUPP-LEDGER-${ledgerSupplier.id.slice(0, 8).toUpperCase()}`,
      partyTitle: "Supplier / Agency Details",
      partyDetails: {
        name: ledgerSupplier.name,
        mobile:
          [ledgerSupplier.mobile, ledgerSupplier.alt_mobile].filter(Boolean).join(" / ") ||
          undefined,
        gstin: ledgerSupplier.gst_number || undefined,
        address: ledgerSupplier.address || undefined,
        extra: [
          ledgerSupplier.state
            ? `State: ${ledgerSupplier.state}${ledgerSupplier.state_code ? ` (Code ${ledgerSupplier.state_code})` : ""}`
            : null,
          ledgerSupplier.salesman_name ? `Salesman: ${ledgerSupplier.salesman_name}` : null,
          ledgerSupplier.salesman_mobile ? `Salesman No: ${ledgerSupplier.salesman_mobile}` : null,
          ledgerSupplier.fssai_number ? `FSSAI: ${ledgerSupplier.fssai_number}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
      },
      metadata: [
        { label: "Supplier Name", value: ledgerSupplier.name },
        { label: "Outstanding Due", value: formatPrice(ledgerSupplier.outstanding_amount) },
        { label: "Total Purchases Inward", value: formatPrice(totalDebit) },
        { label: "Total Payments / Returns (-)", value: formatPrice(totalCredit) },
      ],
      columns: [
        { header: "Date", width: "15%" },
        { header: "Particulars / Type", width: "25%" },
        { header: "Reference / Bill No", width: "24%" },
        { header: "Inward Purchase (+)", align: "right", width: "18%" },
        { header: "Payment / Return (-)", align: "right", width: "18%" },
      ],
      rows: ledger.map((e) => ({
        cells: [
          formatDate(e.date),
          e.type.replace(/_/g, " ").toUpperCase(),
          e.reference || "—",
          e.debit > 0 ? formatPrice(e.debit) : "—",
          e.credit > 0 ? formatPrice(e.credit) : "—",
        ],
      })),
      summaryRows: [
        { label: "Total Inward Purchases", value: formatPrice(totalDebit) },
        { label: "Total Payments & Debit Notes", value: formatPrice(totalCredit) },
        {
          label: "Current Balance Due",
          value: formatPrice(ledgerSupplier.outstanding_amount),
          isBold: true,
          isHighlight: true,
        },
      ],
      notes: [
        "Please reconcile with your vendor account copy.",
        "Any discrepancies should be submitted within 7 working days.",
      ],
      signatories: ["Supplier / Authorized Representative", "Store In-Charge / Accountant"],
    });
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="admin-page-title">Supplier &amp; Agency Management</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            Manage supplier agency profiles, GSTIN, salesman details, and account ledgers
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/admin/supplier-payments">
            <Button type="button" variant="outline" className="gap-1.5 font-bold">
              <Banknote className="h-4 w-4 text-emerald-600" />
              <span>Supplier Payments</span>
            </Button>
          </Link>
          {suppliers.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={printSuppliersRegister}
              className="gap-1.5 font-bold"
            >
              <Printer className="h-4 w-4 text-emerald-600" />
              <span>Print Suppliers Directory</span>
            </Button>
          )}
          <Button onClick={openAddForm} className="hidden lg:inline-flex">
            <Plus className="mr-1 h-4 w-4" />
            Add Supplier
          </Button>
        </div>
      </div>

      <AdminFab label="Add Supplier" icon={Plus} onClick={openAddForm} />

      {showForm && (
        <div
          ref={formRef}
          className="mb-6 overflow-hidden rounded-xl border border-slate-700 bg-white shadow-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#1a365d] px-4 py-2.5 text-white">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-amber-300" />
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  {editingId ? `Edit Supplier — ${form.name || "Agency"}` : "Add New Supplier / Agency Grid"}
                </h2>
                <p className="text-[11px] text-slate-300">
                  All tax invoice fields: Agency Name, Ph No, GSTIN, State &amp; Code, FSSAI, Salesman &amp; Salesman Number
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-500 bg-slate-800/80 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-rose-600 hover:border-rose-500 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Close
            </button>
          </div>

          <form onSubmit={handleSave}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-b border-slate-200 text-xs">
              <div className="border-b sm:border-r border-slate-200 p-1.5 sm:col-span-2">
                <label className="block px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Agency / Supplier Name *
                </label>
                <input
                  ref={nameInputRef}
                  placeholder="e.g. MAHADEV SALES AGENCY"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={`${gridInputClass} font-bold`}
                  required
                />
              </div>

              <div className="border-b lg:border-r border-slate-200 p-1.5">
                <label className="block px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Ph. No. / Mobile
                </label>
                <input
                  placeholder="e.g. 9537381008"
                  value={form.mobile}
                  onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                  className={`${gridInputClass} font-mono`}
                />
              </div>

              <div className="border-b border-slate-200 p-1.5">
                <label className="block px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Office / Alt Ph. No.
                </label>
                <input
                  placeholder="e.g. 9925550750"
                  value={form.alt_mobile}
                  onChange={(e) => setForm({ ...form, alt_mobile: e.target.value })}
                  className={`${gridInputClass} font-mono`}
                />
              </div>

              <div className="border-b sm:border-r border-slate-200 p-1.5">
                <label className="block px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  GSTIN (Auto-fills State &amp; Code)
                </label>
                <input
                  placeholder="e.g. 24ADXPC8229M1ZY"
                  value={form.gst_number}
                  onChange={(e) => {
                    const gst = e.target.value.toUpperCase();
                    const detected = detectStateFromGstin(gst);
                    setForm((prev) => ({
                      ...prev,
                      gst_number: gst,
                      ...(detected.stateCode ? { state_code: detected.stateCode } : {}),
                      ...(detected.state ? { state: detected.state } : {}),
                    }));
                  }}
                  className={`${gridInputClass} font-mono uppercase`}
                />
              </div>

              <div className="border-b lg:border-r border-slate-200 p-1.5">
                <label className="block px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  FSSAI No.
                </label>
                <input
                  placeholder="e.g. 20722025000345"
                  value={form.fssai_number}
                  onChange={(e) => setForm({ ...form, fssai_number: e.target.value })}
                  className={`${gridInputClass} font-mono`}
                />
              </div>

              <div className="border-b sm:border-r border-slate-200 p-1.5">
                <label className="block px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  State
                </label>
                <input
                  placeholder="e.g. Gujarat"
                  value={form.state}
                  onChange={(e) => setForm({ ...form, state: e.target.value })}
                  className={gridInputClass}
                />
              </div>

              <div className="border-b border-slate-200 p-1.5">
                <label className="block px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  State Code
                </label>
                <input
                  placeholder="e.g. 24"
                  value={form.state_code}
                  onChange={(e) => setForm({ ...form, state_code: e.target.value })}
                  className={`${gridInputClass} font-mono`}
                />
              </div>

              <div className="border-b sm:border-r border-slate-200 p-1.5">
                <label className="block px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Salesman Name
                </label>
                <input
                  placeholder="e.g. KISHOR"
                  value={form.salesman_name}
                  onChange={(e) => setForm({ ...form, salesman_name: e.target.value })}
                  className={gridInputClass}
                />
              </div>

              <div className="border-b lg:border-r border-slate-200 p-1.5">
                <label className="block px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Salesman Number
                </label>
                <input
                  placeholder="e.g. 9876543210"
                  value={form.salesman_mobile}
                  onChange={(e) => setForm({ ...form, salesman_mobile: e.target.value })}
                  className={`${gridInputClass} font-mono`}
                />
              </div>

              <div className="border-b border-slate-200 p-1.5 sm:col-span-2">
                <label className="block px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Email
                </label>
                <input
                  type="email"
                  placeholder="email@agency.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className={gridInputClass}
                />
              </div>

              <div className="p-1.5 sm:col-span-2 lg:col-span-4">
                <label className="block px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Full Agency Address
                </label>
                <input
                  placeholder="e.g. PLOT NO.CM/81/8-A & 8-B, OPP. KATARIA SHOWROOM, GIDC, NH8, VAPI-396195"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className={gridInputClass}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 bg-slate-50 px-4 py-2.5">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                  setForm(emptyForm);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving
                  ? "Saving..."
                  : editingId
                    ? "Update Supplier"
                    : "Save Supplier"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Search + Grid/Table Switcher */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search supplier, phone, GSTIN, salesman, salesman no., FSSAI..."
            className="h-10 w-full rounded-lg border border-gray-200 bg-white pl-9 pr-3 text-sm focus:border-green-600 focus:outline-none focus:ring-1 focus:ring-green-600"
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-gray-500">
            {filteredSuppliers.length} supplier{filteredSuppliers.length === 1 ? "" : "s"}
          </span>
          <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                viewMode === "grid"
                  ? "bg-green-600 text-white shadow-2xs"
                  : "text-gray-600 hover:bg-gray-50"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Grid View
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                viewMode === "table"
                  ? "bg-green-600 text-white shadow-2xs"
                  : "text-gray-600 hover:bg-gray-50"
              }`}
            >
              <List className="h-3.5 w-3.5" />
              Table View
            </button>
          </div>
        </div>
      </div>

      {viewMode === "grid" ? (
        loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-56 animate-pulse rounded-xl border bg-gray-100" />
            ))}
          </div>
        ) : filteredSuppliers.length === 0 ? (
          <div className="admin-card p-10 text-center text-sm text-gray-500">
            No suppliers found. Click <strong>Add Supplier</strong> to add one.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredSuppliers.map((s) => (
              <div
                key={s.id}
                className="flex flex-col justify-between overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs transition hover:border-slate-300 hover:shadow-md"
              >
                <div>
                  {/* Card Top Bar */}
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-3">
                    <div className="min-w-0">
                      <h3 className="font-bold text-slate-900 text-sm sm:text-base leading-snug break-words">
                        {s.name}
                      </h3>
                      {s.state && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                            {s.state}
                            {s.state_code ? ` (Code ${s.state_code})` : ""}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Outstanding
                      </span>
                      <span
                        className={`text-sm font-black tabular-nums ${
                          s.outstanding_amount > 0 ? "text-amber-700" : "text-emerald-700"
                        }`}
                      >
                        {formatPrice(s.outstanding_amount)}
                      </span>
                    </div>
                  </div>

                  {/* Card Details Grid */}
                  <div className="grid grid-cols-2 border-b border-slate-100 text-xs">
                    <div className="border-b border-r border-slate-100 px-3 py-2">
                      <span className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400">
                        <Phone className="h-3 w-3" /> Ph. No.
                      </span>
                      <p className="mt-0.5 font-mono font-medium text-slate-800 break-all">
                        {[s.mobile, s.alt_mobile].filter(Boolean).join(" / ") || "—"}
                      </p>
                    </div>
                    <div className="border-b border-slate-100 px-3 py-2">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        GSTIN
                      </span>
                      <p className="mt-0.5 font-mono font-semibold text-slate-800 break-all">
                        {s.gst_number || "—"}
                      </p>
                    </div>
                    <div className="border-b border-r border-slate-100 px-3 py-2">
                      <span className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400">
                        <UserCheck className="h-3 w-3" /> Salesman
                      </span>
                      <p className="mt-0.5 font-medium text-slate-800">
                        {s.salesman_name || "—"}
                      </p>
                    </div>
                    <div className="border-b border-slate-100 px-3 py-2">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        Salesman Number
                      </span>
                      <p className="mt-0.5 font-mono font-medium text-slate-800 break-all">
                        {s.salesman_mobile || "—"}
                      </p>
                    </div>
                    <div className="border-b border-r border-slate-100 px-3 py-2">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        FSSAI No.
                      </span>
                      <p className="mt-0.5 font-mono text-slate-700 break-all">
                        {s.fssai_number || "—"}
                      </p>
                    </div>
                    <div className="border-b border-slate-100 px-3 py-2">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        Purchases ({s.purchase_count})
                      </span>
                      <p className="mt-0.5 font-semibold text-slate-800 tabular-nums">
                        {formatPrice(s.total_purchases)}
                      </p>
                    </div>
                    <div className="col-span-2 px-3 py-2">
                      <span className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400">
                        <MapPin className="h-3 w-3" /> Address
                      </span>
                      <p className="mt-0.5 text-slate-600 line-clamp-2">
                        {s.address || "—"}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="flex items-center justify-between gap-2 bg-slate-50/70 px-3 py-2">
                  <span className="text-[11px] text-slate-500">
                    {s.last_purchase_date
                      ? `Last: ${formatDate(s.last_purchase_date)}`
                      : "No bills yet"}
                  </span>
                  <div className="flex items-center gap-1">
                    <ActionButton
                      icon={Eye}
                      label="View Ledger"
                      onClick={() => void viewLedger(s)}
                      variant="primary"
                    />
                    <ActionButton
                      icon={Pencil}
                      label="Edit Supplier"
                      onClick={() => openEditForm(s)}
                    />
                    <ActionButton
                      icon={Trash2}
                      label="Delete Supplier"
                      onClick={() => void handleDeleteSupplier(s)}
                      variant="danger"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <ResponsiveTable
          loading={loading}
          data={filteredSuppliers}
          keyExtractor={(s) => s.id}
          emptyMessage="No suppliers found."
          columns={[
            {
              key: "name",
              header: "Agency / Name",
              mobilePrimary: true,
              cell: (s) => (
                <div>
                  <span className="font-semibold text-slate-900">{s.name}</span>
                  {s.state && (
                    <span className="block text-[11px] text-slate-500">
                      {s.state}
                      {s.state_code ? ` (Code ${s.state_code})` : ""}
                    </span>
                  )}
                </div>
              ),
            },
            {
              key: "mobile",
              header: "Ph. No.",
              cell: (s) => (
                <span className="font-mono text-xs">
                  {[s.mobile, s.alt_mobile].filter(Boolean).join(" / ") || "—"}
                </span>
              ),
            },
            {
              key: "gst",
              header: "GSTIN / FSSAI",
              hideOnMobile: true,
              cell: (s) => (
                <div className="font-mono text-xs">
                  <div>{s.gst_number ?? "—"}</div>
                  {s.fssai_number && (
                    <div className="text-[11px] text-slate-500">FSSAI: {s.fssai_number}</div>
                  )}
                </div>
              ),
            },
            {
              key: "salesman_contact",
              header: "Salesman / Number",
              hideOnMobile: true,
              cell: (s) => (
                <div className="text-xs">
                  <div className="font-medium text-slate-800">{s.salesman_name || "—"}</div>
                  {s.salesman_mobile && (
                    <div className="font-mono text-[11px] text-slate-500">{s.salesman_mobile}</div>
                  )}
                </div>
              ),
            },
            {
              key: "outstanding",
              header: "Outstanding",
              cell: (s) => (
                <span className="font-semibold text-amber-700 dark:text-amber-400">
                  {formatPrice(s.outstanding_amount)}
                </span>
              ),
            },
            {
              key: "purchases",
              header: "Total Purchases",
              cell: (s) => formatPrice(s.total_purchases),
            },
            {
              key: "last",
              header: "Last Purchase",
              hideOnMobile: true,
              cell: (s) =>
                s.last_purchase_date ? formatDate(s.last_purchase_date) : "—",
            },
          ]}
          actions={(s) => (
            <div className="flex items-center justify-end gap-1">
              <ActionButton
                icon={Eye}
                label="View Ledger"
                onClick={() => void viewLedger(s)}
                variant="primary"
              />
              <ActionButton
                icon={Pencil}
                label="Edit Supplier"
                onClick={() => openEditForm(s)}
              />
              <ActionButton
                icon={Trash2}
                label="Delete Supplier"
                onClick={() => void handleDeleteSupplier(s)}
                variant="danger"
              />
            </div>
          )}
        />
      )}

      <Modal
        open={!!ledgerSupplier}
        onClose={() => setLedgerSupplier(null)}
        title={`Ledger — ${ledgerSupplier?.name ?? ""}`}
        size="lg"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 p-3 text-sm dark:bg-amber-950/30">
          <div>
            Outstanding Due:{" "}
            <strong className="text-amber-900 dark:text-amber-300">
              {formatPrice(ledgerSupplier?.outstanding_amount ?? 0)}
            </strong>
          </div>
          {ledgerSupplier && (
            <Button
              size="sm"
              variant="outline"
              onClick={printSupplierLedger}
              className="gap-1 bg-white text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print Systematic Statement</span>
            </Button>
          )}
        </div>
        <div className="max-h-80 overflow-y-auto overscroll-contain scrollbar-thin space-y-2 pr-1">
          {ledger.map((entry, i) => (
            <div
              key={i}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm dark:border-gray-700 bg-white"
            >
              <div>
                <p className="font-medium capitalize">{entry.type.replace(/_/g, " ")}</p>
                <p className="text-gray-500">
                  {formatDate(entry.date)} · {entry.reference}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  {entry.debit > 0 && (
                    <p className="font-semibold text-red-600">+{formatPrice(entry.debit)}</p>
                  )}
                  {entry.credit > 0 && (
                    <p className="font-semibold text-green-600">−{formatPrice(entry.credit)}</p>
                  )}
                </div>
                {entry.type === "payment" && (
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        printSupplierPaymentReceipt(
                          {
                            id: entry.paymentId,
                            amount: entry.credit,
                            payment_method: entry.paymentMethod || "cash",
                            reference_number: entry.reference,
                            notes: entry.notes,
                            payment_date: entry.date,
                          },
                          ledgerSupplier,
                          Number(ledgerSupplier?.outstanding_amount ?? 0)
                        )
                      }
                      className="h-7 gap-1 px-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                      title="Print Disbursement Receipt"
                    >
                      <Receipt className="h-3 w-3" />
                      <span>Receipt</span>
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {ledger.length === 0 && (
            <p className="text-center text-gray-500 py-6">No ledger entries yet.</p>
          )}
        </div>
      </Modal>
    </div>
  );
}
