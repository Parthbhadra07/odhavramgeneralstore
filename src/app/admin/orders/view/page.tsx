"use client";

import { useEffect, useState } from "react";
import { Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { Trash2, Save, ShieldCheck, MessageCircle, Printer, CheckCheck, CheckCircle2, Search, ArrowRight } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { orderService } from "@/services/order.service";
import { productService } from "@/services/product.service";
import { ReceiptActions } from "@/components/erp/receipt-actions";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { receiptFromOrder } from "@/utils/receipt";
import { deliveryOtpMessage, stripOtpFromNotes } from "@/utils/delivery-otp";
import { openWhatsAppShare, orderStatusWhatsAppMessage } from "@/utils/whatsapp";
import { OrderTimeline } from "@/features/orders/order-timeline";
import { OrderStatusBadge } from "@/components/orders/order-status-badge";
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  FREE_DELIVERY_MIN,
  STANDARD_DELIVERY_CHARGE,
} from "@/lib/constants";
import { formatPrice, formatDate } from "@/utils/format";
import {
  calculateDeliveryCharge,
  orderItemsSubtotal,
  resolveDeliveryCharge,
} from "@/utils/order-pricing";
import { getOrderAddress } from "@/utils/order-address";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Order, Product, OrderStatus } from "@/types/database";

interface EditableItem {
  id?: string;
  productId: string;
  productName: string;
  quantity: number;
  price: number;
}

function AdminOrderDetailContent() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<EditableItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [status, setStatus] = useState<OrderStatus>("received");
  const [note, setNote] = useState("");
  const { settings } = useStoreSettings();
  const { isSuperAdmin } = useAuth();
  const [saving, setSaving] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [showProductSuggest, setShowProductSuggest] = useState(false);
  const [deliveryCharge, setDeliveryCharge] = useState(0);
  const [deliveryPerson, setDeliveryPerson] = useState("");
  const [deliveryOtpInput, setDeliveryOtpInput] = useState("");
  const [issuedOtp, setIssuedOtp] = useState<string | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = () => {
    if (!id) return;
    orderService.getById(id).then((o) => {
      if (o) {
        setOrder(o);
        setStatus(o.order_status);
        setDeliveryPerson(o.delivery_person ?? "");
        setIssuedOtp(orderService.getDeliveryOtp(o));
        const mapped = (o.order_items ?? []).map((i) => ({
          id: i.id,
          productId: i.product_id,
          productName: i.products?.name ?? "Item",
          quantity: i.quantity,
          price: i.price,
        }));
        setItems(mapped);
        const sub = orderItemsSubtotal(mapped);
        setDeliveryCharge(
          resolveDeliveryCharge(sub, o.total_amount, o.delivery_charge)
        );
        if (o.is_new) {
          void orderService.markOrdersSeen(o.id);
        }
      }
    });
  };

  useEffect(() => {
    load();
    productService.getAll().then(setProducts);
  }, [id]);

  const subtotal = orderItemsSubtotal(items);
  const grandTotal = subtotal + deliveryCharge;

  const mapItems = () =>
    items.map((i) => ({
      id: i.id,
      productId: i.productId,
      quantity: i.quantity,
      price: i.price,
    }));

  const orderErrorMessage = (err: unknown) =>
    err instanceof Error ? err.message : "Failed to update order";

  const updateStatus = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await orderService.updateOrderTotals({
        orderId: id,
        totalAmount: grandTotal,
        deliveryCharge,
      });

      if (status === "delivered") {
        const existingOtp = issuedOtp ?? (order ? orderService.getDeliveryOtp(order) : null);
        if (!existingOtp) {
          const otp = await orderService.issueDeliveryOtp(id);
          setIssuedOtp(otp);
          toast.message(
            isSuperAdmin
              ? `Delivery OTP ${otp} created. It is on the customer receipt. Enter it to complete.`
              : "Ask the customer for the 6-digit OTP on their receipt, then enter it to complete."
          );
          setSaving(false);
          return;
        }
        if (!deliveryOtpInput.trim()) {
          toast.error("Enter the customer’s 6-digit delivery OTP to mark delivered");
          setSaving(false);
          return;
        }
        await orderService.verifyDeliveryOtp(id, deliveryOtpInput);
        if (note.trim()) {
          await orderService.updateStatus(id, "delivered", note);
        }
        toast.success("OTP verified — order delivered");
        setDeliveryOtpInput("");
        load();
        return;
      }

      await orderService.updateStatus(id, status, note);
      let otpToShare: string | undefined = undefined;
      if (status === "out_for_delivery" || status === "packed") {
        const otp = await orderService.issueDeliveryOtp(id);
        setIssuedOtp(otp);
        otpToShare = otp;
      }
      const custPhone = order?.customer_phone ?? order?.users?.phone;
      toast.success(`Order updated to "${ORDER_STATUS_LABELS[status]}"`, {
        description: "Customer notification logged",
        action: custPhone
          ? {
              label: "WhatsApp Customer",
              onClick: () => sendWhatsAppUpdate(status, otpToShare),
            }
          : undefined,
      });
      load();
    } catch (err: unknown) {
      toast.error(orderErrorMessage(err), { duration: 6000 });
      console.error("Update order status:", err);
    } finally {
      setSaving(false);
    }
  };

  const cancelOrder = async () => {
    if (!id || !confirm("Cancel this order?")) return;
    try {
      await orderService.updateStatus(id, "cancelled", "Cancelled by admin");
      toast.success("Order cancelled");
      const custPhone = order?.customer_phone ?? order?.users?.phone;
      if (custPhone) {
        sendWhatsAppUpdate("cancelled");
      }
      load();
    } catch (err: unknown) {
      toast.error(orderErrorMessage(err), { duration: 6000 });
    }
  };

  const deleteOrder = async () => {
    if (!id || !order) return;
    setDeleting(true);
    try {
      await orderService.deleteOrder(id, { restoreStock: true });
      toast.success(
        `Order #${order.order_number || id.slice(0, 8)} deleted and stock restored`
      );
      router.push("/admin/orders");
    } catch (err: unknown) {
      toast.error(orderErrorMessage(err), { duration: 6000 });
    } finally {
      setDeleting(false);
      setShowDeleteModal(false);
    }
  };

  const sendWhatsAppUpdate = (targetStatus?: string, customOtp?: string) => {
    if (!order) return;
    const phone = order.customer_phone ?? order.users?.phone ?? undefined;
    if (!phone) {
      toast.error("No customer phone number found for this order");
      return;
    }
    const currentOtp = customOtp || issuedOtp || orderService.getDeliveryOtp(order);
    const msg = orderStatusWhatsAppMessage({
      orderNumber: order.order_number ?? order.id,
      status: targetStatus || status || order.order_status,
      customerName: order.customer_name ?? order.users?.name,
      totalAmount: order.total_amount,
      deliveryOtp: currentOtp,
      trackingNotes: note || order.tracking_notes,
    });
    openWhatsAppShare(msg, phone);
  };

  const saveItems = async () => {
    if (!id) return;
    if (items.length === 0) {
      toast.error("Order must have at least one item");
      return;
    }
    setSaving(true);
    try {
      await orderService.updateOrder({
        orderId: id,
        totalAmount: grandTotal,
        deliveryCharge,
        items: mapItems(),
      });
      toast.success("Order items saved");
      load();
    } catch (err: unknown) {
      toast.error(orderErrorMessage(err), { duration: 6000 });
      console.error("Save order items:", err);
    } finally {
      setSaving(false);
    }
  };

  const addProductToOrder = (p: Product) => {
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.productId === p.id);
      if (idx >= 0) {
        return prev.map((it, i) =>
          i === idx ? { ...it, quantity: Number(it.quantity || 0) + 1 } : it
        );
      }
      return [
        ...prev,
        {
          productId: p.id,
          productName: p.name,
          quantity: 1,
          price: p.price,
        },
      ];
    });
    setProductSearch("");
    setShowProductSuggest(false);
  };

  const productSuggestions = (() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    return products
      .filter((p) => {
        const hay = `${p.name} ${p.brand || ""} ${p.barcode || ""}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 10);
  })();

  if (!id) return <p className="p-8">Invalid order.</p>;
  if (!order) return <p>Loading...</p>;

  const deliveryAddress = getOrderAddress(order);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="break-all text-xl font-bold font-mono sm:text-2xl">
            {order.order_number}
          </h1>
          <p className="text-sm text-gray-600">{formatDate(order.created_at)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/orders/invoice?id=${order.id}`}
            target="_blank"
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 shadow-xs hover:bg-gray-50 transition-colors"
          >
            <Printer className="h-3.5 w-3.5 text-emerald-600" />
            Print Systematic Invoice
          </Link>
          {order.is_new && (
            <button
              type="button"
              onClick={async () => {
                await orderService.markOrdersSeen(order.id);
                setOrder((prev) => prev ? { ...prev, is_new: false } : null);
                toast.success("Order marked as read");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer"
            >
              <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
              Mark as read
            </button>
          )}
          <OrderStatusBadge status={order.order_status} />
        </div>
      </div>

      {/* Systematic Visual Fulfillment Pipeline */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Order Fulfillment Stage (Click stage to select)
          </span>
          {order.order_status !== "delivered" && order.order_status !== "cancelled" && (
            <Button
              type="button"
              size="sm"
              loading={saving}
              onClick={updateStatus}
              className="gap-1.5 h-8 text-xs font-bold"
            >
              <span>Apply: {ORDER_STATUS_LABELS[status]}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
          {ORDER_STATUSES.filter((s) => s !== "cancelled").map((st, idx) => {
            const isCurrent =
              order.order_status === st ||
              (String(order.order_status) === "pending" && st === "received");
            const isSelected = status === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatus(st)}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-bold transition cursor-pointer ${
                  isSelected
                    ? "border-green-700 bg-green-700 text-white shadow-xs"
                    : isCurrent
                      ? "border-green-300 bg-green-50 text-green-900"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                {isCurrent ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <span className="text-[10px] opacity-70">{idx + 1}.</span>
                )}
                <span className="truncate">{ORDER_STATUS_LABELS[st]}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="mb-4 font-semibold">Customer</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-gray-500">Name</dt>
              <dd>{order.customer_name ?? order.users?.name}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-500">Mobile</dt>
              <dd>{order.customer_phone ?? order.users?.phone ?? "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-500">Payment</dt>
              <dd>
                {PAYMENT_METHOD_LABELS[order.payment_method ?? "cod"]}
              </dd>
            </div>
            {stripOtpFromNotes(order.tracking_notes) && (
              <div className="flex justify-between">
                <dt className="text-gray-500">Payment Note / UTR</dt>
                <dd className="font-mono text-emerald-800 font-medium">
                  {stripOtpFromNotes(order.tracking_notes)}
                </dd>
              </div>
            )}
          </dl>
          {deliveryAddress ? (
            <div className="mt-4 rounded-lg bg-gray-50 p-3 text-sm">
              <p className="font-medium">Delivery address</p>
              <p>{deliveryAddress.address_line}</p>
              <p>
                {deliveryAddress.city}, {deliveryAddress.state} -{" "}
                {deliveryAddress.postal_code}
              </p>
            </div>
          ) : (
            <p className="mt-4 text-sm text-amber-700">
              {order.address_id
                ? "Address could not be loaded. Run supabase/migrations/008_admin_addresses_read.sql in Supabase, then refresh."
                : "No delivery address saved on this order."}
            </p>
          )}
        </div>

        <div className="rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="mb-4 font-semibold">Confirm Order</h2>
          <div className="mb-4 space-y-2 rounded-lg bg-gray-50 p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-600">Subtotal</span>
              <span className="font-medium">{formatPrice(subtotal)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-600">Delivery charge</span>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500">₹</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={deliveryCharge}
                  onChange={(e) =>
                    setDeliveryCharge(Math.max(0, Number(e.target.value) || 0))
                  }
                  className="w-20 rounded border px-2 py-1 text-right font-medium"
                />
              </div>
            </div>
            <p className="text-xs text-gray-500">
              Free delivery on orders above {formatPrice(FREE_DELIVERY_MIN)} ·
              standard {formatPrice(STANDARD_DELIVERY_CHARGE)}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeliveryCharge(calculateDeliveryCharge(subtotal))}
                className="text-xs font-medium text-green-700 hover:underline cursor-pointer"
              >
                Apply standard ({formatPrice(calculateDeliveryCharge(subtotal))})
              </button>
              <span className="text-gray-300">·</span>
              <button
                type="button"
                onClick={async () => {
                  setDeliveryCharge(0);
                  if (order?.id) {
                    try {
                      await orderService.wipeDeliveryCharge(order.id);
                      toast.success("Delivery fee wiped! Order total updated to items subtotal.");
                      load();
                    } catch (e: unknown) {
                      toast.error(e instanceof Error ? e.message : "Failed to wipe delivery fee");
                    }
                  }
                }}
                className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:underline bg-blue-50 px-2 py-0.5 rounded border border-blue-200 cursor-pointer"
              >
                ✨ Wipe Delivery Fee (Make FREE)
              </button>
            </div>
            <div className="flex justify-between border-t border-gray-200 pt-2 text-base font-bold">
              <span>Grand total</span>
              <span className="text-green-800">{formatPrice(grandTotal)}</span>
            </div>
          </div>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as OrderStatus)}
            className="mb-3 w-full rounded-lg border px-3 py-2 text-sm"
          >
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {ORDER_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
          <div className="mb-3 flex gap-2">
            <Input
              placeholder="Delivery person name"
              value={deliveryPerson}
              onChange={(e) => setDeliveryPerson(e.target.value)}
              className="flex-1"
            />
            <Button
              type="button"
              variant="outline"
              loading={saving}
              onClick={async () => {
                if (!order) return;
                setSaving(true);
                try {
                  await orderService.assignDeliveryPerson(order.id, deliveryPerson);
                  toast.success("Delivery person assigned");
                  load();
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Failed");
                } finally {
                  setSaving(false);
                }
              }}
            >
              Assign
            </Button>
          </div>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            className="mb-3 w-full rounded-lg border px-3 py-2 text-sm"
            rows={2}
          />
          {(status === "delivered" ||
            status === "out_for_delivery" ||
            status === "packed" ||
            order.order_status === "out_for_delivery" ||
            order.order_status === "packed") &&
            order.order_status !== "delivered" && (
              <div className="mb-3 rounded-lg border border-green-200 bg-green-50 p-3">
                <p className="mb-1 flex items-center gap-1 text-sm font-medium text-green-900">
                  <ShieldCheck className="h-4 w-4" />
                  Delivery OTP
                </p>
                <p className="mb-2 text-xs text-green-800">
                  Ask the customer for the 6-digit code printed on their receipt, then enter it
                  to mark delivered.
                </p>
                <Input
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="Enter 6-digit OTP"
                  value={deliveryOtpInput}
                  onChange={(e) => setDeliveryOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                />
                {isSuperAdmin && issuedOtp && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <p className="font-mono text-lg font-bold tracking-widest text-green-900">
                      {issuedOtp}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        openWhatsAppShare(
                          deliveryOtpMessage(order.order_number ?? order.id, issuedOtp),
                          order.customer_phone ?? order.users?.phone ?? undefined
                        )
                      }
                    >
                      WhatsApp OTP to customer
                    </Button>
                  </div>
                )}
              </div>
            )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button onClick={updateStatus} loading={saving} className="w-full sm:w-auto">
              Update Status
            </Button>
            {(order.customer_phone || order.users?.phone) && (
              <Button
                type="button"
                variant="outline"
                onClick={() => sendWhatsAppUpdate(status)}
                className="w-full sm:w-auto border-green-300 text-green-800 hover:bg-green-50"
              >
                <MessageCircle className="mr-1.5 h-4 w-4 text-green-600" />
                WhatsApp Customer
              </Button>
            )}
            <Button variant="danger" onClick={cancelOrder} className="w-full sm:w-auto">
              Cancel Order
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowDeleteModal(true)}
              className="w-full sm:w-auto border-red-200 text-red-600 hover:bg-red-50 hover:border-red-300"
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              Delete Order
            </Button>
          </div>
        </div>
      </div>

      <div className="rounded-xl border bg-white p-6 shadow-sm">
        <h2 className="mb-4 font-semibold">Tracking</h2>
        <OrderTimeline
          currentStatus={order.order_status}
          history={order.tracking_history}
        />
      </div>

      <div className="rounded-xl border bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Order Items</h2>
          <Button size="sm" loading={saving} onClick={saveItems} className="w-full sm:w-auto">
            <Save className="h-4 w-4" /> Save Changes
          </Button>
        </div>
        <div className="-mx-4 max-h-[380px] overflow-y-auto overscroll-contain scrollbar-thin px-4 sm:mx-0 sm:px-0">
        <table className="mb-4 w-full min-w-[32rem] text-sm">
          <thead className="sticky top-0 z-10 border-b border-gray-200 bg-white/95 backdrop-blur-xs">
            <tr className="border-b text-left">
              <th className="py-2">Item</th>
              <th className="py-2">Qty</th>
              <th className="py-2">Price</th>
              <th className="py-2">Total</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => (
              <tr key={idx} className="border-b">
                <td className="py-2">{item.productName}</td>
                <td className="py-2">
                  <input
                    type="number"
                    min={1}
                    value={item.quantity}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, quantity: Number(e.target.value) } : x
                        )
                      )
                    }
                    className="w-16 rounded border px-2 py-1"
                  />
                </td>
                <td className="py-2">
                  <input
                    type="number"
                    min={0}
                    value={item.price}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, price: Number(e.target.value) } : x
                        )
                      )
                    }
                    className="w-20 rounded border px-2 py-1"
                  />
                </td>
                <td className="py-2">{formatPrice(item.price * item.quantity)}</td>
                <td className="py-2">
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={productSearch}
            onFocus={() => {
              if (productSearch.trim()) setShowProductSuggest(true);
            }}
            onBlur={() => setTimeout(() => setShowProductSuggest(false), 160)}
            onChange={(e) => {
              setProductSearch(e.target.value);
              setShowProductSuggest(Boolean(e.target.value.trim()));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && productSuggestions.length > 0) {
                e.preventDefault();
                addProductToOrder(productSuggestions[0]);
              }
            }}
            placeholder="Search product by name or barcode to add..."
            className="h-9 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-green-600 focus:outline-none"
          />
          {showProductSuggest && productSuggestions.length > 0 && (
            <ul className="absolute left-0 top-full z-40 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl divide-y divide-slate-100">
              {productSuggestions.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => addProductToOrder(p)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-green-50"
                  >
                    <span className="font-medium text-slate-900 truncate pr-2">{p.name}</span>
                    <span className="font-mono font-bold text-green-800 shrink-0">
                      {formatPrice(p.price)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="mt-4 space-y-1 border-t pt-4 text-sm">
          <div className="flex justify-between">
            <span className="text-gray-600">Subtotal</span>
            <span>{formatPrice(subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-600">Delivery</span>
            <span>
              {deliveryCharge === 0 ? "FREE" : formatPrice(deliveryCharge)}
            </span>
          </div>
          <div className="flex justify-between text-lg font-bold">
            <span>Grand total</span>
            <span>{formatPrice(grandTotal)}</span>
          </div>
        </div>
      </div>

      <div className="rounded-xl border bg-white p-6 shadow-sm">
        <h2 className="mb-4 font-semibold">Thermal Receipt</h2>
        <ReceiptActions
          data={receiptFromOrder(
            {
              ...order,
              order_items: order.order_items,
              total_amount: grandTotal,
              delivery_charge: deliveryCharge,
            },
            { showDeliveryOtp: isSuperAdmin }
          )}
          settings={settings}
          defaultWidth={settings?.receipt_width ?? "80mm"}
          receiptId="thermal-receipt"
        />
      </div>

      <Button variant="ghost" onClick={() => router.push("/admin/orders")}>
        ← Back to Orders
      </Button>

      {showDeleteModal && order && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-100 text-red-600 shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900">Delete Online Order?</h3>
                <p className="text-xs text-gray-500 font-mono">
                  #{order.order_number ?? order.id.slice(0, 8)}
                </p>
              </div>
            </div>

            <p className="mt-4 text-sm text-gray-600">
              Are you sure you want to permanently delete this order for{" "}
              <strong>{order.customer_name || "Customer"}</strong>?
            </p>

            <div className="mt-3 rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
              📦 <strong>Stock Safety:</strong> If this order was not already cancelled, all reserved product items will be returned to the inventory stock automatically.
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <Button
                variant="outline"
                disabled={deleting}
                onClick={() => setShowDeleteModal(false)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={deleting}
                onClick={deleteOrder}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                Delete Order
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminOrderDetailPage() {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <AdminOrderDetailContent />
    </Suspense>
  );
}
