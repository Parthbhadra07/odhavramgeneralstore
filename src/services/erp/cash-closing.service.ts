import { requireClient } from "@/lib/supabase/client";
import { aggregatePosByPaymentMethod } from "@/utils/pos-payment-totals";
import type { CashClosing } from "@/types/erp";

function localDateBounds(date: string): { dayStart: string; dayEnd: string; localDateStr: string } {
  const m = date.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
    const end = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999);
    return {
      dayStart: start.toISOString(),
      dayEnd: end.toISOString(),
      localDateStr: `${m[1]}-${m[2]}-${m[3]}`,
    };
  }
  const d = new Date(date);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  const y = start.getFullYear();
  const mo = String(start.getMonth() + 1).padStart(2, "0");
  const da = String(start.getDate()).padStart(2, "0");
  return { dayStart: start.toISOString(), dayEnd: end.toISOString(), localDateStr: `${y}-${mo}-${da}` };
}

export const cashClosingService = {
  async generateForDate(date: string, openingCash = 0): Promise<CashClosing> {
    const supabase = requireClient();
    const { dayStart, dayEnd, localDateStr } = localDateBounds(date);

    const [
      posRes,
      expensesRes,
      creditPayRes,
      ordersRes,
      cashRefundsRes,
      cashSupplierPayRes,
    ] = await Promise.all([
      supabase
        .from("pos_sales")
        .select("total_amount, payment_method, sale_status, pos_payment_splits(payment_method, amount)")
        .eq("sale_status", "completed")
        .gte("created_at", dayStart)
        .lte("created_at", dayEnd),
      supabase
        .from("expenses")
        .select("amount")
        .eq("expense_date", localDateStr),
      supabase
        .from("customer_credit")
        .select("amount, payment_method, transaction_type, entry_date, created_at")
        .eq("transaction_type", "payment"),
      supabase
        .from("orders")
        .select("total_amount, payment_method, payment_status, order_status")
        .neq("order_status", "cancelled")
        .or("tracking_notes.is.null,tracking_notes.neq.DELETED_ORDER")
        .gte("created_at", dayStart)
        .lte("created_at", dayEnd),
      supabase
        .from("refunds")
        .select("amount, refund_method, status, paid_at")
        .eq("status", "paid")
        .eq("refund_method", "cash")
        .gte("paid_at", dayStart)
        .lte("paid_at", dayEnd),
      supabase
        .from("supplier_payments")
        .select("amount, payment_method, payment_date")
        .eq("payment_date", localDateStr)
        .eq("payment_method", "cash"),
    ]);

    let posRows = posRes.data ?? [];
    if (posRes.error) {
      const fb = await supabase
        .from("pos_sales")
        .select("total_amount, payment_method, sale_status")
        .eq("sale_status", "completed")
        .gte("created_at", dayStart)
        .lte("created_at", dayEnd);
      posRows = (fb.data ?? []).map((r) => ({ ...r, pos_payment_splits: [] }));
    }
    const posBreakdown = aggregatePosByPaymentMethod(posRows);
    const posCash = posBreakdown.cash;
    const posUpi = posBreakdown.upi;
    const posCard = posBreakdown.card;
    const posCredit = posBreakdown.credit;

    // Filter customer Khata collections occurring on localDateStr (via entry_date or local created_at)
    const dayCreditPayments = (creditPayRes.data ?? []).filter((c) => {
      if (c.entry_date) return String(c.entry_date).slice(0, 10) === localDateStr;
      return c.created_at >= dayStart && c.created_at <= dayEnd;
    });

    const creditCashCollected = dayCreditPayments
      .filter(
        (c) =>
          c.payment_method === "cash" ||
          !c.payment_method ||
          c.payment_method === ""
      )
      .reduce((s, c) => s + Number(c.amount || 0), 0);

    const creditUpiCollected = dayCreditPayments
      .filter((c) => c.payment_method === "upi")
      .reduce((s, c) => s + Number(c.amount || 0), 0);

    // Separate online COD cash orders from UPI/online orders
    const onlineRows = ordersRes.data ?? [];
    const onlineCashSales = onlineRows
      .filter((o) => o.payment_method === "cod" && o.order_status === "delivered")
      .reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const onlineUpiSales = onlineRows
      .filter((o) => o.payment_method !== "cod" && o.payment_status === "paid")
      .reduce((s, o) => s + Number(o.total_amount || 0), 0);

    const expenseTotal = (expensesRes.data ?? []).reduce(
      (s, e) => s + Number(e.amount || 0),
      0
    );
    const cashRefundsTotal = (cashRefundsRes.data ?? []).reduce(
      (s, r) => s + Number(r.amount || 0),
      0
    );
    const cashSupplierPaid = (cashSupplierPayRes.data ?? []).reduce(
      (s, p) => s + Number(p.amount || 0),
      0
    );

    const totalCashOutflows = Math.round((expenseTotal + cashRefundsTotal + cashSupplierPaid) * 100) / 100;
    const closingCash = Math.round(
      (openingCash + posCash + creditCashCollected + onlineCashSales - totalCashOutflows) * 100
    ) / 100;

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const { data, error } = await supabase
      .from("cash_closing")
      .upsert(
        {
          closing_date: localDateStr,
          opening_cash: openingCash,
          cash_sales: Math.round((posCash + creditCashCollected) * 100) / 100,
          upi_sales: Math.round((posUpi + creditUpiCollected + onlineUpiSales) * 100) / 100,
          card_sales: Math.round(posCard * 100) / 100,
          credit_sales: Math.round(posCredit * 100) / 100,
          online_cash_sales: Math.round(onlineCashSales * 100) / 100,
          expenses: totalCashOutflows,
          closing_cash: closingCash,
          closed_by: user?.id ?? null,
        },
        { onConflict: "closing_date" }
      )
      .select()
      .single();
    if (error) throw error;
    return data as CashClosing;
  },

  async list(): Promise<CashClosing[]> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("cash_closing")
      .select("*")
      .order("closing_date", { ascending: false })
      .limit(30);
    if (error) throw error;
    return (data ?? []) as CashClosing[];
  },
};
