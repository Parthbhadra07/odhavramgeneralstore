import type {
  BarcodeFontFamily,
  BarcodeFormat,
  BarcodeLabelConfig,
  BarcodePaperType,
  PrintDensity,
} from "@/types/erp";
import { DEFAULT_LABEL_CONFIG } from "@/services/erp/barcode-label.service";
import {
  getAutoPrintPreference,
  getLocalReceiptWidth,
  getPrinterName,
  setAutoPrintPreference,
  setLocalReceiptWidth,
  setPrinterName,
  type ReceiptWidth,
} from "@/utils/printer-prefs";

const BARCODE_PREFS_KEY = "ogs_barcode_printer_prefs";

export interface StorePrintPrefs {
  receiptWidth?: ReceiptWidth;
  autoPrint?: boolean;
  printerName?: string;
  paperType?: BarcodePaperType;
  printDensity?: PrintDensity;
  fontFamily?: BarcodeFontFamily;
  printerType?: BarcodeLabelConfig["printerType"];
  fontSize?: number;
  receiptFontSize?: number;
  labelWidthMm?: number;
  labelHeightMm?: number;
  barcodeHeight?: number;
  sizePreset?: string;
  format?: BarcodeFormat;
}

export type BarcodePrinterPrefs = Pick<
  BarcodeLabelConfig,
  "paperType" | "printDensity" | "fontFamily" | "printerType" | "fontSize"
> & {
  receiptFontSize: number;
  labelWidthMm?: number;
  labelHeightMm?: number;
  barcodeHeight?: number;
  sizePreset?: string;
  format?: BarcodeFormat;
};

const DEFAULT_BARCODE_PREFS: BarcodePrinterPrefs = {
  paperType: "roll58",
  printDensity: "normal",
  fontFamily: "courier",
  printerType: DEFAULT_LABEL_CONFIG.printerType,
  fontSize: DEFAULT_LABEL_CONFIG.fontSize,
  receiptFontSize: 11,
  labelWidthMm: DEFAULT_LABEL_CONFIG.labelWidthMm,
  labelHeightMm: DEFAULT_LABEL_CONFIG.labelHeightMm,
  barcodeHeight: DEFAULT_LABEL_CONFIG.barcodeHeight,
  sizePreset: "50x25",
  format: DEFAULT_LABEL_CONFIG.format,
};

export const BARCODE_PAPER_OPTIONS: { value: BarcodePaperType; label: string }[] = [
  { value: "roll58", label: "58mm thermal roll (not A4)" },
  { value: "roll80", label: "80mm thermal roll (not A4)" },
  { value: "label", label: "Single label (exact mm size)" },
];

export const PRINT_DENSITY_OPTIONS: { value: PrintDensity; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "normal", label: "Normal" },
  { value: "dark", label: "Dark (bold)" },
];

export const BARCODE_FONT_OPTIONS: { value: BarcodeFontFamily; label: string }[] = [
  { value: "courier", label: "Courier New (monospace)" },
  { value: "arial", label: "Arial" },
  { value: "helvetica", label: "Helvetica" },
  { value: "verdana", label: "Verdana" },
];

export function getBarcodePrinterPrefs(): BarcodePrinterPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_BARCODE_PREFS };
  try {
    const raw = localStorage.getItem(BARCODE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_BARCODE_PREFS };
    const parsed = JSON.parse(raw) as Partial<BarcodePrinterPrefs>;
    return { ...DEFAULT_BARCODE_PREFS, ...parsed };
  } catch {
    return { ...DEFAULT_BARCODE_PREFS };
  }
}

export function setBarcodePrinterPrefs(
  prefs: Partial<BarcodePrinterPrefs>,
  options?: { silent?: boolean }
) {
  const next = { ...getBarcodePrinterPrefs(), ...prefs };
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(BARCODE_PREFS_KEY, JSON.stringify(next));
      if (!options?.silent) {
        window.dispatchEvent(new CustomEvent("ogs-barcode-printer-changed"));
        window.dispatchEvent(new CustomEvent("ogs-printer-settings-changed"));
      }
    } catch {}
  }
  return next;
}

export function normalizeStorePrintPrefs(
  raw?: Partial<StorePrintPrefs> | null
): StorePrintPrefs {
  const defaults = DEFAULT_BARCODE_PREFS;
  if (!raw || typeof raw !== "object") {
    return {
      receiptWidth: "80mm",
      autoPrint: true,
      printerName: "",
      ...defaults,
    };
  }
  return {
    receiptWidth: raw.receiptWidth ?? "80mm",
    autoPrint: typeof raw.autoPrint === "boolean" ? raw.autoPrint : true,
    printerName: typeof raw.printerName === "string" ? raw.printerName : "",
    paperType: raw.paperType ?? defaults.paperType,
    printDensity: raw.printDensity ?? defaults.printDensity,
    fontFamily: raw.fontFamily ?? defaults.fontFamily,
    printerType: raw.printerType ?? defaults.printerType,
    fontSize: typeof raw.fontSize === "number" ? raw.fontSize : defaults.fontSize,
    receiptFontSize:
      typeof raw.receiptFontSize === "number" ? raw.receiptFontSize : defaults.receiptFontSize,
    labelWidthMm:
      typeof raw.labelWidthMm === "number" ? raw.labelWidthMm : defaults.labelWidthMm,
    labelHeightMm:
      typeof raw.labelHeightMm === "number" ? raw.labelHeightMm : defaults.labelHeightMm,
    barcodeHeight:
      typeof raw.barcodeHeight === "number" ? raw.barcodeHeight : defaults.barcodeHeight,
    sizePreset: typeof raw.sizePreset === "string" ? raw.sizePreset : defaults.sizePreset,
    format: raw.format ?? defaults.format,
  };
}

export function collectCurrentStorePrintPrefs(
  overrides?: Partial<StorePrintPrefs>
): StorePrintPrefs {
  const barcode = getBarcodePrinterPrefs();
  return normalizeStorePrintPrefs({
    receiptWidth: getLocalReceiptWidth() ?? "80mm",
    autoPrint: getAutoPrintPreference(),
    printerName: getPrinterName(),
    paperType: barcode.paperType,
    printDensity: barcode.printDensity,
    fontFamily: barcode.fontFamily,
    printerType: barcode.printerType,
    fontSize: barcode.fontSize,
    receiptFontSize: barcode.receiptFontSize,
    labelWidthMm: barcode.labelWidthMm,
    labelHeightMm: barcode.labelHeightMm,
    barcodeHeight: barcode.barcodeHeight,
    sizePreset: barcode.sizePreset,
    format: barcode.format,
    ...(overrides ?? {}),
  });
}

export function syncPrintPrefsFromStoreSettings(
  dbPrintPrefs?: Partial<StorePrintPrefs> | null,
  dbReceiptWidth?: ReceiptWidth | null
) {
  if (typeof window === "undefined") return;
  try {
    const resolvedWidth = dbPrintPrefs?.receiptWidth ?? dbReceiptWidth;
    if (resolvedWidth) {
      setLocalReceiptWidth(resolvedWidth, { silent: true });
    }
    if (dbPrintPrefs && typeof dbPrintPrefs === "object") {
      if (typeof dbPrintPrefs.autoPrint === "boolean") {
        setAutoPrintPreference(dbPrintPrefs.autoPrint, { silent: true });
      }
      if (typeof dbPrintPrefs.printerName === "string") {
        setPrinterName(dbPrintPrefs.printerName);
      }
      const barcodePatch: Partial<BarcodePrinterPrefs> = {};
      if (dbPrintPrefs.paperType) barcodePatch.paperType = dbPrintPrefs.paperType;
      if (dbPrintPrefs.printDensity) barcodePatch.printDensity = dbPrintPrefs.printDensity;
      if (dbPrintPrefs.fontFamily) barcodePatch.fontFamily = dbPrintPrefs.fontFamily;
      if (dbPrintPrefs.printerType) barcodePatch.printerType = dbPrintPrefs.printerType;
      if (typeof dbPrintPrefs.fontSize === "number") barcodePatch.fontSize = dbPrintPrefs.fontSize;
      if (typeof dbPrintPrefs.receiptFontSize === "number") {
        barcodePatch.receiptFontSize = dbPrintPrefs.receiptFontSize;
      }
      if (typeof dbPrintPrefs.labelWidthMm === "number") {
        barcodePatch.labelWidthMm = dbPrintPrefs.labelWidthMm;
      }
      if (typeof dbPrintPrefs.labelHeightMm === "number") {
        barcodePatch.labelHeightMm = dbPrintPrefs.labelHeightMm;
      }
      if (typeof dbPrintPrefs.barcodeHeight === "number") {
        barcodePatch.barcodeHeight = dbPrintPrefs.barcodeHeight;
      }
      if (typeof dbPrintPrefs.sizePreset === "string") {
        barcodePatch.sizePreset = dbPrintPrefs.sizePreset;
      }
      if (dbPrintPrefs.format) barcodePatch.format = dbPrintPrefs.format;
      if (Object.keys(barcodePatch).length > 0) {
        setBarcodePrinterPrefs(barcodePatch, { silent: true });
      }
    }
  } catch {}
}

/** Shared density + font for receipts and barcode labels. */
export function getSharedPrintPrefs() {
  const p = getBarcodePrinterPrefs();
  return {
    printDensity: p.printDensity,
    fontFamily: p.fontFamily,
    receiptFontSize: p.receiptFontSize,
    barcodeFontSize: p.fontSize,
    paperType: p.paperType,
    printerType: p.printerType,
  };
}

export function mergeBarcodeConfig(
  config: BarcodeLabelConfig
): BarcodeLabelConfig {
  const prefs = getBarcodePrinterPrefs();
  return {
    ...DEFAULT_LABEL_CONFIG,
    ...prefs,
    ...config,
    paperType: config.paperType ?? prefs.paperType ?? DEFAULT_LABEL_CONFIG.paperType,
    labelWidthMm: config.labelWidthMm ?? prefs.labelWidthMm ?? DEFAULT_LABEL_CONFIG.labelWidthMm,
    labelHeightMm: config.labelHeightMm ?? prefs.labelHeightMm ?? DEFAULT_LABEL_CONFIG.labelHeightMm,
    barcodeHeight: config.barcodeHeight ?? prefs.barcodeHeight ?? DEFAULT_LABEL_CONFIG.barcodeHeight,
    printDensity: config.printDensity ?? prefs.printDensity ?? DEFAULT_LABEL_CONFIG.printDensity,
    fontFamily: config.fontFamily ?? prefs.fontFamily ?? DEFAULT_LABEL_CONFIG.fontFamily,
    printerType: config.printerType ?? prefs.printerType ?? DEFAULT_LABEL_CONFIG.printerType,
    fontSize: config.fontSize ?? prefs.fontSize ?? DEFAULT_LABEL_CONFIG.fontSize,
    format: config.format ?? prefs.format ?? DEFAULT_LABEL_CONFIG.format,
  };
}
