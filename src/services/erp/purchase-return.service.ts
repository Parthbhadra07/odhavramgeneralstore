import { requireClient } from "@/lib/supabase/client";
import { supplierService } from "@/services/erp/supplier.service";
import type {
  PurchaseReturn,
  PurchaseReturnItem,
  PurchaseReturnReason,
} from "@/types/erp";

function clientReturnNumber(): string {
  const year = new Date().getFullYear();
  return `PR-${year}-${Date.now().toString().slice(-6)}`;
}

export const purchaseReturnService = {
  async generateNumber(): Promise<string> {
    const supabase = requireClient();
    const { data, error } = await supabase.rpc("generate_return_number", {
      p_prefix: "PR",
    });
    if (error) return clientReturnNumber();
    return data as string;
  },

  async list(): Promise<PurchaseReturn[]> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("purchase_returns")
      .select(
        "*, suppliers(*), purchase_bills(bill_number), purchase_return_items(*)"
      )
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as PurchaseReturn[];
  },

  async getById(id: string): Promise<PurchaseReturn | null> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("purchase_returns")
      .select(
        "*, suppliers(*), purchase_bills(bill_number), purchase_return_items(*)"
      )
      .eq("id", id)
      .single();
    if (error) return null;
    return data as PurchaseReturn;
  },

  async create(params: {
    supplierId: string;
    purchaseBillId?: string;
    returnDate: string;
    reason: PurchaseReturnReason;
    reasonNotes?: string;
    notes?: string;
    items: {
      productId: string;
      productName: string;
      lotId?: string;
      purchaseItemId?: string;
      barcode?: string;
      lotNumber?: string;
      batchNumber?: string;
      quantity: number;
      purchaseRate: number;
    }[];
  }): Promise<PurchaseReturn> {
    const supabase = requireClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const returnNumber = await this.generateNumber();
    const totalAmount = params.items.reduce(
      (s, i) => s + i.purchaseRate * i.quantity,
      0
    );

    const { data: ret, error: retErr } = await supabase
      .from("purchase_returns")
      .insert({
        return_number: returnNumber,
        supplier_id: params.supplierId,
        purchase_bill_id: params.purchaseBillId ?? null,
        return_date: params.returnDate,
        reason: params.reason,
        reason_notes: params.reasonNotes ?? null,
        total_amount: totalAmount,
        notes: params.notes ?? null,
        created_by: user?.id ?? null,
      })
      .select("*")
      .single();
    if (retErr) throw retErr;

    const returnId = (ret as PurchaseReturn).id;
    const itemRows: Omit<PurchaseReturnItem, "id">[] = params.items.map((i) => ({
      purchase_return_id: returnId,
      product_id: i.productId,
      lot_id: i.lotId ?? null,
      purchase_item_id: i.purchaseItemId ?? null,
      product_name: i.productName,
      barcode: i.barcode ?? null,
      lot_number: i.lotNumber ?? null,
      batch_number: i.batchNumber ?? null,
      quantity: i.quantity,
      purchase_rate: i.purchaseRate,
      total_amount: i.purchaseRate * i.quantity,
    }));

    const { error: itemsErr } = await supabase
      .from("purchase_return_items")
      .insert(itemRows);
    if (itemsErr) throw itemsErr;

    await supplierService.syncSupplierOutstanding(params.supplierId).catch(() => {});

    return this.getById(returnId) as Promise<PurchaseReturn>;
  },

  async update(params: {
    returnId: string;
    itemId: string;
    supplierId?: string;
    purchaseBillId?: string | null;
    returnDate?: string;
    reason?: PurchaseReturnReason;
    reasonNotes?: string | null;
    productId?: string;
    productName?: string;
    lotId?: string | null;
    barcode?: string | null;
    lotNumber?: string | null;
    batchNumber?: string | null;
    quantity?: number;
    purchaseRate?: number;
  }): Promise<PurchaseReturn> {
    const supabase = requireClient();
    const existing = await this.getById(params.returnId);
    if (!existing?.purchase_return_items?.length) throw new Error("Return not found");

    const oldItem = existing.purchase_return_items.find((i) => i.id === params.itemId);
    if (!oldItem) throw new Error("Return item not found");

    const newProductId = params.productId ?? oldItem.product_id;
    const newLotId = params.lotId !== undefined ? params.lotId : oldItem.lot_id;
    const newQty = params.quantity ?? oldItem.quantity;
    const newRate = params.purchaseRate ?? oldItem.purchase_rate;
    const newTotal = newRate * newQty;

    // Reverse previous stock deduction (add stock back)
    await supabase.rpc("apply_stock_movement", {
      p_product_id: oldItem.product_id,
      p_quantity: oldItem.quantity,
      p_movement_type: "adjustment",
      p_reference_type: "purchase_return",
      p_reference_id: params.returnId,
      p_notes: `Purchase return edit — reverse ${oldItem.quantity} units`,
    });
    if (oldItem.lot_id) {
      await supabase.rpc("apply_lot_stock_movement", {
        p_lot_id: oldItem.lot_id,
        p_quantity: oldItem.quantity,
        p_movement_type: "adjustment",
        p_reference_type: "purchase_return",
        p_reference_id: params.returnId,
        p_notes: "Purchase return edit — reverse lot deduction",
      });
    }

    // Apply updated stock deduction
    await supabase.rpc("apply_stock_movement", {
      p_product_id: newProductId,
      p_quantity: -newQty,
      p_movement_type: "adjustment",
      p_reference_type: "purchase_return",
      p_reference_id: params.returnId,
      p_notes: `Purchase return edit — deduct ${newQty} units`,
    });
    if (newLotId) {
      await supabase.rpc("apply_lot_stock_movement", {
        p_lot_id: newLotId,
        p_quantity: -newQty,
        p_movement_type: "adjustment",
        p_reference_type: "purchase_return",
        p_reference_id: params.returnId,
        p_notes: "Purchase return edit — lot deduction",
      });
    }

    await supabase
      .from("purchase_return_items")
      .update({
        product_id: newProductId,
        lot_id: newLotId,
        product_name: params.productName ?? oldItem.product_name,
        barcode: params.barcode !== undefined ? params.barcode : oldItem.barcode,
        lot_number: params.lotNumber !== undefined ? params.lotNumber : oldItem.lot_number,
        batch_number: params.batchNumber !== undefined ? params.batchNumber : oldItem.batch_number,
        quantity: newQty,
        purchase_rate: newRate,
        total_amount: newTotal,
      })
      .eq("id", params.itemId);

    const headerUpdates: Record<string, unknown> = {
      total_amount: newTotal,
    };
    if (params.supplierId) headerUpdates.supplier_id = params.supplierId;
    if (params.purchaseBillId !== undefined) headerUpdates.purchase_bill_id = params.purchaseBillId;
    if (params.returnDate) headerUpdates.return_date = params.returnDate;
    if (params.reason) headerUpdates.reason = params.reason;
    if (params.reasonNotes !== undefined) headerUpdates.reason_notes = params.reasonNotes;

    await supabase.from("purchase_returns").update(headerUpdates).eq("id", params.returnId);

    const targetSupplierId = params.supplierId ?? existing.supplier_id;
    if (existing.supplier_id && params.supplierId && params.supplierId !== existing.supplier_id) {
      await supplierService.syncSupplierOutstanding(existing.supplier_id).catch(() => {});
    }
    if (targetSupplierId) {
      await supplierService.syncSupplierOutstanding(targetSupplierId).catch(() => {});
    }

    return this.getById(params.returnId) as Promise<PurchaseReturn>;
  },

  async replaceReturn(params: {
    returnId: string;
    supplierId: string;
    purchaseBillId?: string | null;
    returnDate: string;
    reason: PurchaseReturnReason;
    reasonNotes?: string | null;
    notes?: string | null;
    items: {
      existingItemId?: string;
      productId: string;
      productName: string;
      lotId?: string | null;
      purchaseItemId?: string | null;
      barcode?: string | null;
      lotNumber?: string | null;
      batchNumber?: string | null;
      quantity: number;
      purchaseRate: number;
    }[];
  }): Promise<PurchaseReturn> {
    const supabase = requireClient();
    const existing = await this.getById(params.returnId);
    if (!existing) throw new Error("Purchase return not found");

    const oldItems = existing.purchase_return_items ?? [];
    const oldMap = new Map(oldItems.map((it) => [it.id, it]));
    const keptIds = new Set<string>();

    const toUpdate: { oldItem: PurchaseReturnItem; next: (typeof params.items)[number] }[] = [];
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

    // 1. Delete removed items & restore their stock (no DB delete trigger on purchase_return_items)
    const removed = oldItems.filter((it) => !keptIds.has(it.id));
    for (const rem of removed) {
      const remQty = Number(rem.quantity) || 0;
      if (remQty > 0) {
        await supabase.rpc("apply_stock_movement", {
          p_product_id: rem.product_id,
          p_quantity: remQty,
          p_movement_type: "adjustment",
          p_reference_type: "purchase_return",
          p_reference_id: params.returnId,
          p_notes: `Purchase return #${existing.return_number} edit — removed item restored`,
        });
        if (rem.lot_id) {
          await supabase.rpc("apply_lot_stock_movement", {
            p_lot_id: rem.lot_id,
            p_quantity: remQty,
            p_movement_type: "adjustment",
            p_reference_type: "purchase_return",
            p_reference_id: params.returnId,
            p_notes: `Purchase return #${existing.return_number} edit — removed lot restored`,
          });
        }
      }
      const { error: delErr } = await supabase
        .from("purchase_return_items")
        .delete()
        .eq("id", rem.id);
      if (delErr) throw delErr;
    }

    // 2. Update kept items in-place & adjust stock delta (-qtyDiff)
    for (const { oldItem, next } of toUpdate) {
      const oldQty = Number(oldItem.quantity) || 0;
      const newQty = Number(next.quantity) || 0;
      const qtyDiff = newQty - oldQty;

      if (Math.abs(qtyDiff) > 0.0001) {
        await supabase.rpc("apply_stock_movement", {
          p_product_id: next.productId,
          p_quantity: -qtyDiff,
          p_movement_type: "adjustment",
          p_reference_type: "purchase_return",
          p_reference_id: params.returnId,
          p_notes: `Purchase return #${existing.return_number} edit qty ${oldQty} -> ${newQty}`,
        });
        if (oldItem.lot_id) {
          await supabase.rpc("apply_lot_stock_movement", {
            p_lot_id: oldItem.lot_id,
            p_quantity: -qtyDiff,
            p_movement_type: "adjustment",
            p_reference_type: "purchase_return",
            p_reference_id: params.returnId,
            p_notes: `Purchase return #${existing.return_number} edit lot qty ${oldQty} -> ${newQty}`,
          });
        }
      }

      const { error: updErr } = await supabase
        .from("purchase_return_items")
        .update({
          product_name: next.productName,
          barcode: next.barcode ?? null,
          lot_number: next.lotNumber ?? null,
          batch_number: next.batchNumber ?? null,
          quantity: newQty,
          purchase_rate: next.purchaseRate,
          total_amount: Math.round(next.purchaseRate * newQty * 100) / 100,
        })
        .eq("id", oldItem.id);
      if (updErr) throw updErr;
    }

    // 3. Insert newly added return items (DB trigger trg_purchase_return_stock deducts stock & lot)
    if (toInsert.length > 0) {
      const insertRows: Omit<PurchaseReturnItem, "id">[] = toInsert.map((i) => ({
        purchase_return_id: params.returnId,
        product_id: i.productId,
        lot_id: i.lotId ?? null,
        purchase_item_id: i.purchaseItemId ?? null,
        product_name: i.productName,
        barcode: i.barcode ?? null,
        lot_number: i.lotNumber ?? null,
        batch_number: i.batchNumber ?? null,
        quantity: i.quantity,
        purchase_rate: i.purchaseRate,
        total_amount: Math.round(i.purchaseRate * i.quantity * 100) / 100,
      }));
      const { error: insErr } = await supabase
        .from("purchase_return_items")
        .insert(insertRows);
      if (insErr) throw insErr;
    }

    const totalAmount = Math.round(
      params.items.reduce((s, i) => s + i.purchaseRate * i.quantity, 0) * 100
    ) / 100;

    const { error: headErr } = await supabase
      .from("purchase_returns")
      .update({
        supplier_id: params.supplierId,
        purchase_bill_id: params.purchaseBillId ?? null,
        return_date: params.returnDate,
        reason: params.reason,
        reason_notes: params.reasonNotes ?? null,
        notes: params.notes ?? null,
        total_amount: totalAmount,
      })
      .eq("id", params.returnId);
    if (headErr) throw headErr;

    if (existing.supplier_id && params.supplierId !== existing.supplier_id) {
      await supplierService.syncSupplierOutstanding(existing.supplier_id).catch(() => {});
    }
    if (params.supplierId) {
      await supplierService.syncSupplierOutstanding(params.supplierId).catch(() => {});
    }

    return this.getById(params.returnId) as Promise<PurchaseReturn>;
  },

  async getBySupplier(supplierId: string): Promise<PurchaseReturn[]> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("purchase_returns")
      .select("*, purchase_return_items(*)")
      .eq("supplier_id", supplierId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as PurchaseReturn[];
  },

  async delete(id: string): Promise<void> {
    const supabase = requireClient();
    const ret = await this.getById(id);
    if (!ret) return;

    // Restore deducted inventory back to warehouse
    for (const item of ret.purchase_return_items ?? []) {
      try {
        await supabase.rpc("apply_stock_movement", {
          p_product_id: item.product_id,
          p_quantity: item.quantity,
          p_movement_type: "adjustment",
          p_reference_type: "purchase_return_cancelled",
          p_reference_id: id,
          p_notes: `Purchase return ${ret.return_number} deleted — stock restored`,
        });
        if (item.lot_id) {
          await supabase.rpc("apply_lot_stock_movement", {
            p_lot_id: item.lot_id,
            p_quantity: item.quantity,
            p_movement_type: "adjustment",
            p_reference_type: "purchase_return_cancelled",
            p_reference_id: id,
            p_notes: `Purchase return ${ret.return_number} deleted — lot stock restored`,
          });
        }
      } catch {}
    }

    const { error } = await supabase.from("purchase_returns").delete().eq("id", id);
    if (error) throw error;

    if (ret.supplier_id) {
      await supplierService.syncSupplierOutstanding(ret.supplier_id).catch(() => {});
    }
  },
};
