import { requireClient } from "@/lib/supabase/client";
import { inventoryService } from "./inventory.service";
import { posService } from "./pos.service";
import { expenseService } from "./expense.service";
import { orderService } from "@/services/order.service";
import { extractSalesReturnMeta } from "@/utils/sales-return-meta";
import type { ProfitReport } from "@/types/erp";

function toLocalDateStr(isoOrDate: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate.trim())) {
    return isoOrDate.trim();
  }
  const d = new Date(isoOrDate);
  if (isNaN(d.getTime())) return isoOrDate.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export const erpReportsService = {
  async salesSummary(period: "day" | "week" | "month" | "year" = "month") {
    const now = new Date();
    const from = new Date(now);
    if (period === "day") from.setHours(0, 0, 0, 0);
    else if (period === "week") from.setDate(from.getDate() - 7);
    else if (period === "month") from.setMonth(from.getMonth() - 1);
    else from.setFullYear(from.getFullYear() - 1);

    const [posSales, orders] = await Promise.all([
      posService.list({ dateFrom: from.toISOString() }),
      orderService.getSalesReport(),
    ]);

    const posTotal = posSales
      .filter((s) => s.sale_status === "completed")
      .reduce((sum, s) => sum + Number(s.total_amount), 0);

    const onlineTotal = orders
      .filter((o) => new Date(o.created_at) >= from)
      .reduce((sum, o) => sum + Number(o.total_amount), 0);

    return {
      posSales: posTotal,
      onlineSales: onlineTotal,
      total: posTotal + onlineTotal,
      orderCount: orders.length,
      posCount: posSales.filter((s) => s.sale_status === "completed").length,
    };
  },

  async salesInRange(from: string, to: string) {
    const supabase = requireClient();
    const [posRes, ordersRes] = await Promise.all([
      supabase
        .from("pos_sales")
        .select("total_amount, discount, loyalty_discount, sale_status")
        .gte("created_at", from)
        .lte("created_at", to)
        .eq("sale_status", "completed"),
      supabase
        .from("orders")
        .select("total_amount, delivery_charge, order_items(price, quantity, product_id, products(purchase_price, price))")
        .gte("created_at", from)
        .lte("created_at", to)
        .neq("order_status", "cancelled"),
    ]);

    const posRows = posRes.data ?? [];
    const orderRows = ordersRes.data ?? [];

    const posRevenue = posRows.reduce((s, r) => s + Number(r.total_amount), 0);
    const onlineGrossTotal = orderRows.reduce((s, r) => s + Number(r.total_amount), 0);
    const discounts = posRows.reduce(
      (s, r) => s + Number(r.discount) + Number(r.loyalty_discount ?? 0),
      0
    );

    let deliveryCharges = 0;
    let onlineCogs = 0;
    type OrderItemRow = {
      price?: number | string | null;
      quantity?: number | string | null;
      products?: { purchase_price?: number; price?: number } | null;
    };
    for (const r of orderRows) {
      const tot = Number(r.total_amount || 0);
      const orderItems = (r as { order_items?: OrderItemRow[] }).order_items;
      let del = r.delivery_charge != null && !Number.isNaN(Number(r.delivery_charge))
        ? Number(r.delivery_charge)
        : null;
      if (del == null && Array.isArray(orderItems) && orderItems.length > 0) {
        const sub = orderItems.reduce(
          (s: number, i: OrderItemRow) => s + Number(i.price || 0) * Number(i.quantity || 1),
          0
        );
        del = Math.max(0, tot - sub);
      }
      deliveryCharges += (del ?? 0);

      // Cost of goods sold for online orders in this order
      if (Array.isArray(orderItems)) {
        for (const item of orderItems) {
          const prod = item.products ?? null;
          const pp = Number(prod?.purchase_price ?? 0);
          const unitCost = pp > 0 ? pp : Number(item.price ?? prod?.price ?? 0) * 0.85;
          onlineCogs += Number(item.quantity || 1) * unitCost;
        }
      }
    }

    // Pure merchandise sales (Gross Merchandise Value without delivery charges)
    const onlineProductRevenue = Math.max(0, onlineGrossTotal - deliveryCharges);

    // Delivery fuel & transit expense (vehicle fuel & delivery run overhead ~65% of delivery fee)
    const deliveryFuelExpense = Math.round(deliveryCharges * 0.65 * 100) / 100;
    const netDeliveryProfit = Math.round((deliveryCharges - deliveryFuelExpense) * 100) / 100;

    return {
      revenue: posRevenue + onlineProductRevenue,
      posRevenue,
      onlineRevenue: onlineGrossTotal,
      onlineProductRevenue,
      onlineCogs,
      discounts,
      deliveryCharges,
      deliveryFuelExpense,
      netDeliveryProfit,
    };
  },

  async profitLoss(from: string, to: string): Promise<ProfitReport> {
    const supabase = requireClient();
    const fromDateStr = toLocalDateStr(from);
    const toDateStr = toLocalDateStr(to);
    const [
      sales,
      expenses,
      inventoryValue,
      purchaseReturnRes,
      salesReturnRes,
      posItemsRes,
      orderItemsRes,
      salesReturnItemsRes,
      purchaseBillsRes,
    ] = await Promise.all([
      this.salesInRange(from, to),
      expenseService.list({ from: fromDateStr, to: toDateStr }),
      inventoryService.getInventoryValue(),
      supabase
        .from("purchase_returns")
        .select("total_amount")
        .gte("return_date", fromDateStr)
        .lte("return_date", toDateStr),
      supabase
        .from("sales_returns")
        .select("id, total_amount, return_type, reason, notes")
        .gte("return_date", fromDateStr)
        .lte("return_date", toDateStr),
      supabase
        .from("pos_sale_items")
        .select("quantity, rate, product_id, pos_sales!inner(created_at, sale_status), products(purchase_price, price)")
        .gte("pos_sales.created_at", from)
        .lte("pos_sales.created_at", to)
        .eq("pos_sales.sale_status", "completed"),
      supabase
        .from("order_items")
        .select("quantity, price, product_id, orders!inner(created_at, order_status), products(purchase_price, price)")
        .gte("orders.created_at", from)
        .lte("orders.created_at", to)
        .neq("orders.order_status", "cancelled"),
      supabase
        .from("sales_return_items")
        .select("quantity, rate, product_id, sales_returns!inner(id, return_date, return_type, reason, notes), products(purchase_price, price)")
        .gte("sales_returns.return_date", fromDateStr)
        .lte("sales_returns.return_date", toDateStr),
      supabase
        .from("purchase_bills")
        .select("total_amount")
        .gte("invoice_date", fromDateStr)
        .lte("invoice_date", toDateStr),
    ]);

    const expenseTotal = expenses.reduce((s, e) => s + Number(e.amount), 0);
    const purchaseReturns = (purchaseReturnRes.data ?? []).reduce(
      (s, r) => s + Number(r.total_amount),
      0
    );
    // Replacements keep the sale alive (customer exchanged goods, no net revenue lost)
    const salesReturnRows = salesReturnRes.data ?? [];
    const salesReturns = salesReturnRows
      .filter((r) => (r as { return_type?: string }).return_type !== "replacement")
      .reduce((s, r) => s + Number(r.total_amount || 0), 0);

    // Fetch purchase cost lookup for any replacement items given out
    const replacementReturnIds: { items: ReturnType<typeof extractSalesReturnMeta>["meta"]["replacementItems"] }[] = [];
    const repProdIds = new Set<string>();
    for (const sr of salesReturnRows) {
      if ((sr as { return_type?: string }).return_type === "replacement") {
        const parsed = extractSalesReturnMeta(
          (sr as { notes?: string | null }).notes,
          (sr as { reason?: string }).reason
        );
        if (parsed.meta.replacementItems.length > 0) {
          replacementReturnIds.push({ items: parsed.meta.replacementItems });
          for (const it of parsed.meta.replacementItems) repProdIds.add(it.productId);
        }
      }
    }
    const repCostByProdId = new Map<string, number>();
    if (repProdIds.size > 0) {
      const { data: repProds } = await supabase
        .from("products")
        .select("id, purchase_price, price")
        .in("id", Array.from(repProdIds));
      for (const p of repProds ?? []) {
        const pp = Number((p as { purchase_price?: number }).purchase_price ?? 0);
        const sell = Number((p as { price?: number }).price ?? 0);
        repCostByProdId.set((p as { id: string }).id, pp > 0 ? pp : sell * 0.85);
      }
    }
    const totalPurchases = (purchaseBillsRes.data ?? []).reduce(
      (s, r) => s + Number(r.total_amount),
      0
    );

    // Group expenses by category
    const expenseCatMap: Record<string, number> = {};
    for (const exp of expenses) {
      const cat = exp.category?.trim() || "General Expenses";
      expenseCatMap[cat] = (expenseCatMap[cat] || 0) + Number(exp.amount);
    }
    const expensesBreakdown = Object.entries(expenseCatMap).map(([category, amount]) => ({
      category,
      amount,
    }));

    // Cost of Goods Sold from line items: POS sales merchandise cost
    let posCogs = 0;
    for (const item of posItemsRes.data ?? []) {
      const prod = item.products as { purchase_price?: number; price?: number } | null;
      const pp = Number(prod?.purchase_price ?? 0);
      const unitCost = pp > 0 ? pp : Number(item.rate ?? prod?.price ?? 0) * 0.85;
      posCogs += Number(item.quantity || 1) * unitCost;
    }

    // Cost of Goods Sold from online orders merchandise cost
    let onlineCogs = 0;
    const directOrderItems = orderItemsRes.data ?? [];
    if (directOrderItems.length > 0) {
      for (const item of directOrderItems) {
        const prod = item.products as { purchase_price?: number; price?: number } | null;
        const pp = Number(prod?.purchase_price ?? 0);
        const unitCost = pp > 0 ? pp : Number(item.price ?? prod?.price ?? 0) * 0.85;
        onlineCogs += Number(item.quantity || 1) * unitCost;
      }
    } else {
      onlineCogs = sales.onlineCogs ?? 0;
    }

    // Recover COGS of sellable returned goods restored back into inventory
    // (Damaged/expired returned goods are NOT recovered into sellable stock cost)
    let returnedCogs = 0;
    for (const item of salesReturnItemsRes.data ?? []) {
      const sr = item.sales_returns as { reason?: string; notes?: string | null } | null;
      const { meta } = extractSalesReturnMeta(sr?.notes, sr?.reason);
      if (!meta.restockReturned) continue;

      const prod = item.products as { purchase_price?: number; price?: number } | null;
      const pp = Number(prod?.purchase_price ?? 0);
      const unitCost = pp > 0 ? pp : Number(item.rate ?? prod?.price ?? 0) * 0.85;
      returnedCogs += Number(item.quantity || 1) * unitCost;
    }

    // Add COGS of replacement items handed out to customers
    let replacementCogs = 0;
    for (const entry of replacementReturnIds) {
      for (const rep of entry.items) {
        const cost = repCostByProdId.get(rep.productId) ?? rep.rate * 0.85;
        replacementCogs += Number(rep.quantity || 1) * cost;
      }
    }

    // Combined Cost of Goods Sold (net of sellable returned stock + replacement stock issued)
    const cogs = Math.max(
      0,
      Math.round((posCogs + onlineCogs - returnedCogs + replacementCogs) * 100) / 100
    );

    // Standard Double-Entry Accounting Equations
    // 1. Trading Account (Goods Sold):
    const grossRevenue = sales.revenue; // posRevenue + onlineProductRevenue (does not double-count delivery fee)
    const netSales = Math.max(0, grossRevenue - salesReturns);
    const netPurchases = Math.max(0, totalPurchases - purchaseReturns);
    const grossProfit = Math.round((netSales - cogs) * 100) / 100;
    const grossProfitMargin = netSales > 0 ? Math.round(((netSales - cogs) / netSales) * 1000) / 10 : 0;

    // 2. Profit & Loss Account (Operating Incomes and Expenses):
    // Operating Incomes: Delivery fees collected (purchaseReturns reduces netPurchases, not profit)
    const totalOtherIncome = sales.deliveryCharges;

    // Operating Expenses: Cash expenses + Delivery Fuel & Transit Expense
    // (sales.revenue is already net of POS bill discounts, so do not subtract sales.discounts twice)
    const totalOperatingExpenses = expenseTotal + sales.deliveryFuelExpense;

    // Net Profit: Gross Profit + Other Operating Income - Operating Expenses
    const netProfit = Math.round((grossProfit + totalOtherIncome - totalOperatingExpenses) * 100) / 100;
    const netProfitMargin = netSales > 0 ? Math.round((netProfit / netSales) * 1000) / 10 : 0;

    return {
      revenue: grossRevenue,
      posRevenue: sales.posRevenue,
      onlineRevenue: sales.onlineRevenue,
      onlineProductSales: sales.onlineProductRevenue,
      cogs,
      posCogs: Math.round(posCogs * 100) / 100,
      onlineCogs: Math.round(onlineCogs * 100) / 100,
      grossProfit,
      grossProfitMargin,
      purchaseReturns,
      salesReturns,
      netSales,
      purchases: totalPurchases,
      netPurchases,
      expenses: expenseTotal,
      expensesBreakdown,
      discounts: sales.discounts,
      deliveryCharges: sales.deliveryCharges,
      deliveryFuelExpense: sales.deliveryFuelExpense,
      netDeliveryProfit: sales.netDeliveryProfit,
      netProfit,
      netProfitMargin,
      inventoryValue,
      closingStock: inventoryValue,
    };
  },

  async dailyProfit(date: string) {
    const m = date.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
      const end = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999);
      return this.profitLoss(start.toISOString(), end.toISOString());
    }
    const from = `${date}T00:00:00.000Z`;
    const to = `${date}T23:59:59.999Z`;
    return this.profitLoss(from, to);
  },

  async purchaseReturnReport(from: string, to: string) {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("purchase_returns")
      .select("*, suppliers(name), purchase_return_items(*)")
      .gte("return_date", from.slice(0, 10))
      .lte("return_date", to.slice(0, 10))
      .order("return_date", { ascending: false });
    if (error) throw error;
    const rows = data ?? [];
    return {
      count: rows.length,
      totalValue: rows.reduce((s, r) => s + Number(r.total_amount), 0),
      returns: rows,
    };
  },

  async salesReturnReport(from: string, to: string) {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("sales_returns")
      .select("*, customers(name), sales_return_items(*)")
      .gte("return_date", from.slice(0, 10))
      .lte("return_date", to.slice(0, 10))
      .order("return_date", { ascending: false });
    if (error) throw error;
    const rows = data ?? [];
    return {
      count: rows.length,
      totalValue: rows.reduce((s, r) => s + Number(r.total_amount), 0),
      returns: rows,
    };
  },

  async gstSalesReport(from: string, to: string) {
    const supabase = requireClient();
    const { data: pos } = await supabase
      .from("pos_sales")
      .select("subtotal, cgst, sgst, igst, total_amount, created_at")
      .gte("created_at", from)
      .lte("created_at", to)
      .eq("sale_status", "completed");

    const rows = pos ?? [];
    return {
      taxableAmount: rows.reduce((s, r) => s + Number(r.subtotal), 0),
      cgst: rows.reduce((s, r) => s + Number(r.cgst), 0),
      sgst: rows.reduce((s, r) => s + Number(r.sgst), 0),
      igst: rows.reduce((s, r) => s + Number(r.igst), 0),
      total: rows.reduce((s, r) => s + Number(r.total_amount), 0),
    };
  },

  async gstPurchaseReport(from: string, to: string) {
    const supabase = requireClient();
    const { data } = await supabase
      .from("purchase_bills")
      .select("subtotal, cgst, sgst, igst, total_amount")
      .gte("invoice_date", from.slice(0, 10))
      .lte("invoice_date", to.slice(0, 10));
    const rows = data ?? [];
    return {
      taxableAmount: rows.reduce((s, r) => s + Number(r.subtotal), 0),
      cgst: rows.reduce((s, r) => s + Number(r.cgst), 0),
      sgst: rows.reduce((s, r) => s + Number(r.sgst), 0),
      igst: rows.reduce((s, r) => s + Number(r.igst), 0),
      total: rows.reduce((s, r) => s + Number(r.total_amount), 0),
    };
  },

  async stockSummary() {
    const products = await inventoryService.listProducts();
    return {
      totalProducts: products.length,
      totalUnits: products.reduce((s, p) => s + p.stock, 0),
      inventoryValue: await inventoryService.getInventoryValue(),
      lowStockCount: (await inventoryService.getLowStock()).length,
    };
  },

  async topProducts(limit = 10) {
    const supabase = requireClient();
    const { data } = await supabase
      .from("pos_sale_items")
      .select("product_id, product_name, quantity")
      .limit(500);
    const map = new Map<string, { name: string; qty: number }>();
    for (const row of data ?? []) {
      const cur = map.get(row.product_id) ?? { name: row.product_name, qty: 0 };
      cur.qty += row.quantity;
      map.set(row.product_id, cur);
    }
    return [...map.entries()]
      .map(([id, v]) => ({ productId: id, name: v.name, quantity: v.qty }))
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, limit);
  },

  exportCsv(rows: Record<string, unknown>[], filename: string) {
    if (!rows.length) return;
    const headers = Object.keys(rows[0]);
    const csv = [
      headers.join(","),
      ...rows.map((r) =>
        headers.map((h) => JSON.stringify(r[h] ?? "")).join(",")
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },
};
