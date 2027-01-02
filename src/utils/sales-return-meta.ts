import type { PosSaleItem, SalesReturn } from "@/types/erp";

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

export interface ReturnedBillItemInfo {
  saleItemId: string;
  productName: string;
  boughtQty: number;
  returnedQty: number;
  netQty: number;
  returnedAmount: number;
  isFullyReturned: boolean;
  isPartiallyReturned: boolean;
  returnNumbers: string[];
  returnTypes: string[];
}

export interface BillReturnSummary {
  byItemId: Record<string, ReturnedBillItemInfo>;
  items: ReturnedBillItemInfo[];
  returnedItemCount: number;
  totalReturnedQty: number;
  totalReturnedAmount: number;
  allItemsReturned: boolean;
  returnNumbers: string[];
}

/**
 * Matches sales_return_items from linked sales_returns against a bill's pos_sale_items
 * so only the specific returned item(s) (and quantities) are marked as returned.
 */
export function computeSaleItemReturnMap(
  saleItems: PosSaleItem[],
  returns: SalesReturn[]
): BillReturnSummary {
  const byItemId: Record<string, ReturnedBillItemInfo> = {};
  const remainingById = new Map<string, number>();

  for (const item of saleItems) {
    const boughtQty = Number(item.quantity || 0);
    remainingById.set(item.id, boughtQty);
    byItemId[item.id] = {
      saleItemId: item.id,
      productName: item.product_name,
      boughtQty,
      returnedQty: 0,
      netQty: boughtQty,
      returnedAmount: 0,
      isFullyReturned: false,
      isPartiallyReturned: false,
      returnNumbers: [],
      returnTypes: [],
    };
  }

  const allReturnNumbers = new Set<string>();
  let totalReturnedAmount = 0;

  for (const ret of returns) {
    if (ret.return_number) allReturnNumbers.add(ret.return_number);
    const retItems = ret.sales_return_items ?? [];

    for (const ri of retItems) {
      let qtyToAllocate = Number(ri.quantity || 0);
      if (qtyToAllocate <= 0) continue;

      const riUnitRate =
        Number(ri.rate || 0) ||
        (Number(ri.quantity || 0) > 0
          ? Number(ri.total_amount || 0) / Number(ri.quantity || 1)
          : 0);

      // Prefer exact product + lot match with remaining quantity, then product match, then name/barcode match
      const candidates = [
        ...saleItems.filter(
          (si) =>
            si.product_id === ri.product_id &&
            Boolean(ri.lot_id) &&
            (si.lot_id || null) === (ri.lot_id || null) &&
            (remainingById.get(si.id) ?? 0) > 0.0001
        ),
        ...saleItems.filter(
          (si) =>
            si.product_id === ri.product_id &&
            (remainingById.get(si.id) ?? 0) > 0.0001
        ),
        ...saleItems.filter(
          (si) =>
            si.product_id !== ri.product_id &&
            ((ri.barcode && si.barcode && si.barcode === ri.barcode) ||
              si.product_name.trim().toLowerCase() ===
                (ri.product_name || "").trim().toLowerCase()) &&
            (remainingById.get(si.id) ?? 0) > 0.0001
        ),
      ];

      const seenCandidateIds = new Set<string>();
      for (const si of candidates) {
        if (qtyToAllocate <= 0.0001) break;
        if (seenCandidateIds.has(si.id)) continue;
        seenCandidateIds.add(si.id);

        const avail = remainingById.get(si.id) ?? 0;
        if (avail <= 0.0001) continue;

        const take = Math.min(qtyToAllocate, avail);
        remainingById.set(si.id, Math.max(0, avail - take));
        qtyToAllocate -= take;

        const info = byItemId[si.id];
        info.returnedQty = Math.round((info.returnedQty + take) * 1000) / 1000;
        info.netQty = Math.max(
          0,
          Math.round((info.boughtQty - info.returnedQty) * 1000) / 1000
        );
        const lineAmt = Math.round(take * riUnitRate * 100) / 100;
        info.returnedAmount = Math.round((info.returnedAmount + lineAmt) * 100) / 100;
        totalReturnedAmount = Math.round((totalReturnedAmount + lineAmt) * 100) / 100;

        if (ret.return_number && !info.returnNumbers.includes(ret.return_number)) {
          info.returnNumbers.push(ret.return_number);
        }
        if (ret.return_type && !info.returnTypes.includes(ret.return_type)) {
          info.returnTypes.push(ret.return_type);
        }
      }

      // If return qty exceeded remaining qty on matching product, attach excess to first matching product line
      if (qtyToAllocate > 0.0001) {
        const fallbackLine =
          saleItems.find((si) => si.product_id === ri.product_id) ??
          saleItems.find(
            (si) =>
              (ri.barcode && si.barcode && si.barcode === ri.barcode) ||
              si.product_name.trim().toLowerCase() ===
                (ri.product_name || "").trim().toLowerCase()
          );
        if (fallbackLine) {
          const info = byItemId[fallbackLine.id];
          info.returnedQty =
            Math.round((info.returnedQty + qtyToAllocate) * 1000) / 1000;
          info.netQty = Math.max(
            0,
            Math.round((info.boughtQty - info.returnedQty) * 1000) / 1000
          );
          const extraAmt = Math.round(qtyToAllocate * riUnitRate * 100) / 100;
          info.returnedAmount =
            Math.round((info.returnedAmount + extraAmt) * 100) / 100;
          totalReturnedAmount =
            Math.round((totalReturnedAmount + extraAmt) * 100) / 100;
          if (ret.return_number && !info.returnNumbers.includes(ret.return_number)) {
            info.returnNumbers.push(ret.return_number);
          }
          if (ret.return_type && !info.returnTypes.includes(ret.return_type)) {
            info.returnTypes.push(ret.return_type);
          }
        }
      }
    }
  }

  const items = saleItems.map((si) => {
    const info = byItemId[si.id];
    info.isFullyReturned =
      info.returnedQty > 0 && info.returnedQty >= info.boughtQty - 0.0001;
    info.isPartiallyReturned =
      info.returnedQty > 0 && !info.isFullyReturned;
    return info;
  });

  const returnedItems = items.filter((i) => i.returnedQty > 0);
  const totalReturnedQty =
    Math.round(
      returnedItems.reduce((sum, i) => sum + i.returnedQty, 0) * 1000
    ) / 1000;

  return {
    byItemId,
    items,
    returnedItemCount: returnedItems.length,
    totalReturnedQty,
    totalReturnedAmount: Math.round(totalReturnedAmount * 100) / 100,
    allItemsReturned:
      saleItems.length > 0 &&
      returnedItems.length === saleItems.length &&
      returnedItems.every((i) => i.isFullyReturned),
    returnNumbers: Array.from(allReturnNumbers),
  };
}
