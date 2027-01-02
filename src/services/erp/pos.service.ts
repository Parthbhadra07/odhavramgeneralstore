import { requireClient } from "@/lib/supabase/client";
import type {
  PosCartLine,
  PosSale,
  PosSaleItem,
  PosSaleFilters,
  PosSalesHistoryStats,
  PosSaleStatus,
  UpdateSaleParams,
} from "@/types/erp";
import type { PosPaymentMethod } from "@/lib/erp/constants";
import { lineItemInclusiveGst } from "@/utils/gst";
import { loyaltyService } from "./loyalty.service";
import { creditService } from "./credit.service";
import { customerService } from "./customer.service";
import { customerPriceService } from "./customer-price.service";
import { lotService } from "./lot.service";
import { settingsService } from "./settings.service";
import { syncManager } from "@/lib/offline/sync-manager";
import { idbDeleteOfflineSale, idbClearAllOfflineSales } from "@/lib/offline/indexed-db";
import { getActiveFinancialYearCode } from "@/utils/financial-year";
import { aggregatePosByPaymentMethod } from "@/utils/pos-payment-totals";

function clientBillNumber(fyCode?: string): string {
  const code = fyCode || getActiveFinancialYearCode();
  return `POS/${code}/${Date.now().toString().slice(-6)}`;
}

function computeCartTotals(
  lines: PosCartLine[],
  discount = 0,
  loyaltyDiscount = 0,
  roundOff = false
) {
  let subtotal = 0;
  let cgst = 0;
  let sgst = 0;
  let totalItemDiscounts = 0;

  const items = lines.map((line) => {
    const baseRate = Number(line.rate);
    const discPercent = Number(line.discountPercent || 0);
    const unitDiscount =
      line.discountAmount !== undefined
        ? Number(line.discountAmount)
        : Math.round(baseRate * (discPercent / 100) * 100) / 100;

    const effectiveRate = Math.max(0, Math.round((baseRate - unitDiscount) * 100) / 100);
    const grossLineTotal = Math.round(baseRate * line.quantity * 100) / 100;
    const netLineTotal = Math.round(effectiveRate * line.quantity * 100) / 100;
    const lineDiscount = Math.max(0, Math.round((grossLineTotal - netLineTotal) * 100) / 100);

    subtotal += grossLineTotal;
    totalItemDiscounts += lineDiscount;

    const gst = lineItemInclusiveGst(effectiveRate, line.quantity, line.gstPercentage);
    cgst += gst.cgst;
    sgst += gst.sgst;

    const itemName =
      discPercent > 0 ? `${line.name} (${discPercent}% off)` : line.name;

    return {
      product_id: line.productId,
      product_name: itemName,
      barcode: line.barcode,
      lot_id: line.lotId ?? null,
      unit: line.unit ?? "pcs",
      pack_multiplier: line.packMultiplier ?? 1,
      quantity: line.quantity,
      rate: baseRate,
      gst_percentage: line.gstPercentage,
      gst_amount: gst.totalGst,
      total_amount: netLineTotal,
    };
  });

  const totalDiscount = Math.round((totalItemDiscounts + (discount || 0)) * 100) / 100;
  const rawTotal = Math.max(
    0,
    Math.round((subtotal - totalDiscount - loyaltyDiscount) * 100) / 100
  );
  const total = roundOff ? Math.round(rawTotal) : rawTotal;
  const roundOffAmount = roundOff ? Math.round((total - rawTotal) * 100) / 100 : 0;

  return {
    subtotal: Math.round(subtotal * 100) / 100,
    cgst,
    sgst,
    igst: 0,
    discount: totalDiscount,
    itemDiscounts: totalItemDiscounts,
    rawTotal,
    roundOffAmount,
    total,
    items,
  };
}

export const posService = {
  async generateBillNumber(fyCode?: string): Promise<string> {
    const supabase = requireClient();
    const code = fyCode || getActiveFinancialYearCode();
    try {
      const { data, error } = await supabase.rpc("generate_pos_bill_number", {
        p_fy_code: code,
      });
      if (error) {
        const { data: fallbackData, error: fbError } = await supabase.rpc("generate_pos_bill_number");
        if (fbError) return clientBillNumber(code);
        return fallbackData as string;
      }
      return data as string;
    } catch {
      return clientBillNumber(code);
    }
  },

  async createSale(params: {
    lines: PosCartLine[];
    paymentMethod: PosPaymentMethod;
    customerId?: string;
    customerName?: string;
    customerMobile?: string;
    discount?: number;
    loyaltyPointsRedeemed?: number;
    saleStatus?: PosSaleStatus;
    notes?: string;
    splitPayments?: { method: PosPaymentMethod; amount: number }[];
    isSyncUpload?: boolean;
    roundOff?: boolean;
    billNumber?: string;
    createdAt?: string;
  }): Promise<PosSale> {
    // 1. If currently offline and not an internal sync attempt, queue directly in IndexedDB
    if (typeof navigator !== "undefined" && !navigator.onLine && !params.isSyncUpload) {
      return syncManager.queueOfflineSale(params);
    }

    try {
      const supabase = requireClient();
      const settings = await settingsService.get().catch(() => null);
      const loyaltyEnabled = settings?.enable_loyalty_points !== false;
      const pointValue = Number(settings?.loyalty_point_value ?? 1.0);
      const pointsRedeemed = loyaltyEnabled ? (params.loyaltyPointsRedeemed ?? 0) : 0;
      const loyaltyDiscount = Math.round(pointsRedeemed * pointValue * 100) / 100;

      const customer = await customerService
        .resolveForPos({
          customerId: params.customerId,
          mobile: params.customerMobile,
          name: params.customerName,
        })
        .catch((e) => {
          console.warn("[POS] Customer resolution error:", e);
          return null;
        });
      const customerId = customer?.id ?? params.customerId;

      if (customer && pointsRedeemed > 0) {
        const available = customer.loyalty_points ?? 0;
        if (pointsRedeemed > available) {
          throw new Error(
            `Only ${available} loyalty points available (₹${(available * pointValue).toFixed(2)} discount)`
          );
        }
      }

      if (params.paymentMethod === "credit" && params.saleStatus !== "held") {
        if (!customerId) {
          throw new Error("Customer mobile is required for credit sales");
        }
      }

      const isCreditSale =
        params.paymentMethod === "credit" && params.saleStatus !== "held";

      const {
        subtotal,
        cgst,
        sgst,
        igst,
        total,
        roundOffAmount,
        discount: totalDiscount,
        items,
      } = computeCartTotals(
        params.lines,
        params.discount ?? 0,
        loyaltyDiscount,
        params.roundOff ?? false
      );

      // Enforce Credit Limit & Account Status for Credit Billing
      const splitCreditAmount =
        params.splitPayments
          ?.filter((sp) => sp.method === "credit")
          .reduce((sum, sp) => sum + (Number(sp.amount) || 0), 0) ?? 0;
      const requestedCreditAmount = isCreditSale ? total : splitCreditAmount;

      if (requestedCreditAmount > 0 && params.saleStatus !== "held") {
        if (!customerId) {
          throw new Error("Customer mobile is required for credit sales");
        }

        const party =
          customer ??
          (customerId ? await customerService.getById(customerId).catch(() => null) : null);

        if (party) {
          if (party.account_status === "blocked") {
            throw new Error(`Customer account "${party.name}" is blocked. Credit sales are not allowed.`);
          }

          const creditLimit = Number(party.credit_limit) || 0;
          if (creditLimit > 0) {
            const currentBal = Number(party.credit_balance) || 0;
            const projectedBal = Math.round((currentBal + requestedCreditAmount) * 100) / 100;

            if (currentBal >= creditLimit) {
              throw new Error(
                `Credit limit reached for ${party.name}! Credit Limit: ₹${creditLimit.toFixed(2)}, Current Balance: ₹${currentBal.toFixed(2)}. Cannot create new credit bill.`
              );
            }

            if (projectedBal > creditLimit) {
              const exceededBy = Math.round((projectedBal - creditLimit) * 100) / 100;
              throw new Error(
                `Credit limit exceeded for ${party.name}! Credit Limit: ₹${creditLimit.toFixed(2)}, Current Balance: ₹${currentBal.toFixed(2)}, Bill Amount: ₹${requestedCreditAmount.toFixed(2)} (Projected: ₹${projectedBal.toFixed(2)}). Exceeds limit by ₹${exceededBy.toFixed(2)}.`
              );
            }
          }
        }
      }

      const billNumber =
        params.billNumber?.trim() || (await this.generateBillNumber());
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const salePayload: Record<string, unknown> = {
        bill_number: billNumber,
        customer_id: customerId ?? null,
        customer_name: customer?.name ?? params.customerName ?? null,
        customer_mobile: customer?.mobile ?? params.customerMobile ?? null,
        subtotal,
        cgst,
        sgst,
        igst,
        discount: totalDiscount,
        loyalty_points_redeemed: pointsRedeemed,
        loyalty_discount: loyaltyDiscount,
        total_amount: total,
        round_off: roundOffAmount,
        payment_method: params.paymentMethod,
        sale_status: params.saleStatus ?? "completed",
        payment_status: isCreditSale ? "pending" : "paid",
        cashier_id: user?.id ?? null,
        notes: params.notes ?? null,
        ...(params.createdAt ? { created_at: params.createdAt } : {}),
      };

      let { data: sale, error: saleErr } = await supabase
        .from("pos_sales")
        .insert(salePayload)
        .select("*")
        .single();

      if (
        saleErr &&
        (saleErr.message?.includes("round_off") ||
          (saleErr as { code?: string }).code === "PGRST204" ||
          (saleErr as { code?: string }).code === "42703")
      ) {
        delete salePayload.round_off;
        const retry = await supabase.from("pos_sales").insert(salePayload).select("*").single();
        sale = retry.data;
        saleErr = retry.error;
      }
      if (saleErr) throw saleErr;

      const saleId = (sale as PosSale).id;
      const { error: itemsErr } = await supabase.from("pos_sale_items").insert(
        items.map((i) => ({ ...i, pos_sale_id: saleId }))
      );
      if (itemsErr) throw itemsErr;

      if (params.splitPayments?.length && params.saleStatus !== "held") {
        await supabase.from("pos_payment_splits").insert(
          params.splitPayments.map((sp) => ({
            pos_sale_id: saleId,
            payment_method: sp.method,
            amount: sp.amount,
          }))
        );
      }

      if (params.saleStatus !== "held") {
        for (const line of params.lines) {
          if (line.lotId) {
            const effQty = line.quantity * (line.packMultiplier || 1);
            await lotService.deductStock(
              line.lotId,
              effQty,
              "pos_sale",
              saleId,
              `POS ${billNumber}`
            );
          }
        }
      }

      if (customerId && params.saleStatus !== "held") {
        if (loyaltyEnabled) {
          const earnRate = Number(settings?.loyalty_points_per_100 ?? 1.0);
          const points = Math.floor(total / 100) * earnRate;
          if (points > 0) {
            await loyaltyService.earnPoints(customerId, points, "pos_sale", saleId);
          }
          if (pointsRedeemed > 0) {
            await loyaltyService.redeemPoints(
              customerId,
              pointsRedeemed,
              "pos_sale",
              saleId
            );
          }
        }
        if (isCreditSale) {
          await creditService.addCredit(
            customerId,
            total,
            "pos_sale",
            saleId,
            `POS bill ${billNumber}`
          );
        }
        void customerPriceService.saveFromPosSale({
          customerId,
          saleId,
          isCreditSale: isCreditSale || splitCreditAmount > 0,
          lines: params.lines,
        });
      }

      const created = (await this.getById(saleId)) as PosSale;
      if (created) {
        try {
          await supabase.from("notifications").insert({
            type: "pos_sale",
            title: `Bill ${created.bill_number} generated`,
            message: `POS Bill #${created.bill_number} generated for ${created.customer_name || "Walk-in"}. Total: ₹${Number(created.total_amount).toFixed(2)} (${created.payment_method.toUpperCase()})`,
            reference_type: "pos_sale",
            reference_id: created.id,
            is_read: false,
          });
        } catch {}
      }

      return created;
    } catch (err: unknown) {
      // If network failure occurs, seamlessly queue offline sale for background sync
      const isNetworkError =
        !params.isSyncUpload &&
        ((typeof navigator !== "undefined" && !navigator.onLine) ||
          (err instanceof Error &&
            (err.message.includes("Failed to fetch") ||
              err.message.includes("NetworkError") ||
              err.message.toLowerCase().includes("network") ||
              err.name === "AbortError")));

      if (isNetworkError) {
        console.warn("[POS] Network error during sale creation, queuing offline:", err);
        return syncManager.queueOfflineSale(params);
      }
      throw err;
    }
  },

  async holdBill(params: {
    lines: PosCartLine[];
    customerId?: string;
    customerName?: string;
    customerMobile?: string;
    notes?: string;
  }): Promise<PosSale> {
    return this.createSale({
      ...params,
      paymentMethod: "cash",
      saleStatus: "held",
    });
  },

  async resumeBill(saleId: string): Promise<PosSale> {
    const supabase = requireClient();
    const { error } = await supabase
      .from("pos_sales")
      .update({ sale_status: "completed", held_at: null })
      .eq("id", saleId);
    if (error) throw error;
    return this.getById(saleId) as Promise<PosSale>;
  },

  async updateSale(saleId: string, params: UpdateSaleParams): Promise<PosSale> {
    const supabase = requireClient();
    const oldSale = await this.getById(saleId);
    if (!oldSale) throw new Error("Sale not found");

    if (!params.items || params.items.length === 0) {
      throw new Error("Bill must contain at least one item");
    }

    // 1. Calculate financial line totals
    let subtotal = 0;
    let cgst = 0;
    let sgst = 0;

    const computedItems = params.items.map((it) => {
      const baseRate = Math.max(0, Number(it.rate) || 0);
      const qty = Math.max(0.01, Number(it.quantity) || 1);
      const gstPct = Number(it.gstPercentage) || 0;
      const lineGross = Math.round(baseRate * qty * 100) / 100;
      const gst = lineItemInclusiveGst(baseRate, qty, gstPct);

      subtotal += lineGross;
      cgst += gst.cgst;
      sgst += gst.sgst;

      return {
        ...it,
        rate: baseRate,
        quantity: qty,
        gstPercentage: gstPct,
        gstAmount: gst.totalGst,
        totalAmount: lineGross,
      };
    });

    const discount = Math.max(0, Number(params.discount ?? oldSale.discount ?? 0));
    const rawTotal = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
    const roundOff = params.roundOff ?? (oldSale.round_off !== undefined && Number(oldSale.round_off) !== 0);
    const finalTotal = roundOff ? Math.round(rawTotal) : rawTotal;
    const roundOffAmount = roundOff ? Math.round((finalTotal - rawTotal) * 100) / 100 : 0;

    // 2. Resolve customer
    let customerId = oldSale.customer_id;
    if (params.customerMobile || params.customerName) {
      const resolved = await customerService
        .resolveForPos({
          customerId: oldSale.customer_id ?? undefined,
          mobile: params.customerMobile ?? undefined,
          name: params.customerName ?? undefined,
        })
        .catch(() => null);
      if (resolved?.id) customerId = resolved.id;
    }

    const oldItems = oldSale.pos_sale_items ?? [];
    const oldItemsMap = new Map<string, PosSaleItem>(oldItems.map((i) => [i.id, i]));

    // 3. Inventory synchronization if sale was completed
    if (oldSale.sale_status === "completed") {
      // (a) Restore stock for removed items
      for (const oldItem of oldItems) {
        const stillPresent = params.items.some((i) => i.id === oldItem.id);
        if (!stillPresent) {
          const effQty = oldItem.quantity * (Number(oldItem.pack_multiplier) || 1);
          await supabase.rpc("apply_stock_movement", {
            p_product_id: oldItem.product_id,
            p_quantity: effQty,
            p_movement_type: "cancel",
            p_reference_type: "pos_sale",
            p_reference_id: saleId,
            p_notes: `Item removed during POS bill ${oldSale.bill_number} edit`,
          });
          if (oldItem.lot_id) {
            try {
              await supabase.rpc("apply_lot_stock_movement", {
                p_lot_id: oldItem.lot_id,
                p_quantity: effQty,
                p_movement_type: "cancel",
                p_reference_type: "pos_sale",
                p_reference_id: saleId,
                p_notes: `Item removed during POS bill ${oldSale.bill_number} edit`,
              });
            } catch {}
          }
        }
      }

      // (b) Adjust stock delta for existing items with changed quantity
      for (const it of computedItems) {
        if (it.id && oldItemsMap.has(it.id)) {
          const oldItem = oldItemsMap.get(it.id)!;
          const oldEffQty = oldItem.quantity * (Number(oldItem.pack_multiplier) || 1);
          const newEffQty = it.quantity * (Number(it.packMultiplier) || 1);
          const delta = newEffQty - oldEffQty;

          if (delta > 0) {
            // Deduct more
            await supabase.rpc("apply_stock_movement", {
              p_product_id: it.productId,
              p_quantity: -delta,
              p_movement_type: "pos_sale",
              p_reference_type: "pos_sale",
              p_reference_id: saleId,
              p_notes: `Qty increased during POS bill ${oldSale.bill_number} edit`,
            });
            if (it.lotId) {
              try {
                await lotService.deductStock(
                  it.lotId,
                  delta,
                  "pos_sale",
                  saleId,
                  `POS ${oldSale.bill_number} edit`
                );
              } catch {}
            }
          } else if (delta < 0) {
            // Restore reduced quantity
            const restoreQty = Math.abs(delta);
            await supabase.rpc("apply_stock_movement", {
              p_product_id: it.productId,
              p_quantity: restoreQty,
              p_movement_type: "cancel",
              p_reference_type: "pos_sale",
              p_reference_id: saleId,
              p_notes: `Qty reduced during POS bill ${oldSale.bill_number} edit`,
            });
            if (it.lotId) {
              try {
                await supabase.rpc("apply_lot_stock_movement", {
                  p_lot_id: it.lotId,
                  p_quantity: restoreQty,
                  p_movement_type: "cancel",
                  p_reference_type: "pos_sale",
                  p_reference_id: saleId,
                  p_notes: `Qty reduced during POS bill ${oldSale.bill_number} edit`,
                });
              } catch {}
            }
          }
        }
      }
    }

    // 4. Update pos_sale_items rows
    // (a) Delete removed items
    const removedIds = oldItems
      .filter((i) => !params.items.some((newItem) => newItem.id === i.id))
      .map((i) => i.id);
    if (removedIds.length > 0) {
      await supabase.from("pos_sale_items").delete().in("id", removedIds);
    }

    // (b) Update existing items
    for (const it of computedItems) {
      if (it.id && oldItemsMap.has(it.id)) {
        await supabase
          .from("pos_sale_items")
          .update({
            product_name: it.productName,
            barcode: it.barcode ?? null,
            lot_id: it.lotId ?? null,
            unit: it.unit ?? "pcs",
            pack_multiplier: it.packMultiplier ?? 1,
            quantity: it.quantity,
            rate: it.rate,
            gst_percentage: it.gstPercentage,
            gst_amount: it.gstAmount,
            total_amount: it.totalAmount,
          })
          .eq("id", it.id);
      }
    }

    // (c) Insert newly added items
    const newItemsToInsert = computedItems.filter((it) => !it.id);
    if (newItemsToInsert.length > 0) {
      const { error: insErr } = await supabase.from("pos_sale_items").insert(
        newItemsToInsert.map((it) => ({
          pos_sale_id: saleId,
          product_id: it.productId,
          product_name: it.productName,
          barcode: it.barcode ?? null,
          lot_id: it.lotId ?? null,
          unit: it.unit ?? "pcs",
          pack_multiplier: it.packMultiplier ?? 1,
          quantity: it.quantity,
          rate: it.rate,
          gst_percentage: it.gstPercentage,
          gst_amount: it.gstAmount,
          total_amount: it.totalAmount,
        }))
      );
      if (insErr) throw insErr;

      // Handle lot deduction for new items if sale was completed
      if (oldSale.sale_status === "completed") {
        for (const it of newItemsToInsert) {
          if (it.lotId) {
            const eff = it.quantity * (Number(it.packMultiplier) || 1);
            try {
              await lotService.deductStock(
                it.lotId,
                eff,
                "pos_sale",
                saleId,
                `POS ${oldSale.bill_number} edit`
              );
            } catch {}
          }
        }
      }
    }

    // 5. Customer credit balance synchronization
    const oldMethod = oldSale.payment_method;
    const newMethod = params.paymentMethod ?? oldMethod;
    const oldTotal = Number(oldSale.total_amount);

    if (oldSale.sale_status === "completed") {
      if (oldMethod === "credit" && newMethod !== "credit") {
        if (oldSale.customer_id) {
          await creditService.reverseCredit(
            oldSale.customer_id,
            oldTotal,
            "pos_sale",
            saleId,
            `Payment mode changed from credit on POS bill ${oldSale.bill_number}`
          );
        }
      } else if (oldMethod !== "credit" && newMethod === "credit") {
        if (customerId) {
          await creditService.addCredit(
            customerId,
            finalTotal,
            "pos_sale",
            saleId,
            `POS bill ${oldSale.bill_number} converted to credit`
          );
        }
      } else if (oldMethod === "credit" && newMethod === "credit") {
        const diff = Math.round((finalTotal - oldTotal) * 100) / 100;
        if (customerId && diff !== 0) {
          if (diff > 0) {
            await creditService.addCredit(
              customerId,
              diff,
              "pos_sale",
              saleId,
              `POS bill ${oldSale.bill_number} edited (increased)`
            );
          } else {
            await creditService.reverseCredit(
              customerId,
              Math.abs(diff),
              "pos_sale",
              saleId,
              `POS bill ${oldSale.bill_number} edited (decreased)`
            );
          }
        }
      }
    }

    // 6. Update pos_sales table
    const saleUpdatePayload: Record<string, unknown> = {
      subtotal: Math.round(subtotal * 100) / 100,
      cgst: Math.round(cgst * 100) / 100,
      sgst: Math.round(sgst * 100) / 100,
      igst: 0,
      discount,
      total_amount: finalTotal,
      round_off: roundOffAmount,
      customer_id: customerId,
      customer_name: params.customerName !== undefined ? params.customerName : oldSale.customer_name,
      customer_mobile: params.customerMobile !== undefined ? params.customerMobile : oldSale.customer_mobile,
      payment_method: newMethod,
      payment_status: newMethod === "credit" ? "pending" : "paid",
      notes: params.notes !== undefined ? params.notes : oldSale.notes,
    };

    let { error: updateErr } = await supabase
      .from("pos_sales")
      .update(saleUpdatePayload)
      .eq("id", saleId);

    if (
      updateErr &&
      (updateErr.message?.includes("round_off") ||
        (updateErr as { code?: string }).code === "PGRST204" ||
        (updateErr as { code?: string }).code === "42703")
    ) {
      delete saleUpdatePayload.round_off;
      const retry = await supabase.from("pos_sales").update(saleUpdatePayload).eq("id", saleId);
      updateErr = retry.error;
    }
    if (updateErr) throw updateErr;

    const updated = await this.getById(saleId);
    if (!updated) throw new Error("Failed to reload updated sale");
    return updated;
  },

  async cancelBill(saleId: string): Promise<void> {
    const supabase = requireClient();
    const sale = await this.getById(saleId);
    if (!sale) throw new Error("Sale not found");

    if (
      sale.payment_method === "credit" &&
      sale.customer_id &&
      sale.sale_status === "completed"
    ) {
      await creditService.reverseCredit(
        sale.customer_id,
        Number(sale.total_amount),
        "pos_sale",
        saleId,
        `Cancelled POS bill ${sale.bill_number}`
      );
    }

    for (const item of sale.pos_sale_items ?? []) {
      const effQty = item.quantity * (Number(item.pack_multiplier) || 1);
      const { error: stockErr } = await supabase.rpc("apply_stock_movement", {
        p_product_id: item.product_id,
        p_quantity: effQty,
        p_movement_type: "cancel",
        p_reference_type: "pos_sale",
        p_reference_id: saleId,
        p_notes: "POS bill cancelled",
      });
      if (stockErr) {
        console.warn("apply_stock_movement RPC failed on cancelBill, restoring product stock directly:", stockErr);
        const { data: prod } = await supabase
          .from("products")
          .select("stock")
          .eq("id", item.product_id)
          .single();
        if (prod) {
          await supabase
            .from("products")
            .update({ stock: Math.max(0, Number(prod.stock || 0) + effQty) })
            .eq("id", item.product_id);
        }
      }
    }

    await supabase
      .from("pos_sales")
      .update({ sale_status: "cancelled" })
      .eq("id", saleId);
  },

  async deleteSale(
    saleId: string,
    options: { restoreStock?: boolean } = { restoreStock: true }
  ): Promise<void> {
    const supabase = requireClient();

    // 0. Fetch the sale first to identify customer_id
    const sale = await this.getById(saleId).catch(() => null);
    const customerId = sale?.customer_id;

    // 1. Delete Khatabook customer credit ledger entries linked to this bill
    try {
      await supabase
        .from("customer_credit")
        .delete()
        .eq("reference_id", saleId);
      await supabase
        .from("customer_credit")
        .delete()
        .eq("reference_type", "pos_sale")
        .eq("reference_id", saleId);
    } catch (e) {
      console.warn("[deleteSale] Error cleaning up customer_credit entry:", e);
    }

    // 2. Delete loyalty entries linked to this bill
    try {
      await supabase
        .from("customer_loyalty")
        .delete()
        .eq("reference_id", saleId);
    } catch (e) {
      console.warn("[deleteSale] Error cleaning up loyalty entry:", e);
    }

    // 3. Try atomic database RPC first
    let rpcSuccess = false;
    try {
      const { data, error } = await supabase.rpc("delete_pos_sale", {
        p_sale_id: saleId,
        p_restore_stock: options.restoreStock ?? true,
      });
      if (!error && (data as { success?: boolean })?.success) {
        rpcSuccess = true;
      }
    } catch {
      // Fall through to client-side fallback
    }

    // 4. Client fallback if RPC failed or did not execute
    if (!rpcSuccess) {
      if (!sale) throw new Error("Sale not found");

      // Revert stock if requested and sale was completed
      if ((options.restoreStock ?? true) && sale.sale_status === "completed") {
        for (const item of sale.pos_sale_items ?? []) {
          const effQty = item.quantity * (Number(item.pack_multiplier) || 1);
          await supabase.rpc("apply_stock_movement", {
            p_product_id: item.product_id,
            p_quantity: effQty,
            p_movement_type: "cancel",
            p_reference_type: "pos_sale",
            p_reference_id: saleId,
            p_notes: `POS bill ${sale.bill_number} deleted`,
          });

          if (item.lot_id) {
            try {
              await supabase.rpc("apply_lot_stock_movement", {
                p_lot_id: item.lot_id,
                p_quantity: effQty,
                p_movement_type: "cancel",
                p_reference_type: "pos_sale",
                p_reference_id: saleId,
                p_notes: `POS bill ${sale.bill_number} deleted`,
              });
            } catch {}
          }
        }
      }

      // Disconnect returns/refunds
      await supabase
        .from("sales_returns")
        .update({ pos_sale_id: null })
        .eq("pos_sale_id", saleId);
      await supabase
        .from("refunds")
        .update({ pos_sale_id: null })
        .eq("pos_sale_id", saleId);

      // Delete sale items & payment splits
      await supabase.from("pos_sale_items").delete().eq("pos_sale_id", saleId);
      await supabase.from("pos_payment_splits").delete().eq("pos_sale_id", saleId);

      // Delete POS sale
      const { error } = await supabase.from("pos_sales").delete().eq("id", saleId);
      if (error) throw error;
    }

    // 5. Always recalculate customer Khatabook balance so their ledger stays 100% accurate
    if (customerId) {
      try {
        await creditService.syncCustomerBalance(customerId);
      } catch (err) {
        console.warn("[deleteSale] Error syncing customer balance:", err);
      }
    }

    try {
      await idbDeleteOfflineSale(saleId);
    } catch {}
  },

  async clearAllSalesAndStock(): Promise<void> {
    const supabase = requireClient();

    // 1. Try RPC first
    try {
      const { data, error } = await supabase.rpc("clear_all_sales_and_stock");
      if (!error && (data as { success?: boolean })?.success) {
        try {
          await idbClearAllOfflineSales();
        } catch {}
        return;
      }
    } catch {}

    // 2. Client-side fallback
    await supabase.from("sales_returns").update({ pos_sale_id: null }).not("pos_sale_id", "is", null);
    await supabase.from("refunds").update({ pos_sale_id: null }).not("pos_sale_id", "is", null);

    await supabase.from("sales_return_items").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    await supabase.from("sales_returns").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    await supabase.from("refunds").delete().neq("id", "00000000-0000-0000-0000-000000000000");

    await supabase.from("pos_payment_splits").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    await supabase.from("pos_sale_items").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    await supabase.from("pos_sales").delete().neq("id", "00000000-0000-0000-0000-000000000000");

    await supabase.from("customer_credit").delete().in("reference_type", ["pos_sale", "sales_return", "order"]);
    await supabase.from("customer_loyalty").delete().in("reference_type", ["pos_sale", "sales_return", "order"]);

    await supabase.from("pos_number_seq").update({ last_num: 0 }).neq("year", 0);
    await supabase.from("lot_stock_movements").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    await supabase.from("stock_movements").delete().neq("id", "00000000-0000-0000-0000-000000000000");

    await supabase.from("products").update({ stock: 0 }).neq("id", "00000000-0000-0000-0000-000000000000");
    await supabase.from("product_lots").update({ current_stock: 0 }).neq("id", "00000000-0000-0000-0000-000000000000");

    try {
      await idbClearAllOfflineSales();
    } catch {}
  },

  async getById(id: string): Promise<PosSale | null> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("pos_sales")
      .select("*, pos_sale_items(*)")
      .eq("id", id)
      .single();
    if (error) return null;
    return data as PosSale;
  },

  async list(filters?: PosSaleFilters): Promise<PosSale[]> {
    const supabase = requireClient();
    interface FilterableQuery {
      eq(col: string, val: unknown): this;
      gte(col: string, val: unknown): this;
      lte(col: string, val: unknown): this;
      ilike(col: string, val: string): this;
    }
    const applyFilters = <T extends FilterableQuery>(q: T): T => {
      let next = q;
      if (filters?.status) next = next.eq("sale_status", filters.status);
      if (filters?.dateFrom) next = next.gte("created_at", filters.dateFrom);
      if (filters?.dateTo) next = next.lte("created_at", filters.dateTo);
      if (filters?.customerName) next = next.ilike("customer_name", `%${filters.customerName}%`);
      if (filters?.customerMobile) next = next.ilike("customer_mobile", `%${filters.customerMobile}%`);
      if (filters?.billNumber) next = next.ilike("bill_number", `%${filters.billNumber}%`);
      if (filters?.paymentMethod) next = next.eq("payment_method", filters.paymentMethod);
      if (filters?.minAmount != null) next = next.gte("total_amount", filters.minAmount);
      if (filters?.maxAmount != null) next = next.lte("total_amount", filters.maxAmount);
      if (filters?.creditOnly) next = next.eq("payment_method", "credit");
      if (filters?.cancelledOnly) next = next.eq("sale_status", "cancelled");
      return next;
    };

    const qSplits = applyFilters(
      supabase
        .from("pos_sales")
        .select("*, pos_sale_items(*), pos_payment_splits(payment_method, amount)")
        .order("created_at", { ascending: false })
        .limit(filters?.limit ?? 100)
    );

    const primaryRes = await qSplits;
    let rawRows: unknown[] | null = primaryRes.data as unknown[] | null;
    if (primaryRes.error) {
      const qPlain = applyFilters(
        supabase
          .from("pos_sales")
          .select("*, pos_sale_items(*)")
          .order("created_at", { ascending: false })
          .limit(filters?.limit ?? 100)
      );
      const fbRes = await qPlain;
      if (fbRes.error) throw fbRes.error;
      rawRows = fbRes.data as unknown[] | null;
    }

    let rows = (rawRows ?? []) as PosSale[];

    if (filters?.search?.trim()) {
      const s = filters.search.trim().toLowerCase();
      rows = rows.filter(
        (sale) =>
          sale.bill_number.toLowerCase().includes(s) ||
          (sale.customer_name?.toLowerCase().includes(s) ?? false) ||
          (sale.customer_mobile?.includes(s) ?? false) ||
          (sale.pos_sale_items ?? []).some(
            (i) =>
              i.product_name.toLowerCase().includes(s) ||
              (i.barcode?.includes(s) ?? false)
          )
      );
    }

    return rows;
  },

  async searchBills(filters: PosSaleFilters): Promise<PosSale[]> {
    return this.list({ ...filters, limit: filters.limit ?? 200 });
  },

  async findByBillSuffix(
    digitsOrQuery: string,
    options?: { year?: string }
  ): Promise<PosSale[]> {
    const cleaned = digitsOrQuery.trim();
    if (!cleaned) return [];

    const supabase = requireClient();
    const numericOnly = /^\d+$/.test(cleaned);
    const yearFilter = options?.year && options.year !== "all" ? options.year.trim() : "";

    // Support inputs like "2027-4", "2026-0004", "26-4", "POS-2027-4", "2027/0004"
    const yearNumMatch = cleaned.match(/^(?:[a-z]+[-/\s]*)?(\d{2,4})[-/\s]+0*(\d+)$/i);

    let dbQuery = supabase
      .from("pos_sales")
      .select("*, pos_sale_items(*)")
      .eq("sale_status", "completed");

    if (yearNumMatch) {
      const yPart = yearNumMatch[1].length === 2 ? `20${yearNumMatch[1]}` : yearNumMatch[1];
      const nPart = String(Number(yearNumMatch[2]));
      dbQuery = dbQuery
        .ilike("bill_number", `%${yPart}%`)
        .ilike("bill_number", `%${nPart}%`);
    } else if (numericOnly) {
      const searchToken = cleaned.replace(/^0+/, "") || "0";
      dbQuery = dbQuery.ilike("bill_number", `%${searchToken}%`);
      if (yearFilter) {
        dbQuery = dbQuery.ilike("bill_number", `%${yearFilter}%`);
      }
    } else {
      dbQuery = dbQuery.ilike("bill_number", `%${cleaned}%`);
    }

    const { data, error } = await dbQuery
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;

    const rows = (data ?? []) as PosSale[];
    const lowerQuery = cleaned.toLowerCase();

    return rows.filter((sale) => {
      const bn = (sale.bill_number || "").trim();
      const bnLower = bn.toLowerCase();

      if (yearFilter) {
        const saleYear = String(new Date(sale.created_at).getFullYear());
        if (!bn.includes(yearFilter) && saleYear !== yearFilter) {
          return false;
        }
      }

      if (bnLower === lowerQuery || bnLower.endsWith(lowerQuery)) {
        return true;
      }

      if (yearNumMatch) {
        const expectedYear =
          yearNumMatch[1].length === 2 ? `20${yearNumMatch[1]}` : yearNumMatch[1];
        const expectedNum = Number(yearNumMatch[2]);
        const trailingMatch = bn.match(/(\d+)$/);
        const saleYear = String(new Date(sale.created_at).getFullYear());
        const hasYear = bn.includes(expectedYear) || saleYear === expectedYear;
        if (hasYear && trailingMatch?.[1] && Number(trailingMatch[1]) === expectedNum) {
          return true;
        }
      }

      if (numericOnly) {
        const trailingMatch = bn.match(/(\d+)$/);
        if (trailingMatch?.[1] && Number(trailingMatch[1]) === Number(cleaned)) {
          return true;
        }
      }
      return false;
    });
  },

  async getHistoryStats(): Promise<PosSalesHistoryStats> {
    const supabase = requireClient();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const monthStart = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1);

    const { data, error } = await supabase
      .from("pos_sales")
      .select("total_amount, payment_method, sale_status, created_at")
      .eq("sale_status", "completed");
    if (error) throw error;

    const rows = data ?? [];
    const completed = rows.filter((r) => r.sale_status === "completed");
    const todaysSales = completed
      .filter((r) => new Date(r.created_at) >= todayStart)
      .reduce((s, r) => s + Number(r.total_amount), 0);
    const monthSales = completed
      .filter((r) => new Date(r.created_at) >= monthStart)
      .reduce((s, r) => s + Number(r.total_amount), 0);
    const totalBills = completed.length;
    const averageBillValue =
      totalBills > 0
        ? Math.round(
            (completed.reduce((s, r) => s + Number(r.total_amount), 0) / totalBills) * 100
          ) / 100
        : 0;
    const creditBills = completed.filter((r) => r.payment_method === "credit").length;
    const cashBills = completed.filter((r) => r.payment_method === "cash").length;

    return {
      todaysSales: Math.round(todaysSales * 100) / 100,
      monthSales: Math.round(monthSales * 100) / 100,
      totalBills,
      averageBillValue,
      creditBills,
      cashBills,
    };
  },

  async convertToCredit(saleId: string): Promise<PosSale> {
    const supabase = requireClient();
    const sale = await this.getById(saleId);
    if (!sale) throw new Error("Sale not found");
    if (sale.sale_status !== "completed") throw new Error("Only completed bills can be converted");
    if (sale.payment_method === "credit") throw new Error("Bill is already a credit sale");
    if (!sale.customer_id) throw new Error("Customer is required for credit conversion");

    await supabase
      .from("pos_sales")
      .update({
        payment_method: "credit",
        payment_status: "pending",
      })
      .eq("id", saleId);

    await creditService.addCredit(
      sale.customer_id,
      Number(sale.total_amount),
      "pos_sale",
      saleId,
      `Converted to credit — ${sale.bill_number}`
    );

    return this.getById(saleId) as Promise<PosSale>;
  },

  async getLastBills(count = 10): Promise<PosSale[]> {
    return this.list({ limit: count });
  },

  async getTodaysBills(): Promise<PosSale[]> {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return this.list({ dateFrom: start.toISOString(), limit: 200 });
  },

  async getHeldBills(): Promise<PosSale[]> {
    return this.list({ status: "held" });
  },

  async getTodayStats() {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const sales = await this.list({ dateFrom: start.toISOString() });
    const completed = sales.filter((s) => s.sale_status === "completed");
    const breakdown = aggregatePosByPaymentMethod(completed);
    return {
      count: completed.length,
      total: breakdown.total,
      cash: breakdown.cash,
      upi: breakdown.upi,
      card: breakdown.card,
      credit: breakdown.credit,
    };
  },
};
