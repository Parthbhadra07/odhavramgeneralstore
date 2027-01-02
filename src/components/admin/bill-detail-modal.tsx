"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Copy, RotateCcw, XCircle, Trash2, AlertTriangle, Pencil, Printer } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/admin/modal";
import { EditBillModal } from "@/components/admin/edit-bill-modal";
import { printAgencyGstInvoice } from "@/utils/agency-invoice-print";
import { ReceiptActions } from "@/components/erp/receipt-actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { posService, salesReturnService } from "@/services/erp";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { receiptFromPosSale } from "@/utils/receipt";
import { formatPrice, formatDate } from "@/utils/format";
import {
  POS_PAYMENT_LABELS,
  SALES_RETURN_REASON_LABELS,
  SALES_RETURN_TYPE_LABELS,
} from "@/lib/erp/constants";
import { computeSaleItemReturnMap } from "@/utils/sales-return-meta";
import { useAuth } from "@/hooks/use-auth";
import type { PosSale, SalesReturn } from "@/types/erp";

interface BillDetailModalProps {
  saleId: string | null;
  onClose: () => void;
  onUpdated?: () => void;
}

export function BillDetailModal({ saleId, onClose, onUpdated }: BillDetailModalProps) {
  const { settings } = useStoreSettings();
  const { isAdmin } = useAuth();
  const [sale, setSale] = useState<PosSale | null>(null);
  const [saleReturns, setSaleReturns] = useState<SalesReturn[]>([]);
  const [loading, setLoading] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [restoreStockOnDelete, setRestoreStockOnDelete] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [taxPrintLayout, setTaxPrintLayout] = useState<"auto" | "half" | "full">(() => {
    if (typeof window === "undefined") return "auto";
    const saved = window.localStorage.getItem("ogs_tax_invoice_layout");
    return saved === "half" || saved === "full" || saved === "auto" ? saved : "auto";
  });

  const updateTaxPrintLayout = (next: "auto" | "half" | "full") => {
    setTaxPrintLayout(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("ogs_tax_invoice_layout", next);
    }
  };

  useEffect(() => {
    if (!saleId) {
      setSale(null);
      setSaleReturns([]);
      setShowDeleteConfirm(false);
      return;
    }
    setLoading(true);
    Promise.all([
      posService.getById(saleId),
      salesReturnService.getByPosSaleId(saleId).catch(() => [] as SalesReturn[]),
    ])
      .then(([data, rets]) => {
        setSale(data);
        setSaleReturns(rets);
        if (data) {
          setRestoreStockOnDelete(data.sale_status === "completed");
        }
      })
      .finally(() => setLoading(false));
  }, [saleId]);

  const returnSummary = useMemo(
    () => computeSaleItemReturnMap(sale?.pos_sale_items ?? [], saleReturns),
    [sale?.pos_sale_items, saleReturns]
  );

  const handleDelete = async () => {
    if (!sale) return;
    setDeleting(true);
    try {
      await posService.deleteSale(sale.id, {
        restoreStock: sale.sale_status === "completed" ? restoreStockOnDelete : false,
      });
      toast.success(`Bill ${sale.bill_number} deleted permanently`);
      setShowDeleteConfirm(false);
      onUpdated?.();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete bill");
    } finally {
      setDeleting(false);
    }
  };

  const handleCancel = async () => {
    if (!sale || !confirm("Cancel this bill? Stock will be restored.")) return;
    try {
      await posService.cancelBill(sale.id);
      toast.success("Bill cancelled");
      onUpdated?.();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel");
    }
  };

  const handleConvertCredit = async () => {
    if (!sale || !confirm("Convert this bill to credit sale?")) return;
    try {
      await posService.convertToCredit(sale.id);
      toast.success("Converted to credit");
      const updated = await posService.getById(sale.id);
      setSale(updated);
      onUpdated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    }
  };

  const handleDuplicate = () => {
    if (!sale) return;
    sessionStorage.setItem("pos-duplicate-sale", JSON.stringify(sale));
    window.location.href = "/admin/pos";
    toast.message("Bill loaded in POS for duplication");
  };

  if (!saleId) return null;

  const receiptData = sale ? receiptFromPosSale(sale) : null;
  return (
    <Modal open={!!saleId} onClose={onClose} title="Bill Details" size="xl">
      {loading && <p className="text-sm text-gray-500">Loading bill…</p>}
      {!loading && sale && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-gray-900">{sale.bill_number}</h3>
              <p className="text-sm text-gray-500">{formatDate(sale.created_at)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant={sale.sale_status === "cancelled" ? "danger" : "default"}>
                {sale.sale_status}
              </Badge>
              {returnSummary.returnedItemCount > 0 && (
                <Badge variant="warning">
                  {returnSummary.allItemsReturned
                    ? "All Items Returned"
                    : `${returnSummary.returnedItemCount} Item${returnSummary.returnedItemCount > 1 ? "s" : ""} Returned`}
                </Badge>
              )}
              <Badge variant="info">
                {(POS_PAYMENT_LABELS as Record<string, string>)[sale.payment_method] || sale.payment_method}
              </Badge>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border bg-gray-50 p-4">
              <p className="text-xs font-semibold uppercase text-gray-500">Store</p>
              <p className="mt-1 font-medium">{settings?.store_name}</p>
              <p className="text-sm text-gray-600">{settings?.store_address}</p>
              {settings?.gst_number && (
                <p className="text-sm text-gray-600">GST: {settings.gst_number}</p>
              )}
            </div>
            <div className="rounded-lg border bg-gray-50 p-4">
              <p className="text-xs font-semibold uppercase text-gray-500">Customer</p>
              <p className="mt-1 font-medium">{sale.customer_name ?? "Walk-in"}</p>
              {sale.customer_mobile && (
                <p className="text-sm text-gray-600">{sale.customer_mobile}</p>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[480px] text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="p-3 text-center w-12">#</th>
                  <th className="p-3 text-left">Product</th>
                  <th className="p-3 text-right">Qty</th>
                  <th className="p-3 text-right">Rate</th>
                  <th className="p-3 text-right">GST</th>
                  <th className="p-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(sale.pos_sale_items ?? []).map((item, idx) => {
                  const retInfo = returnSummary.byItemId[item.id];
                  const hasReturn = Boolean(retInfo && retInfo.returnedQty > 0);
                  const lineTotal = Number(item.rate) * Number(item.quantity);
                  const netLineTotal = Math.max(
                    0,
                    Math.round((lineTotal - (retInfo?.returnedAmount ?? 0)) * 100) / 100
                  );

                  return (
                    <tr
                      key={item.id}
                      className={`border-t ${
                        retInfo?.isFullyReturned
                          ? "bg-rose-50/75"
                          : hasReturn
                            ? "bg-amber-50/60"
                            : ""
                      }`}
                    >
                      <td className="p-3 text-center text-xs font-mono text-gray-500">
                        {idx + 1}
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p
                            className={
                              retInfo?.isFullyReturned
                                ? "font-medium line-through text-rose-800"
                                : "font-medium text-gray-900"
                            }
                          >
                            {item.product_name}
                          </p>
                          {retInfo?.isFullyReturned && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-800">
                              <RotateCcw className="h-2.5 w-2.5" />
                              Returned
                            </span>
                          )}
                          {retInfo?.isPartiallyReturned && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900">
                              <RotateCcw className="h-2.5 w-2.5" />
                              Returned {retInfo.returnedQty} / {retInfo.boughtQty}
                            </span>
                          )}
                        </div>
                        {item.barcode && (
                          <p className="font-mono text-xs text-gray-500">{item.barcode}</p>
                        )}
                        {hasReturn && retInfo && (
                          <p className="mt-0.5 text-[11px] font-medium text-rose-700">
                            Return Ref: {retInfo.returnNumbers.join(", ")} (
                            {retInfo.returnTypes
                              .map((t) => SALES_RETURN_TYPE_LABELS[t as keyof typeof SALES_RETURN_TYPE_LABELS] ?? t)
                              .join(", ")}
                            )
                          </p>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <span className={retInfo?.isFullyReturned ? "line-through text-gray-400" : ""}>
                          {item.quantity}
                        </span>
                        {hasReturn && retInfo && (
                          <p className="text-[11px] font-semibold text-rose-700">
                            -{retInfo.returnedQty} ret · Net: {retInfo.netQty}
                          </p>
                        )}
                      </td>
                      <td className="p-3 text-right">{formatPrice(Number(item.rate))}</td>
                      <td className="p-3 text-right">{item.gst_percentage}%</td>
                      <td className="p-3 text-right font-medium">
                        <span className={retInfo?.isFullyReturned ? "line-through text-gray-400" : ""}>
                          {formatPrice(lineTotal)}
                        </span>
                        {hasReturn && (
                          <p className="text-[11px] font-bold text-rose-700">
                            Net: {formatPrice(netLineTotal)}
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border bg-green-50 p-4">
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatPrice(Number(sale.subtotal))}</span>
              </div>
              <div className="flex justify-between">
                <span>Discount</span>
                <span>
                  {formatPrice(Number(sale.discount) + Number(sale.loyalty_discount ?? 0))}
                </span>
              </div>
              <div className="flex justify-between text-sm italic text-gray-600">
                <span>Inclusive of GST</span>
                <span>—</span>
              </div>
              <div className="flex justify-between border-t pt-2 text-base font-bold">
                <span>Grand Total</span>
                <span>{formatPrice(Number(sale.total_amount))}</span>
              </div>
              {returnSummary.totalReturnedAmount > 0 && (
                <>
                  <div className="flex justify-between text-rose-700 font-semibold">
                    <span>
                      Returned Items ({returnSummary.returnedItemCount} item
                      {returnSummary.returnedItemCount > 1 ? "s" : ""})
                    </span>
                    <span>- {formatPrice(returnSummary.totalReturnedAmount)}</span>
                  </div>
                  <div className="flex justify-between border-t border-green-200 pt-1.5 text-base font-bold text-emerald-950">
                    <span>Net Bill Amount (After Returns)</span>
                    <span>
                      {formatPrice(
                        Math.max(
                          0,
                          Math.round(
                            (Number(sale.total_amount) - returnSummary.totalReturnedAmount) * 100
                          ) / 100
                        )
                      )}
                    </span>
                  </div>
                </>
              )}
              {sale.payment_method === "credit" && (
                <div className="flex justify-between text-amber-700">
                  <span>Due Amount</span>
                  <span>{formatPrice(Number(sale.total_amount))}</span>
                </div>
              )}
            </div>
          </div>

          {saleReturns.length > 0 && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold uppercase tracking-wider text-rose-900">
                  Sales Returns Linked to This Bill ({saleReturns.length})
                </p>
                <Link
                  href="/admin/sales-returns"
                  className="text-xs font-semibold text-rose-700 hover:underline"
                >
                  Open Sales Returns →
                </Link>
              </div>
              <div className="space-y-1.5">
                {saleReturns.map((ret) => (
                  <div
                    key={ret.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-200/80 bg-white px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-slate-900">
                        {ret.return_number}
                      </span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="text-slate-600">{formatDate(ret.return_date)}</span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="font-medium text-slate-700">
                        {SALES_RETURN_REASON_LABELS[ret.reason] ?? ret.reason} (
                        {SALES_RETURN_TYPE_LABELS[ret.return_type] ?? ret.return_type})
                      </span>
                      <div className="mt-0.5 text-[11px] text-rose-700 font-medium">
                        {(ret.sales_return_items ?? [])
                          .map((ri) => `${ri.product_name} × ${ri.quantity}`)
                          .join(", ")}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-rose-700">
                      -{formatPrice(ret.total_amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Wholesale Agency Tax Invoice (Photo Format) & Edit Shortcut */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50/70 p-3.5 shadow-sm">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-950">
                GST Tax Invoice (Wholesale Agency / Photo Format)
              </p>
              <p className="text-xs text-gray-600">
                Print complete tax invoice matching the agency format with HSN, SGST/CGST split &amp; bank terms.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-emerald-300 bg-white p-0.5">
                {(
                  [
                    { id: "full", label: "Full A4" },
                    { id: "half", label: "Half A4" },
                    { id: "auto", label: "Auto" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateTaxPrintLayout(opt.id)}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                      taxPrintLayout === opt.id
                        ? "bg-emerald-700 text-white"
                        : "text-slate-600 hover:bg-emerald-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <Button
                size="sm"
                variant="outline"
                className="border-emerald-500 bg-white font-bold text-emerald-800 hover:bg-emerald-100 shadow-sm"
                onClick={() =>
                  void printAgencyGstInvoice(sale, {
                    settings,
                    printLayout: taxPrintLayout,
                  })
                }
              >
                <Printer className="mr-1.5 h-4 w-4 text-emerald-600" />
                Print Tax Invoice
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="border-blue-400 bg-white font-bold text-blue-700 hover:bg-blue-50 shadow-sm"
                onClick={() => setShowEditModal(true)}
              >
                <Pencil className="mr-1.5 h-4 w-4 text-blue-600" />
                Edit Bill
              </Button>
            </div>
          </div>

          {receiptData && (
            <ReceiptActions
              data={receiptData}
              settings={settings}
              defaultWidth={settings?.receipt_width ?? "80mm"}
              receiptId={`bill-receipt-${sale.id}`}
            />
          )}

          {showDeleteConfirm && (
            <div className="rounded-xl border border-red-200 bg-red-50/80 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-red-600 mt-0.5 shrink-0" />
                <div className="text-sm">
                  <p className="font-semibold text-red-900">
                    Permanently Delete Bill {sale.bill_number}?
                  </p>
                  <p className="text-red-700 mt-1">
                    This will permanently remove this bill from the database. This action cannot be undone.
                  </p>
                  {sale.sale_status === "completed" ? (
                    <label className="mt-3 flex items-center gap-2 font-medium text-gray-800 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={restoreStockOnDelete}
                        onChange={(e) => setRestoreStockOnDelete(e.target.checked)}
                        className="rounded border-gray-300 text-red-600 focus:ring-red-500"
                      />
                      <span>Restore inventory stock for items in this bill</span>
                    </label>
                  ) : (
                    <p className="mt-2 text-xs text-gray-600 italic">
                      Stock was already restored when this bill was cancelled.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-red-200">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={deleting}
                  onClick={() => setShowDeleteConfirm(false)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  loading={deleting}
                  onClick={handleDelete}
                >
                  <Trash2 className="mr-1 h-4 w-4" />
                  Confirm Permanent Delete
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className="border-blue-300 text-blue-700 hover:bg-blue-50 font-semibold"
                onClick={() => setShowEditModal(true)}
              >
                <Pencil className="mr-1 h-4 w-4 text-blue-600" />
                Edit Bill
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 font-semibold"
                onClick={() =>
                  void printAgencyGstInvoice(sale, {
                    settings,
                    printLayout: taxPrintLayout,
                  })
                }
              >
                <Printer className="mr-1 h-4 w-4 text-emerald-600" />
                Print Tax Invoice
              </Button>
              <Button size="sm" variant="outline" onClick={handleDuplicate}>
                <Copy className="mr-1 h-4 w-4" />
                Duplicate Invoice
              </Button>
              {sale.sale_status === "completed" && (
                <Link href={`/admin/sales-returns?posSaleId=${sale.id}`}>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-rose-300 text-rose-700 hover:bg-rose-50 font-semibold"
                  >
                    <RotateCcw className="mr-1 h-4 w-4 text-rose-600" />
                    Return Item(s)
                  </Button>
                </Link>
              )}
              {sale.sale_status === "completed" && sale.payment_method !== "credit" && sale.customer_id && (
                <Button size="sm" variant="outline" onClick={handleConvertCredit}>
                  <RotateCcw className="mr-1 h-4 w-4" />
                  Convert to Credit
                </Button>
              )}
              {isAdmin && sale.sale_status === "completed" && (
                <Button size="sm" variant="outline" className="text-amber-700 hover:bg-amber-50" onClick={handleCancel}>
                  <XCircle className="mr-1 h-4 w-4" />
                  Cancel Bill
                </Button>
              )}
            </div>

            {isAdmin && !showDeleteConfirm && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setRestoreStockOnDelete(sale.sale_status === "completed");
                  setShowDeleteConfirm(true);
                }}
              >
                <Trash2 className="mr-1 h-4 w-4" />
                Delete Bill
              </Button>
            )}
          </div>
        </div>
      )}

      {sale && (
        <EditBillModal
          saleId={sale.id}
          open={showEditModal}
          onClose={() => setShowEditModal(false)}
          onUpdated={() => {
            if (saleId) {
              Promise.all([
                posService.getById(saleId),
                salesReturnService.getByPosSaleId(saleId).catch(() => [] as SalesReturn[]),
              ]).then(([data, rets]) => {
                setSale(data);
                setSaleReturns(rets);
              });
            }
            onUpdated?.();
          }}
        />
      )}
    </Modal>
  );
}
