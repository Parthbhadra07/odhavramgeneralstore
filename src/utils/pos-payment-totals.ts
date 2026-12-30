export interface PosPaymentLike {
  total_amount: number | string;
  payment_method: string;
  sale_status?: string | null;
  pos_payment_splits?: { payment_method: string; amount: number | string }[] | null;
}

export interface PosMethodBreakdown {
  cash: number;
  upi: number;
  card: number;
  credit: number;
  total: number;
}

/**
 * Aggregates completed POS sales by actual tender method,
 * honoring pos_payment_splits when a bill is split across multiple tenders.
 */
export function aggregatePosByPaymentMethod(rows: PosPaymentLike[]): PosMethodBreakdown {
  let cash = 0;
  let upi = 0;
  let card = 0;
  let credit = 0;
  let total = 0;

  for (const row of rows) {
    if (row.sale_status && row.sale_status !== "completed") continue;
    const rowTotal = Number(row.total_amount || 0);
    total += rowTotal;

    const splits = Array.isArray(row.pos_payment_splits) ? row.pos_payment_splits : [];
    if (splits.length > 0) {
      for (const sp of splits) {
        const amt = Number(sp.amount || 0);
        if (sp.payment_method === "cash") cash += amt;
        else if (sp.payment_method === "upi") upi += amt;
        else if (sp.payment_method === "card") card += amt;
        else if (sp.payment_method === "credit") credit += amt;
      }
    } else {
      if (row.payment_method === "cash") cash += rowTotal;
      else if (row.payment_method === "upi") upi += rowTotal;
      else if (row.payment_method === "card") card += rowTotal;
      else if (row.payment_method === "credit") credit += rowTotal;
    }
  }

  return {
    cash: Math.round(cash * 100) / 100,
    upi: Math.round(upi * 100) / 100,
    card: Math.round(card * 100) / 100,
    credit: Math.round(credit * 100) / 100,
    total: Math.round(total * 100) / 100,
  };
}
