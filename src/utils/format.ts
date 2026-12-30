export function formatPrice(
  amount: number | string | null | undefined,
  fractionDigits = 2
): string {
  const num = typeof amount === "number" ? amount : Number(amount) || 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(num);
}

/**
 * Formats currency for thermal receipt printing:
 * omits ".00" when the amount has no fractional paise,
 * otherwise displays 2 decimal digits (e.g. ₹100 vs ₹100.50).
 */
export function formatThermalPrice(
  amount: number | string | null | undefined
): string {
  const raw = typeof amount === "number" ? amount : Number(amount) || 0;
  const num = Math.round(raw * 100) / 100;
  const hasDecimals = Math.abs(Math.round(num * 100) % 100) !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(num);
}

/**
 * Formats plain numbers for thermal labels/slips without trailing .00.
 */
export function formatThermalNumber(
  amount: number | string | null | undefined
): string {
  const raw = typeof amount === "number" ? amount : Number(amount) || 0;
  const num = Math.round(raw * 100) / 100;
  const hasDecimals = Math.abs(Math.round(num * 100) % 100) !== 0;
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(num);
}

export function formatNumber(
  amount: number | string | null | undefined,
  fractionDigits = 2
): string {
  const num = typeof amount === "number" ? amount : Number(amount) || 0;
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(num);
}

export function formatDate(date: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(date));
}

export function formatDateOnly(date: string): string {
  if (!date) return "—";
  const isoMatch = date.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  const parsed = new Date(date);
  if (isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(parsed);
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
