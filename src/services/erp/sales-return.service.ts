import { requireClient } from "@/lib/supabase/client";
import type {
  SalesReturn,
  SalesReturnItem,
  SalesReturnReason,
  SalesReturnType,
} from "@/types/erp";

function clientReturnNumber(): string {
  const year = new Date().getFullYear();
  return `SR-${year}-${Date.now().toString().slice(-6)}`;
}

function paidAtForReturnDate(returnDate?: string): string {
  const now = new Date();
  const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
  if (!returnDate || returnDate.slice(0, 10) === todayLocal) {
    return now.toISOString();
  }
  const m = returnDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0).toISOString();
  }
  return now.toISOString();
}

export const salesReturnService = {
  async generateNumber(): Promise<string> {
    const supabase = requireClient();
    const { data, error } = await supabase.rpc("generate_return_number", {
      p_prefix: "SR",
    });
    if (error) return clientReturnNumber();
    return data as string;
  },

  async list(): Promise<SalesReturn[]> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("sales_returns")
      .select("*, customers(*), sales_return_items(*)")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as SalesReturn[];
  },

  async getById(id: string): Promise<SalesReturn | null> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("sales_returns")
      .select("*, customers(*), sales_return_items(*)")
      .eq("id", id)
      .single();
    if (error) return null;
    return data as SalesReturn;
  },

  async create(params: {
    customerId?: string;
    customerName?: string;
    customerMobile?: string;
    orderId?: string;
    posSaleId?: string;
    returnDate: string;
    reason: SalesReturnReason;
    returnType: SalesReturnType;
    reasonNotes?: string;
    notes?: string;
    items: {
      productId: string;
      productName: string;
      lotId?: string;
      barcode?: string;
      quantity: number;
      rate: number;
    }[];
    createRefund?: boolean;
    refundMethod?: "cash" | "upi" | "bank_transfer" | "store_credit";
  }): Promise<SalesReturn> {
    const supabase = requireClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const returnNumber = await this.generateNumber();
    const totalAmount = params.items.reduce(
      (s, i) => s + i.rate * i.quantity,
      0
    );

    const { data: ret, error: retErr } = await supabase
      .from("sales_returns")
      .insert({
        return_number: returnNumber,
        customer_id: params.customerId ?? null,
        customer_name: params.customerName ?? null,
        customer_mobile: params.customerMobile ?? null,
        order_id: params.orderId ?? null,
        pos_sale_id: params.posSaleId ?? null,
        return_date: params.returnDate,
        reason: params.reason,
        return_type: params.returnType,
        reason_notes: params.reasonNotes ?? null,
        total_amount: totalAmount,
        notes: params.notes ?? null,
        created_by: user?.id ?? null,
      })
      .select("*")
      .single();
    if (retErr) throw retErr;

    const returnId = (ret as SalesReturn).id;
    const itemRows: Omit<SalesReturnItem, "id">[] = params.items.map((i) => ({
      sales_return_id: returnId,
      product_id: i.productId,
      lot_id: i.lotId ?? null,
      product_name: i.productName,
      barcode: i.barcode ?? null,
      quantity: i.quantity,
      rate: i.rate,
      total_amount: i.rate * i.quantity,
    }));

    const { error: itemsErr } = await supabase
      .from("sales_return_items")
      .insert(itemRows);
    if (itemsErr) throw itemsErr;

    // Guarantee returned stock reflects immediately even if the DB insert trigger is absent/disabled
    try {
      const { data: loggedMovements } = await supabase
        .from("stock_movements")
        .select("product_id")
        .eq("reference_type", "sales_return")
        .eq("reference_id", returnId);

      const loggedCountByProduct = new Map<string, number>();
      for (const m of loggedMovements ?? []) {
        const pid = (m as { product_id?: string }).product_id;
        if (pid) loggedCountByProduct.set(pid, (loggedCountByProduct.get(pid) ?? 0) + 1);
      }

      for (const item of params.items) {
        const existingCount = loggedCountByProduct.get(item.productId) ?? 0;
        if (existingCount > 0) {
          loggedCountByProduct.set(item.productId, existingCount - 1);
          continue;
        }

        const { error: rpcErr } = await supabase.rpc("apply_stock_movement", {
          p_product_id: item.productId,
          p_quantity: item.quantity,
          p_movement_type: "sales_return",
          p_reference_type: "sales_return",
          p_reference_id: returnId,
          p_notes: `Sales return #${returnNumber} — stock restored`,
        });

        if (rpcErr) {
          const { data: prod } = await supabase
            .from("products")
            .select("stock")
            .eq("id", item.productId)
            .single();
          if (prod) {
            const before = Number((prod as { stock?: number }).stock ?? 0);
            const after = Math.round((before + Number(item.quantity)) * 1000) / 1000;
            await supabase
              .from("products")
              .update({ stock: after })
              .eq("id", item.productId);
            await supabase.from("stock_movements").insert({
              product_id: item.productId,
              movement_type: "adjustment",
              quantity: Number(item.quantity),
              stock_before: before,
              stock_after: after,
              reference_type: "sales_return",
              reference_id: returnId,
              notes: `Sales return #${returnNumber} — stock restored`,
              created_by: user?.id ?? null,
            });
          }
        }

        if (item.lotId) {
          try {
            await supabase.rpc("apply_lot_stock_movement", {
              p_lot_id: item.lotId,
              p_quantity: item.quantity,
              p_movement_type: "sales_return",
              p_reference_type: "sales_return",
              p_reference_id: returnId,
              p_notes: `Sales return #${returnNumber} — lot restored`,
            });
          } catch {}
        }
      }
    } catch (stockSyncErr) {
      console.warn("Could not verify/sync sales return stock:", stockSyncErr);
    }

    if (params.returnType === "refund" || params.createRefund) {
      await supabase.from("refunds").insert({
        sales_return_id: returnId,
        order_id: params.orderId ?? null,
        pos_sale_id: params.posSaleId ?? null,
        customer_id: params.customerId ?? null,
        customer_name: params.customerName ?? null,
        amount: totalAmount,
        refund_method: params.refundMethod ?? "cash",
        status: "paid",
        approved_by: user?.id ?? null,
        paid_at: paidAtForReturnDate(params.returnDate),
        created_by: user?.id ?? null,
      });
    }

    if (params.posSaleId) {
      await supabase
        .from("pos_sales")
        .update({ sale_status: "returned" })
        .eq("id", params.posSaleId);
    }

    // Reflect sales return in customer khata / party statement as a credit note (reducing debt)
    let targetCustomerId = params.customerId;
    if (!targetCustomerId && params.posSaleId) {
      try {
        const { data: saleData } = await supabase
          .from("pos_sales")
          .select("customer_id")
          .eq("id", params.posSaleId)
          .maybeSingle();
        if (saleData?.customer_id) {
          targetCustomerId = saleData.customer_id;
        }
      } catch {}
    }

    if (targetCustomerId && totalAmount > 0) {
      try {
        await supabase.from("customer_credit").insert({
          customer_id: targetCustomerId,
          amount: totalAmount,
          transaction_type: "payment",
          reference_type: "sales_return",
          reference_id: returnId,
          description: `Sales Return #${returnNumber}`,
          notes: params.reasonNotes || params.notes || `Returned ${params.items.length} item(s)`,
          entry_date: params.returnDate || new Date().toISOString().slice(0, 10),
        });

        const { creditService } = await import("./credit.service");
        await creditService.syncCustomerBalance(targetCustomerId);
      } catch (creditErr) {
        console.warn("Could not record sales return in customer_credit:", creditErr);
      }
    }

    return this.getById(returnId) as Promise<SalesReturn>;
  },

  async update(params: {
    returnId: string;
    itemId: string;
    customerId?: string | null;
    customerName?: string | null;
    customerMobile?: string | null;
    returnDate?: string;
    reason?: SalesReturnReason;
    returnType?: SalesReturnType;
    reasonNotes?: string | null;
    productId?: string;
    productName?: string;
    lotId?: string | null;
    barcode?: string | null;
    quantity?: number;
    rate?: number;
  }): Promise<SalesReturn> {
    const supabase = requireClient();
    const existing = await this.getById(params.returnId);
    if (!existing?.sales_return_items?.length) throw new Error("Return not found");

    const oldItem = existing.sales_return_items.find((i) => i.id === params.itemId);
    if (!oldItem) throw new Error("Return item not found");

    const newProductId = params.productId ?? oldItem.product_id;
    const newLotId = params.lotId !== undefined ? params.lotId : oldItem.lot_id;
    const newQty = params.quantity ?? oldItem.quantity;
    const newRate = params.rate ?? oldItem.rate;
    const newTotal = newRate * newQty;

    // Reverse previous stock restoration
    await supabase.rpc("apply_stock_movement", {
      p_product_id: oldItem.product_id,
      p_quantity: -oldItem.quantity,
      p_movement_type: "adjustment",
      p_reference_type: "sales_return",
      p_reference_id: params.returnId,
      p_notes: `Sales return edit — reverse ${oldItem.quantity} units`,
    });
    if (oldItem.lot_id) {
      await supabase.rpc("apply_lot_stock_movement", {
        p_lot_id: oldItem.lot_id,
        p_quantity: -oldItem.quantity,
        p_movement_type: "adjustment",
        p_reference_type: "sales_return",
        p_reference_id: params.returnId,
        p_notes: "Sales return edit — reverse lot restore",
      });
    }

    // Apply updated stock restoration
    await supabase.rpc("apply_stock_movement", {
      p_product_id: newProductId,
      p_quantity: newQty,
      p_movement_type: "adjustment",
      p_reference_type: "sales_return",
      p_reference_id: params.returnId,
      p_notes: `Sales return edit — restore ${newQty} units`,
    });
    if (newLotId) {
      await supabase.rpc("apply_lot_stock_movement", {
        p_lot_id: newLotId,
        p_quantity: newQty,
        p_movement_type: "adjustment",
        p_reference_type: "sales_return",
        p_reference_id: params.returnId,
        p_notes: "Sales return edit — lot restore",
      });
    }

    await supabase
      .from("sales_return_items")
      .update({
        product_id: newProductId,
        lot_id: newLotId,
        product_name: params.productName ?? oldItem.product_name,
        barcode: params.barcode !== undefined ? params.barcode : oldItem.barcode,
        quantity: newQty,
        rate: newRate,
        total_amount: newTotal,
      })
      .eq("id", params.itemId);

    const headerUpdates: Record<string, unknown> = {
      total_amount: newTotal,
    };
    if (params.customerId !== undefined) headerUpdates.customer_id = params.customerId;
    if (params.customerName !== undefined) headerUpdates.customer_name = params.customerName;
    if (params.customerMobile !== undefined) headerUpdates.customer_mobile = params.customerMobile;
    if (params.returnDate) headerUpdates.return_date = params.returnDate;
    if (params.reason) headerUpdates.reason = params.reason;
    if (params.returnType) headerUpdates.return_type = params.returnType;
    if (params.reasonNotes !== undefined) headerUpdates.reason_notes = params.reasonNotes;

    await supabase.from("sales_returns").update(headerUpdates).eq("id", params.returnId);

    await supabase
      .from("refunds")
      .update({ amount: newTotal })
      .eq("sales_return_id", params.returnId);

    return this.getById(params.returnId) as Promise<SalesReturn>;
  },

  async replaceReturn(params: {
    returnId: string;
    customerId?: string | null;
    customerName?: string | null;
    customerMobile?: string | null;
    orderId?: string | null;
    posSaleId?: string | null;
    returnDate: string;
    reason: SalesReturnReason;
    returnType: SalesReturnType;
    reasonNotes?: string | null;
    notes?: string | null;
    refundMethod?: "cash" | "upi" | "bank_transfer" | "store_credit";
    items: {
      existingItemId?: string;
      productId: string;
      productName: string;
      lotId?: string | null;
      barcode?: string | null;
      quantity: number;
      rate: number;
    }[];
  }): Promise<SalesReturn> {
    const supabase = requireClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const existing = await this.getById(params.returnId);
    if (!existing) throw new Error("Sales return not found");

    const oldItems = existing.sales_return_items ?? [];
    const oldMap = new Map(oldItems.map((it) => [it.id, it]));
    const keptIds = new Set<string>();

    const toUpdate: { oldItem: SalesReturnItem; next: (typeof params.items)[number] }[] = [];
    const toInsert: (typeof params.items)[number][] = [];

    for (const next of params.items) {
      const matched =
        next.existingItemId && oldMap.has(next.existingItemId)
          ? oldMap.get(next.existingItemId)!
          : null;
      if (
        matched &&
        matched.product_id === next.productId &&
        (matched.lot_id || "") === (next.lotId || "")
      ) {
        keptIds.add(matched.id);
        toUpdate.push({ oldItem: matched, next });
      } else {
        toInsert.push(next);
      }
    }

    // 1. Delete removed items & reverse their stock restoration
    const removed = oldItems.filter((it) => !keptIds.has(it.id));
    for (const rem of removed) {
      const qty = Number(rem.quantity) || 0;
      if (qty > 0) {
        const { error: rpcErr } = await supabase.rpc("apply_stock_movement", {
          p_product_id: rem.product_id,
          p_quantity: -qty,
          p_movement_type: "adjustment",
          p_reference_type: "sales_return",
          p_reference_id: params.returnId,
          p_notes: `Sales return #${existing.return_number} edit — removed item reversed`,
        });
        if (rpcErr) {
          const { data: prod } = await supabase
            .from("products")
            .select("stock")
            .eq("id", rem.product_id)
            .single();
          if (prod) {
            const before = Number((prod as { stock?: number }).stock ?? 0);
            const after = Math.max(0, Math.round((before - qty) * 1000) / 1000);
            await supabase.from("products").update({ stock: after }).eq("id", rem.product_id);
          }
        }
        if (rem.lot_id) {
          try {
            await supabase.rpc("apply_lot_stock_movement", {
              p_lot_id: rem.lot_id,
              p_quantity: -qty,
              p_movement_type: "adjustment",
              p_reference_type: "sales_return",
              p_reference_id: params.returnId,
              p_notes: `Sales return #${existing.return_number} edit — removed lot reversed`,
            });
          } catch {}
        }
      }
      const { error: delErr } = await supabase
        .from("sales_return_items")
        .delete()
        .eq("id", rem.id);
      if (delErr) throw delErr;
    }

    // 2. Update kept items in place & apply stock delta (+qtyDiff)
    for (const { oldItem, next } of toUpdate) {
      const oldQty = Number(oldItem.quantity) || 0;
      const newQty = Number(next.quantity) || 0;
      const qtyDiff = newQty - oldQty;

      if (Math.abs(qtyDiff) > 0.0001) {
        const { error: rpcErr } = await supabase.rpc("apply_stock_movement", {
          p_product_id: next.productId,
          p_quantity: qtyDiff,
          p_movement_type: "adjustment",
          p_reference_type: "sales_return",
          p_reference_id: params.returnId,
          p_notes: `Sales return #${existing.return_number} edit qty ${oldQty} -> ${newQty}`,
        });
        if (rpcErr) {
          const { data: prod } = await supabase
            .from("products")
            .select("stock")
            .eq("id", next.productId)
            .single();
          if (prod) {
            const before = Number((prod as { stock?: number }).stock ?? 0);
            const after = Math.max(0, Math.round((before + qtyDiff) * 1000) / 1000);
            await supabase.from("products").update({ stock: after }).eq("id", next.productId);
          }
        }
        if (oldItem.lot_id) {
          try {
            await supabase.rpc("apply_lot_stock_movement", {
              p_lot_id: oldItem.lot_id,
              p_quantity: qtyDiff,
              p_movement_type: "adjustment",
              p_reference_type: "sales_return",
              p_reference_id: params.returnId,
              p_notes: `Sales return #${existing.return_number} edit lot qty ${oldQty} -> ${newQty}`,
            });
          } catch {}
        }
      }

      const { error: updErr } = await supabase
        .from("sales_return_items")
        .update({
          product_name: next.productName,
          barcode: next.barcode ?? null,
          quantity: newQty,
          rate: next.rate,
          total_amount: Math.round(next.rate * newQty * 100) / 100,
        })
        .eq("id", oldItem.id);
      if (updErr) throw updErr;
    }

    // 3. Insert newly added return items & ensure stock sync
    if (toInsert.length > 0) {
      const { count: beforeMovementCount } = await supabase
        .from("stock_movements")
        .select("id", { count: "exact", head: true })
        .eq("reference_type", "sales_return")
        .eq("reference_id", params.returnId);

      const itemRows: Omit<SalesReturnItem, "id">[] = toInsert.map((i) => ({
        sales_return_id: params.returnId,
        product_id: i.productId,
        lot_id: i.lotId ?? null,
        product_name: i.productName,
        barcode: i.barcode ?? null,
        quantity: i.quantity,
        rate: i.rate,
        total_amount: Math.round(i.rate * i.quantity * 100) / 100,
      }));

      const { error: insErr } = await supabase
        .from("sales_return_items")
        .insert(itemRows);
      if (insErr) throw insErr;

      const { count: afterMovementCount } = await supabase
        .from("stock_movements")
        .select("id", { count: "exact", head: true })
        .eq("reference_type", "sales_return")
        .eq("reference_id", params.returnId);

      // If insert trigger didn't add movements for the new rows, apply directly
      if ((afterMovementCount ?? 0) <= (beforeMovementCount ?? 0)) {
        for (const item of toInsert) {
          const { error: rpcErr } = await supabase.rpc("apply_stock_movement", {
            p_product_id: item.productId,
            p_quantity: item.quantity,
            p_movement_type: "sales_return",
            p_reference_type: "sales_return",
            p_reference_id: params.returnId,
            p_notes: `Sales return #${existing.return_number} edit — stock restored`,
          });
          if (rpcErr) {
            const { data: prod } = await supabase
              .from("products")
              .select("stock")
              .eq("id", item.productId)
              .single();
            if (prod) {
              const before = Number((prod as { stock?: number }).stock ?? 0);
              const after = Math.round((before + Number(item.quantity)) * 1000) / 1000;
              await supabase.from("products").update({ stock: after }).eq("id", item.productId);
            }
          }
          if (item.lotId) {
            try {
              await supabase.rpc("apply_lot_stock_movement", {
                p_lot_id: item.lotId,
                p_quantity: item.quantity,
                p_movement_type: "sales_return",
                p_reference_type: "sales_return",
                p_reference_id: params.returnId,
                p_notes: `Sales return #${existing.return_number} edit — lot restored`,
              });
            } catch {}
          }
        }
      }
    }

    const totalAmount = Math.round(
      params.items.reduce((s, i) => s + i.rate * i.quantity, 0) * 100
    ) / 100;

    // 4. Update sales_returns header
    const { error: headErr } = await supabase
      .from("sales_returns")
      .update({
        customer_id: params.customerId ?? null,
        customer_name: params.customerName ?? null,
        customer_mobile: params.customerMobile ?? null,
        order_id: params.orderId ?? null,
        pos_sale_id: params.posSaleId ?? null,
        return_date: params.returnDate,
        reason: params.reason,
        return_type: params.returnType,
        reason_notes: params.reasonNotes ?? null,
        notes: params.notes ?? null,
        total_amount: totalAmount,
      })
      .eq("id", params.returnId);
    if (headErr) throw headErr;

    // 5. Keep linked refunds in sync (settled directly without approve/reject step)
    try {
      if (params.returnType === "refund") {
        const { data: existingRefund } = await supabase
          .from("refunds")
          .select("id")
          .eq("sales_return_id", params.returnId)
          .maybeSingle();
        if (existingRefund) {
          await supabase
            .from("refunds")
            .update({
              amount: totalAmount,
              customer_id: params.customerId ?? null,
              customer_name: params.customerName ?? null,
              refund_method: params.refundMethod ?? "cash",
              status: "paid",
              approved_by: user?.id ?? null,
              paid_at: paidAtForReturnDate(params.returnDate),
            })
            .eq("id", existingRefund.id);
        } else {
          await supabase.from("refunds").insert({
            sales_return_id: params.returnId,
            order_id: params.orderId ?? null,
            pos_sale_id: params.posSaleId ?? null,
            customer_id: params.customerId ?? null,
            customer_name: params.customerName ?? null,
            amount: totalAmount,
            refund_method: params.refundMethod ?? "cash",
            status: "paid",
            approved_by: user?.id ?? null,
            paid_at: paidAtForReturnDate(params.returnDate),
            created_by: user?.id ?? null,
          });
        }
      } else {
        await supabase.from("refunds").delete().eq("sales_return_id", params.returnId);
      }
    } catch {}

    // 6. Keep customer_credit & party statement balance in sync
    try {
      await supabase
        .from("customer_credit")
        .delete()
        .eq("reference_type", "sales_return")
        .eq("reference_id", params.returnId);

      const newCustomerId = params.customerId ?? null;
      if (newCustomerId && totalAmount > 0) {
        await supabase.from("customer_credit").insert({
          customer_id: newCustomerId,
          amount: totalAmount,
          transaction_type: "payment",
          reference_type: "sales_return",
          reference_id: params.returnId,
          description: `Sales Return #${existing.return_number}`,
          notes:
            params.reasonNotes ||
            params.notes ||
            `Returned ${params.items.length} item(s)`,
          entry_date: params.returnDate || new Date().toISOString().slice(0, 10),
        });
      }

      const { creditService } = await import("./credit.service");
      if (existing.customer_id && existing.customer_id !== newCustomerId) {
        await creditService.syncCustomerBalance(existing.customer_id);
      }
      if (newCustomerId) {
        await creditService.syncCustomerBalance(newCustomerId);
      }
    } catch (creditErr) {
      console.warn("Could not sync customer_credit on sales return update:", creditErr);
    }

    return this.getById(params.returnId) as Promise<SalesReturn>;
  },

  async getByCustomer(customerId: string): Promise<SalesReturn[]> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("sales_returns")
      .select("*, sales_return_items(*)")
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as SalesReturn[];
  },

  async delete(id: string): Promise<void> {
    const supabase = requireClient();
    const ret = await this.getById(id);
    if (!ret) return;

    // 1. Reverse restored stock back out of store inventory
    for (const item of ret.sales_return_items ?? []) {
      const qty = Number(item.quantity || 0);
      if (qty <= 0) continue;
      try {
        const { error: rpcErr } = await supabase.rpc("apply_stock_movement", {
          p_product_id: item.product_id,
          p_quantity: -qty,
          p_movement_type: "adjustment",
          p_reference_type: "sales_return_cancelled",
          p_reference_id: id,
          p_notes: `Sales return ${ret.return_number} deleted — stock reversed`,
        });

        if (rpcErr) {
          const { data: prod } = await supabase
            .from("products")
            .select("stock")
            .eq("id", item.product_id)
            .single();
          if (prod) {
            const before = Number((prod as { stock?: number }).stock ?? 0);
            const after = Math.max(0, Math.round((before - qty) * 1000) / 1000);
            await supabase
              .from("products")
              .update({ stock: after })
              .eq("id", item.product_id);
          }
        }

        if (item.lot_id) {
          await supabase.rpc("apply_lot_stock_movement", {
            p_lot_id: item.lot_id,
            p_quantity: -qty,
            p_movement_type: "adjustment",
            p_reference_type: "sales_return_cancelled",
            p_reference_id: id,
            p_notes: `Sales return ${ret.return_number} deleted — lot stock reversed`,
          });
        }
      } catch {}
    }

    // 2. Clean up customer_credit entry created for this sales return & re-sync balance
    let customerIdToSync = ret.customer_id ?? null;
    if (!customerIdToSync && ret.pos_sale_id) {
      try {
        const { data: saleRow } = await supabase
          .from("pos_sales")
          .select("customer_id")
          .eq("id", ret.pos_sale_id)
          .maybeSingle();
        if (saleRow?.customer_id) customerIdToSync = saleRow.customer_id;
      } catch {}
    }
    try {
      await supabase
        .from("customer_credit")
        .delete()
        .eq("reference_type", "sales_return")
        .eq("reference_id", id);
      if (customerIdToSync) {
        const { creditService } = await import("./credit.service");
        await creditService.syncCustomerBalance(customerIdToSync);
      }
    } catch {}

    // 3. Remove linked refund entries created for this sales return
    try {
      await supabase.from("refunds").delete().eq("sales_return_id", id);
    } catch {}

    // 4. Delete the sales return (cascades sales_return_items)
    const { error } = await supabase.from("sales_returns").delete().eq("id", id);
    if (error) throw error;

    // 5. If original POS bill has no other sales returns left, restore its status to completed
    if (ret.pos_sale_id) {
      try {
        const { data: remaining } = await supabase
          .from("sales_returns")
          .select("id")
          .eq("pos_sale_id", ret.pos_sale_id)
          .limit(1);
        if (!remaining || remaining.length === 0) {
          await supabase
            .from("pos_sales")
            .update({ sale_status: "completed" })
            .eq("id", ret.pos_sale_id)
            .eq("sale_status", "returned");
        }
      } catch {}
    }
  },
};
