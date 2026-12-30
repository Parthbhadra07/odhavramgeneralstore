"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Eye, Plus, Printer, Receipt, Banknote } from "lucide-react";
import { toast } from "sonner";
import { supplierService } from "@/services/erp";
import type { SupplierWithStats } from "@/types/erp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsiveTable } from "@/components/admin/responsive-table";
import { ActionButton } from "@/components/admin/action-button";
import { AdminFab } from "@/components/admin/admin-fab";
import { Modal } from "@/components/admin/modal";
import { formatPrice, formatDate } from "@/utils/format";
import { printSystematicDocument } from "@/utils/document-print";
import { printSupplierPaymentReceipt } from "@/utils/supplier-payment-receipt";

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<SupplierWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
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
  const [form, setForm] = useState({
    name: "",
    mobile: "",
    gst_number: "",
    address: "",
    email: "",
  });

  const formRef = useRef<HTMLDivElement>(null);

  const load = () => {
    setLoading(true);
    supplierService.listWithStats().then(setSuppliers).finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const openForm = () => {
    setShowForm(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error("Supplier name is required");
      return;
    }
    try {
      await supplierService.upsert(form);
      toast.success("Supplier added");
      setForm({ name: "", mobile: "", gst_number: "", address: "", email: "" });
      setShowForm(false);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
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
        { header: "Supplier / Vendor", width: "22%" },
        { header: "Mobile", width: "14%" },
        { header: "GSTIN", width: "16%" },
        { header: "Purchases Qty", align: "center", width: "12%" },
        { header: "Total Purchases", align: "right", width: "18%" },
        { header: "Outstanding Due", align: "right", width: "18%" },
      ],
      rows: suppliers.map((s) => ({
        cells: [
          s.name,
          s.mobile || "—",
          s.gst_number || "—",
          s.purchase_count,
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
      notes: [
        "Official Odhavram General Store Supplier / Vendor Audit Register.",
      ],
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
      partyTitle: "Supplier / Vendor Details",
      partyDetails: {
        name: ledgerSupplier.name,
        mobile: ledgerSupplier.mobile || undefined,
        gstin: ledgerSupplier.gst_number || undefined,
        address: ledgerSupplier.address || undefined,
        extra: `Total Inward Purchases: ${formatPrice(ledgerSupplier.total_purchases)}`,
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
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="admin-page-title">Supplier Management</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            Track suppliers, outstanding, and purchase history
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
          <Button onClick={openForm} className="hidden lg:inline-flex">
            <Plus className="mr-1 h-4 w-4" />
            Add Supplier
          </Button>
        </div>
      </div>

      <AdminFab label="Add Supplier" icon={Plus} onClick={openForm} />

      {showForm && (
        <div ref={formRef} className="admin-card mb-6 p-4 sm:p-6">
          <h2 className="admin-section-title mb-4">Add Supplier</h2>
          <form onSubmit={handleSave} className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Supplier Name"
              placeholder="Company name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
            <Input
              label="Mobile"
              placeholder="Contact number"
              value={form.mobile}
              onChange={(e) => setForm({ ...form, mobile: e.target.value })}
            />
            <Input
              label="GST Number"
              placeholder="GSTIN"
              value={form.gst_number}
              onChange={(e) => setForm({ ...form, gst_number: e.target.value })}
            />
            <Input
              label="Email"
              type="email"
              placeholder="email@supplier.com"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <Input
              label="Address"
              placeholder="Full address"
              className="sm:col-span-2"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit">Add Supplier</Button>
              <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </div>
      )}

      <ResponsiveTable
        loading={loading}
        data={suppliers}
        keyExtractor={(s) => s.id}
        emptyMessage="No suppliers added yet."
        columns={[
          {
            key: "name",
            header: "Name",
            mobilePrimary: true,
            cell: (s) => <span className="font-medium">{s.name}</span>,
          },
          { key: "mobile", header: "Mobile", cell: (s) => s.mobile ?? "—" },
          {
            key: "gst",
            header: "GST",
            hideOnMobile: true,
            cell: (s) => (
              <span className="font-mono text-xs">{s.gst_number ?? "—"}</span>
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
            key: "count",
            header: "Purchase Count",
            hideOnMobile: true,
            cell: (s) => s.purchase_count,
          },
          {
            key: "last",
            header: "Last Purchase",
            cell: (s) =>
              s.last_purchase_date ? formatDate(s.last_purchase_date) : "—",
          },
        ]}
        actions={(s) => (
          <ActionButton
            icon={Eye}
            label="View Ledger"
            onClick={() => viewLedger(s)}
            variant="primary"
          />
        )}
      />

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
                <p className="text-gray-500">{formatDate(entry.date)} · {entry.reference}</p>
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
