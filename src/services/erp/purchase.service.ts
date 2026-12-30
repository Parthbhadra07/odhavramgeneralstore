import { requireClient } from "@/lib/supabase/client";
import type { PurchaseBill } from "@/types/erp";
import { lineItemInclusiveGst } from "@/utils/gst";
import { supplierService } from "./supplier.service";

async function applySafeStockDelta(
  productId: string,
  delta: number,
  referenceId: string,
  notes: string
) {
  if (!productId || Math.abs(delta) < 0.0001) return;
  const supabase = requireClient();
  const { error } = await supabase.rpc("apply_stock_movement", {
    p_product_id: productId,
    p_quantity: delta,
    p_movement_type: "adjustment",
    p_reference_type: "purchase_bill",
    p_reference_id: referenceId,
    p_notes: notes,
  });

  if (!error) return;

  if (delta < 0 && error.message.toLowerCase().includes("insufficient stock")) {
    const { data: prod } = await supabase
      .from("products")
      .select("stock")
      .eq("id", productId)
      .single();
    const avail = Math.max(0, Number((prod as { stock?: number } | null)?.stock ?? 0));
    if (avail > 0) {
      const { error: clampErr } = await supabase.rpc("apply_stock_movement", {
        p_product_id: productId,
        p_quantity: -avail,
        p_movement_type: "adjustment",
        p_reference_type: "purchase_bill",
        p_reference_id: referenceId,
        p_notes: `${notes} (clamped to available stock ${avail})`,
      });
      if (clampErr) throw clampErr;
    }
    return;
  }

  throw error;
}

async function applySafeLotDelta(
  lotId: string,
  delta: number,
  referenceId: string,
  notes: string
) {
  if (!lotId || Math.abs(delta) < 0.0001) return;
  const supabase = requireClient();
  const { error } = await supabase.rpc("apply_lot_stock_movement", {
    p_lot_id: lotId,
    p_quantity: delta,
    p_movement_type: "adjustment",
    p_reference_type: "purchase_bill",
    p_reference_id: referenceId,
    p_notes: notes,
  });

  if (!error) return;

  if (delta < 0 && error.message.toLowerCase().includes("insufficient")) {
    const { data: lot } = await supabase
      .from("product_lots")
      .select("current_stock")
      .eq("id", lotId)
      .single();
    const avail = Math.max(0, Number((lot as { current_stock?: number } | null)?.current_stock ?? 0));
    if (avail > 0) {
      await supabase.rpc("apply_lot_stock_movement", {
        p_lot_id: lotId,
        p_quantity: -avail,
        p_movement_type: "adjustment",
        p_reference_type: "purchase_bill",
        p_reference_id: referenceId,
        p_notes: `${notes} (clamped to available lot ${avail})`,
      });
    }
    return;
  }

  throw error;
}

export const purchaseService = {
  async list(): Promise<PurchaseBill[]> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("purchase_bills")
      .select("*, suppliers(*), purchase_items(*, products(name, sku))")
      .order("invoice_date", { ascending: false });
    if (error) throw error;
    return (data ?? []) as PurchaseBill[];
  },

  async getById(id: string): Promise<PurchaseBill | null> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("purchase_bills")
      .select("*, suppliers(*), purchase_items(*, products(*))")
      .eq("id", id)
      .single();
    if (error) return null;
    return data as PurchaseBill;
  },

  async create(params: {
    billNumber: string;
    invoiceDate: string;
    supplierId: string;
    paymentType?: "credit" | "cash";
    items: {
      productId: string;
      barcode?: string;
      updateMasterBarcode?: boolean;
      lotNumber?: string;
      quantity: number;
      purchaseRate: number;
      sellingPrice?: number;
      mrp?: number;
      gstPercentage: number;
      batchNumber?: string;
      expiryDate?: string;
    }[];
    notes?: string;
    invoicePdfUrl?: string;
  }): Promise<PurchaseBill> {
    const supabase = requireClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const paymentType = params.paymentType ?? "credit";

    let subtotal = 0;
    let cgst = 0;
    let sgst = 0;
    const lineRows: Record<string, unknown>[] = [];

    for (const item of params.items) {
      // All purchase rates and amounts are GST-inclusive
      const gst = lineItemInclusiveGst(
        item.purchaseRate,
        item.quantity,
        item.gstPercentage
      );
      subtotal += gst.taxableAmount;
      cgst += gst.cgst;
      sgst += gst.sgst;
      lineRows.push({
        product_id: item.productId,
        barcode: item.barcode ?? null,
        lot_number: item.lotNumber ?? null,
        quantity: item.quantity,
        purchase_rate: item.purchaseRate,
        selling_price: item.sellingPrice ?? null,
        mrp: item.mrp ?? null,
        gst_percentage: item.gstPercentage,
        gst_amount: gst.totalGst,
        total_amount: gst.totalWithGst,
        batch_number: item.batchNumber ?? null,
        expiry_date: item.expiryDate ?? null,
      });
    }

    const total = Math.round((subtotal + cgst + sgst) * 100) / 100;

    const { data: bill, error: billErr } = await supabase
      .from("purchase_bills")
      .insert({
        bill_number: params.billNumber,
        invoice_date: params.invoiceDate,
        supplier_id: params.supplierId,
        payment_type: paymentType,
        subtotal,
        cgst,
        sgst,
        igst: 0,
        total_amount: total,
        notes: params.notes ?? null,
        invoice_pdf_url: params.invoicePdfUrl ?? null,
        created_by: user?.id ?? null,
      })
      .select("*")
      .single();
    if (billErr) throw billErr;

    const billId = (bill as PurchaseBill).id;
    const { error: itemsErr } = await supabase.from("purchase_items").insert(
      lineRows.map((r) => ({ ...r, purchase_bill_id: billId }))
    );
    if (itemsErr) throw itemsErr;

    // Update product catalog latest purchase price, selling price, mrp, AND learn preferred supplier
    for (const item of params.items) {
      try {
        const productUpdates: Record<string, unknown> = {
          preferred_supplier_id: params.supplierId,
          purchase_price: item.purchaseRate,
          ...(item.sellingPrice ? { price: item.sellingPrice, selling_price: item.sellingPrice } : {}),
          ...(item.mrp ? { mrp: item.mrp } : {}),
          updated_at: new Date().toISOString(),
        };

        if (item.barcode?.trim() && item.updateMasterBarcode) {
          productUpdates.barcode = item.barcode.trim();
        }

        await supabase
          .from("products")
          .update(productUpdates)
          .eq("id", item.productId);
      } catch {}
    }

    if (paymentType === "cash") {
      // Instant cash settlement: record payment audit voucher linked to purchase_bill_id
      try {
        const payRow: Record<string, unknown> = {
          supplier_id: params.supplierId,
          purchase_bill_id: billId,
          amount: total,
          payment_method: "cash",
          reference_number: `CASH-PUR-${params.billNumber}`,
          notes: `Instant Cash settlement for Purchase Bill #${params.billNumber}`,
          payment_date: params.invoiceDate,
          created_by: user?.id ?? null,
        };
        const res = await supabase.from("supplier_payments").insert(payRow);
        if (res.error && res.error.message.includes("purchase_bill_id")) {
          delete payRow.purchase_bill_id;
          await supabase.from("supplier_payments").insert(payRow);
        }
      } catch {}
    }

    await supplierService.syncSupplierOutstanding(params.supplierId);

    return this.getById(billId) as Promise<PurchaseBill>;
  },

  async updateBill(params: {
    billId: string;
    supplierId?: string;
    invoiceDate?: string;
    billNumber?: string;
    itemId: string;
    productId?: string;
    barcode?: string;
    updateMasterBarcode?: boolean;
    lotNumber?: string;
    batchNumber?: string;
    expiryDate?: string;
    quantity?: number;
    purchaseRate?: number;
    sellingPrice?: number;
    mrp?: number;
    gstPercentage?: number;
  }): Promise<PurchaseBill> {
    const supabase = requireClient();
    const bill = await this.getById(params.billId);
    if (!bill?.purchase_items?.length) throw new Error("Purchase not found");

    const item = bill.purchase_items.find((i) => i.id === params.itemId);
    if (!item) throw new Error("Purchase item not found");

    const oldQty = item.quantity;
    const newQty = params.quantity ?? oldQty;
    const qtyDiff = newQty - oldQty;

    if (qtyDiff !== 0) {
      await applySafeStockDelta(
        params.productId ?? item.product_id,
        qtyDiff,
        params.billId,
        `Purchase edit qty ${oldQty} → ${newQty}`
      );

      const { data: lot } = await supabase
        .from("product_lots")
        .select("id, current_stock")
        .eq("purchase_item_id", item.id)
        .maybeSingle();

      if (lot) {
        await applySafeLotDelta(
          lot.id,
          qtyDiff,
          params.billId,
          `Purchase edit qty ${oldQty} → ${newQty}`
        );
      }
    }

    const purchaseRate = params.purchaseRate ?? item.purchase_rate;
    const gstPct = params.gstPercentage ?? item.gst_percentage;
    const gst = lineItemInclusiveGst(purchaseRate, newQty, gstPct);

    await supabase
      .from("purchase_items")
      .update({
        product_id: params.productId ?? item.product_id,
        barcode: params.barcode ?? item.barcode,
        lot_number: params.lotNumber ?? item.lot_number,
        batch_number: params.batchNumber ?? item.batch_number,
        expiry_date: params.expiryDate ?? item.expiry_date,
        quantity: newQty,
        purchase_rate: purchaseRate,
        selling_price: params.sellingPrice ?? item.selling_price,
        mrp: params.mrp ?? item.mrp,
        gst_percentage: gstPct,
        gst_amount: gst.totalGst,
        total_amount: gst.totalWithGst,
      })
      .eq("id", params.itemId);

    const { data: lotRow } = await supabase
      .from("product_lots")
      .select("id")
      .eq("purchase_item_id", item.id)
      .maybeSingle();

    if (lotRow) {
      await supabase
        .from("product_lots")
        .update({
          product_id: params.productId ?? item.product_id,
          barcode: params.barcode ?? item.barcode ?? undefined,
          lot_number: params.lotNumber ?? item.lot_number,
          batch_number: params.batchNumber ?? item.batch_number,
          expiry_date: params.expiryDate ?? item.expiry_date,
          purchase_price: purchaseRate,
          selling_price: params.sellingPrice ?? item.selling_price,
          mrp: params.mrp ?? item.mrp,
          updated_at: new Date().toISOString(),
        })
        .eq("id", lotRow.id);
    }

    // Keep product catalog in sync with updated purchase price
    const prodId = params.productId ?? item.product_id;
    if (prodId) {
      try {
        const prodUpdates: Record<string, unknown> = {
          purchase_price: purchaseRate,
          ...(params.sellingPrice ? { price: params.sellingPrice, selling_price: params.sellingPrice } : {}),
          ...(params.mrp ? { mrp: params.mrp } : {}),
          updated_at: new Date().toISOString(),
        };
        if (params.barcode?.trim() && params.updateMasterBarcode) {
          prodUpdates.barcode = params.barcode.trim();
        }
        await supabase
          .from("products")
          .update(prodUpdates)
          .eq("id", prodId);
      } catch {}
    }

    const billUpdates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (params.supplierId) billUpdates.supplier_id = params.supplierId;
    if (params.invoiceDate) billUpdates.invoice_date = params.invoiceDate;
    if (params.billNumber) billUpdates.bill_number = params.billNumber;

    if (Object.keys(billUpdates).length > 1) {
      await supabase.from("purchase_bills").update(billUpdates).eq("id", params.billId);
    }

    const updated = await this.getById(params.billId);
    if (updated?.purchase_items) {
      let subtotal = 0;
      let cgst = 0;
      let sgst = 0;
      for (const li of updated.purchase_items) {
        const g = lineItemInclusiveGst(li.purchase_rate, li.quantity, li.gst_percentage);
        subtotal += g.taxableAmount;
        cgst += g.cgst;
        sgst += g.sgst;
      }
      const total = Math.round((subtotal + cgst + sgst) * 100) / 100;
      await supabase
        .from("purchase_bills")
        .update({ subtotal, cgst, sgst, total_amount: total })
        .eq("id", params.billId);
    }

    if (bill.supplier_id) {
      await supplierService.syncSupplierOutstanding(bill.supplier_id);
    }
    if (params.supplierId && params.supplierId !== bill.supplier_id) {
      await supplierService.syncSupplierOutstanding(params.supplierId);
    }

    return this.getById(params.billId) as Promise<PurchaseBill>;
  },

  async replaceBill(params: {
    billId: string;
    billNumber: string;
    invoiceDate: string;
    supplierId: string;
    paymentType?: "credit" | "cash";
    items: {
      existingItemId?: string;
      productId: string;
      barcode?: string;
      updateMasterBarcode?: boolean;
      lotNumber?: string;
      quantity: number;
      purchaseRate: number;
      sellingPrice?: number;
      mrp?: number;
      gstPercentage: number;
      batchNumber?: string;
      expiryDate?: string;
    }[];
    notes?: string;
  }): Promise<PurchaseBill> {
    const supabase = requireClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const oldBill = await this.getById(params.billId);
    if (!oldBill) throw new Error("Purchase bill not found");

    const oldItems = oldBill.purchase_items ?? [];
    const oldItemMap = new Map(oldItems.map((it) => [it.id, it]));
    const keptOldIds = new Set<string>();

    const toUpdate: { oldItem: (typeof oldItems)[number]; next: (typeof params.items)[number] }[] = [];
    const toInsert: (typeof params.items)[number][] = [];

    for (const next of params.items) {
      const matched =
        next.existingItemId && oldItemMap.has(next.existingItemId)
          ? oldItemMap.get(next.existingItemId)!
          : null;
      if (matched && matched.product_id === next.productId) {
        keptOldIds.add(matched.id);
        toUpdate.push({ oldItem: matched, next });
      } else {
        toInsert.push(next);
      }
    }

    // 1. Delete removed (or product-replaced) items cleanly; verify stock reversal
    const removedItems = oldItems.filter((it) => !keptOldIds.has(it.id));
    for (const rem of removedItems) {
      const remQty = Number(rem.quantity) || 0;
      await supabase.from("product_lots").delete().eq("purchase_item_id", rem.id);

      const { count: beforeMovCount } = await supabase
        .from("stock_movements")
        .select("id", { count: "exact", head: true })
        .eq("reference_type", "purchase_bill")
        .eq("reference_id", params.billId);

      const { error: delErr } = await supabase.from("purchase_items").delete().eq("id", rem.id);
      if (delErr) throw delErr;

      const { count: afterMovCount } = await supabase
        .from("stock_movements")
        .select("id", { count: "exact", head: true })
        .eq("reference_type", "purchase_bill")
        .eq("reference_id", params.billId);

      if ((afterMovCount ?? 0) <= (beforeMovCount ?? 0) && remQty > 0) {
        await applySafeStockDelta(
          rem.product_id,
          -remQty,
          params.billId,
          `Purchase bill #${params.billNumber} edit — removed item`
        );
      }
    }

    // 2. Update existing items in place + apply verified stock/lot delta
    for (const { oldItem, next } of toUpdate) {
      const oldQty = Number(oldItem.quantity) || 0;
      const newQty = Number(next.quantity) || 0;
      const qtyDiff = newQty - oldQty;

      if (Math.abs(qtyDiff) > 0.0001) {
        await applySafeStockDelta(
          next.productId,
          qtyDiff,
          params.billId,
          `Purchase bill #${params.billNumber} edit qty ${oldQty} -> ${newQty}`
        );

        const { data: lot } = await supabase
          .from("product_lots")
          .select("id")
          .eq("purchase_item_id", oldItem.id)
          .maybeSingle();

        if (lot) {
          await applySafeLotDelta(
            lot.id,
            qtyDiff,
            params.billId,
            `Purchase bill #${params.billNumber} edit qty ${oldQty} -> ${newQty}`
          );
        }
      }

      const gst = lineItemInclusiveGst(next.purchaseRate, newQty, next.gstPercentage);
      const { error: updItemErr } = await supabase
        .from("purchase_items")
        .update({
          product_id: next.productId,
          barcode: next.barcode ?? null,
          lot_number: next.lotNumber ?? null,
          batch_number: next.batchNumber ?? null,
          expiry_date: next.expiryDate ?? null,
          quantity: newQty,
          purchase_rate: next.purchaseRate,
          selling_price: next.sellingPrice ?? null,
          mrp: next.mrp ?? null,
          gst_percentage: next.gstPercentage,
          gst_amount: gst.totalGst,
          total_amount: gst.totalWithGst,
        })
        .eq("id", oldItem.id);
      if (updItemErr) throw updItemErr;

      const { data: lotRow } = await supabase
        .from("product_lots")
        .select("id")
        .eq("purchase_item_id", oldItem.id)
        .maybeSingle();

      if (lotRow) {
        await supabase
          .from("product_lots")
          .update({
            product_id: next.productId,
            barcode: next.barcode ?? undefined,
            lot_number: next.lotNumber ?? null,
            batch_number: next.batchNumber ?? null,
            expiry_date: next.expiryDate ?? null,
            purchase_price: next.purchaseRate,
            selling_price: next.sellingPrice ?? null,
            mrp: next.mrp ?? null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", lotRow.id);
      }
    }

    // 3. Insert newly added rows; triggers add stock & create lots automatically
    if (toInsert.length > 0) {
      const insertRows = toInsert.map((item) => {
        const gst = lineItemInclusiveGst(item.purchaseRate, item.quantity, item.gstPercentage);
        return {
          purchase_bill_id: params.billId,
          product_id: item.productId,
          barcode: item.barcode ?? null,
          lot_number: item.lotNumber ?? null,
          quantity: item.quantity,
          purchase_rate: item.purchaseRate,
          selling_price: item.sellingPrice ?? null,
          mrp: item.mrp ?? null,
          gst_percentage: item.gstPercentage,
          gst_amount: gst.totalGst,
          total_amount: gst.totalWithGst,
          batch_number: item.batchNumber ?? null,
          expiry_date: item.expiryDate ?? null,
        };
      });
      const { error: insErr } = await supabase.from("purchase_items").insert(insertRows);
      if (insErr) throw insErr;
    }

    // 4. Sync product catalog prices, preferred supplier & optional master barcode
    for (const item of params.items) {
      try {
        const productUpdates: Record<string, unknown> = {
          preferred_supplier_id: params.supplierId,
          purchase_price: item.purchaseRate,
          ...(item.sellingPrice ? { price: item.sellingPrice, selling_price: item.sellingPrice } : {}),
          ...(item.mrp ? { mrp: item.mrp } : {}),
          updated_at: new Date().toISOString(),
        };
        if (item.barcode?.trim() && item.updateMasterBarcode) {
          productUpdates.barcode = item.barcode.trim();
        }
        await supabase.from("products").update(productUpdates).eq("id", item.productId);
      } catch {}
    }

    // 5. Recompute bill GST & grand total
    let subtotal = 0;
    let cgst = 0;
    let sgst = 0;
    for (const item of params.items) {
      const gst = lineItemInclusiveGst(item.purchaseRate, item.quantity, item.gstPercentage);
      subtotal += gst.taxableAmount;
      cgst += gst.cgst;
      sgst += gst.sgst;
    }
    const newTotal = Math.round((subtotal + cgst + sgst) * 100) / 100;

    // 6. Update purchase_bills row FIRST so supplier ledger sync sees updated totals & payment type
    const newPaymentType =
      params.paymentType ?? (oldBill.payment_type as "credit" | "cash") ?? "credit";

    const { error: updBillErr } = await supabase
      .from("purchase_bills")
      .update({
        bill_number: params.billNumber,
        invoice_date: params.invoiceDate,
        supplier_id: params.supplierId,
        payment_type: newPaymentType,
        subtotal,
        cgst,
        sgst,
        total_amount: newTotal,
        notes: params.notes ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.billId);
    if (updBillErr) throw updBillErr;

    // 7. Clean up old auto cash vouchers for this bill and recreate if cash
    try {
      await supabase
        .from("supplier_payments")
        .delete()
        .eq("purchase_bill_id", params.billId)
        .like("reference_number", "CASH-PUR-%");
    } catch {}
    if (oldBill.supplier_id) {
      await supabase
        .from("supplier_payments")
        .delete()
        .eq("supplier_id", oldBill.supplier_id)
        .eq("reference_number", `CASH-PUR-${oldBill.bill_number}`);
    }

    if (newPaymentType === "cash") {
      try {
        const payRow: Record<string, unknown> = {
          supplier_id: params.supplierId,
          purchase_bill_id: params.billId,
          amount: newTotal,
          payment_method: "cash",
          reference_number: `CASH-PUR-${params.billNumber}`,
          notes: `Instant Cash settlement for Purchase Bill #${params.billNumber}`,
          payment_date: params.invoiceDate,
          created_by: user?.id ?? null,
        };
        const res = await supabase.from("supplier_payments").insert(payRow);
        if (res.error && res.error.message.includes("purchase_bill_id")) {
          delete payRow.purchase_bill_id;
          await supabase.from("supplier_payments").insert(payRow);
        }
      } catch {}
    }

    // 8. Reconcile exact supplier outstanding balance on both new & previous supplier
    await supplierService.syncSupplierOutstanding(params.supplierId);
    if (oldBill.supplier_id && oldBill.supplier_id !== params.supplierId) {
      await supplierService.syncSupplierOutstanding(oldBill.supplier_id);
    }

    return this.getById(params.billId) as Promise<PurchaseBill>;
  },

  async delete(id: string): Promise<void> {
    const supabase = requireClient();
    const bill = await this.getById(id);
    if (!bill) return;

    const itemIds = (bill.purchase_items ?? []).map((it) => it.id);
    if (itemIds.length > 0) {
      await supabase.from("product_lots").delete().in("purchase_item_id", itemIds);
    }

    // Count stock movements for this bill BEFORE delete so we can verify DB delete trigger ran
    const { count: beforeMovCount } = await supabase
      .from("stock_movements")
      .select("id", { count: "exact", head: true })
      .eq("reference_type", "purchase_bill")
      .eq("reference_id", id);

    // Delete linked auto cash payment vouchers (both by purchase_bill_id and legacy ref pattern)
    try {
      await supabase
        .from("supplier_payments")
        .delete()
        .eq("purchase_bill_id", id)
        .like("reference_number", "CASH-PUR-%");
    } catch {}
    if (bill.supplier_id) {
      await supabase
        .from("supplier_payments")
        .delete()
        .eq("supplier_id", bill.supplier_id)
        .eq("reference_number", `CASH-PUR-${bill.bill_number}`);
    }

    const { error } = await supabase.from("purchase_bills").delete().eq("id", id);
    if (error) throw error;

    // Guarantee stock deduction even if DB trigger wasn't active on cascade delete
    const { count: afterMovCount } = await supabase
      .from("stock_movements")
      .select("id", { count: "exact", head: true })
      .eq("reference_type", "purchase_bill")
      .eq("reference_id", id);

    if ((afterMovCount ?? 0) <= (beforeMovCount ?? 0)) {
      for (const item of bill.purchase_items ?? []) {
        const qty = Number(item.quantity) || 0;
        if (qty > 0 && item.product_id) {
          await applySafeStockDelta(
            item.product_id,
            -qty,
            id,
            `Purchase bill #${bill.bill_number} deleted — stock reversed`
          );
        }
      }
    }

    // Reconcile supplier ledger outstanding balance immediately
    if (bill.supplier_id) {
      await supplierService.syncSupplierOutstanding(bill.supplier_id);
    }
  },

  async uploadInvoice(file: File, billId: string): Promise<string> {
    const supabase = requireClient();
    const path = `purchases/${billId}/${file.name}`;
    const { error } = await supabase.storage
      .from("erp-documents")
      .upload(path, file, { upsert: true });
    if (error) throw error;
    const { data } = supabase.storage.from("erp-documents").getPublicUrl(path);
    const url = data.publicUrl;
    await supabase
      .from("purchase_bills")
      .update({ invoice_pdf_url: url })
      .eq("id", billId);
    return url;
  },

  async getSupplierHistory(supplierId: string): Promise<PurchaseBill[]> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("purchase_bills")
      .select("*, purchase_items(*, products(name))")
      .eq("supplier_id", supplierId)
      .order("invoice_date", { ascending: false });
    if (error) throw error;
    return (data ?? []) as PurchaseBill[];
  },
};
