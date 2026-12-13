"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ProductImage } from "@/components/product-image";
import { orderService } from "@/services/order.service";
import { OrderTimeline } from "@/features/orders/order-timeline";
import { OrderStatusBadge } from "@/components/orders/order-status-badge";
import { CustomerDeliveryOtp } from "@/components/orders/customer-delivery-otp";
import { OnlinePaymentQr } from "@/components/checkout/online-payment-qr";
import { formatPrice, formatDate } from "@/utils/format";
import { formatQuantityLabel } from "@/utils/loose-qty";
import { orderItemsSubtotal, resolveDeliveryCharge } from "@/utils/order-pricing";
import { PAYMENT_METHOD_LABELS, STORE_PHONE, STORE_PHONE_TEL } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import type { Order } from "@/types/database";

function OrderDetailContent() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  const [order, setOrder] = useState<Order | null>(null);

  useEffect(() => {
    if (id) orderService.getById(id).then(setOrder);
  }, [id]);

  if (!id) return <p className="p-8">Invalid order.</p>;
  if (!order) return <p>Loading...</p>;

  const items = order.order_items ?? [];
  const subtotal = orderItemsSubtotal(items);
  const delivery = resolveDeliveryCharge(
    subtotal,
    order.total_amount,
    order.delivery_charge
  );

  return (
    <div className="space-y-6">
      <div className="rounded-xl border bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm text-gray-500">Order ID</p>
            <h1 className="font-mono text-xl font-bold text-green-800">
              {order.order_number}
            </h1>
          </div>
          <OrderStatusBadge status={order.order_status} />
        </div>
        <p className="text-sm text-gray-600">Placed on {formatDate(order.created_at)}</p>
        <p className="mt-1 text-sm">
          Payment: {PAYMENT_METHOD_LABELS[order.payment_method ?? "cod"]}
        </p>

        {order.payment_method === "qr" &&
          order.payment_status !== "paid" &&
          order.order_status !== "cancelled" && (
            <div className="mt-4">
              <OnlinePaymentQr
                amount={order.total_amount}
                orderNumber={order.order_number ?? undefined}
              />
            </div>
          )}

        <div className="my-6">
          <CustomerDeliveryOtp order={order} />
        </div>

        <div className="my-6">
          <h2 className="mb-3 font-semibold">Order Progress</h2>
          <OrderTimeline
            currentStatus={order.order_status}
            history={order.tracking_history}
          />
        </div>

        {order.addresses && (
          <div className="mb-6 rounded-lg bg-gray-50 p-4">
            <h3 className="mb-1 font-medium">Delivery Address</h3>
            <p className="text-sm text-gray-600">
              {order.addresses.address_line}, {order.addresses.city},{" "}
              {order.addresses.state} - {order.addresses.postal_code}
            </p>
          </div>
        )}

        <h3 className="mb-3 font-semibold">Items</h3>
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.id} className="flex gap-3 border-b pb-3">
              <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-gray-50">
                <ProductImage
                  src={item.products?.image_url}
                  alt={item.products?.name ?? ""}
                  fill
                  className="object-cover"
                />
              </div>
              <div className="flex-1">
                <p className="font-medium">{item.products?.name}</p>
                <p className="text-sm text-gray-600">
                  Qty: {formatQuantityLabel(item.quantity, item.products)}
                </p>
              </div>
              <p className="font-semibold">{formatPrice(item.price * item.quantity)}</p>
            </li>
          ))}
        </ul>
        <div className="mt-4 space-y-2 border-t pt-4 text-sm">
          <div className="flex justify-between">
            <span className="text-gray-600">Subtotal</span>
            <span>{formatPrice(subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-600">Delivery</span>
            <span>{delivery === 0 ? "FREE" : formatPrice(delivery)}</span>
          </div>
          <div className="flex justify-between text-lg font-bold">
            <span>Total</span>
            <span className="text-green-700">{formatPrice(order.total_amount)}</span>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          <Button href={`/orders/invoice?id=${order.id}`}>Download Invoice</Button>
          <Button variant="outline" href={`/track-order?id=${order.order_number}`}>
            Track Order
          </Button>
          <a
            href={STORE_PHONE_TEL}
            className="self-center text-sm text-green-700 hover:underline"
          >
            Call store: {STORE_PHONE}
          </a>
        </div>
      </div>
    </div>
  );
}

export default function OrderDetailPage() {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <OrderDetailContent />
    </Suspense>
  );
}
