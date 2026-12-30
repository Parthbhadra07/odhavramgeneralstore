import { requireClient } from "@/lib/supabase/client";
import type { PosCartLine } from "@/types/erp";

const LOCAL_PREFIX = "ogs_cust_prices_v1_";

function normUnit(unit?: string | null): string {
  const u = (unit ?? "pcs").trim().toLowerCase();
  return u || "pcs";
}

export function priceMapKey(productId: string, unit?: string | null): string {
  return `${productId}::${normUnit(unit)}`;
}

function readLocalPriceMap(customerId: string): Record<string, number> {
  if (typeof window === "undefined" || !customerId) return {};
  try {
    const raw = window.localStorage.getItem(`${LOCAL_PREFIX}${customerId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalPriceMap(customerId: string, entries: Record<string, number>) {
  if (typeof window === "undefined" || !customerId) return;
  try {
    window.localStorage.setItem(`${LOCAL_PREFIX}${customerId}`, JSON.stringify(entries));
  } catch {}
}

function isMissingTableError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? "").toLowerCase();
  const code = String((err as { code?: string })?.code ?? "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("customer_product_prices") ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

export const customerPriceService = {
  /**
   * Load remembered prices for a customer keyed by `${productId}::${unit}`.
   * Reads dedicated `customer_product_prices` table plus historical credit POS sales
   * so existing credit parties automatically get their last credit rates immediately.
   */
  async getCustomerPricesMap(customerId: string): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (!customerId) return result;

    // Seed with local browser cache first
    const localEntries = readLocalPriceMap(customerId);
    for (const [k, v] of Object.entries(localEntries)) {
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
        result.set(k, v);
      }
    }

    try {
      const supabase = requireClient();

      // 1. Query historical completed CREDIT sales oldest-to-newest so newest wins,
      // then layer explicit `customer_product_prices` on top cleanly.
      const { data: creditSales } = await supabase
        .from("pos_sales")
        .select("id, created_at, pos_sale_items(product_id, unit, rate)")
        .eq("customer_id", customerId)
        .eq("sale_status", "completed")
        .eq("payment_method", "credit")
        .order("created_at", { ascending: true })
        .limit(60);

      for (const sale of creditSales ?? []) {
        const items = (sale as {
          pos_sale_items?: Array<{ product_id?: string | null; unit?: string | null; rate?: number | string | null }>;
        }).pos_sale_items;
        for (const item of items ?? []) {
          if (!item.product_id) continue;
          const rateNum = Number(item.rate);
          if (!Number.isFinite(rateNum) || rateNum <= 0) continue;
          result.set(priceMapKey(item.product_id, item.unit ?? "pcs"), Math.round(rateNum * 100) / 100);
        }
      }

      // 2. Override with explicit remembered table entries (when migration 042 is applied)
      const { data: customRows, error: customErr } = await supabase
        .from("customer_product_prices")
        .select("product_id, unit, custom_rate")
        .eq("customer_id", customerId);

      if (!customErr && Array.isArray(customRows)) {
        for (const row of customRows) {
          if (!row.product_id) continue;
          const rateNum = Number(row.custom_rate);
          if (!Number.isFinite(rateNum) || rateNum <= 0) continue;
          result.set(priceMapKey(row.product_id, row.unit), Math.round(rateNum * 100) / 100);
        }
      } else if (customErr && !isMissingTableError(customErr)) {
        console.warn("[CustomerPriceService] lookup notice:", customErr);
      }

      // Persist merged view to localStorage for instant offline reuse
      const record: Record<string, number> = {};
      for (const [k, v] of result.entries()) {
        record[k] = v;
      }
      writeLocalPriceMap(customerId, record);
    } catch (err) {
      console.warn("[CustomerPriceService] fallback to local cache:", err);
    }

    return result;
  },

  lookupRate(
    map: Map<string, number> | null | undefined,
    productId?: string | null,
    unit?: string | null
  ): number | null {
    if (!map || !productId) return null;
    const exact = map.get(priceMapKey(productId, unit));
    if (exact !== undefined) return exact;
    return null;
  },

  /**
   * Persist customer rates after a POS / Agency bill is created or edited.
   * - On Credit bills (`isCreditSale === true`), remembers EVERY item's rate for this party.
   * - On Non-Credit bills for a linked customer, remembers items whose rate differs from the
   *   product's default rate (or updates any item that already had a saved party rate).
   */
  async saveFromPosSale(params: {
    customerId?: string | null;
    saleId?: string | null;
    isCreditSale: boolean;
    lines: PosCartLine[];
  }): Promise<void> {
    const customerId = params.customerId;
    if (!customerId || !params.lines.length) return;

    try {
      const supabase = requireClient();
      const existingLocal = { ...readLocalPriceMap(customerId) };

      const standardRateByProduct = new Map<string, { pcs: number; pkt?: number | null; box?: number | null }>();
      const existingDbKeys = new Set<string>();

      if (!params.isCreditSale) {
        const prodIds = Array.from(new Set(params.lines.map((l) => l.productId).filter(Boolean)));
        if (prodIds.length > 0) {
          const [{ data: prodRows }, { data: savedRows }] = await Promise.all([
            supabase
              .from("products")
              .select("id, price, selling_price, packet_selling_price, box_selling_price")
              .in("id", prodIds),
            supabase
              .from("customer_product_prices")
              .select("product_id, unit")
              .eq("customer_id", customerId)
              .in("product_id", prodIds),
          ]);
          for (const p of prodRows ?? []) {
            standardRateByProduct.set(p.id, {
              pcs: Number(p.selling_price ?? p.price ?? 0),
              pkt: p.packet_selling_price != null ? Number(p.packet_selling_price) : null,
              box: p.box_selling_price != null ? Number(p.box_selling_price) : null,
            });
          }
          for (const s of savedRows ?? []) {
            existingDbKeys.add(priceMapKey(s.product_id, s.unit));
          }
        }
      }

      const upserts: Array<{
        customer_id: string;
        product_id: string;
        unit: string;
        custom_rate: number;
        last_sale_id: string | null;
        updated_at: string;
      }> = [];
      const nowIso = new Date().toISOString();

      for (const line of params.lines) {
        if (!line.productId || !Number.isFinite(line.rate) || line.rate <= 0) continue;
        const u = normUnit(line.unit);
        const k = priceMapKey(line.productId, u);
        const cleanRate = Math.round(Number(line.rate) * 100) / 100;

        let shouldRemember = params.isCreditSale;
        if (!shouldRemember) {
          const std = standardRateByProduct.get(line.productId);
          const expectedStd =
            u === "pkt" && std?.pkt != null
              ? std.pkt
              : u === "box" && std?.box != null
              ? std.box
              : std?.pcs ?? cleanRate;
          if (Math.abs(cleanRate - expectedStd) > 0.01 || existingDbKeys.has(k) || existingLocal[k] !== undefined) {
            shouldRemember = true;
          }
        }

        if (shouldRemember) {
          existingLocal[k] = cleanRate;
          upserts.push({
            customer_id: customerId,
            product_id: line.productId,
            unit: u,
            custom_rate: cleanRate,
            last_sale_id: params.saleId ?? null,
            updated_at: nowIso,
          });
        }
      }

      if (upserts.length === 0) return;

      writeLocalPriceMap(customerId, existingLocal);

      const { error } = await supabase
        .from("customer_product_prices")
        .upsert(upserts, { onConflict: "customer_id,product_id,unit" });

      if (error && !isMissingTableError(error)) {
        console.warn("[CustomerPriceService] save notice:", error);
      }
    } catch (err) {
      console.warn("[CustomerPriceService] save error:", err);
    }
  },
};
