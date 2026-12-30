export interface ReplacementExchangeItem {
  productId: string;
  productName: string;
  barcode?: string | null;
  quantity: number;
  rate: number;
}

export type DiffSettlementMethod =
  | "cash"
  | "upi"
  | "card"
  | "credit"
  | "store_credit";

export interface SalesReturnMeta {
  restockReturned: boolean;
  replacementItems: ReplacementExchangeItem[];
  diffSettlementMethod?: DiffSettlementMethod;
}

const META_MARKER_REGEX = /\n?\[SR_META\]([\s\S]*?)\[\/SR_META\]\s*$/;

export function defaultRestockForReason(reason?: string | null): boolean {
  return reason !== "damaged" && reason !== "expired";
}

export function extractSalesReturnMeta(
  rawNotes?: string | null,
  reason?: string | null
): { plainNotes: string; meta: SalesReturnMeta } {
  const text = rawNotes ?? "";
  const match = text.match(META_MARKER_REGEX);
  const defaultMeta: SalesReturnMeta = {
    restockReturned: defaultRestockForReason(reason),
    replacementItems: [],
  };

  if (!match) {
    return { plainNotes: text.trim(), meta: defaultMeta };
  }

  const plainNotes = text.slice(0, match.index).trim();
  try {
    const parsed = JSON.parse(match[1]) as Partial<SalesReturnMeta>;
    return {
      plainNotes,
      meta: {
        restockReturned:
          typeof parsed.restockReturned === "boolean"
            ? parsed.restockReturned
            : defaultMeta.restockReturned,
        replacementItems: Array.isArray(parsed.replacementItems)
          ? parsed.replacementItems
              .filter((x) => x && x.productId && Number(x.quantity) > 0)
              .map((x) => ({
                productId: String(x.productId),
                productName: String(x.productName || "Item"),
                barcode: x.barcode ?? null,
                quantity: Number(x.quantity),
                rate: Number(x.rate || 0),
              }))
          : [],
        diffSettlementMethod: parsed.diffSettlementMethod,
      },
    };
  } catch {
    return { plainNotes, meta: defaultMeta };
  }
}

export function encodeSalesReturnNotes(
  plainNotes: string | null | undefined,
  meta: SalesReturnMeta
): string | null {
  const clean = (plainNotes ?? "").replace(META_MARKER_REGEX, "").trim();
  const payload = JSON.stringify({
    restockReturned: Boolean(meta.restockReturned),
    replacementItems: meta.replacementItems ?? [],
    ...(meta.diffSettlementMethod
      ? { diffSettlementMethod: meta.diffSettlementMethod }
      : {}),
  });
  return clean ? `${clean}\n[SR_META]${payload}[/SR_META]` : `[SR_META]${payload}[/SR_META]`;
}

/**
 * Only store_credit returns (or refunds explicitly routed to store_credit)
 * reduce a customer's Khata balance. Cash/UPI refunds and even replacements
 * must not silently deduct Khata debt.
 */
export function shouldCreditCustomerKhata(
  returnType: string,
  refundMethod?: string | null
): boolean {
  if (returnType === "store_credit") return true;
  if (returnType === "refund" && refundMethod === "store_credit") return true;
  return false;
}
