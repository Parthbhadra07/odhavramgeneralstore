export type StampShape = "round" | "oval" | "rectangular";
export type StampSizeScale = "sm" | "md" | "lg";

export interface ShopStampPrefs {
  shape: StampShape;
  color: string;
  topText: string; // Empty falls back to store name
  centerText: string; // Primary center banner text
  centerSubText: string; // Secondary line inside center banner
  bottomText: string; // Empty falls back to GST / Phone
  rotateDeg: number;
  sizeScale: StampSizeScale;
  showStars: boolean;
  showInnerRing: boolean;
  includeOnReportsDefault: boolean;
  includeOnAgencyInvoice: boolean;
  includeOnThermal: boolean;
}

const STAMP_PREFS_KEY = "ogs-shop-stamp-prefs";

export const DEFAULT_STAMP_PREFS: ShopStampPrefs = {
  shape: "round",
  color: "#1e3a8a",
  topText: "",
  centerText: "OFFICIAL STAMP",
  centerSubText: "PROPRIETOR",
  bottomText: "",
  rotateDeg: -7,
  sizeScale: "md",
  showStars: true,
  showInnerRing: true,
  includeOnReportsDefault: true,
  includeOnAgencyInvoice: true,
  includeOnThermal: true,
};

export const STAMP_COLOR_PRESETS = [
  { label: "Royal Navy Blue", value: "#1e3a8a" },
  { label: "Bright Stamp Blue", value: "#1d4ed8" },
  { label: "Violet Ink", value: "#4338ca" },
  { label: "Crimson Red", value: "#b91c1c" },
  { label: "Emerald Green", value: "#15803d" },
  { label: "Classic Black", value: "#111827" },
] as const;

export function getStampPrefs(): ShopStampPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_STAMP_PREFS };
  try {
    const raw = window.localStorage.getItem(STAMP_PREFS_KEY);
    if (!raw) return { ...DEFAULT_STAMP_PREFS };
    const parsed = JSON.parse(raw) as Partial<ShopStampPrefs>;
    return {
      ...DEFAULT_STAMP_PREFS,
      ...parsed,
      rotateDeg:
        typeof parsed.rotateDeg === "number" && Number.isFinite(parsed.rotateDeg)
          ? Math.max(-20, Math.min(20, parsed.rotateDeg))
          : DEFAULT_STAMP_PREFS.rotateDeg,
    };
  } catch {
    return { ...DEFAULT_STAMP_PREFS };
  }
}

export function setStampPrefs(next: Partial<ShopStampPrefs>): ShopStampPrefs {
  const merged: ShopStampPrefs = {
    ...getStampPrefs(),
    ...next,
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STAMP_PREFS_KEY, JSON.stringify(merged));
      window.dispatchEvent(new CustomEvent("ogs-stamp-settings-changed", { detail: merged }));
    } catch {}
  }
  return merged;
}

export function resetStampPrefs(): ShopStampPrefs {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STAMP_PREFS_KEY);
      window.dispatchEvent(
        new CustomEvent("ogs-stamp-settings-changed", { detail: DEFAULT_STAMP_PREFS })
      );
    } catch {}
  }
  return { ...DEFAULT_STAMP_PREFS };
}
