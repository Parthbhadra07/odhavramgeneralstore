import type { Supplier } from "@/types/erp";

export interface SupplierExtendedFields {
  alt_mobile?: string | null;
  fssai_number?: string | null;
  state?: string | null;
  state_code?: string | null;
  salesman_name?: string | null;
  salesman_mobile?: string | null;
}

const SUPP_META_REGEX = /\n?\[SUPP_META\]([\s\S]*?)\[\/SUPP_META\]\s*$/;

export const GST_STATE_CODES: Record<string, string> = {
  "01": "Jammu & Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra & Nagar Haveli and Daman & Diu",
  "27": "Maharashtra",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman & Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
};

export function detectStateFromGstin(gstin: string): { state?: string; stateCode?: string } {
  const clean = gstin.trim().toUpperCase();
  if (clean.length < 2) return {};
  const code = clean.slice(0, 2);
  if (!/^\d{2}$/.test(code)) return {};
  return {
    stateCode: code,
    state: GST_STATE_CODES[code],
  };
}

export function extractSupplierMeta(rawAddress?: string | null): {
  plainAddress: string;
  meta: SupplierExtendedFields;
} {
  const text = rawAddress ?? "";
  const match = text.match(SUPP_META_REGEX);
  if (!match) {
    return { plainAddress: text.trim(), meta: {} };
  }
  const plainAddress = text.slice(0, match.index).trim();
  try {
    const parsed = JSON.parse(match[1]) as SupplierExtendedFields;
    return { plainAddress, meta: parsed && typeof parsed === "object" ? parsed : {} };
  } catch {
    return { plainAddress, meta: {} };
  }
}

export function encodeSupplierAddress(
  plainAddress: string | null | undefined,
  meta: SupplierExtendedFields
): string | null {
  const clean = (plainAddress ?? "").replace(SUPP_META_REGEX, "").trim();
  const compact: Record<string, unknown> = {};
  if (meta.alt_mobile?.trim()) compact.alt_mobile = meta.alt_mobile.trim();
  if (meta.fssai_number?.trim()) compact.fssai_number = meta.fssai_number.trim();
  if (meta.state?.trim()) compact.state = meta.state.trim();
  if (meta.state_code?.trim()) compact.state_code = meta.state_code.trim();
  if (meta.salesman_name?.trim()) compact.salesman_name = meta.salesman_name.trim();
  if (meta.salesman_mobile?.trim()) compact.salesman_mobile = meta.salesman_mobile.trim();

  if (Object.keys(compact).length === 0) {
    return clean || null;
  }
  const tag = `[SUPP_META]${JSON.stringify(compact)}[/SUPP_META]`;
  return clean ? `${clean}\n${tag}` : tag;
}

export function hydrateSupplier<T extends Supplier>(row: T): T {
  const { plainAddress, meta } = extractSupplierMeta(row.address);
  return {
    ...row,
    address: plainAddress || null,
    alt_mobile: row.alt_mobile ?? meta.alt_mobile ?? null,
    fssai_number: row.fssai_number ?? meta.fssai_number ?? null,
    state: row.state ?? meta.state ?? null,
    state_code: row.state_code ?? meta.state_code ?? null,
    salesman_name: row.salesman_name ?? meta.salesman_name ?? null,
    salesman_mobile: row.salesman_mobile ?? meta.salesman_mobile ?? null,
  };
}
