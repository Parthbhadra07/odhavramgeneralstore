import type { Product } from "@/types/database";

export interface LooseWeightOption {
  value: number;
  label: string;
}

export function roundLooseQty(qty: number): number {
  if (!Number.isFinite(qty)) return 0;
  return Math.round(qty * 1000) / 1000;
}

export function isLooseProduct(
  product?: Pick<Product, "is_loose" | "unit"> | null
): boolean {
  return Boolean(product?.is_loose);
}

function normalizeUnit(unit?: string | null): string {
  return (unit || "kg").trim().toLowerCase();
}

export function getLooseWeightOptions(
  product?: Pick<Product, "is_loose" | "unit" | "stock"> | null
): LooseWeightOption[] {
  const unit = normalizeUnit(product?.unit);
  const maxStock =
    typeof product?.stock === "number" && Number.isFinite(product.stock)
      ? product.stock
      : Infinity;

  const isLiquid =
    unit === "ltr" || unit === "l" || unit === "litre" || unit === "liter";
  const isSmallBase = unit === "g" || unit === "gm" || unit === "gms" || unit === "ml";

  const base: LooseWeightOption[] = isSmallBase
    ? [
        { value: 0.25, label: `0.25 ${unit}` },
        { value: 0.5, label: `0.5 ${unit}` },
        { value: 1, label: `1 ${unit}` },
        { value: 2, label: `2 ${unit}` },
        { value: 5, label: `5 ${unit}` },
      ]
    : isLiquid
    ? [
        { value: 0.1, label: "100 ml" },
        { value: 0.25, label: "250 ml" },
        { value: 0.5, label: "500 ml" },
        { value: 1, label: "1 Ltr" },
        { value: 2, label: "2 Ltr" },
        { value: 5, label: "5 Ltr" },
      ]
    : [
        { value: 0.1, label: "100 g" },
        { value: 0.25, label: "250 g" },
        { value: 0.5, label: "500 g" },
        { value: 1, label: "1 kg" },
        { value: 2, label: "2 kg" },
        { value: 5, label: "5 kg" },
      ];

  const available = base.filter((o) => o.value <= maxStock + 0.0001);
  if (available.length > 0) return available;
  if (maxStock > 0 && Number.isFinite(maxStock)) {
    const clean = roundLooseQty(maxStock);
    return [{ value: clean, label: formatQuantityLabel(clean, product) }];
  }
  return base;
}

export function getDefaultLooseQty(
  product?: Pick<Product, "is_loose" | "unit" | "stock"> | null
): number {
  const maxStock =
    typeof product?.stock === "number" && Number.isFinite(product.stock)
      ? product.stock
      : Infinity;
  if (maxStock >= 0.25) return 0.25;
  if (maxStock >= 0.1) return 0.1;
  return maxStock > 0 ? roundLooseQty(maxStock) : 0.25;
}

export function stepLooseQty(
  currentQty: number,
  direction: 1 | -1,
  maxStock = Infinity
): number {
  const cur = roundLooseQty(currentQty);
  if (direction > 0) {
    let next: number;
    if (cur < 0.25) next = 0.25;
    else if (cur < 0.5) next = 0.5;
    else if (cur < 0.75) next = 0.75;
    else if (cur < 1) next = 1;
    else next = roundLooseQty(cur + 0.25);

    if (Number.isFinite(maxStock) && next > maxStock) {
      return roundLooseQty(maxStock);
    }
    return next;
  } else {
    if (cur <= 0.1) return 0;
    if (cur <= 0.25) return 0.1;
    if (cur <= 0.5) return 0.25;
    if (cur <= 0.75) return 0.5;
    if (cur <= 1) return 0.75;
    return roundLooseQty(Math.max(0.25, cur - 0.25));
  }
}

export function formatQuantityLabel(
  qty: number,
  product?: Pick<Product, "is_loose" | "unit"> | null
): string {
  const clean = roundLooseQty(qty);
  if (!isLooseProduct(product)) {
    return String(clean);
  }
  const unit = normalizeUnit(product?.unit);
  const isLiquid =
    unit === "ltr" || unit === "l" || unit === "litre" || unit === "liter";
  const isSmallBase = unit === "g" || unit === "gm" || unit === "gms" || unit === "ml";

  if (isSmallBase) {
    return `${clean} ${unit}`;
  }
  if (isLiquid) {
    if (clean < 1) return `${Math.round(clean * 1000)} ml`;
    return `${clean} ltr`;
  }
  if (clean < 1) return `${Math.round(clean * 1000)} g`;
  return `${clean} kg`;
}
