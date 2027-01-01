"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCheck,
  CheckCircle2,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  Printer,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  UserCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { orderService } from "@/services/order.service";
import { productService } from "@/services/product.service";
import { useAdminOrderNotifications } from "@/hooks/use-admin-order-notifications";
import { useAuth } from "@/hooks/use-auth";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { ReceiptActions } from "@/components/erp/receipt-actions";
import { receiptFromOrder } from "@/utils/receipt";
import { formatPrice, formatDate } from "@/utils/format";
import { OrderStatusBadge } from "@/components/orders/order-status-badge";
import { ORDER_STATUSES, ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS } from "@/lib/constants";
import {
  calculateDeliveryCharge,
  orderItemsSubtotal,
  resolveDeliveryCharge,
} from "@/utils/order-pricing";
import { getOrderAddress } from "@/utils/order-address";
import { deliveryOtpMessage, stripOtpFromNotes } from "@/utils/delivery-otp";
import { openWhatsAppShare, orderStatusWhatsAppMessage } from "@/utils/whatsapp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/utils/cn";
import { printSystematicDocument } from "@/utils/document-print";
import type { Order, OrderStatus, Product } from "@/types/database";

interface DrawerEditableItem {
  id?: string;
  productId: string;
  productName: string;
  quantity: number;
  price: number;
}

const NEXT_STAGE_MAP: Partial<
  Record<string, { next: OrderStatus; label: string; badgeClass: string }>
> = {
  pending: {
    next: "confirmed",
    label: "Confirm",
    badgeClass: "bg-blue-600 hover:bg-blue-700 text-white",
  },
  received: {
    next: "confirmed",
    label: "Confirm",
    badgeClass: "bg-blue-600 hover:bg-blue-700 text-white",
  },
  confirmed: {
    next: "preparing",
    label: "Prepare",
    badgeClass: "bg-indigo-600 hover:bg-indigo-700 text-white",
  },
  preparing: {
    next: "packed",
    label: "Mark Packed",
    badgeClass: "bg-violet-600 hover:bg-violet-700 text-white",
  },
  packed: {
    next: "out_for_delivery",
    label: "Dispatch",
    badgeClass: "bg-amber-600 hover:bg-amber-700 text-white",
  },
  out_for_delivery: {
    next: "delivered",
    label: "Verify OTP & Deliver",
    badgeClass: "bg-emerald-600 hover:bg-emerald-700 text-white",
  },
};

function todayLocalStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function daysAgoLocalStr(days: number) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export default function AdminOrdersPage() {
  const { isSuperAdmin } = useAuth();
  const { settings } = useStoreSettings();
  const [allOrders, setAllOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Quick slide-over fulfillment drawer (with full inline item & delivery editing)
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [drawerItems, setDrawerItems] = useState<DrawerEditableItem[]>([]);
  const [drawerDeliveryCharge, setDrawerDeliveryCharge] = useState(0);
  const [drawerProductSearch, setDrawerProductSearch] = useState("");
  const [showDrawerProdSuggest, setShowDrawerProdSuggest] = useState(false);
  const [savingDrawerItems, setSavingDrawerItems] = useState(false);
  const [showDrawerReceipt, setShowDrawerReceipt] = useState(false);
  const [drawerDeliveryPerson, setDrawerDeliveryPerson] = useState("");
  const [drawerOtpInput, setDrawerOtpInput] = useState("");
  const [drawerNote, setDrawerNote] = useState("");
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  // Delivery OTP prompt modal when advancing from out_for_delivery -> delivered directly in table
  const [otpModalOrder, setOtpModalOrder] = useState<Order | null>(null);
  const [otpModalInput, setOtpModalInput] = useState("");
  const [otpIssuedCode, setOtpIssuedCode] = useState<string | null>(null);

  // Delete & Wipe Delivery modals
  const [deletingOrder, setDeletingOrder] = useState<Order | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [wipingDeliveryOrder, setWipingDeliveryOrder] = useState<Order | null>(null);
  const [wiping, setWiping] = useState(false);
  const [markingSeen, setMarkingSeen] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await orderService.getAll({
        status: "all",
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      setAllOrders(list);
      setSelectedOrder((prev) =>
        prev ? list.find((o) => o.id === prev.id) ?? null : null
      );
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo]);

  const { newOrderCount, clearCount } = useAdminOrderNotifications(() => {
    void load();
  });

  useEffect(() => {
    void load();
    productService.getAll().then(setProducts).catch(() => {});
  }, [load]);

  // Live pipeline counts
  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: allOrders.length,
      received: 0,
      confirmed: 0,
      preparing: 0,
      packed: 0,
      out_for_delivery: 0,
      delivered: 0,
      cancelled: 0,
    };
    for (const o of allOrders) {
      const key = String(o.order_status) === "pending" ? "received" : o.order_status;
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [allOrders]);

  const todaySummary = useMemo(() => {
    const today = todayLocalStr();
    const todayList = allOrders.filter(
      (o) => o.order_status !== "cancelled" && o.created_at.slice(0, 10) === today
    );
    const total = todayList.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const codCount = todayList.filter((o) => (o.payment_method ?? "cod") === "cod").length;
    const paidUpiCount = todayList.filter(
      (o) => o.payment_method !== "cod" && o.payment_status === "paid"
    ).length;
    return {
      count: todayList.length,
      total,
      codCount,
      paidUpiCount,
      activePending:
        (stageCounts.received ?? 0) +
        (stageCounts.confirmed ?? 0) +
        (stageCounts.preparing ?? 0) +
        (stageCounts.packed ?? 0),
    };
  }, [allOrders, stageCounts]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allOrders.filter((o) => {
      if (statusFilter !== "all") {
        const normalized =
          String(o.order_status) === "pending" ? "received" : o.order_status;
        if (normalized !== statusFilter) return false;
      }
      if (!q) return true;
      const addr = getOrderAddress(o);
      const hay = [
        o.order_number,
        o.id,
        o.customer_name,
        o.users?.name,
        o.customer_phone,
        o.users?.phone,
        o.delivery_person,
        addr?.address_line,
        addr?.city,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allOrders, statusFilter, search]);

  const openDrawer = (order: Order) => {
    // Delivered orders cannot be re-opened in the fulfillment drawer
    if (order.order_status === "delivered") return;

    const mapped: DrawerEditableItem[] = (order.order_items ?? []).map((it) => ({
      id: it.id,
      productId: it.product_id,
      productName: it.products?.name ?? "Item",
      quantity: Number(it.quantity || 1),
      price: Number(it.price || 0),
    }));
    const sub = orderItemsSubtotal(mapped);

    setSelectedOrder(order);
    setDrawerItems(mapped);
    setDrawerDeliveryCharge(
      resolveDeliveryCharge(sub, order.total_amount, order.delivery_charge)
    );
    setDrawerProductSearch("");
    setShowDrawerProdSuggest(false);
    setShowDrawerReceipt(false);
    setDrawerDeliveryPerson(order.delivery_person ?? "");
    setDrawerOtpInput("");
    setDrawerNote("");
    if (order.is_new) {
      void orderService.markOrdersSeen(order.id);
    }
  };

  const drawerSubtotal = orderItemsSubtotal(drawerItems);
  const drawerGrandTotal = Math.round((drawerSubtotal + drawerDeliveryCharge) * 100) / 100;

  const drawerProductSuggestions = useMemo(() => {
    const q = drawerProductSearch.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    return products
      .filter((p) => {
        const hay = `${p.name} ${p.brand || ""} ${p.barcode || ""}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 10);
  }, [products, drawerProductSearch]);

  const addProductToDrawer = (p: Product) => {
    setDrawerItems((prev) => {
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
          price: Number(p.price || 0),
        },
      ];
    });
    setDrawerProductSearch("");
    setShowDrawerProdSuggest(false);
  };

  const saveDrawerItems = async () => {
    if (!selectedOrder) return;
    if (drawerItems.length === 0) {
      toast.error("Order must have at least one item");
      return;
    }
    setSavingDrawerItems(true);
    try {
      await orderService.updateOrder({
        orderId: selectedOrder.id,
        totalAmount: drawerGrandTotal,
        deliveryCharge: drawerDeliveryCharge,
        items: drawerItems.map((it) => ({
          id: it.id,
          productId: it.productId,
          quantity: it.quantity,
          price: it.price,
        })),
      });
      toast.success("Order items & totals updated");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save order items");
    } finally {
      setSavingDrawerItems(false);
    }
  };

  const advanceOrderStage = async (order: Order, targetStatus: OrderStatus, note?: string) => {
    if (targetStatus === "delivered") {
      const existingOtp = orderService.getDeliveryOtp(order);
      if (!existingOtp) {
        setUpdatingOrderId(order.id);
        try {
          const code = await orderService.issueDeliveryOtp(order.id);
          setOtpIssuedCode(code);
          setOtpModalOrder(order);
          setOtpModalInput("");
          toast.message(
            isSuperAdmin
              ? `Delivery OTP ${code} created. Enter OTP from customer to complete.`
              : "Ask the customer for the 6-digit OTP on their order receipt."
          );
          await load();
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Failed to issue OTP");
        } finally {
          setUpdatingOrderId(null);
        }
        return;
      }
      setOtpIssuedCode(existingOtp);
      setOtpModalOrder(order);
      setOtpModalInput("");
      return;
    }

    setUpdatingOrderId(order.id);
    try {
      await orderService.updateStatus(order.id, targetStatus, note);
      let otpToShare: string | undefined;
      if (targetStatus === "packed" || targetStatus === "out_for_delivery") {
        otpToShare = await orderService.issueDeliveryOtp(order.id);
      }
      if (order.is_new) {
        void orderService.markOrdersSeen(order.id);
      }
      const phone = order.customer_phone ?? order.users?.phone;
      toast.success(
        `Order #${order.order_number ?? order.id.slice(0, 8)} → ${ORDER_STATUS_LABELS[targetStatus]}`,
        phone
          ? {
              action: {
                label: "WhatsApp Customer",
                onClick: () => {
                  const msg = orderStatusWhatsAppMessage({
                    orderNumber: order.order_number ?? order.id,
                    status: targetStatus,
                    customerName: order.customer_name ?? order.users?.name,
                    totalAmount: order.total_amount,
                    deliveryOtp: otpToShare || orderService.getDeliveryOtp(order),
                    trackingNotes: note || order.tracking_notes,
                  });
                  openWhatsAppShare(msg, phone);
                },
              },
            }
          : undefined
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update order");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const confirmOtpDelivery = async (order: Order, otpCode: string, note?: string) => {
    if (!otpCode.trim()) {
      toast.error("Enter the 6-digit delivery OTP");
      return;
    }
    setUpdatingOrderId(order.id);
    try {
      await orderService.verifyDeliveryOtp(order.id, otpCode);
      if (note?.trim()) {
        await orderService.updateStatus(order.id, "delivered", note.trim());
      }
      toast.success(`Order #${order.order_number ?? order.id.slice(0, 8)} marked Delivered!`);
      setOtpModalOrder(null);
      setOtpModalInput("");
      setDrawerOtpInput("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "OTP verification failed");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleDeleteOrder = async () => {
    if (!deletingOrder) return;
    setDeleting(true);
    try {
      await orderService.deleteOrder(deletingOrder.id, { restoreStock: true });
      toast.success(
        `Order #${deletingOrder.order_number || deletingOrder.id.slice(0, 8)} deleted and stock restored.`
      );
      setDeletingOrder(null);
      await load();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to delete order");
    } finally {
      setDeleting(false);
    }
  };

  const handleWipeDelivery = async () => {
    if (!wipingDeliveryOrder) return;
    setWiping(true);
    try {
      await orderService.wipeDeliveryCharge(wipingDeliveryOrder.id);
      toast.success(
        `Delivery fee wiped for order #${wipingDeliveryOrder.order_number || wipingDeliveryOrder.id.slice(0, 8)}.`
      );
      setWipingDeliveryOrder(null);
      await load();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to wipe delivery fee");
    } finally {
      setWiping(false);
    }
  };

  const handleMarkAllSeen = async () => {
    setMarkingSeen(true);
    try {
      await orderService.markOrdersSeen();
      clearCount();
      toast.success("All online orders marked as read");
      await load();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to mark orders as read");
    } finally {
      setMarkingSeen(false);
    }
  };

  const printOrdersRegister = () => {
    printSystematicDocument(
      {
        docTitle: "ONLINE STORE ORDERS AUDIT REGISTER",
        docBadge: "DISPATCH & FULFILLMENT COPY",
        docDate: new Date().toLocaleDateString("en-IN", { dateStyle: "medium" }),
        metadata: [
          {
            label: "Status Filter",
            value:
              statusFilter === "all"
                ? "All Orders"
                : ORDER_STATUS_LABELS[statusFilter] || statusFilter,
          },
          { label: "Orders Count", value: `${filteredOrders.length} orders` },
        ],
        columns: [
          { header: "#", width: "35px", align: "center" },
          { header: "Order #", align: "left" },
          { header: "Customer Name", align: "left" },
          { header: "Phone", align: "left" },
          { header: "Status", align: "center" },
          { header: "Date", align: "left" },
          { header: "Delivery Fee", align: "right" },
          { header: "Total Value", align: "right" },
        ],
        rows: filteredOrders.map((o, idx) => ({
          cells: [
            idx + 1,
            o.order_number ?? o.id.slice(0, 8),
            o.customer_name ?? o.users?.name ?? "Customer",
            o.customer_phone ?? "—",
            ORDER_STATUS_LABELS[o.order_status] || o.order_status,
            formatDate(o.created_at),
            Number(o.delivery_charge || 0) === 0 ? "FREE" : formatPrice(o.delivery_charge),
            formatPrice(o.total_amount),
          ],
        })),
        summaryRows: [
          { label: "Total Filtered Orders", value: `${filteredOrders.length} orders`, isBold: true },
          {
            label: "Total Order Volume Value",
            value: formatPrice(
              filteredOrders.reduce((acc, o) => acc + Number(o.total_amount || 0), 0)
            ),
            isBold: true,
            isHighlight: true,
          },
        ],
        notes: [
          "Complete dispatch and online fulfillment registry for Odhavram General Store e-commerce orders.",
        ],
        signatories: ["Fulfillment Officer", "Delivery Coordinator", "Store Manager Sign"],
      },
      "Online-Orders-Register"
    );
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl text-slate-900">
            Online Order Fulfillment Center
          </h1>
          <p className="text-xs sm:text-sm text-gray-500">
            Process incoming web orders in 1 click: Confirm → Prepare → Pack → Dispatch → Deliver
          </p>
          {newOrderCount > 0 && (
            <p className="mt-1 text-xs font-bold text-amber-700">
              🔔 {newOrderCount} new order(s) waiting for review
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void load()}
            className="gap-1.5"
          >
            <RefreshCw className="h-4 w-4 text-slate-600" />
            <span>Refresh</span>
          </Button>
          {filteredOrders.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={printOrdersRegister}
              className="gap-1.5 font-bold"
            >
              <Printer className="h-4 w-4 text-emerald-600" />
              <span>Print Register</span>
            </Button>
          )}
          <Button
            variant="outline"
            disabled={markingSeen}
            onClick={handleMarkAllSeen}
            className="gap-1.5 font-bold border-green-300 text-green-800 hover:bg-green-50 cursor-pointer"
          >
            <CheckCheck className="h-4 w-4 text-green-600" />
            <span>{markingSeen ? "Marking..." : "Mark all read"}</span>
          </Button>
        </div>
      </div>

      {/* Quick Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-amber-800">
            Pending Fulfillment
          </p>
          <p className="mt-0.5 text-xl font-black text-amber-950 tabular-nums">
            {todaySummary.activePending}
          </p>
          <p className="text-[11px] text-amber-700">
            {stageCounts.received} new · {stageCounts.packed} packed
          </p>
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-blue-800">
            Out for Delivery
          </p>
          <p className="mt-0.5 text-xl font-black text-blue-950 tabular-nums">
            {stageCounts.out_for_delivery}
          </p>
          <p className="text-[11px] text-blue-700">Awaiting OTP verification</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
            Today&apos;s Online Orders
          </p>
          <p className="mt-0.5 text-xl font-black text-emerald-950 tabular-nums">
            {formatPrice(todaySummary.total)}
          </p>
          <p className="text-[11px] text-emerald-700">
            {todaySummary.count} orders ({todaySummary.codCount} COD · {todaySummary.paidUpiCount} UPI)
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Total Delivered
          </p>
          <p className="mt-0.5 text-xl font-black text-slate-900 tabular-nums">
            {stageCounts.delivered}
          </p>
          <p className="text-[11px] text-slate-500">{stageCounts.cancelled} cancelled</p>
        </div>
      </div>

      {/* Stage Filter Pipeline Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-2xs">
        <button
          type="button"
          onClick={() => setStatusFilter("all")}
          className={cn(
            "rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer",
            statusFilter === "all"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-slate-100"
          )}
        >
          All ({stageCounts.all})
        </button>
        {ORDER_STATUSES.map((st) => {
          const active = statusFilter === st;
          const cnt = stageCounts[st] ?? 0;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer",
                active
                  ? "bg-green-700 text-white shadow-2xs"
                  : "text-slate-600 hover:bg-slate-100"
              )}
            >
              <span>{ORDER_STATUS_LABELS[st]}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.2 text-[10px] tabular-nums",
                  active
                    ? "bg-white/20 text-white"
                    : st === "received" && cnt > 0
                      ? "bg-amber-100 text-amber-800"
                      : "bg-slate-100 text-slate-600"
                )}
              >
                {cnt}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & Date Filter Toolbar */}
      <div className="grid gap-2.5 rounded-xl border bg-white p-3 shadow-xs sm:grid-cols-2 lg:grid-cols-12 items-center">
        <div className="relative lg:col-span-5">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, customer name, mobile, delivery boy, area..."
            className="h-9 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-sm focus:border-green-600 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5 lg:col-span-3">
          <button
            type="button"
            onClick={() => {
              setDateFrom("");
              setDateTo("");
            }}
            className={cn(
              "rounded-md border px-2.5 py-1.5 text-xs font-semibold cursor-pointer",
              !dateFrom && !dateTo
                ? "border-green-600 bg-green-50 text-green-800"
                : "border-slate-200 text-slate-600 hover:bg-slate-50"
            )}
          >
            All Dates
          </button>
          <button
            type="button"
            onClick={() => {
              const t = todayLocalStr();
              setDateFrom(t);
              setDateTo(t);
            }}
            className={cn(
              "rounded-md border px-2.5 py-1.5 text-xs font-semibold cursor-pointer",
              dateFrom === todayLocalStr() && dateTo === todayLocalStr()
                ? "border-green-600 bg-green-50 text-green-800"
                : "border-slate-200 text-slate-600 hover:bg-slate-50"
            )}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => {
              setDateFrom(daysAgoLocalStr(7));
              setDateTo(todayLocalStr());
            }}
            className={cn(
              "rounded-md border px-2.5 py-1.5 text-xs font-semibold cursor-pointer",
              dateFrom === daysAgoLocalStr(7)
                ? "border-green-600 bg-green-50 text-green-800"
                : "border-slate-200 text-slate-600 hover:bg-slate-50"
            )}
          >
            7 Days
          </button>
        </div>
        <div className="flex items-center gap-2 lg:col-span-4">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-9 flex-1 rounded-lg border border-slate-200 px-2.5 text-xs"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="h-9 flex-1 rounded-lg border border-slate-200 px-2.5 text-xs"
          />
        </div>
      </div>

      {/* Systematic Orders Queue Table */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="max-h-[calc(100vh-310px)] min-h-[320px] overflow-auto overscroll-contain scrollbar-thin">
          <table className="w-full min-w-[54rem] text-sm">
            <thead className="sticky top-0 z-10 border-b border-gray-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <tr>
                <th className="px-3.5 py-3 text-left">Order &amp; Time</th>
                <th className="px-3.5 py-3 text-left">Customer &amp; Address</th>
                <th className="px-3.5 py-3 text-left">Items</th>
                <th className="px-3.5 py-3 text-left">Payment &amp; Total</th>
                <th className="px-3.5 py-3 text-left">Stage &amp; Quick Step</th>
                <th className="px-3.5 py-3 text-right">Tools</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-gray-500">
                    Loading online orders...
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-gray-500">
                    No matching orders found.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const addr = getOrderAddress(order);
                  const nextAction = NEXT_STAGE_MAP[order.order_status];
                  const orderItems = order.order_items ?? [];
                  const itemQty = orderItems.reduce((s, it) => s + Number(it.quantity || 0), 0);
                  const delFee = Number(order.delivery_charge ?? 0);
                  const isBusy = updatingOrderId === order.id;

                  return (
                    <tr
                      key={order.id}
                      className={cn(
                        "transition-colors hover:bg-slate-50/90",
                        (order.order_status === "received" ||
                          String(order.order_status) === "pending") &&
                          "bg-amber-50/50",
                        selectedOrder?.id === order.id && "bg-blue-50/60"
                      )}
                    >
                      <td className="px-3.5 py-3 align-top">
                        {order.order_status === "delivered" ? (
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-bold text-slate-700">
                                {order.order_number ?? order.id.slice(0, 8)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500 whitespace-nowrap">
                              {formatDate(order.created_at)}
                            </p>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openDrawer(order)}
                            className="text-left group cursor-pointer"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-bold text-green-800 group-hover:underline">
                                {order.order_number ?? order.id.slice(0, 8)}
                              </span>
                              {order.is_new && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-black text-amber-800 uppercase animate-pulse">
                                  NEW
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500 whitespace-nowrap">
                              {formatDate(order.created_at)}
                            </p>
                          </button>
                        )}
                      </td>

                      <td className="px-3.5 py-3 align-top max-w-[240px]">
                        <p className="font-semibold text-slate-900">
                          {order.customer_name ?? order.users?.name ?? "Customer"}
                        </p>
                        {(order.customer_phone || order.users?.phone) && (
                          <p className="text-xs font-mono text-slate-600">
                            {order.customer_phone ?? order.users?.phone}
                          </p>
                        )}
                        {addr && (
                          <p className="mt-0.5 text-[11px] text-slate-500 truncate" title={`${addr.address_line}, ${addr.city}`}>
                            {addr.address_line}, {addr.city}
                          </p>
                        )}
                        {order.delivery_person && (
                          <p className="mt-0.5 text-[10px] font-semibold text-indigo-700">
                            Rider: {order.delivery_person}
                          </p>
                        )}
                      </td>

                      <td className="px-3.5 py-3 align-top max-w-[200px]">
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
                          <Package className="h-3 w-3" />
                          {orderItems.length} item{orderItems.length === 1 ? "" : "s"} ({itemQty} qty)
                        </span>
                        {orderItems.length > 0 && (
                          <p className="mt-1 text-[11px] text-slate-500 line-clamp-2">
                            {orderItems
                              .slice(0, 3)
                              .map((it) => `${it.products?.name ?? "Item"} ×${it.quantity}`)
                              .join(", ")}
                          </p>
                        )}
                      </td>

                      <td className="px-3.5 py-3 align-top">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900 tabular-nums">
                            {formatPrice(order.total_amount)}
                          </span>
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                              order.payment_method === "cod"
                                ? "bg-amber-100 text-amber-800"
                                : order.payment_status === "paid"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-blue-100 text-blue-800"
                            )}
                          >
                            {order.payment_method === "cod"
                              ? "COD"
                              : order.payment_status === "paid"
                                ? "UPI PAID"
                                : "UPI"}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 whitespace-nowrap">
                          Del:{" "}
                          {delFee === 0 ? (
                            <span className="font-semibold text-emerald-700">FREE</span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <span className="font-semibold text-blue-700">
                                +{formatPrice(delFee)}
                              </span>
                              <button
                                type="button"
                                onClick={() => setWipingDeliveryOrder(order)}
                                className="rounded border border-blue-200 bg-blue-50 px-1 py-0.2 text-[10px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                              >
                                Wipe
                              </button>
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-3.5 py-3 align-top">
                        <div className="flex flex-col items-start gap-1.5">
                          <OrderStatusBadge status={order.order_status} />
                          {nextAction && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void advanceOrderStage(order, nextAction.next)}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold shadow-2xs transition cursor-pointer disabled:opacity-50",
                                nextAction.badgeClass
                              )}
                            >
                              <span>{isBusy ? "Updating..." : nextAction.label}</span>
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={order.order_status === "delivered"}
                            onClick={() => openDrawer(order)}
                            className={cn(
                              "rounded-md border px-2 py-1 text-xs font-semibold transition",
                              order.order_status === "delivered"
                                ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                            )}
                            title={
                              order.order_status === "delivered"
                                ? "Delivered orders are locked from fulfillment"
                                : "Fulfill & Edit Order"
                            }
                          >
                            Fulfill
                          </button>
                          {(order.customer_phone || order.users?.phone) && (
                            <button
                              type="button"
                              onClick={() => {
                                const msg = orderStatusWhatsAppMessage({
                                  orderNumber: order.order_number ?? order.id,
                                  status: order.order_status,
                                  customerName: order.customer_name ?? order.users?.name,
                                  totalAmount: order.total_amount,
                                  deliveryOtp: orderService.getDeliveryOtp(order),
                                  trackingNotes: order.tracking_notes,
                                });
                                openWhatsAppShare(
                                  msg,
                                  order.customer_phone ?? order.users?.phone ?? undefined
                                );
                              }}
                              className="rounded p-1.5 text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                              title="WhatsApp Customer"
                            >
                              <MessageCircle className="h-4 w-4" />
                            </button>
                          )}
                          <Link
                            href={`/orders/invoice?id=${order.id}`}
                            className="rounded p-1.5 text-slate-600 hover:bg-slate-100"
                            title="Print Invoice"
                          >
                            <Printer className="h-4 w-4" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setDeletingOrder(order)}
                            className="rounded p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                            title="Delete Order"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-gray-200 bg-gray-50/80 px-4 py-2 text-xs text-gray-500 flex items-center justify-between">
          <span>
            Showing <strong>{filteredOrders.length}</strong> of {allOrders.length} order(s)
          </span>
          <span className="hidden sm:inline text-gray-400">
            Click any Order # or &ldquo;Fulfill&rdquo; for quick packing &amp; dispatch drawer
          </span>
        </div>
      </div>

      {/* Quick Slide-Over Fulfillment Drawer */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-2xs">
          <div className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b bg-[#1a365d] px-5 py-3.5 text-white">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-mono text-base font-bold">
                    {selectedOrder.order_number ?? selectedOrder.id.slice(0, 8)}
                  </h2>
                  <OrderStatusBadge status={selectedOrder.order_status} />
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  {formatDate(selectedOrder.created_at)} ·{" "}
                  {PAYMENT_METHOD_LABELS[selectedOrder.payment_method ?? "cod"]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Customer & Address */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 text-sm">
                    {selectedOrder.customer_name ?? selectedOrder.users?.name ?? "Customer"}
                  </span>
                  {(selectedOrder.customer_phone || selectedOrder.users?.phone) && (
                    <a
                      href={`tel:${selectedOrder.customer_phone ?? selectedOrder.users?.phone}`}
                      className="inline-flex items-center gap-1 font-mono font-bold text-green-700 hover:underline"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      {selectedOrder.customer_phone ?? selectedOrder.users?.phone}
                    </a>
                  )}
                </div>
                {(() => {
                  const addr = getOrderAddress(selectedOrder);
                  if (!addr) return null;
                  return (
                    <p className="flex items-start gap-1.5 text-slate-600">
                      <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" />
                      <span>
                        {addr.address_line}, {addr.city}, {addr.state} - {addr.postal_code}
                      </span>
                    </p>
                  );
                })()}
                {stripOtpFromNotes(selectedOrder.tracking_notes) && (
                  <p className="text-emerald-800 font-medium">
                    Note / UTR: {stripOtpFromNotes(selectedOrder.tracking_notes)}
                  </p>
                )}
              </div>

              {/* Inline Order Items & Totals Editor */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Packing List &amp; Edit Items ({drawerItems.length} items)
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    loading={savingDrawerItems}
                    onClick={() => void saveDrawerItems()}
                    className="h-7 gap-1 px-2.5 text-xs font-bold"
                  >
                    <Save className="h-3 w-3" />
                    Save Items
                  </Button>
                </div>

                {/* Add product search inside drawer */}
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={drawerProductSearch}
                    onFocus={() => {
                      if (drawerProductSearch.trim()) setShowDrawerProdSuggest(true);
                    }}
                    onBlur={() => setTimeout(() => setShowDrawerProdSuggest(false), 150)}
                    onChange={(e) => {
                      setDrawerProductSearch(e.target.value);
                      setShowDrawerProdSuggest(Boolean(e.target.value.trim()));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && drawerProductSuggestions.length > 0) {
                        e.preventDefault();
                        addProductToDrawer(drawerProductSuggestions[0]);
                      }
                    }}
                    placeholder="Search product by name/barcode to add..."
                    className="h-8 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs focus:border-green-600 focus:outline-none"
                  />
                  {showDrawerProdSuggest && drawerProductSuggestions.length > 0 && (
                    <ul className="absolute left-0 top-full z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl divide-y divide-slate-100">
                      {drawerProductSuggestions.map((p) => (
                        <li key={p.id}>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => addProductToDrawer(p)}
                            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-green-50"
                          >
                            <span className="font-medium text-slate-900 truncate pr-2">
                              {p.name}
                            </span>
                            <span className="font-mono font-bold text-green-800 shrink-0">
                              {formatPrice(p.price)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b text-slate-500">
                      <tr>
                        <th className="px-2.5 py-2 text-left">Product</th>
                        <th className="px-1.5 py-2 text-right w-16">Qty</th>
                        <th className="px-1.5 py-2 text-right w-20">Rate</th>
                        <th className="px-2 py-2 text-right">Total</th>
                        <th className="w-7" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {drawerItems.map((it, idx) => (
                        <tr key={`${it.productId}-${idx}`}>
                          <td className="px-2.5 py-1.5 font-medium text-slate-900">
                            {it.productName}
                          </td>
                          <td className="px-1 py-1 text-right">
                            <input
                              type="number"
                              min={0.1}
                              step="any"
                              value={it.quantity}
                              onChange={(e) => {
                                const val = Number(e.target.value) || 0;
                                setDrawerItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, quantity: val } : row
                                  )
                                );
                              }}
                              className="h-7 w-14 rounded border border-slate-200 px-1 text-right font-bold"
                            />
                          </td>
                          <td className="px-1 py-1 text-right">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={it.price}
                              onChange={(e) => {
                                const val = Number(e.target.value) || 0;
                                setDrawerItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, price: val } : row
                                  )
                                );
                              }}
                              className="h-7 w-16 rounded border border-slate-200 px-1 text-right font-mono"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono font-semibold">
                            {formatPrice(Number(it.price || 0) * Number(it.quantity || 0))}
                          </td>
                          <td className="pr-1.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setDrawerItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="rounded p-1 text-red-500 hover:bg-red-50 cursor-pointer"
                              title="Remove item"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="border-t bg-slate-50 px-3 py-2 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600">Items Subtotal</span>
                      <span className="font-semibold">{formatPrice(drawerSubtotal)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Delivery Charge (₹)</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setDrawerDeliveryCharge(calculateDeliveryCharge(drawerSubtotal))
                          }
                          className="text-[10px] font-semibold text-green-700 hover:underline cursor-pointer"
                        >
                          Std
                        </button>
                        <button
                          type="button"
                          onClick={() => setDrawerDeliveryCharge(0)}
                          className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                        >
                          FREE
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={drawerDeliveryCharge}
                          onChange={(e) =>
                            setDrawerDeliveryCharge(Math.max(0, Number(e.target.value) || 0))
                          }
                          className="h-7 w-16 rounded border border-slate-300 bg-white px-1.5 text-right font-mono font-bold"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200 pt-1.5 text-sm font-black text-slate-900">
                      <span>Grand Total</span>
                      <span className="font-mono text-green-800">
                        {formatPrice(drawerGrandTotal)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 1-Click Stage Stepper */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Quick Stage Action
                </h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {ORDER_STATUSES.filter((s) => s !== "cancelled").map((st) => {
                    const isCurrent =
                      selectedOrder.order_status === st ||
                      (String(selectedOrder.order_status) === "pending" && st === "received");
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={updatingOrderId === selectedOrder.id || isCurrent}
                        onClick={() => void advanceOrderStage(selectedOrder, st, drawerNote)}
                        className={cn(
                          "flex items-center justify-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-bold transition cursor-pointer disabled:cursor-default",
                          isCurrent
                            ? "border-green-600 bg-green-600 text-white"
                            : "border-slate-200 bg-white text-slate-700 hover:border-green-500 hover:bg-green-50"
                        )}
                      >
                        {isCurrent && <CheckCircle2 className="h-3.5 w-3.5" />}
                        <span>{ORDER_STATUS_LABELS[st]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Delivery Rider Assignment */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <UserCheck className="h-3.5 w-3.5 text-indigo-600" />
                  Assign Delivery Rider
                </label>
                <div className="flex gap-2">
                  <Input
                    placeholder="Delivery person name"
                    value={drawerDeliveryPerson}
                    onChange={(e) => setDrawerDeliveryPerson(e.target.value)}
                    className="h-9 text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={updatingOrderId === selectedOrder.id}
                    onClick={async () => {
                      setUpdatingOrderId(selectedOrder.id);
                      try {
                        await orderService.assignDeliveryPerson(
                          selectedOrder.id,
                          drawerDeliveryPerson
                        );
                        toast.success("Delivery rider assigned");
                        await load();
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Failed");
                      } finally {
                        setUpdatingOrderId(null);
                      }
                    }}
                  >
                    Assign
                  </Button>
                </div>
                <Input
                  placeholder="Optional tracking note for status update..."
                  value={drawerNote}
                  onChange={(e) => setDrawerNote(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>

              {/* Inline Delivery OTP Box */}
              {selectedOrder.order_status !== "delivered" &&
                selectedOrder.order_status !== "cancelled" && (
                  <div className="rounded-xl border border-green-200 bg-green-50/70 p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-green-900">
                        <ShieldCheck className="h-4 w-4 text-green-700" />
                        Delivery OTP Verification
                      </span>
                      {isSuperAdmin && orderService.getDeliveryOtp(selectedOrder) && (
                        <span className="font-mono text-sm font-black tracking-widest text-green-900">
                          {orderService.getDeliveryOtp(selectedOrder)}
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Input
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="Enter 6-digit OTP"
                        value={drawerOtpInput}
                        onChange={(e) =>
                          setDrawerOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6))
                        }
                        className="h-9 bg-white font-mono text-sm font-bold"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={updatingOrderId === selectedOrder.id}
                        onClick={() =>
                          void confirmOtpDelivery(selectedOrder, drawerOtpInput, drawerNote)
                        }
                      >
                        Deliver
                      </Button>
                    </div>
                  </div>
                )}
              {showDrawerReceipt && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-600">
                    Thermal Receipt Preview &amp; Print
                  </h3>
                  <ReceiptActions
                    data={receiptFromOrder(
                      {
                        ...selectedOrder,
                        total_amount: drawerGrandTotal,
                        delivery_charge: drawerDeliveryCharge,
                      },
                      { showDeliveryOtp: isSuperAdmin }
                    )}
                    settings={settings}
                    defaultWidth={settings?.receipt_width ?? "80mm"}
                    receiptId="drawer-thermal-receipt"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-slate-50 px-5 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowDrawerReceipt((v) => !v)}
                  className="gap-1 text-xs"
                >
                  <Printer className="h-3.5 w-3.5 text-slate-700" />
                  {showDrawerReceipt ? "Hide Receipt" : "Thermal Receipt"}
                </Button>
                <Link href={`/orders/invoice?id=${selectedOrder.id}`} target="_blank">
                  <Button type="button" size="sm" variant="outline" className="gap-1 text-xs">
                    <Printer className="h-3.5 w-3.5 text-emerald-600" />
                    A4 Invoice
                  </Button>
                </Link>
                {(selectedOrder.customer_phone || selectedOrder.users?.phone) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const msg = orderStatusWhatsAppMessage({
                        orderNumber: selectedOrder.order_number ?? selectedOrder.id,
                        status: selectedOrder.order_status,
                        customerName:
                          selectedOrder.customer_name ?? selectedOrder.users?.name,
                        totalAmount: selectedOrder.total_amount,
                        deliveryOtp: orderService.getDeliveryOtp(selectedOrder),
                        trackingNotes: selectedOrder.tracking_notes,
                      });
                      openWhatsAppShare(
                        msg,
                        selectedOrder.customer_phone ??
                          selectedOrder.users?.phone ??
                          undefined
                      );
                    }}
                    className="gap-1 text-xs border-green-300 text-green-800 hover:bg-green-50"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-green-600" />
                    WhatsApp
                  </Button>
                )}
              </div>
              {selectedOrder.order_status !== "cancelled" && (
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  disabled={updatingOrderId === selectedOrder.id}
                  onClick={() => {
                    if (!confirm("Cancel this order? Reserved stock will be restored.")) return;
                    void advanceOrderStage(selectedOrder, "cancelled", "Cancelled by admin");
                  }}
                >
                  Cancel Order
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delivery OTP Modal (triggered by 1-click "Verify OTP & Deliver" in table) */}
      {otpModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-green-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Verify Delivery OTP</h3>
                  <p className="text-xs font-mono text-slate-500">
                    #{otpModalOrder.order_number ?? otpModalOrder.id.slice(0, 8)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOtpModalOrder(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Ask customer <strong>{otpModalOrder.customer_name || "Customer"}</strong> for the
              6-digit delivery code on their order receipt.
            </p>
            {isSuperAdmin && otpIssuedCode && (
              <div className="flex items-center justify-between rounded-lg border border-green-200 bg-green-50 px-3 py-2">
                <span className="font-mono text-base font-black tracking-widest text-green-900">
                  {otpIssuedCode}
                </span>
                {(otpModalOrder.customer_phone || otpModalOrder.users?.phone) && (
                  <button
                    type="button"
                    onClick={() =>
                      openWhatsAppShare(
                        deliveryOtpMessage(
                          otpModalOrder.order_number ?? otpModalOrder.id,
                          otpIssuedCode
                        ),
                        otpModalOrder.customer_phone ??
                          otpModalOrder.users?.phone ??
                          undefined
                      )
                    }
                    className="text-xs font-bold text-green-700 hover:underline cursor-pointer"
                  >
                    WhatsApp OTP
                  </button>
                )}
              </div>
            )}
            <Input
              inputMode="numeric"
              maxLength={6}
              autoFocus
              placeholder="Enter 6-digit OTP..."
              value={otpModalInput}
              onChange={(e) => setOtpModalInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="font-mono text-center text-lg font-bold tracking-widest"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOtpModalOrder(null)}>
                Cancel
              </Button>
              <Button
                loading={updatingOrderId === otpModalOrder.id}
                onClick={() => void confirmOtpDelivery(otpModalOrder, otpModalInput)}
              >
                Confirm &amp; Deliver
              </Button>
            </div>
          </div>
        </div>
      )}

      {deletingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-100 text-red-600 shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900">Delete Online Order?</h3>
                <p className="text-xs text-gray-500 font-mono">
                  #{deletingOrder.order_number ?? deletingOrder.id.slice(0, 8)}
                </p>
              </div>
            </div>
            <p className="mt-4 text-sm text-gray-600">
              Permanently delete this order for{" "}
              <strong>{deletingOrder.customer_name || "Customer"}</strong> (Total:{" "}
              {formatPrice(deletingOrder.total_amount)})?
            </p>
            <div className="mt-3 rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
              📦 If this order was not cancelled, all reserved items are automatically restored to stock.
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <Button
                variant="outline"
                disabled={deleting}
                onClick={() => setDeletingOrder(null)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={deleting}
                onClick={handleDeleteOrder}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                Delete Order
              </Button>
            </div>
          </div>
        </div>
      )}

      {wipingDeliveryOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 text-blue-600 shrink-0">
                <Truck className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900">Wipe Delivery Fee?</h3>
                <p className="text-xs text-gray-500 font-mono">
                  #{wipingDeliveryOrder.order_number ?? wipingDeliveryOrder.id.slice(0, 8)}
                </p>
              </div>
            </div>
            <p className="mt-4 text-sm text-gray-600">
              Make delivery <strong>FREE (₹0.00)</strong> for{" "}
              <strong>{wipingDeliveryOrder.customer_name || "Customer"}</strong>?
            </p>
            <div className="mt-3 space-y-1.5 rounded-lg bg-blue-50/70 border border-blue-200 p-3 text-xs text-blue-900">
              <div className="flex justify-between">
                <span>Items Subtotal:</span>
                <span className="font-bold">
                  {formatPrice(
                    Math.max(
                      0,
                      Number(wipingDeliveryOrder.total_amount) -
                        Number(wipingDeliveryOrder.delivery_charge ?? 0)
                    )
                  )}
                </span>
              </div>
              <div className="flex justify-between text-blue-700">
                <span>Current Delivery Fee:</span>
                <span className="line-through font-semibold">
                  {Number(wipingDeliveryOrder.delivery_charge ?? 0) === 0
                    ? "FREE"
                    : formatPrice(Number(wipingDeliveryOrder.delivery_charge))}
                </span>
              </div>
              <div className="flex justify-between border-t border-blue-200 pt-1.5 font-bold text-emerald-800 text-sm">
                <span>New Grand Total:</span>
                <span>
                  {formatPrice(
                    Math.max(
                      0,
                      Number(wipingDeliveryOrder.total_amount) -
                        Number(wipingDeliveryOrder.delivery_charge ?? 0)
                    )
                  )}
                </span>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <Button
                variant="outline"
                disabled={wiping}
                onClick={() => setWipingDeliveryOrder(null)}
              >
                Cancel
              </Button>
              <Button
                loading={wiping}
                onClick={handleWipeDelivery}
                className="bg-blue-600 hover:bg-blue-700 text-white font-semibold"
              >
                Wipe Delivery Fee
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
