import { requireClient } from "@/lib/supabase/client";
import type { PurchaseBill } from "@/types/erp";
import { lineItemInclusiveGst } from "@/utils/gst";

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
      // Instant cash settlement: record payment audit voucher, do not increase debt
      try {
        await supabase.from("supplier_payments").insert({
          supplier_id: params.supplierId,
          amount: total,
          payment_method: "cash",
          reference_number: `CASH-PUR-${params.billNumber}`,
          notes: `Instant Cash settlement for Purchase Bill #${params.billNumber}`,
          payment_date: params.invoiceDate,
          created_by: user?.id ?? null,
        });
      } catch {}
    } else {
      // Credit purchase: add to supplier's outstanding balance
      const { data: supplier } = await supabase
        .from("suppliers")
        .select("outstanding_amount")
        .eq("id", params.supplierId)
        .single();

      await supabase
        .from("suppliers")
        .update({
          outstanding_amount: Number(supplier?.outstanding_amount ?? 0) + total,
          updated_at: new Date().toISOString(),
        })
        .eq("id", params.supplierId);
    }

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
      await supabase.rpc("apply_stock_movement", {
        p_product_id: params.productId ?? item.product_id,
        p_quantity: qtyDiff,
        p_movement_type: "adjustment",
        p_reference_type: "purchase_bill",
        p_reference_id: params.billId,
        p_notes: `Purchase edit qty ${oldQty} → ${newQty}`,
      });

      const { data: lot } = await supabase
        .from("product_lots")
        .select("id, current_stock")
        .eq("purchase_item_id", item.id)
        .maybeSingle();

      if (lot) {
        await supabase.rpc("apply_lot_stock_movement", {
          p_lot_id: lot.id,
          p_quantity: qtyDiff,
          p_movement_type: "adjustment",
          p_reference_type: "purchase_bill",
          p_reference_id: params.billId,
          p_notes: `Purchase edit qty ${oldQty} → ${newQty}`,
        });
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

    // 1. Delete removed (or product-replaced) items cleanly; triggers adjust product stock (-OLD.quantity)
    const removedItems = oldItems.filter((it) => !keptOldIds.has(it.id));
    for (const rem of removedItems) {
      await supabase.from("product_lots").delete().eq("purchase_item_id", rem.id);
      const { error: delErr } = await supabase.from("purchase_items").delete().eq("id", rem.id);
      if (delErr) throw delErr;
    }

    // 2. Update existing items in place + apply stock/lot delta
    for (const { oldItem, next } of toUpdate) {
      const oldQty = Number(oldItem.quantity) || 0;
      const newQty = Number(next.quantity) || 0;
      const qtyDiff = newQty - oldQty;

      if (qtyDiff !== 0) {
        await supabase.rpc("apply_stock_movement", {
          p_product_id: next.productId,
          p_quantity: qtyDiff,
          p_movement_type: "adjustment",
          p_reference_type: "purchase_bill",
          p_reference_id: params.billId,
          p_notes: `Purchase bill #${params.billNumber} edit qty ${oldQty} -> ${newQty}`,
        });

        const { data: lot } = await supabase
          .from("product_lots")
          .select("id")
          .eq("purchase_item_id", oldItem.id)
          .maybeSingle();

        if (lot) {
          await supabase.rpc("apply_lot_stock_movement", {
            p_lot_id: lot.id,
            p_quantity: qtyDiff,
            p_movement_type: "adjustment",
            p_reference_type: "purchase_bill",
            p_reference_id: params.billId,
            p_notes: `Purchase bill #${params.billNumber} edit qty ${oldQty} -> ${newQty}`,
          });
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
    const oldTotal = Number(oldBill.total_amount) || 0;
    const oldIsCash = oldBill.payment_type === "cash";
    const newPaymentType = params.paymentType ?? (oldBill.payment_type as "credit" | "cash") ?? "credit";

    // 6. Reconcile supplier outstanding / cash voucher
    if (!oldIsCash && newPaymentType !== "cash" && oldBill.supplier_id === params.supplierId) {
      const diff = newTotal - oldTotal;
      if (Math.abs(diff) > 0.001) {
        const { data: supplier } = await supabase
          .from("suppliers")
          .select("outstanding_amount")
          .eq("id", params.supplierId)
          .single();
        await supabase
          .from("suppliers")
          .update({
            outstanding_amount: Math.max(0, Number(supplier?.outstanding_amount ?? 0) + diff),
            updated_at: new Date().toISOString(),
          })
          .eq("id", params.supplierId);
      }
    } else {
      // Reverse old impact
      if (!oldIsCash && oldBill.supplier_id) {
        const { data: oldSup } = await supabase
          .from("suppliers")
          .select("outstanding_amount")
          .eq("id", oldBill.supplier_id)
          .single();
        await supabase
          .from("suppliers")
          .update({
            outstanding_amount: Math.max(0, Number(oldSup?.outstanding_amount ?? 0) - oldTotal),
            updated_at: new Date().toISOString(),
          })
          .eq("id", oldBill.supplier_id);
      } else if (oldIsCash && oldBill.supplier_id) {
        await supabase
          .from("supplier_payments")
          .delete()
          .eq("supplier_id", oldBill.supplier_id)
          .eq("reference_number", `CASH-PUR-${oldBill.bill_number}`);
      }

      // Apply new impact
      if (newPaymentType !== "cash") {
        const { data: newSup } = await supabase
          .from("suppliers")
          .select("outstanding_amount")
          .eq("id", params.supplierId)
          .single();
        await supabase
          .from("suppliers")
          .update({
            outstanding_amount: Number(newSup?.outstanding_amount ?? 0) + newTotal,
            updated_at: new Date().toISOString(),
          })
          .eq("id", params.supplierId);
      } else {
        try {
          await supabase.from("supplier_payments").insert({
            supplier_id: params.supplierId,
            amount: newTotal,
            payment_method: "cash",
            reference_number: `CASH-PUR-${params.billNumber}`,
            notes: `Instant Cash settlement for Purchase Bill #${params.billNumber}`,
            payment_date: params.invoiceDate,
            created_by: user?.id ?? null,
          });
        } catch {}
      }
    }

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

    return this.getById(params.billId) as Promise<PurchaseBill>;
  },

  async delete(id: string): Promise<void> {
    const supabase = requireClient();
    const bill = await this.getById(id);
    if (!bill) return;

    const { error } = await supabase.from("purchase_bills").delete().eq("id", id);
    if (error) throw error;

    if (bill.supplier_id) {
      if (bill.payment_type !== "cash") {
        const { data: supplier } = await supabase
          .from("suppliers")
          .select("outstanding_amount")
          .eq("id", bill.supplier_id)
          .single();
        await supabase
          .from("suppliers")
          .update({
            outstanding_amount: Math.max(
              0,
              Number(supplier?.outstanding_amount ?? 0) - Number(bill.total_amount)
            ),
            updated_at: new Date().toISOString(),
          })
          .eq("id", bill.supplier_id);
      } else {
        await supabase
          .from("supplier_payments")
          .delete()
          .eq("supplier_id", bill.supplier_id)
          .eq("reference_number", `CASH-PUR-${bill.bill_number}`);
      }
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
