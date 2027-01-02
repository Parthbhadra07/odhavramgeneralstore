import { requireClient } from "@/lib/supabase/client";
import {
  defaultRestockForReason,
  encodeSalesReturnNotes,
  extractSalesReturnMeta,
  shouldCreditCustomerKhata,
  type DiffSettlementMethod,
  type ReplacementExchangeItem,
} from "@/utils/sales-return-meta";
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

async function applyStockDelta(params: {
  productId: string;
  lotId?: string | null;
  delta: number;
  movementType: string;
  referenceType: string;
  referenceId: string;
  notes: string;
  userId?: string | null;
}) {
  if (!params.productId || Math.abs(params.delta) < 0.0001) return;
  const supabase = requireClient();

  const { error: rpcErr } = await supabase.rpc("apply_stock_movement", {
    p_product_id: params.productId,
    p_quantity: params.delta,
    p_movement_type: params.movementType,
    p_reference_type: params.referenceType,
    p_reference_id: params.referenceId,
    p_notes: params.notes,
  });

  if (rpcErr) {
    const { data: prod } = await supabase
      .from("products")
      .select("stock")
      .eq("id", params.productId)
      .single();
    if (prod) {
      const before = Number((prod as { stock?: number }).stock ?? 0);
      const after = Math.max(0, Math.round((before + Number(params.delta)) * 1000) / 1000);
      await supabase
        .from("products")
        .update({ stock: after })
        .eq("id", params.productId);
      await supabase.from("stock_movements").insert({
        product_id: params.productId,
        movement_type: "adjustment",
        quantity: Number(params.delta),
        stock_before: before,
        stock_after: after,
        reference_type: params.referenceType,
        reference_id: params.referenceId,
        notes: params.notes,
        created_by: params.userId ?? null,
      });
    }
  }

  if (params.lotId) {
    try {
      await supabase.rpc("apply_lot_stock_movement", {
        p_lot_id: params.lotId,
        p_quantity: params.delta,
        p_movement_type: params.movementType,
        p_reference_type: params.referenceType,
        p_reference_id: params.referenceId,
        p_notes: `${params.notes} (lot)`,
      });
    } catch {}
  }
}

async function syncSalesReturnRefundAndKhata(params: {
  returnId: string;
  returnNumber: string;
  returnDate: string;
  returnType: SalesReturnType;
  refundMethod?: "cash" | "upi" | "bank_transfer" | "store_credit";
  diffSettlementMethod?: DiffSettlementMethod;
  customerId?: string | null;
  customerName?: string | null;
  orderId?: string | null;
  posSaleId?: string | null;
  returnTotal: number;
  replacementTotal: number;
  reasonNotes?: string | null;
  notes?: string | null;
  itemCount: number;
  previousCustomerId?: string | null;
  userId?: string | null;
}) {
  const supabase = requireClient();
  const paidAt = paidAtForReturnDate(params.returnDate);

  // 1. Determine refund row amount & method (direct settlement, no approve/reject step)
  let refundAmt = 0;
  let refundMethod: "cash" | "upi" | "bank_transfer" | "store_credit" =
    params.refundMethod ?? "cash";

  if (params.returnType === "refund") {
    refundAmt = params.returnTotal;
  } else if (
    params.returnType === "replacement" &&
    params.replacementTotal > 0 &&
    params.replacementTotal < params.returnTotal &&
    params.diffSettlementMethod !== "store_credit"
  ) {
    refundAmt = Math.round((params.returnTotal - params.replacementTotal) * 100) / 100;
    refundMethod = params.diffSettlementMethod === "upi" ? "upi" : "cash";
  }

  try {
    if (refundAmt > 0) {
      const { data: existingRefund } = await supabase
        .from("refunds")
        .select("id")
        .eq("sales_return_id", params.returnId)
        .maybeSingle();

      if (existingRefund) {
        await supabase
          .from("refunds")
          .update({
            amount: refundAmt,
            customer_id: params.customerId ?? null,
            customer_name: params.customerName ?? null,
            refund_method: refundMethod,
            status: "paid",
            approved_by: params.userId ?? null,
            paid_at: paidAt,
          })
          .eq("id", existingRefund.id);
      } else {
        await supabase.from("refunds").insert({
          sales_return_id: params.returnId,
          order_id: params.orderId ?? null,
          pos_sale_id: params.posSaleId ?? null,
          customer_id: params.customerId ?? null,
          customer_name: params.customerName ?? null,
          amount: refundAmt,
          refund_method: refundMethod,
          status: "paid",
          approved_by: params.userId ?? null,
          paid_at: paidAt,
          created_by: params.userId ?? null,
        });
      }
    } else {
      await supabase.from("refunds").delete().eq("sales_return_id", params.returnId);
    }
  } catch {}

  // 2. Sync customer_credit only when store_credit / unpaid credit difference applies
  let targetCustomerId = params.customerId ?? null;
  if (!targetCustomerId && params.posSaleId) {
    try {
      const { data: saleData } = await supabase
        .from("pos_sales")
        .select("customer_id")
        .eq("id", params.posSaleId)
        .maybeSingle();
      if (saleData?.customer_id) targetCustomerId = saleData.customer_id;
    } catch {}
  }

  try {
    await supabase
      .from("customer_credit")
      .delete()
      .eq("reference_type", "sales_return")
      .eq("reference_id", params.returnId);

    if (targetCustomerId) {
      if (
        shouldCreditCustomerKhata(params.returnType, params.refundMethod) &&
        params.returnTotal > 0
      ) {
        await supabase.from("customer_credit").insert({
          customer_id: targetCustomerId,
          amount: params.returnTotal,
          transaction_type: "payment",
          reference_type: "sales_return",
          reference_id: params.returnId,
          description: `Sales Return #${params.returnNumber}`,
          notes:
            params.reasonNotes ||
            params.notes ||
            `Returned ${params.itemCount} item(s)`,
          entry_date: params.returnDate || new Date().toISOString().slice(0, 10),
        });
      } else if (
        params.returnType === "replacement" &&
        params.replacementTotal > 0
      ) {
        const diff =
          Math.round((params.replacementTotal - params.returnTotal) * 100) / 100;
        if (diff < 0 && params.diffSettlementMethod === "store_credit") {
          await supabase.from("customer_credit").insert({
            customer_id: targetCustomerId,
            amount: Math.abs(diff),
            transaction_type: "payment",
            reference_type: "sales_return",
            reference_id: params.returnId,
            description: `Replacement Balance Credit #${params.returnNumber}`,
            notes: params.reasonNotes || "Customer returned higher value item",
            entry_date: params.returnDate || new Date().toISOString().slice(0, 10),
          });
        } else if (diff > 0 && params.diffSettlementMethod === "credit") {
          await supabase.from("customer_credit").insert({
            customer_id: targetCustomerId,
            amount: diff,
            transaction_type: "credit",
            reference_type: "sales_return",
            reference_id: params.returnId,
            description: `Replacement Upgrade Due #${params.returnNumber}`,
            notes: params.reasonNotes || "Customer took higher value replacement on credit",
            entry_date: params.returnDate || new Date().toISOString().slice(0, 10),
          });
        }
      }
    }

    const { creditService } = await import("./credit.service");
    if (params.previousCustomerId && params.previousCustomerId !== targetCustomerId) {
      await creditService.syncCustomerBalance(params.previousCustomerId);
    }
    if (targetCustomerId) {
      await creditService.syncCustomerBalance(targetCustomerId);
    }
  } catch (creditErr) {
    console.warn("Could not sync customer_credit on sales return:", creditErr);
  }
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
    restockReturned?: boolean;
    replacementItems?: ReplacementExchangeItem[];
    diffSettlementMethod?: DiffSettlementMethod;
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
    const restockReturned =
      params.restockReturned ?? defaultRestockForReason(params.reason);
    const replacementItems =
      params.returnType === "replacement" ? params.replacementItems ?? [] : [];
    const replacementTotal = replacementItems.reduce(
      (s, i) => s + Number(i.rate || 0) * Number(i.quantity || 0),
      0
    );
    const encodedNotes = encodeSalesReturnNotes(params.notes, {
      restockReturned,
      replacementItems,
      diffSettlementMethod: params.diffSettlementMethod,
    });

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
        notes: encodedNotes,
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

    // Sync returned item stock respecting DB insert trigger & restockReturned flag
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
        const triggerHandled = existingCount > 0;
        if (triggerHandled) {
          loggedCountByProduct.set(item.productId, existingCount - 1);
        }

        if (restockReturned && !triggerHandled) {
          await applyStockDelta({
            productId: item.productId,
            lotId: item.lotId,
            delta: Number(item.quantity),
            movementType: "sales_return",
            referenceType: "sales_return",
            referenceId: returnId,
            notes: `Sales return #${returnNumber} — stock restored`,
            userId: user?.id,
          });
        } else if (!restockReturned && triggerHandled) {
          // Reverse DB trigger's auto-restock since item is damaged/expired/non-sellable
          await applyStockDelta({
            productId: item.productId,
            lotId: item.lotId,
            delta: -Number(item.quantity),
            movementType: "damaged",
            referenceType: "sales_return_damaged",
            referenceId: returnId,
            notes: `Sales return #${returnNumber} marked damaged/non-sellable`,
            userId: user?.id,
          });
        }
      }
    } catch (stockSyncErr) {
      console.warn("Could not verify/sync sales return stock:", stockSyncErr);
    }

    // Deduct replacement items given to customer out of sellable stock
    for (const rep of replacementItems) {
      const qty = Number(rep.quantity || 0);
      if (qty <= 0 || !rep.productId) continue;
      try {
        await applyStockDelta({
          productId: rep.productId,
          delta: -qty,
          movementType: "adjustment",
          referenceType: "sales_return_replacement",
          referenceId: returnId,
          notes: `Replacement #${returnNumber} issued: ${rep.productName}`,
          userId: user?.id,
        });
      } catch (repErr) {
        console.warn("Could not deduct replacement stock:", repErr);
      }
    }

    await syncSalesReturnRefundAndKhata({
      returnId,
      returnNumber,
      returnDate: params.returnDate,
      returnType: params.returnType,
      refundMethod: params.refundMethod,
      diffSettlementMethod: params.diffSettlementMethod,
      customerId: params.customerId,
      customerName: params.customerName,
      orderId: params.orderId,
      posSaleId: params.posSaleId,
      returnTotal: totalAmount,
      replacementTotal,
      reasonNotes: params.reasonNotes,
      notes: params.notes,
      itemCount: params.items.length,
      userId: user?.id,
    });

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
    restockReturned?: boolean;
    replacementItems?: ReplacementExchangeItem[];
    diffSettlementMethod?: DiffSettlementMethod;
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

    const oldMeta = extractSalesReturnMeta(existing.notes, existing.reason).meta;
    const newRestockReturned =
      params.restockReturned ?? defaultRestockForReason(params.reason);
    const newReplacementItems =
      params.returnType === "replacement" ? params.replacementItems ?? [] : [];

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

    // 0. Restore any previously issued replacement items back into stock
    for (const oldRep of oldMeta.replacementItems) {
      const qty = Number(oldRep.quantity || 0);
      if (qty <= 0 || !oldRep.productId) continue;
      await applyStockDelta({
        productId: oldRep.productId,
        delta: qty,
        movementType: "adjustment",
        referenceType: "sales_return_replacement",
        referenceId: params.returnId,
        notes: `Sales return #${existing.return_number} edit — reversed old replacement`,
        userId: user?.id,
      });
    }

    // 1. Delete removed items & reverse their stock restoration (only if previously restocked)
    const removed = oldItems.filter((it) => !keptIds.has(it.id));
    for (const rem of removed) {
      const qty = Number(rem.quantity) || 0;
      if (qty > 0 && oldMeta.restockReturned) {
        await applyStockDelta({
          productId: rem.product_id,
          lotId: rem.lot_id,
          delta: -qty,
          movementType: "adjustment",
          referenceType: "sales_return",
          referenceId: params.returnId,
          notes: `Sales return #${existing.return_number} edit — removed item reversed`,
          userId: user?.id,
        });
      }
      const { error: delErr } = await supabase
        .from("sales_return_items")
        .delete()
        .eq("id", rem.id);
      if (delErr) throw delErr;
    }

    // 2. Update kept items in place & apply net restock delta
    for (const { oldItem, next } of toUpdate) {
      const oldQty = Number(oldItem.quantity) || 0;
      const newQty = Number(next.quantity) || 0;
      const oldRestockedQty = oldMeta.restockReturned ? oldQty : 0;
      const newRestockedQty = newRestockReturned ? newQty : 0;
      const qtyDiff = newRestockedQty - oldRestockedQty;

      if (Math.abs(qtyDiff) > 0.0001) {
        await applyStockDelta({
          productId: next.productId,
          lotId: oldItem.lot_id,
          delta: qtyDiff,
          movementType: qtyDiff < 0 && !newRestockReturned ? "damaged" : "adjustment",
          referenceType: "sales_return",
          referenceId: params.returnId,
          notes: `Sales return #${existing.return_number} edit (${oldRestockedQty} -> ${newRestockedQty} restocked)`,
          userId: user?.id,
        });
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

    // 3. Insert newly added return items & sync stock respecting restockReturned flag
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

      const triggerRan = (afterMovementCount ?? 0) > (beforeMovementCount ?? 0);
      for (const item of toInsert) {
        if (newRestockReturned && !triggerRan) {
          await applyStockDelta({
            productId: item.productId,
            lotId: item.lotId,
            delta: Number(item.quantity),
            movementType: "sales_return",
            referenceType: "sales_return",
            referenceId: params.returnId,
            notes: `Sales return #${existing.return_number} edit — stock restored`,
            userId: user?.id,
          });
        } else if (!newRestockReturned && triggerRan) {
          await applyStockDelta({
            productId: item.productId,
            lotId: item.lotId,
            delta: -Number(item.quantity),
            movementType: "damaged",
            referenceType: "sales_return_damaged",
            referenceId: params.returnId,
            notes: `Sales return #${existing.return_number} edit marked damaged/non-sellable`,
            userId: user?.id,
          });
        }
      }
    }

    // 3b. Deduct newly issued replacement items from stock
    for (const rep of newReplacementItems) {
      const qty = Number(rep.quantity || 0);
      if (qty <= 0 || !rep.productId) continue;
      await applyStockDelta({
        productId: rep.productId,
        delta: -qty,
        movementType: "adjustment",
        referenceType: "sales_return_replacement",
        referenceId: params.returnId,
        notes: `Replacement #${existing.return_number} issued: ${rep.productName}`,
        userId: user?.id,
      });
    }

    const totalAmount = Math.round(
      params.items.reduce((s, i) => s + i.rate * i.quantity, 0) * 100
    ) / 100;
    const replacementTotal = newReplacementItems.reduce(
      (s, i) => s + Number(i.rate || 0) * Number(i.quantity || 0),
      0
    );
    const encodedNotes = encodeSalesReturnNotes(params.notes, {
      restockReturned: newRestockReturned,
      replacementItems: newReplacementItems,
      diffSettlementMethod: params.diffSettlementMethod,
    });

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
        notes: encodedNotes,
        total_amount: totalAmount,
      })
      .eq("id", params.returnId);
    if (headErr) throw headErr;

    // 5. Keep linked refunds and customer_credit in sync
    await syncSalesReturnRefundAndKhata({
      returnId: params.returnId,
      returnNumber: existing.return_number,
      returnDate: params.returnDate,
      returnType: params.returnType,
      refundMethod: params.refundMethod,
      diffSettlementMethod: params.diffSettlementMethod,
      customerId: params.customerId,
      customerName: params.customerName,
      orderId: params.orderId,
      posSaleId: params.posSaleId,
      returnTotal: totalAmount,
      replacementTotal,
      reasonNotes: params.reasonNotes,
      notes: params.notes,
      itemCount: params.items.length,
      previousCustomerId: existing.customer_id,
      userId: user?.id,
    });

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

  async getByPosSaleId(posSaleId: string): Promise<SalesReturn[]> {
    if (!posSaleId) return [];
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("sales_returns")
      .select("*, sales_return_items(*)")
      .eq("pos_sale_id", posSaleId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as SalesReturn[];
  },

  async getByPosSaleIds(
    posSaleIds: string[]
  ): Promise<Record<string, SalesReturn[]>> {
    const unique = Array.from(new Set(posSaleIds.filter(Boolean)));
    const grouped: Record<string, SalesReturn[]> = {};
    if (unique.length === 0) return grouped;

    const supabase = requireClient();
    const chunkSize = 80;
    for (let i = 0; i < unique.length; i += chunkSize) {
      const batch = unique.slice(i, i + chunkSize);
      const { data, error } = await supabase
        .from("sales_returns")
        .select("*, sales_return_items(*)")
        .in("pos_sale_id", batch)
        .order("created_at", { ascending: false });
      if (error) throw error;
      for (const ret of (data ?? []) as SalesReturn[]) {
        const key = ret.pos_sale_id;
        if (!key) continue;
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(ret);
      }
    }
    return grouped;
  },

  async delete(id: string): Promise<void> {
    const supabase = requireClient();
    const ret = await this.getById(id);
    if (!ret) return;
    const oldMeta = extractSalesReturnMeta(ret.notes, ret.reason).meta;

    // 1. Reverse restored stock back out of store inventory (only if restocked)
    if (oldMeta.restockReturned) {
      for (const item of ret.sales_return_items ?? []) {
        const qty = Number(item.quantity || 0);
        if (qty <= 0) continue;
        try {
          await applyStockDelta({
            productId: item.product_id,
            lotId: item.lot_id,
            delta: -qty,
            movementType: "adjustment",
            referenceType: "sales_return_cancelled",
            referenceId: id,
            notes: `Sales return ${ret.return_number} deleted — stock reversed`,
          });
        } catch {}
      }
    }

    // 1b. Restore any issued replacement items back into inventory
    for (const rep of oldMeta.replacementItems) {
      const qty = Number(rep.quantity || 0);
      if (qty <= 0 || !rep.productId) continue;
      try {
        await applyStockDelta({
          productId: rep.productId,
          delta: qty,
          movementType: "adjustment",
          referenceType: "sales_return_cancelled",
          referenceId: id,
          notes: `Sales return ${ret.return_number} deleted — replacement stock restored`,
        });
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
