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
const STAMP_PREFS_PENDING_KEY = "ogs-shop-stamp-prefs-pending";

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

export function normalizeStampPrefs(
  input?: Partial<ShopStampPrefs> | null
): ShopStampPrefs {
  if (!input || typeof input !== "object") {
    return { ...DEFAULT_STAMP_PREFS };
  }
  const shape: StampShape =
    input.shape === "oval" || input.shape === "rectangular" || input.shape === "round"
      ? input.shape
      : DEFAULT_STAMP_PREFS.shape;
  const sizeScale: StampSizeScale =
    input.sizeScale === "sm" || input.sizeScale === "md" || input.sizeScale === "lg"
      ? input.sizeScale
      : DEFAULT_STAMP_PREFS.sizeScale;
  const rotateDeg =
    typeof input.rotateDeg === "number" && Number.isFinite(input.rotateDeg)
      ? Math.max(-20, Math.min(20, input.rotateDeg))
      : DEFAULT_STAMP_PREFS.rotateDeg;

  return {
    shape,
    color:
      typeof input.color === "string" && input.color.trim()
        ? input.color.trim()
        : DEFAULT_STAMP_PREFS.color,
    topText:
      typeof input.topText === "string"
        ? input.topText
        : DEFAULT_STAMP_PREFS.topText,
    centerText:
      typeof input.centerText === "string"
        ? input.centerText
        : DEFAULT_STAMP_PREFS.centerText,
    centerSubText:
      typeof input.centerSubText === "string"
        ? input.centerSubText
        : DEFAULT_STAMP_PREFS.centerSubText,
    bottomText:
      typeof input.bottomText === "string"
        ? input.bottomText
        : DEFAULT_STAMP_PREFS.bottomText,
    rotateDeg,
    sizeScale,
    showStars:
      typeof input.showStars === "boolean"
        ? input.showStars
        : DEFAULT_STAMP_PREFS.showStars,
    showInnerRing:
      typeof input.showInnerRing === "boolean"
        ? input.showInnerRing
        : DEFAULT_STAMP_PREFS.showInnerRing,
    includeOnReportsDefault:
      typeof input.includeOnReportsDefault === "boolean"
        ? input.includeOnReportsDefault
        : DEFAULT_STAMP_PREFS.includeOnReportsDefault,
    includeOnAgencyInvoice:
      typeof input.includeOnAgencyInvoice === "boolean"
        ? input.includeOnAgencyInvoice
        : DEFAULT_STAMP_PREFS.includeOnAgencyInvoice,
    includeOnThermal:
      typeof input.includeOnThermal === "boolean"
        ? input.includeOnThermal
        : DEFAULT_STAMP_PREFS.includeOnThermal,
  };
}

export function hasPendingStampPrefs(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(STAMP_PREFS_PENDING_KEY) === "1";
  } catch {
    return false;
  }
}

export function getStampPrefs(): ShopStampPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_STAMP_PREFS };
  try {
    const raw = window.localStorage.getItem(STAMP_PREFS_KEY);
    if (!raw) return { ...DEFAULT_STAMP_PREFS };
    const parsed = JSON.parse(raw) as Partial<ShopStampPrefs>;
    return normalizeStampPrefs(parsed);
  } catch {
    return { ...DEFAULT_STAMP_PREFS };
  }
}

export function setStampPrefs(
  next: Partial<ShopStampPrefs>,
  options?: { markPending?: boolean; markSynced?: boolean; silent?: boolean }
): ShopStampPrefs {
  const merged = normalizeStampPrefs({
    ...getStampPrefs(),
    ...next,
  });
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STAMP_PREFS_KEY, JSON.stringify(merged));
      if (options?.markSynced) {
        window.localStorage.removeItem(STAMP_PREFS_PENDING_KEY);
      } else if (options?.markPending) {
        window.localStorage.setItem(STAMP_PREFS_PENDING_KEY, "1");
      }
      if (!options?.silent) {
        window.dispatchEvent(
          new CustomEvent("ogs-stamp-settings-changed", { detail: merged })
        );
      }
    } catch {}
  }
  return merged;
}

export function syncStampPrefsFromStoreSettings(
  dbPrefs?: Partial<ShopStampPrefs> | null
): ShopStampPrefs {
  if (typeof window === "undefined") {
    return normalizeStampPrefs(dbPrefs);
  }
  try {
    // Preserve un-synced local edits across browser reloads
    if (hasPendingStampPrefs()) {
      return getStampPrefs();
    }
    if (dbPrefs && typeof dbPrefs === "object") {
      const normalized = normalizeStampPrefs(dbPrefs);
      window.localStorage.setItem(STAMP_PREFS_KEY, JSON.stringify(normalized));
      window.dispatchEvent(
        new CustomEvent("ogs-stamp-settings-changed", { detail: normalized })
      );
      return normalized;
    }
  } catch {}
  return getStampPrefs();
}

export function resetStampPrefs(options?: { markPending?: boolean }): ShopStampPrefs {
  const defaults = { ...DEFAULT_STAMP_PREFS };
  if (typeof window !== "undefined") {
    try {
      // Explicitly persist defaults so DB sync won't immediately restore old design on reload
      window.localStorage.setItem(STAMP_PREFS_KEY, JSON.stringify(defaults));
      if (options?.markPending !== false) {
        window.localStorage.setItem(STAMP_PREFS_PENDING_KEY, "1");
      } else {
        window.localStorage.removeItem(STAMP_PREFS_PENDING_KEY);
      }
      window.dispatchEvent(
        new CustomEvent("ogs-stamp-settings-changed", { detail: defaults })
      );
    } catch {}
  }
  return defaults;
}
