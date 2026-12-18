import { requireClient } from "@/lib/supabase/client";
import {
  APP_NAME,
  STORE_ADDRESS,
  STORE_PHONE,
  STORE_UPI_ID,
} from "@/lib/constants";
import type { StoreSettings } from "@/types/erp";
import {
  DEFAULT_STAMP_PREFS,
  setStampPrefs,
  syncStampPrefsFromStoreSettings,
} from "@/utils/stamp-prefs";
import {
  DEFAULT_HOME_THEME,
  normalizeHomeThemePrefs,
  readLocalHomeTheme,
  writeLocalHomeTheme,
} from "@/utils/home-theme-prefs";
import {
  normalizeStorePrintPrefs,
  syncPrintPrefsFromStoreSettings,
  type StorePrintPrefs,
} from "@/utils/barcode-printer-prefs";

const DEFAULT_SETTINGS: Omit<StoreSettings, "id" | "created_at" | "updated_at"> = {
  store_name: APP_NAME,
  store_mobile: STORE_PHONE,
  store_address: STORE_ADDRESS,
  store_logo_url: null,
  gst_number: null,
  currency: "INR",
  default_gst_percentage: 5,
  upi_id: STORE_UPI_ID,
  upi_merchant_name: APP_NAME,
  enable_upi_qr: true,
  receipt_header_text: "Thank You! Visit Again",
  receipt_footer_text: `${APP_NAME} — ${STORE_PHONE}`,
  receipt_width: "80mm",
  enable_loyalty_points: true,
  loyalty_point_value: 1,
  loyalty_points_per_100: 1,
  loyalty_min_points_redeem: 0,
  gemini_api_key: null,
  bank_name: "TAMILNAD MERCANTILE BANK LTD",
  bank_account_no: "391700050900006",
  bank_ifsc: "TMBL0000391",
  bank_branch: null,
  invoice_terms:
    "1. GOODS ONCE SOLD WILL NOT BE ACCEPTED.\n2. CHEQUE RETURN CHARGES RS.500 WILL BE TAKEN EXTRA.\n3. ALL DISPUTES SUBJECT TO LOCAL JURISDICTION.",
  stamp_prefs: null,
  home_theme: DEFAULT_HOME_THEME,
  print_prefs: null,
};

const OPTIONAL_MIGRATION_COLUMNS = [
  "print_prefs",
  "stamp_prefs",
  "home_theme",
  "active_financial_year",
  "enable_loyalty_points",
  "loyalty_point_value",
  "loyalty_points_per_100",
  "loyalty_min_points_redeem",
  "gemini_api_key",
  "bank_name",
  "bank_account_no",
  "bank_ifsc",
  "bank_branch",
  "invoice_terms",
  "gst_number",
  "currency",
  "default_gst_percentage",
];

let cachedSettings: StoreSettings | null = null;
let cacheTime = 0;
const CACHE_TTL = 60_000;

function extractMissingColumnName(message: string): string | null {
  const pgrstMatch = message.match(/Could not find the '([^']+)' column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  const pgMatch = message.match(/column "([^"]+)" of relation/i);
  if (pgMatch?.[1]) return pgMatch[1];
  const pgPlainMatch = message.match(/column ([a-zA-Z0-9_]+) of relation/i);
  if (pgPlainMatch?.[1]) return pgPlainMatch[1];
  return null;
}

function readLocalOverrides(): Record<string, unknown> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem("erp_store_settings_overrides");
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function writeLocalOverrides(overrides: Record<string, unknown>) {
  if (typeof window === "undefined") return;
  try {
    if (Object.keys(overrides).length === 0) {
      localStorage.removeItem("erp_store_settings_overrides");
    } else {
      localStorage.setItem(
        "erp_store_settings_overrides",
        JSON.stringify(overrides)
      );
    }
  } catch {
    // ignore storage errors
  }
}

function emitSettingsChanged(settings: StoreSettings) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(
      new CustomEvent("ogs-store-settings-changed", { detail: settings })
    );
  } catch {}
}

export const settingsService = {
  getDefaults(): Omit<StoreSettings, "id" | "created_at" | "updated_at"> {
    return { ...DEFAULT_SETTINGS };
  },

  async get(): Promise<StoreSettings> {
    const now = Date.now();
    if (cachedSettings && now - cacheTime < CACHE_TTL) {
      return cachedSettings;
    }

    const supabase = requireClient();
    const { data, error } = await supabase
      .from("settings")
      .select("*")
      .limit(1)
      .maybeSingle();

    let merged: StoreSettings;
    if (error || !data) {
      merged = {
        id: "default",
        ...DEFAULT_SETTINGS,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    } else {
      merged = {
        ...DEFAULT_SETTINGS,
        ...(data as StoreSettings),
      };
    }

    if (typeof window !== "undefined") {
      try {
        const storedKey = localStorage.getItem("gemini_api_key");
        if (storedKey && !merged.gemini_api_key) {
          merged.gemini_api_key = storedKey;
        }
        const overrides = readLocalOverrides();
        if (Object.keys(overrides).length > 0) {
          merged = { ...merged, ...(overrides as Partial<StoreSettings>) };
        }
      } catch {
        // ignore localStorage read issues
      }
      // Sync local stamp prefs from DB only if no unsynced local stamp changes exist
      syncStampPrefsFromStoreSettings(merged.stamp_prefs);
      const stampBag = merged.stamp_prefs as (Record<string, unknown> & { _print_prefs?: Partial<StorePrintPrefs> }) | null;
      const resolvedPrintPrefs = merged.print_prefs ?? stampBag?._print_prefs ?? null;
      if (resolvedPrintPrefs) {
        merged.print_prefs = normalizeStorePrintPrefs({
          receiptWidth: merged.receipt_width,
          ...resolvedPrintPrefs,
        });
      }
      syncPrintPrefsFromStoreSettings(merged.print_prefs, merged.receipt_width);
      const localHomeTheme = readLocalHomeTheme();
      if (merged.home_theme) {
        merged.home_theme = normalizeHomeThemePrefs(merged.home_theme);
        writeLocalHomeTheme(merged.home_theme);
      } else if (localHomeTheme) {
        merged.home_theme = localHomeTheme;
      } else {
        merged.home_theme = { ...DEFAULT_HOME_THEME };
      }
    }

    cachedSettings = merged;
    cacheTime = now;
    return cachedSettings;
  },

  async update(
    updates: Partial<
      Omit<StoreSettings, "id" | "created_at" | "updated_at">
    >
  ): Promise<StoreSettings> {
    const supabase = requireClient();
    const current = await this.get();

    if (typeof window !== "undefined" && updates.gemini_api_key !== undefined) {
      try {
        if (updates.gemini_api_key) {
          localStorage.setItem("gemini_api_key", updates.gemini_api_key);
        } else {
          localStorage.removeItem("gemini_api_key");
        }
      } catch {}
    }

    // Ensure we locate real row id if cachedSettings had "default"
    let targetId = current.id;
    if (targetId === "default") {
      const { data: existingRow } = await supabase
        .from("settings")
        .select("id")
        .limit(1)
        .maybeSingle();
      if (existingRow?.id) {
        targetId = existingRow.id;
      }
    }

    let payload: Record<string, unknown> =
      targetId === "default"
        ? { ...DEFAULT_SETTINGS, ...updates }
        : { ...updates, updated_at: new Date().toISOString() };

    if (updates.print_prefs?.receiptWidth && payload.receipt_width === undefined) {
      payload.receipt_width = updates.print_prefs.receiptWidth;
    }

    // Preserve bridged _print_prefs inside stamp_prefs if stamp_prefs is updated alone before migration 041 is applied
    if (updates.stamp_prefs !== undefined && !updates.print_prefs) {
      const existingBridge = (current.stamp_prefs as (Record<string, unknown> & { _print_prefs?: unknown }) | null)?._print_prefs ?? current.print_prefs;
      if (existingBridge && typeof updates.stamp_prefs === "object" && updates.stamp_prefs !== null) {
        payload.stamp_prefs = {
          ...(updates.stamp_prefs as unknown as Record<string, unknown>),
          _print_prefs: existingBridge,
        };
      }
    }

    const strippedColumns = new Set<string>();
    let savedRow: StoreSettings | null = null;

    // Try DB save, gracefully stripping only missing migration columns
    for (let attempt = 0; attempt <= OPTIONAL_MIGRATION_COLUMNS.length; attempt++) {
      const query =
        targetId === "default"
          ? supabase.from("settings").insert(payload).select("*").single()
          : supabase
              .from("settings")
              .update(payload)
              .eq("id", targetId)
              .select("*")
              .single();

      const { data, error } = await query;
      if (!error && data) {
        savedRow = data as StoreSettings;
        break;
      }

      const msg = String(error?.message || "");
      const code = String(error?.code || "");
      const isSchemaError =
        code === "PGRST204" ||
        code === "42703" ||
        msg.includes("column") ||
        msg.includes("schema cache");

      if (!isSchemaError) {
        throw error || new Error("Failed to save store settings");
      }

      const missingCol = extractMissingColumnName(msg);
      if (missingCol && missingCol in payload) {
        strippedColumns.add(missingCol);
        const nextPayload = { ...payload };
        delete nextPayload[missingCol];
        payload = nextPayload;
        continue;
      }

      // Fallback: strip the next un-stripped optional migration column
      const nextOptional = OPTIONAL_MIGRATION_COLUMNS.find((c) => c in payload);
      if (nextOptional) {
        strippedColumns.add(nextOptional);
        const nextPayload = { ...payload };
        delete nextPayload[nextOptional];
        payload = nextPayload;
        continue;
      }

      throw error;
    }

    // Fallback DB persistence for print_prefs if migration 041 hasn't been applied yet:
    // store safely inside existing JSONB stamp_prefs._print_prefs so switching browsers still retains print settings!
    if (
      updates.print_prefs !== undefined &&
      strippedColumns.has("print_prefs") &&
      !strippedColumns.has("stamp_prefs") &&
      targetId !== "default"
    ) {
      try {
        const baseStamp =
          (savedRow?.stamp_prefs as Record<string, unknown> | null) ??
          (current.stamp_prefs as unknown as Record<string, unknown> | null) ??
          {};
        const bridgedStamp = {
          ...baseStamp,
          _print_prefs: normalizeStorePrintPrefs(updates.print_prefs),
        };
        const { data: bridgedRow } = await supabase
          .from("settings")
          .update({ stamp_prefs: bridgedStamp, updated_at: new Date().toISOString() })
          .eq("id", targetId)
          .select("*")
          .single();
        if (bridgedRow) {
          savedRow = bridgedRow as StoreSettings;
        }
      } catch {}
    }

    // Reconcile localStorage overrides:
    // - Clear keys confirmed persisted in DB row
    // - Keep keys stripped due to pending DB migrations
    const nextOverrides = { ...readLocalOverrides() };
    for (const key of Object.keys(updates)) {
      if (strippedColumns.has(key)) {
        nextOverrides[key] = (updates as Record<string, unknown>)[key];
      } else if (savedRow && key in savedRow) {
        delete nextOverrides[key];
      } else {
        nextOverrides[key] = (updates as Record<string, unknown>)[key];
      }
    }
    writeLocalOverrides(nextOverrides);

    if (updates.stamp_prefs !== undefined) {
      setStampPrefs(updates.stamp_prefs ?? DEFAULT_STAMP_PREFS, {
        markSynced: !strippedColumns.has("stamp_prefs"),
        markPending: strippedColumns.has("stamp_prefs"),
      });
    }

    if (updates.home_theme !== undefined) {
      const normalizedHome = normalizeHomeThemePrefs(updates.home_theme);
      writeLocalHomeTheme(normalizedHome);
    }

    if (updates.print_prefs !== undefined || updates.receipt_width !== undefined) {
      syncPrintPrefsFromStoreSettings(
        updates.print_prefs ?? current.print_prefs,
        updates.receipt_width ?? updates.print_prefs?.receiptWidth ?? current.receipt_width
      );
    }

    const merged: StoreSettings = {
      ...DEFAULT_SETTINGS,
      ...current,
      ...(savedRow ?? {}),
      ...updates,
    };

    cachedSettings = merged;
    cacheTime = Date.now();
    emitSettingsChanged(merged);
    return merged;
  },

  clearCache() {
    cachedSettings = null;
    cacheTime = 0;
  },

  buildUpiUrl(
    settings: StoreSettings,
    amount: number,
    note?: string
  ): string | null {
    const upiId = settings.upi_id?.trim() || STORE_UPI_ID;
    if (!upiId) return null;
    const params = new URLSearchParams({
      pa: upiId,
      pn: (settings.upi_merchant_name ?? settings.store_name ?? APP_NAME).trim(),
      am: amount.toFixed(2),
      cu: "INR",
    });
    if (note?.trim()) {
      params.set("tn", note.trim());
    }
    return `upi://pay?${params.toString()}`;
  },
};
