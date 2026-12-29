"use client";

import type { PosSale, StoreSettings, AgencyPendingBill } from "@/types/erp";
import { formatPrice } from "@/utils/format";
import { APP_NAME, STORE_ADDRESS, STORE_PHONE } from "@/lib/constants";
import { isMobileDevice, executeMobilePrint } from "@/utils/mobile-print";
import { buildShopStampSvgHtml } from "@/utils/print-stamp";
import { getStampPrefs } from "@/utils/stamp-prefs";
import { requireClient } from "@/lib/supabase/client";
import { customerService } from "@/services/erp/customer.service";

/**
 * Converts numbers to Indian English currency words (e.g. 4868 -> Four Thousand Eight Hundred Sixty Eight Only)
 */
export function numberToIndianWords(num: number): string {
  const rounded = Math.round(Number(num) * 100) / 100;
  if (isNaN(rounded) || rounded === 0) return "Zero Only";

  const a = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eightteen",
    "Nineteen",
  ];
  const b = [
    "",
    "",
    "Twenty",
    "Thirty",
    "Forty",
    "Fifty",
    "Sixty",
    "Seventy",
    "Eighty",
    "Ninety",
  ];

  function convertTwoDigits(n: number): string {
    if (n < 20) return a[n];
    return `${b[Math.floor(n / 10)]} ${a[n % 10]}`.trim();
  }

  function convertThreeDigits(n: number): string {
    const hundred = Math.floor(n / 100);
    const rest = n % 100;
    let str = "";
    if (hundred > 0) {
      str += `${a[hundred]} Hundred `;
    }
    if (rest > 0) {
      str += convertTwoDigits(rest);
    }
    return str.trim();
  }

  const intPart = Math.floor(rounded);
  const paise = Math.round((rounded - intPart) * 100);

  let remaining = intPart;
  let words = "";

  // Crores
  if (remaining >= 10000000) {
    const crores = Math.floor(remaining / 10000000);
    words += `${convertTwoDigits(crores)} Crore `;
    remaining %= 10000000;
  }

  // Lakhs
  if (remaining >= 100000) {
    const lakhs = Math.floor(remaining / 100000);
    words += `${convertTwoDigits(lakhs)} Lakh `;
    remaining %= 100000;
  }

  // Thousands
  if (remaining >= 1000) {
    const thousands = Math.floor(remaining / 1000);
    words += `${convertTwoDigits(thousands)} Thousand `;
    remaining %= 1000;
  }

  // Hundreds & units
  if (remaining > 0) {
    words += convertThreeDigits(remaining);
  }

  words = words.trim();

  let result = words ? `${words} Rupees` : "";
  if (paise > 0) {
    result += `${words ? " and " : ""}${convertTwoDigits(paise)} Paise`;
  }

  return `${result} Only`;
}

export type AgencyInvoiceTheme =
  | "classic"
  | "tally"
  | "executive"
  | "compact_ledger";

export const AGENCY_INVOICE_THEMES: {
  id: AgencyInvoiceTheme;
  label: string;
  description: string;
}[] = [
  {
    id: "classic",
    label: "Classic Wholesale",
    description: "Present 13-col FMCG wholesale GST bill format",
  },
  {
    id: "tally",
    label: "Tally Prime GST",
    description: "Authentic Tally Tax Invoice with Consignee/Buyer split & HSN Analysis",
  },
  {
    id: "executive",
    label: "Modern Executive",
    description: "Navy B2B card layout with clean open-grid & summary panel",
  },
  {
    id: "compact_ledger",
    label: "Compact Ledger (Vyapar)",
    description: "Sharp teal dual-box agency format tuned for crisp A4/Half-A4",
  },
];

export interface AgencyInvoicePrintOptions {
  settings?: StoreSettings | null;
  customerBalance?: number;
  partyPreviousBalance?: number;
  partyClosingBalance?: number;
  pendingBills?: AgencyPendingBill[];
  includePendingBills?: boolean;
  printLayout?: "auto" | "half" | "full";
  theme?: AgencyInvoiceTheme;
  includeStamp?: boolean;
  salesman?: string;
  beat?: string;
  bankDetails?: {
    bankName?: string;
    accountNo?: string;
    ifsc?: string;
  };
  customMessage?: string;
  buyerGstin?: string;
  buyerAddress?: string;
  vehicleNo?: string;
  dueDate?: string;
  invoiceDate?: string;
  billNumber?: string;
}

/**
 * Generates the complete HTML document for the B2B Agency / FMCG Wholesale GST Tax Invoice.
 */
export function generateAgencyInvoiceHtml(
  sale: PosSale,
  options?: AgencyInvoicePrintOptions
): string {
  const settings = options?.settings;
  const storeName = (settings?.store_name || APP_NAME).toUpperCase();
  const storeAddress = settings?.store_address || STORE_ADDRESS;
  const storeMobile = settings?.store_mobile || STORE_PHONE;
  const gstNo = settings?.gst_number || "24AAKGPB9265J1Z1";

  const invDate = options?.invoiceDate
    ? options.invoiceDate
    : new Date(sale.created_at).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
  const invMode = (sale.payment_method || "CASH").toUpperCase();

  // Customer / Consignee details
  const custName = (sale.customer_name || "WALK-IN CUSTOMER").toUpperCase();
  const custMobile = sale.customer_mobile || "—";

  // Items formatting
  const items = sale.pos_sale_items ?? [];
  const billDiscount = Math.max(
    0,
    (Number(sale.discount) || 0) + (Number(sale.loyalty_discount) || 0)
  );

  // Pre-calculate gross amounts and detect explicit item discounts
  let rawGrossSum = 0;
  let explicitItemDiscountsSum = 0;

  const itemDiscounts = items.map((item) => {
    const qty = Number(item.quantity) || 1;
    const rate = Number(item.rate) || 0;
    const lineGross = Math.round(qty * rate * 100) / 100;
    rawGrossSum += lineGross;

    const anyItem = item as any;
    let discPct = 0;
    let discAmt = 0;
    let cleanName = item.product_name;

    // 1. Direct discount fields on item
    if (anyItem.discount_percent != null && Number(anyItem.discount_percent) > 0) {
      discPct = Number(anyItem.discount_percent);
      discAmt = Math.round(lineGross * (discPct / 100) * 100) / 100;
    } else if (anyItem.discountPercent != null && Number(anyItem.discountPercent) > 0) {
      discPct = Number(anyItem.discountPercent);
      discAmt = Math.round(lineGross * (discPct / 100) * 100) / 100;
    } else if (anyItem.discount_percentage != null && Number(anyItem.discount_percentage) > 0) {
      discPct = Number(anyItem.discount_percentage);
      discAmt = Math.round(lineGross * (discPct / 100) * 100) / 100;
    } else if (anyItem.discount_amount != null && Number(anyItem.discount_amount) > 0) {
      discAmt = Number(anyItem.discount_amount);
      discPct = lineGross > 0 ? Math.round((discAmt / lineGross) * 10000) / 100 : 0;
    } else if (anyItem.discount != null && Number(anyItem.discount) > 0) {
      discAmt = Number(anyItem.discount);
      discPct = lineGross > 0 ? Math.round((discAmt / lineGross) * 10000) / 100 : 0;
    }

    // 2. Extracted from product_name pattern (e.g. "NAME (5% off)")
    if (discPct === 0 && item.product_name) {
      const match = item.product_name.match(/^(.*?)\s*\(([0-9.]+)%\s*off\)\s*$/i);
      if (match) {
        cleanName = match[1].trim();
        discPct = Number(match[2]) || 0;
        discAmt = Math.round(lineGross * (discPct / 100) * 100) / 100;
      }
    }

    // 3. Difference between gross (qty * rate) and stored total_amount
    if (discAmt === 0 && item.total_amount != null && Number(item.total_amount) > 0) {
      const storedTotal = Number(item.total_amount);
      if (storedTotal < lineGross - 0.01) {
        discAmt = Math.round((lineGross - storedTotal) * 100) / 100;
        discPct = lineGross > 0 ? Math.round((discAmt / lineGross) * 10000) / 100 : 0;
      }
    }

    explicitItemDiscountsSum += discAmt;
    return { discPct, discAmt, cleanName, lineGross, qty, rate };
  });

  // If there is an overall bill discount not fully covered by explicit item discounts,
  // distribute the remaining bill discount across items
  const remainingBillDiscount = Math.max(0, billDiscount - explicitItemDiscountsSum);
  if (remainingBillDiscount > 0 && rawGrossSum > 0) {
    const eligible = itemDiscounts.filter((d) => d.discAmt === 0);
    const targetList = eligible.length > 0 ? eligible : itemDiscounts;
    const targetGrossSum = targetList.reduce((s, it) => s + it.lineGross, 0);

    if (targetGrossSum > 0) {
      let allocated = 0;
      targetList.forEach((it, idx) => {
        if (idx === targetList.length - 1) {
          const share = Math.round((remainingBillDiscount - allocated) * 100) / 100;
          it.discAmt += share;
        } else {
          const share = Math.round((it.lineGross / targetGrossSum) * remainingBillDiscount * 100) / 100;
          it.discAmt += share;
          allocated += share;
        }
        it.discPct = it.lineGross > 0 ? Math.round((it.discAmt / it.lineGross) * 10000) / 100 : 0;
      });
    }
  }

  let totalQty = 0;
  let totalGross = 0;
  let totalDiscountAmount = 0;
  let totalTaxable = 0;
  let totalSgst = 0;
  let totalCgst = 0;
  let totalItemAmount = 0;

  // Track GST slabs
  const gstSlabs: Record<
    number,
    { taxable: number; sgst: number; cgst: number; igst: number }
  > = {};

  interface ComputedInvoiceRow {
    idx: number;
    hsn: string;
    name: string;
    unit: string;
    mrp: number;
    qty: number;
    rate: number;
    discPct: number;
    disPctDisplay: string;
    lineDiscount: number;
    taxable: number;
    gstPct: number;
    halfPct: string;
    halfTax: number;
    lineNet: number;
  }
  const computedRows: ComputedInvoiceRow[] = [];

  const rowsHtml = items
    .map((item, idx) => {
      const d = itemDiscounts[idx];
      const qty = d.qty;
      const rate = d.rate;
      const mrp = Number((item as any).mrp) || rate;
      const rawGst =
        item.gst_percentage !== undefined && item.gst_percentage !== null
          ? Number(item.gst_percentage)
          : 0;
      const gstPct = isNaN(rawGst) || rawGst < 0 ? 0 : rawGst;
      const lineGross = d.lineGross;
      const lineDiscount = d.discAmt;
      const discPct = d.discPct;

      const lineNet = Math.max(0, Math.round((lineGross - lineDiscount) * 100) / 100);

      // Taxable value based on net line total and verified product GST %
      const taxable = gstPct > 0
        ? Math.round((lineNet / (1 + gstPct / 100)) * 100) / 100
        : lineNet;
      const totalTax = gstPct > 0
        ? Math.round((lineNet - taxable) * 100) / 100
        : 0;
      const halfTax = gstPct > 0
        ? Math.round((totalTax / 2) * 100) / 100
        : 0;
      const halfPct = gstPct > 0 ? (gstPct / 2).toFixed(2) : "0.00";

      totalQty += qty;
      totalGross += lineGross;
      totalDiscountAmount += lineDiscount;
      totalTaxable += taxable;
      totalSgst += halfTax;
      totalCgst += halfTax;
      totalItemAmount += lineNet;

      // Slab aggregation (verified per product)
      if (!gstSlabs[gstPct]) {
        gstSlabs[gstPct] = { taxable: 0, sgst: 0, cgst: 0, igst: 0 };
      }
      gstSlabs[gstPct].taxable += taxable;
      gstSlabs[gstPct].sgst += halfTax;
      gstSlabs[gstPct].cgst += halfTax;

      const hsn = (item as any).hsn_code || (item.barcode ? item.barcode.slice(0, 8) : "21039020");

      // Dis.% cell: show formatted percentage if > 0, otherwise blank (exact photo format)
      const disPctDisplay =
        discPct > 0
          ? discPct % 1 === 0
            ? discPct.toFixed(0)
            : discPct.toFixed(2)
          : "";
      const unit = (item as any).unit || "pcs";

      computedRows.push({
        idx: idx + 1,
        hsn,
        name: d.cleanName.toUpperCase(),
        unit,
        mrp,
        qty,
        rate,
        discPct,
        disPctDisplay,
        lineDiscount,
        taxable,
        gstPct,
        halfPct,
        halfTax,
        lineNet,
      });

      return `<tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td style="text-align:center;font-family:monospace;">${hsn}</td>
        <td style="text-align:left;font-weight:600;">${d.cleanName.toUpperCase()}</td>
        <td style="text-align:right;">${mrp.toFixed(2)}</td>
        <td style="text-align:center;font-weight:700;">${qty}</td>
        <td style="text-align:right;">${rate.toFixed(2)}</td>
        <td style="text-align:right;font-weight:600;">${disPctDisplay}</td>
        <td style="text-align:right;">${taxable.toFixed(2)}</td>
        <td style="text-align:center;">${halfPct}</td>
        <td style="text-align:right;">${halfTax.toFixed(2)}</td>
        <td style="text-align:center;">${halfPct}</td>
        <td style="text-align:right;">${halfTax.toFixed(2)}</td>
        <td style="text-align:right;font-weight:700;">${lineNet.toFixed(2)}</td>
      </tr>`;
    })
    .join("");

  // Slabs table HTML
  const slabEntries = Object.entries(gstSlabs).sort(
    ([a], [b]) => Number(a) - Number(b)
  );
  const slabsHtml =
    slabEntries.length > 0
      ? slabEntries
          .map(([pct, data]) => {
            return `<tr>
              <td style="text-align:center;">${Number(pct).toFixed(2)}</td>
              <td style="text-align:right;">${data.taxable.toFixed(2)}</td>
              <td style="text-align:right;">${data.sgst.toFixed(2)}</td>
              <td style="text-align:right;">${data.cgst.toFixed(2)}</td>
              <td style="text-align:right;">0.00</td>
            </tr>`;
          })
          .join("")
      : `<tr>
          <td style="text-align:center;">0.00</td>
          <td style="text-align:right;">${totalTaxable.toFixed(2)}</td>
          <td style="text-align:right;">0.00</td>
          <td style="text-align:right;">0.00</td>
          <td style="text-align:right;">0.00</td>
        </tr>`;

  const finalTotal = Number(sale.total_amount) || totalItemAmount;
  const roundOff =
    sale.round_off !== undefined && sale.round_off !== null
      ? Number(sale.round_off)
      : Math.round((finalTotal - totalItemAmount) * 100) / 100;
  const amountWords = numberToIndianWords(finalTotal);

  const partyPrevBal = Number(options?.partyPreviousBalance ?? options?.customerBalance ?? 0);
  const isCreditOrPending = sale.payment_method === "credit" || sale.payment_status === "pending";
  const partyClosingBal =
    options?.partyClosingBalance !== undefined
      ? Number(options.partyClosingBalance)
      : isCreditOrPending
      ? partyPrevBal + finalTotal
      : partyPrevBal;
  const custBalance = partyClosingBal;

  const bankName =
    options?.bankDetails?.bankName ||
    settings?.bank_name ||
    "TAMILNAD MERCANTILE BANK LTD";
  const bankAcc =
    options?.bankDetails?.accountNo ||
    settings?.bank_account_no ||
    "391700050900006";
  const bankIfsc =
    options?.bankDetails?.ifsc ||
    settings?.bank_ifsc ||
    "TMBL0000391";
  const bankBranch = settings?.bank_branch || "";

  const termsRaw =
    options?.customMessage ||
    settings?.invoice_terms ||
    "1. GOODS ONCE SOLD WILL NOT BE ACCEPTED.\n2. CHEQUE RETURN CHARGES RS.500 WILL BE TAKEN EXTRA.\n3. ALL DISPUTES SUBJECT TO LOCAL JURISDICTION.";
  const termsHtml = termsRaw
    .split("\n")
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => `<div>${t}</div>`)
    .join("");

  const billNumber = options?.billNumber || sale.bill_number;

  // 4. Pending Bills Calculation & Table HTML (Matches exact FMCG wholesale photo format)
  // Strictly filter out any artificial "Opening Balance" entries
  const pendingBills = (options?.pendingBills || []).filter(
    (b) => b.billNo && !b.billNo.toLowerCase().includes("opening")
  );
  const includePending = options?.includePendingBills !== false && pendingBills.length > 0;

  // Sizing decision:
  // "if it uses more than half a4 page then print on full page or else make half page print"
  const isHalfPage = (() => {
    if (options?.printLayout === "half") return true;
    if (options?.printLayout === "full") return false;
    // Auto detection based on content density:
    // Half A4 page has ~142.5mm printable height.
    // If pending bills are included, they take ~22mm.
    // With pending bills: max 5 items fit comfortably on half page.
    // Without pending bills: max 8 items fit comfortably on half page.
    if (includePending) {
      return items.length <= 5;
    }
    return items.length <= 8;
  })();

  let pendingBillsRowHtml = "";

  if (includePending) {
    const totalPendingCount = pendingBills.length;
    const totalPendingBillAmt = pendingBills.reduce((s, b) => s + (Number(b.billAmount) || 0), 0);
    const totalPendingBalAmt = pendingBills.reduce((s, b) => s + (Number(b.pendingAmount) || 0), 0);
    const maxDays = Math.max(...pendingBills.map((b) => Number(b.days) || 0), 0);

    const incBillAmt = totalPendingBillAmt + finalTotal;
    const incPendAmt = isCreditOrPending ? totalPendingBalAmt + finalTotal : totalPendingBalAmt;

    // Keep individual rows compact (up to 3 rows on half page, up to 5 on full page)
    const maxVisibleRows = isHalfPage ? 3 : 5;
    const visibleBills = pendingBills.slice(0, maxVisibleRows);
    const hiddenBills = pendingBills.slice(maxVisibleRows);

    let pendingRows = visibleBills.map((b) => {
      const book = b.book ? b.book : "—";
      const billNo = b.billNo || "—";
      const billDate = b.billDate || "—";
      const billAmt = Number(b.billAmount) || 0;
      const pendAmt = Number(b.pendingAmount) || 0;
      const days = b.days !== undefined && b.days !== null ? b.days : "—";

      return `<tr>
        <td style="text-align:left;">${book}</td>
        <td style="text-align:left;font-weight:700;">${billNo}</td>
        <td style="text-align:center;">${billDate}</td>
        <td style="text-align:right;">${billAmt.toFixed(2)}</td>
        <td style="text-align:right;font-weight:700;">${pendAmt.toFixed(2)}</td>
        <td style="text-align:center;">${days}</td>
      </tr>`;
    }).join("");

    if (hiddenBills.length > 0) {
      const hiddenBillAmt = hiddenBills.reduce((s, b) => s + (Number(b.billAmount) || 0), 0);
      const hiddenPendAmt = hiddenBills.reduce((s, b) => s + (Number(b.pendingAmount) || 0), 0);
      pendingRows += `<tr>
        <td colspan="3" style="font-style:italic;color:#333;text-align:left;">+ ${hiddenBills.length} older bills</td>
        <td style="text-align:right;">${hiddenBillAmt.toFixed(2)}</td>
        <td style="text-align:right;font-weight:700;">${hiddenPendAmt.toFixed(2)}</td>
        <td></td>
      </tr>`;
    }

    pendingBillsRowHtml = `
      <tr class="pending-bills-row">
        <td colspan="7" style="vertical-align:top;border-right:none !important;border-top:none !important;border-bottom:none !important;border-left:none !important;padding:${isHalfPage ? "2px 3px 3px" : "3px 4px 6px"};">
          <div class="pending-bills-container">
            <div class="pending-bills-title">Pending Bills (Khata Outstanding)</div>
            <table class="pending-bills-mini-table">
              <thead>
                <tr>
                  <th style="width:14%;text-align:left;">Book</th>
                  <th style="width:22%;text-align:left;">Bill No</th>
                  <th style="width:20%;text-align:center;">Bill Date</th>
                  <th style="width:20%;text-align:right;">Bill Amt</th>
                  <th style="width:20%;text-align:right;">Pend. Amt</th>
                  <th style="width:10%;text-align:center;">Days</th>
                </tr>
              </thead>
              <tbody>
                ${pendingRows}
                <tr class="pending-total-row">
                  <td style="text-align:left;">Total</td>
                  <td style="text-align:left;font-weight:800;">${totalPendingCount} Bills</td>
                  <td></td>
                  <td style="text-align:right;">${totalPendingBillAmt.toFixed(2)}</td>
                  <td style="text-align:right;font-weight:800;">${totalPendingBalAmt.toFixed(2)}</td>
                  <td style="text-align:center;">Max ${maxDays}</td>
                </tr>
                <tr class="pending-inc-row">
                  <td colspan="2" style="text-align:left;">Including this Bill</td>
                  <td style="text-align:center;font-weight:800;">${totalPendingCount + 1} Bills</td>
                  <td style="text-align:right;">${incBillAmt.toFixed(2)}</td>
                  <td style="text-align:right;font-weight:800;">${incPendAmt.toFixed(2)}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
        </td>
        <td colspan="6" style="border-left:none !important;border-top:none !important;border-bottom:none !important;border-right:none !important;"></td>
      </tr>
    `;
  }

  // Optional empty rows on Full Page to balance page height
  let emptyRowsHtml = "";
  if (!isHalfPage && items.length < 8 && !includePending) {
    const emptyCount = Math.min(8 - items.length, 5);
    for (let k = 0; k < emptyCount; k++) {
      emptyRowsHtml += `<tr style="height: 18px;">
        <td>&nbsp;</td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
      </tr>`;
    }
  }

  const showStamp =
    options?.includeStamp !== undefined
      ? options.includeStamp
      : getStampPrefs().includeOnAgencyInvoice;
  const shopStampHtml = showStamp
    ? buildShopStampSvgHtml({
        storeName,
        subText: gstNo ? `GST: ${gstNo}` : `PH: ${storeMobile}`,
        centerLabel: "AUTHORISED SIGN",
        size: isHalfPage ? 46 : 64,
        idPrefix: `agency-${billNumber}`,
      })
    : "";

  const theme: AgencyInvoiceTheme = options?.theme || "classic";
  const baseFont = isHalfPage ? "8.5px" : "10px";

  const sharedBaseCss = `
      @page {
        size: A4 portrait;
        margin: ${isHalfPage ? "4mm 6mm 4mm 6mm" : "6mm 8mm 6mm 8mm"};
      }
      * {
        box-sizing: border-box;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #fff;
        color: #000;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
        font-size: ${baseFont};
        line-height: ${isHalfPage ? "1.15" : "1.25"};
        width: 100%;
      }
      .page-container {
        width: 100%;
        ${isHalfPage ? "height: 138mm; max-height: 138mm;" : "min-height: 284mm; max-height: 284mm;"}
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        box-sizing: border-box;
        overflow: hidden;
        page-break-after: avoid !important;
        page-break-inside: avoid !important;
        break-inside: avoid !important;
      }
      .a4-sheet-pair {
        width: 100%;
        height: 286mm;
        display: flex;
        flex-direction: column;
        justify-content: flex-start;
        box-sizing: border-box;
        page-break-after: always;
        break-after: page;
      }
      .a4-sheet-pair:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .cut-divider {
        width: 100%;
        margin: 3mm 0;
        border-top: 1px dashed #64748b;
        text-align: center;
        font-size: 8px;
        color: #475569;
        line-height: 1;
        height: 4mm;
      }
      .cut-divider span {
        background: #fff;
        padding: 0 6px;
        position: relative;
        top: -5px;
      }
      table {
        border-collapse: collapse;
        width: 100%;
      }
      .pending-bills-mini-table {
        width: 100%;
        border-collapse: collapse;
        font-size: ${isHalfPage ? "7.5px" : "8.5px"};
        line-height: 1.15;
      }
      .pending-bills-mini-table th {
        font-weight: 800;
        border-top: 1px solid #000 !important;
        border-bottom: 1px solid #000 !important;
        border-left: none !important;
        border-right: none !important;
        padding: 1px 3px;
        background: transparent !important;
        text-transform: none;
        font-size: ${isHalfPage ? "7.5px" : "8.5px"};
        color: #000;
      }
      .pending-bills-mini-table td {
        border: none !important;
        padding: 1px 3px;
        font-size: ${isHalfPage ? "7.5px" : "8.5px"};
        color: #000;
      }
      .pending-bills-mini-table .pending-total-row td {
        font-weight: 800;
        border-top: 1px solid #000 !important;
        border-bottom: 1px solid #000 !important;
        padding: 1.5px 3px;
      }
      .pending-bills-mini-table .pending-inc-row td {
        font-weight: 800;
        border-bottom: 1px solid #000 !important;
        padding: 1.5px 3px;
      }
  `;

  // Helper: Compact Pending Khata Table HTML (for non-Classic templates)
  const buildCompactPendingBoxHtml = (): string => {
    if (!includePending) return "";
    const totalPendingCount = pendingBills.length;
    const totalPendingBillAmt = pendingBills.reduce((s, b) => s + (Number(b.billAmount) || 0), 0);
    const totalPendingBalAmt = pendingBills.reduce((s, b) => s + (Number(b.pendingAmount) || 0), 0);
    const maxDays = Math.max(...pendingBills.map((b) => Number(b.days) || 0), 0);
    const incBillAmt = totalPendingBillAmt + finalTotal;
    const incPendAmt = isCreditOrPending ? totalPendingBalAmt + finalTotal : totalPendingBalAmt;
    const maxVisibleRows = isHalfPage ? 2 : 4;
    const visibleBills = pendingBills.slice(0, maxVisibleRows);
    const hiddenBills = pendingBills.slice(maxVisibleRows);

    let pRows = visibleBills
      .map((b) => {
        return `<tr>
          <td style="text-align:left;">${b.book || "—"}</td>
          <td style="text-align:left;font-weight:700;">${b.billNo || "—"}</td>
          <td style="text-align:center;">${b.billDate || "—"}</td>
          <td style="text-align:right;">${(Number(b.billAmount) || 0).toFixed(2)}</td>
          <td style="text-align:right;font-weight:700;">${(Number(b.pendingAmount) || 0).toFixed(2)}</td>
          <td style="text-align:center;">${b.days ?? "—"}</td>
        </tr>`;
      })
      .join("");

    if (hiddenBills.length > 0) {
      const hBill = hiddenBills.reduce((s, b) => s + (Number(b.billAmount) || 0), 0);
      const hPend = hiddenBills.reduce((s, b) => s + (Number(b.pendingAmount) || 0), 0);
      pRows += `<tr>
        <td colspan="3" style="font-style:italic;text-align:left;">+ ${hiddenBills.length} older bills</td>
        <td style="text-align:right;">${hBill.toFixed(2)}</td>
        <td style="text-align:right;font-weight:700;">${hPend.toFixed(2)}</td>
        <td></td>
      </tr>`;
    }

    return `
      <div style="border-top:1px solid #cbd5e1;padding:${isHalfPage ? "2px 6px" : "4px 8px"};background:#fffbeb;">
        <div style="font-size:${isHalfPage ? "7.5px" : "8.5px"};font-weight:800;margin-bottom:2px;color:#000;">Pending Bills (Khata Outstanding)</div>
        <table class="pending-bills-mini-table">
          <thead>
            <tr>
              <th style="text-align:left;">Book</th>
              <th style="text-align:left;">Bill No</th>
              <th style="text-align:center;">Bill Date</th>
              <th style="text-align:right;">Bill Amt</th>
              <th style="text-align:right;">Pend Amt</th>
              <th style="text-align:center;">Days</th>
            </tr>
          </thead>
          <tbody>
            ${pRows}
            <tr class="pending-total-row">
              <td>Total</td>
              <td>${totalPendingCount} Bills</td>
              <td></td>
              <td style="text-align:right;">${totalPendingBillAmt.toFixed(2)}</td>
              <td style="text-align:right;">${totalPendingBalAmt.toFixed(2)}</td>
              <td style="text-align:center;">Max ${maxDays}</td>
            </tr>
            <tr class="pending-inc-row">
              <td colspan="2">Including This Bill</td>
              <td style="text-align:center;">${totalPendingCount + 1} Bills</td>
              <td style="text-align:right;">${incBillAmt.toFixed(2)}</td>
              <td style="text-align:right;">${incPendAmt.toFixed(2)}</td>
              <td></td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
  };

  // =========================================================================
  // THEME 2: TALLY PRIME GST TAX INVOICE (Authentic Tally ERP Structure)
  // =========================================================================
  if (theme === "tally") {
    const tallyParticularRows = computedRows
      .map(
        (r) => `<tr class="tally-item-row">
          <td style="text-align:center;">${r.idx}</td>
          <td style="text-align:left;">
            <span style="font-weight:700;">${r.name}</span>
            ${r.mrp !== r.rate ? `<span style="font-size:${isHalfPage ? "6.5px" : "8px"};color:#444;"> (MRP: ₹${r.mrp.toFixed(2)})</span>` : ""}
          </td>
          <td style="text-align:center;font-family:monospace;">${r.hsn}</td>
          <td style="text-align:right;font-weight:700;">${r.qty} ${r.unit}</td>
          <td style="text-align:right;">${r.rate.toFixed(2)}</td>
          <td style="text-align:center;">${r.unit}</td>
          <td style="text-align:right;">${r.disPctDisplay ? `${r.disPctDisplay}%` : ""}</td>
          <td style="text-align:right;font-weight:700;">${r.taxable.toFixed(2)}</td>
        </tr>`
      )
      .join("");

    const tallyTaxWords = numberToIndianWords(totalCgst + totalSgst);

    const tallyHsnRows =
      slabEntries.length > 0
        ? slabEntries
            .map(([pct, data]) => {
              const rateNum = Number(pct) || 0;
              const halfRate = (rateNum / 2).toFixed(2);
              const totalTaxRow = data.cgst + data.sgst;
              return `<tr>
                <td style="text-align:center;">${rateNum.toFixed(2)}% Slab</td>
                <td style="text-align:right;">${data.taxable.toFixed(2)}</td>
                <td style="text-align:center;">${halfRate}%</td>
                <td style="text-align:right;">${data.cgst.toFixed(2)}</td>
                <td style="text-align:center;">${halfRate}%</td>
                <td style="text-align:right;">${data.sgst.toFixed(2)}</td>
                <td style="text-align:right;font-weight:700;">${totalTaxRow.toFixed(2)}</td>
              </tr>`;
            })
            .join("")
        : `<tr>
            <td style="text-align:center;">0.00%</td>
            <td style="text-align:right;">${totalTaxable.toFixed(2)}</td>
            <td style="text-align:center;">0.00%</td>
            <td style="text-align:right;">0.00</td>
            <td style="text-align:center;">0.00%</td>
            <td style="text-align:right;">0.00</td>
            <td style="text-align:right;font-weight:700;">0.00</td>
          </tr>`;

    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Tax Invoice (Tally) - ${billNumber}</title>
    <style>
      ${sharedBaseCss}
      .tally-top-caption {
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        padding: ${isHalfPage ? "1px 2px 2px" : "2px 4px 4px"};
      }
      .tally-caption-title {
        grid-column: 2;
        font-size: ${isHalfPage ? "11px" : "14px"};
        font-weight: 900;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        text-align: center;
      }
      .tally-copy-type {
        grid-column: 3;
        text-align: right;
        font-size: ${isHalfPage ? "7.5px" : "9px"};
        font-style: italic;
        color: #111;
      }
      .tally-frame {
        border: 1.5px solid #000;
        width: 100%;
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        background: #fff;
      }
      .tally-top-grid {
        display: flex;
        border-bottom: 1px solid #000;
      }
      .tally-left-col {
        width: 50%;
        border-right: 1px solid #000;
        display: flex;
        flex-direction: column;
      }
      .tally-right-col {
        width: 50%;
      }
      .tally-party-box {
        padding: ${isHalfPage ? "2.5px 5px" : "4px 7px"};
        border-bottom: 1px solid #000;
        font-size: ${isHalfPage ? "7.5px" : "9px"};
        line-height: ${isHalfPage ? "1.2" : "1.3"};
      }
      .tally-party-box:last-child {
        border-bottom: none;
      }
      .tally-muted-lbl {
        font-size: ${isHalfPage ? "7px" : "8px"};
        color: #333;
      }
      .tally-meta-table {
        width: 100%;
        height: 100%;
        border-collapse: collapse;
      }
      .tally-meta-table td {
        width: 50%;
        border-right: 1px solid #000;
        border-bottom: 1px solid #000;
        padding: ${isHalfPage ? "2px 5px" : "3.5px 7px"};
        vertical-align: top;
        font-size: ${isHalfPage ? "7.5px" : "9px"};
      }
      .tally-meta-table td:last-child {
        border-right: none;
      }
      .tally-meta-table tr:last-child td {
        border-bottom: none;
      }
      .tally-items-wrap {
        flex: 1;
        display: flex;
        flex-direction: column;
      }
      .tally-items-table {
        width: 100%;
        height: 100%;
        border-collapse: collapse;
      }
      .tally-items-table th {
        border: 1px solid #000;
        border-top: none;
        padding: ${isHalfPage ? "2px 3px" : "3.5px 5px"};
        font-size: ${isHalfPage ? "7.5px" : "9px"};
        font-weight: 800;
        text-align: center;
        background: #fff;
      }
      .tally-items-table th:first-child,
      .tally-items-table td:first-child {
        border-left: none;
      }
      .tally-items-table th:last-child,
      .tally-items-table td:last-child {
        border-right: none;
      }
      .tally-item-row td {
        border-left: 1px solid #000;
        border-right: 1px solid #000;
        border-top: none;
        border-bottom: none;
        padding: ${isHalfPage ? "1.5px 4px" : "3px 5px"};
        font-size: ${isHalfPage ? "7.5px" : "9px"};
        vertical-align: top;
      }
      .tally-spacer-row td {
        border-left: 1px solid #000;
        border-right: 1px solid #000;
        border-top: none;
        border-bottom: none;
        height: ${isHalfPage ? "6px" : "24px"};
      }
      .tally-ledger-row td {
        border-left: 1px solid #000;
        border-right: 1px solid #000;
        border-top: none;
        border-bottom: none;
        padding: ${isHalfPage ? "1px 4px" : "2px 5px"};
        font-size: ${isHalfPage ? "7.5px" : "9px"};
        font-style: italic;
        font-weight: 700;
      }
      .tally-total-row td {
        border-top: 1px solid #000;
        border-bottom: 1px solid #000;
        border-left: 1px solid #000;
        border-right: 1px solid #000;
        padding: ${isHalfPage ? "2.5px 4px" : "4px 5px"};
        font-size: ${isHalfPage ? "8.5px" : "10.5px"};
        font-weight: 900;
      }
      .tally-words-bar {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        border-bottom: 1px solid #000;
        padding: ${isHalfPage ? "2px 5px" : "4px 7px"};
        font-size: ${isHalfPage ? "7.5px" : "9px"};
      }
      .tally-hsn-table {
        width: 100%;
        border-collapse: collapse;
      }
      .tally-hsn-table th,
      .tally-hsn-table td {
        border: 1px solid #000;
        border-top: none;
        padding: ${isHalfPage ? "1.5px 4px" : "2.5px 5px"};
        font-size: ${isHalfPage ? "7px" : "8.5px"};
      }
      .tally-hsn-table th:first-child,
      .tally-hsn-table td:first-child {
        border-left: none;
      }
      .tally-hsn-table th:last-child,
      .tally-hsn-table td:last-child {
        border-right: none;
      }
      .tally-footer-grid {
        display: flex;
        border-top: 1px solid #000;
      }
      .tally-footer-left {
        width: 52%;
        border-right: 1px solid #000;
        padding: ${isHalfPage ? "3px 6px" : "5px 8px"};
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        font-size: ${isHalfPage ? "7px" : "8.5px"};
      }
      .tally-footer-right {
        width: 48%;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }
      .tally-bank-box {
        border-bottom: 1px solid #000;
        padding: ${isHalfPage ? "2.5px 6px" : "4px 8px"};
        font-size: ${isHalfPage ? "7.5px" : "8.5px"};
      }
      .tally-sign-box {
        padding: ${isHalfPage ? "3px 6px" : "5px 8px"};
        text-align: right;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        align-items: flex-end;
        min-height: ${isHalfPage ? "46px" : "70px"};
        font-size: ${isHalfPage ? "8px" : "9.5px"};
      }
    </style>
  </head>
  <body>
    <div class="page-container">
      <div class="tally-top-caption">
        <div class="tally-caption-title">Tax Invoice</div>
        <div class="tally-copy-type">(ORIGINAL FOR RECIPIENT)</div>
      </div>
      <div class="tally-frame">
        <div>
          <div class="tally-top-grid">
            <div class="tally-left-col">
              <div class="tally-party-box">
                <div style="font-weight:900;font-size:${isHalfPage ? "10px" : "12px"};">${storeName}</div>
                <div>${storeAddress}</div>
                <div><strong>GSTIN/UIN:</strong> ${gstNo} &bull; <strong>Ph:</strong> ${storeMobile}</div>
              </div>
              <div class="tally-party-box">
                <div class="tally-muted-lbl">Consignee (Ship to)</div>
                <div style="font-weight:800;">${custName}</div>
                <div>${options?.buyerAddress || "Local Delivery"} &bull; <strong>Ph:</strong> ${custMobile}</div>
                ${options?.buyerGstin ? `<div><strong>GSTIN/UIN:</strong> ${options.buyerGstin}</div>` : ""}
              </div>
              <div class="tally-party-box">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
                  <div>
                    <div class="tally-muted-lbl">Buyer (Bill to)</div>
                    <div style="font-weight:800;">${custName}</div>
                    <div>${options?.buyerAddress || "—"} &bull; <strong>Ph:</strong> ${custMobile}</div>
                    <div><strong>GSTIN/UIN:</strong> ${options?.buyerGstin || "Unregistered / Consumer"}</div>
                  </div>
                  <div style="text-align:right;border:1px solid #000;padding:2px 5px;background:#f8fafc;flex-shrink:0;">
                    <div style="font-size:7px;font-weight:800;text-transform:uppercase;">Party Ledger</div>
                    <div style="font-size:${isHalfPage ? "8.5px" : "10px"};font-weight:900;">₹${partyClosingBal.toFixed(2)}</div>
                    <div style="font-size:7px;">Prev: ₹${partyPrevBal.toFixed(2)}</div>
                  </div>
                </div>
              </div>
            </div>
            <div class="tally-right-col">
              <table class="tally-meta-table">
                <tr>
                  <td><div class="tally-muted-lbl">Invoice No.</div><strong>${billNumber}</strong></td>
                  <td><div class="tally-muted-lbl">Dated</div><strong>${invDate}</strong></td>
                </tr>
                <tr>
                  <td><div class="tally-muted-lbl">Delivery Note</div><span>—</span></td>
                  <td><div class="tally-muted-lbl">Mode/Terms of Payment</div><strong>${invMode}</strong></td>
                </tr>
                <tr>
                  <td><div class="tally-muted-lbl">Due Date</div><strong>${options?.dueDate || invDate}</strong></td>
                  <td><div class="tally-muted-lbl">Salesman / Beat</div><span>${options?.salesman || "Direct"}${options?.beat ? ` / ${options.beat}` : ""}</span></td>
                </tr>
                <tr>
                  <td><div class="tally-muted-lbl">Motor Vehicle No.</div><span>${options?.vehicleNo || "—"}</span></td>
                  <td><div class="tally-muted-lbl">Destination</div><span>${options?.buyerAddress ? options.buyerAddress.slice(0, 26) : "Local"}</span></td>
                </tr>
                <tr>
                  <td colspan="2"><div class="tally-muted-lbl">Terms of Delivery / Narration</div><span>${sale.notes || "Direct Counter / Agency Dispatch"}</span></td>
                </tr>
              </table>
            </div>
          </div>
        </div>

        <div class="tally-items-wrap">
          <table class="tally-items-table">
            <thead>
              <tr>
                <th style="width:4%;">Sl No.</th>
                <th style="width:39%;text-align:left;">Description of Goods</th>
                <th style="width:10%;">HSN/SAC</th>
                <th style="width:11%;">Quantity</th>
                <th style="width:10%;">Rate</th>
                <th style="width:5%;">per</th>
                <th style="width:7%;">Disc. %</th>
                <th style="width:14%;text-align:right;">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${tallyParticularRows}
              <tr class="tally-spacer-row">
                <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>
              </tr>
              ${totalCgst > 0 ? `<tr class="tally-ledger-row">
                <td></td>
                <td style="text-align:right;padding-right:10px;">Output CGST</td>
                <td></td><td></td><td></td><td></td><td></td>
                <td style="text-align:right;">${totalCgst.toFixed(2)}</td>
              </tr>` : ""}
              ${totalSgst > 0 ? `<tr class="tally-ledger-row">
                <td></td>
                <td style="text-align:right;padding-right:10px;">Output SGST</td>
                <td></td><td></td><td></td><td></td><td></td>
                <td style="text-align:right;">${totalSgst.toFixed(2)}</td>
              </tr>` : ""}
              ${Math.abs(roundOff) > 0.001 ? `<tr class="tally-ledger-row">
                <td></td>
                <td style="text-align:right;padding-right:10px;">Round Off</td>
                <td></td><td></td><td></td><td></td><td></td>
                <td style="text-align:right;">${roundOff > 0 ? `+${roundOff.toFixed(2)}` : roundOff.toFixed(2)}</td>
              </tr>` : ""}
              <tr class="tally-total-row">
                <td></td>
                <td style="text-align:right;">Total</td>
                <td></td>
                <td style="text-align:right;">${totalQty}</td>
                <td></td><td></td><td></td>
                <td style="text-align:right;">₹ ${finalTotal.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div>
          <div class="tally-words-bar">
            <div><span class="tally-muted-lbl">Amount Chargeable (in words): </span><strong>INR ${amountWords}</strong></div>
            <div style="font-style:italic;">E. &amp; O.E</div>
          </div>

          <table class="tally-hsn-table">
            <thead>
              <tr>
                <th rowspan="2" style="width:18%;">Tax Slab</th>
                <th rowspan="2" style="width:18%;text-align:right;">Taxable Value</th>
                <th colspan="2" style="width:24%;">Central Tax</th>
                <th colspan="2" style="width:24%;">State Tax</th>
                <th rowspan="2" style="width:16%;text-align:right;">Total Tax Amount</th>
              </tr>
              <tr>
                <th style="width:10%;">Rate</th>
                <th style="width:14%;text-align:right;">Amount</th>
                <th style="width:10%;">Rate</th>
                <th style="width:14%;text-align:right;">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${tallyHsnRows}
              <tr style="font-weight:900;background:#f8fafc;">
                <td style="text-align:right;">Total</td>
                <td style="text-align:right;">${totalTaxable.toFixed(2)}</td>
                <td></td>
                <td style="text-align:right;">${totalCgst.toFixed(2)}</td>
                <td></td>
                <td style="text-align:right;">${totalSgst.toFixed(2)}</td>
                <td style="text-align:right;">${(totalCgst + totalSgst).toFixed(2)}</td>
              </tr>
            </tbody>
          </table>

          <div style="padding:${isHalfPage ? "2px 5px" : "3px 7px"};font-size:${isHalfPage ? "7px" : "8.5px"};border-bottom:1px solid #000;">
            <span class="tally-muted-lbl">Tax Amount (in words) : </span><strong>INR ${tallyTaxWords}</strong>
          </div>

          ${buildCompactPendingBoxHtml()}

          <div class="tally-footer-grid">
            <div class="tally-footer-left">
              <div>
                <div style="font-weight:800;text-decoration:underline;margin-bottom:2px;">Declaration</div>
                <div>We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.</div>
                <div style="margin-top:2px;font-size:${isHalfPage ? "6.5px" : "7.5px"};">${termsHtml}</div>
              </div>
              <div style="margin-top:6px;padding-top:4px;border-top:1px dashed #94a3b8;font-weight:700;">
                Customer's Seal and Signature
              </div>
            </div>
            <div class="tally-footer-right">
              <div class="tally-bank-box">
                <div style="font-weight:800;text-decoration:underline;margin-bottom:1px;">Company's Bank Details</div>
                <div>Bank Name: <strong>${bankName}</strong></div>
                <div>A/c No.: <strong>${bankAcc}</strong> &bull; IFS Code: <strong>${bankIfsc}</strong>${bankBranch ? ` (${bankBranch})` : ""}</div>
              </div>
              <div class="tally-sign-box">
                <div style="font-weight:800;">for ${storeName}</div>
                <div style="margin:2px 0;">${shopStampHtml}</div>
                <div style="font-weight:700;border-top:1px solid #000;padding-top:1px;">Authorised Signatory</div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div style="text-align:center;font-size:${isHalfPage ? "7px" : "8px"};color:#444;padding-top:2px;">
        This is a Computer Generated Invoice
      </div>
    </div>
  </body>
</html>`;
  }

  // =========================================================================
  // THEME 3: MODERN EXECUTIVE B2B (Dark Navy Header + 3-Card Top + Open Grid)
  // =========================================================================
  if (theme === "executive") {
    const execRows = computedRows
      .map(
        (r, i) => `<tr style="background:${i % 2 === 1 ? "#f8fafc" : "#ffffff"};">
          <td style="text-align:center;color:#64748b;">${r.idx}</td>
          <td style="text-align:left;">
            <div style="font-weight:700;color:#0f172a;">${r.name}</div>
            <div style="font-size:${isHalfPage ? "6.5px" : "7.5px"};color:#64748b;font-family:monospace;">HSN: ${r.hsn} &bull; MRP: ₹${r.mrp.toFixed(2)}</div>
          </td>
          <td style="text-align:center;font-weight:700;">${r.qty} ${r.unit}</td>
          <td style="text-align:right;">₹${r.rate.toFixed(2)}</td>
          <td style="text-align:right;">${r.disPctDisplay ? `${r.disPctDisplay}%` : "—"}</td>
          <td style="text-align:right;">₹${r.taxable.toFixed(2)}</td>
          <td style="text-align:center;">${r.gstPct}%</td>
          <td style="text-align:right;">₹${(r.halfTax * 2).toFixed(2)}</td>
          <td style="text-align:right;font-weight:800;color:#0f172a;">₹${r.lineNet.toFixed(2)}</td>
        </tr>`
      )
      .join("");

    const execSlabs =
      slabEntries.length > 0
        ? slabEntries
            .map(([pct, data]) => {
              return `<tr>
                <td style="text-align:center;">${Number(pct).toFixed(0)}%</td>
                <td style="text-align:right;">₹${data.taxable.toFixed(2)}</td>
                <td style="text-align:right;">₹${data.cgst.toFixed(2)}</td>
                <td style="text-align:right;">₹${data.sgst.toFixed(2)}</td>
              </tr>`;
            })
            .join("")
        : `<tr><td style="text-align:center;">0%</td><td style="text-align:right;">₹${totalTaxable.toFixed(2)}</td><td style="text-align:right;">₹0.00</td><td style="text-align:right;">₹0.00</td></tr>`;

    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Tax Invoice - ${billNumber}</title>
    <style>
      ${sharedBaseCss}
      .exec-shell {
        border: 1px solid #cbd5e1;
        border-radius: 4px;
        overflow: hidden;
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        background: #fff;
      }
      .exec-banner {
        background: #0f172a;
        color: #fff;
        padding: ${isHalfPage ? "6px 10px" : "10px 14px"};
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .exec-cards {
        display: grid;
        grid-template-columns: 1.3fr 1fr 0.9fr;
        gap: ${isHalfPage ? "5px" : "8px"};
        padding: ${isHalfPage ? "5px 8px" : "8px 12px"};
        background: #f8fafc;
        border-bottom: 1px solid #e2e8f0;
      }
      .exec-card {
        background: #fff;
        border: 1px solid #e2e8f0;
        border-radius: 4px;
        padding: ${isHalfPage ? "4px 6px" : "6px 9px"};
        font-size: ${isHalfPage ? "7.5px" : "9px"};
      }
      .exec-card-lbl {
        font-size: ${isHalfPage ? "6.5px" : "7.5px"};
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: #1e40af;
        margin-bottom: 2px;
      }
      .exec-table th {
        background: #1e293b;
        color: #fff;
        font-size: ${isHalfPage ? "7.5px" : "8.5px"};
        font-weight: 700;
        padding: ${isHalfPage ? "3px 4px" : "5px 6px"};
        border: none;
        text-transform: uppercase;
      }
      .exec-table td {
        border-bottom: 1px solid #e2e8f0;
        border-left: none;
        border-right: none;
        padding: ${isHalfPage ? "2.5px 4px" : "4px 6px"};
        font-size: ${isHalfPage ? "7.5px" : "9px"};
      }
      .exec-bottom {
        display: grid;
        grid-template-columns: 1.35fr 1fr;
        gap: ${isHalfPage ? "6px" : "10px"};
        padding: ${isHalfPage ? "5px 8px" : "8px 12px"};
        border-top: 2px solid #0f172a;
        background: #fff;
      }
      .exec-mini-th {
        background: #f1f5f9;
        color: #334155;
        font-weight: 800;
        font-size: ${isHalfPage ? "7px" : "8px"};
        padding: 2px 4px;
        border: 1px solid #cbd5e1;
      }
      .exec-mini-td {
        font-size: ${isHalfPage ? "7px" : "8px"};
        padding: 2px 4px;
        border: 1px solid #cbd5e1;
      }
    </style>
  </head>
  <body>
    <div class="page-container">
      <div class="exec-shell">
        <div>
          <div class="exec-banner">
            <div>
              <div style="font-size:${isHalfPage ? "13px" : "17px"};font-weight:900;letter-spacing:-0.01em;">${storeName}</div>
              <div style="font-size:${isHalfPage ? "7.5px" : "9px"};color:#cbd5e1;">${storeAddress}</div>
              <div style="font-size:${isHalfPage ? "7.5px" : "9px"};color:#93c5fd;margin-top:1px;">
                <strong>GSTIN:</strong> ${gstNo} &bull; <strong>Ph:</strong> ${storeMobile}
              </div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:${isHalfPage ? "8px" : "9.5px"};font-weight:800;color:#93c5fd;letter-spacing:0.12em;">TAX INVOICE</div>
              <div style="display:inline-block;background:#fff;color:#0f172a;font-family:monospace;font-weight:900;font-size:${isHalfPage ? "12px" : "16px"};padding:2px 8px;border-radius:3px;margin-top:2px;">
                ${billNumber}
              </div>
              <div style="font-size:${isHalfPage ? "7.5px" : "9px"};color:#e2e8f0;margin-top:2px;">Date: <strong>${invDate}</strong></div>
            </div>
          </div>

          <div class="exec-cards">
            <div class="exec-card">
              <div class="exec-card-lbl">Billed &amp; Shipped To</div>
              <div style="font-weight:900;font-size:${isHalfPage ? "9px" : "11px"};color:#0f172a;">${custName}</div>
              <div>Ph: <strong>${custMobile}</strong>${options?.buyerGstin ? ` &bull; GSTIN: ${options.buyerGstin}` : ""}</div>
              ${options?.buyerAddress ? `<div style="color:#475569;">${options.buyerAddress}</div>` : ""}
            </div>
            <div class="exec-card">
              <div class="exec-card-lbl">Dispatch Details</div>
              <div>Mode: <strong>${invMode}</strong> &bull; Due: <strong>${options?.dueDate || invDate}</strong></div>
              <div>Vehicle: <strong>${options?.vehicleNo || "—"}</strong></div>
              <div>Salesman: <strong>${options?.salesman || "—"}</strong>${options?.beat ? ` (${options.beat})` : ""}</div>
            </div>
            <div class="exec-card" style="background:#eff6ff;border-color:#bfdbfe;text-align:right;">
              <div class="exec-card-lbl">Account Summary</div>
              <div>Prev Balance: <strong>₹${partyPrevBal.toFixed(2)}</strong></div>
              <div>Current Bill: <strong>₹${finalTotal.toFixed(2)}</strong></div>
              <div style="margin-top:2px;font-weight:900;font-size:${isHalfPage ? "9.5px" : "11.5px"};color:#1e3a8a;">
                Closing: ₹${partyClosingBal.toFixed(2)}
              </div>
            </div>
          </div>
        </div>

        <div style="flex:1;overflow:hidden;">
          <table class="exec-table">
            <thead>
              <tr>
                <th style="width:4%;">#</th>
                <th style="width:32%;text-align:left;">Item &amp; HSN</th>
                <th style="width:9%;">Qty</th>
                <th style="width:10%;text-align:right;">Rate</th>
                <th style="width:7%;text-align:right;">Disc</th>
                <th style="width:11%;text-align:right;">Taxable</th>
                <th style="width:6%;">GST</th>
                <th style="width:9%;text-align:right;">Tax Amt</th>
                <th style="width:12%;text-align:right;">Total</th>
              </tr>
            </thead>
            <tbody>
              ${execRows}
            </tbody>
          </table>
          ${buildCompactPendingBoxHtml()}
        </div>

        <div class="exec-bottom">
          <div style="display:flex;flex-direction:column;justify-content:space-between;gap:4px;">
            <div>
              <table>
                <thead>
                  <tr>
                    <th class="exec-mini-th">GST %</th>
                    <th class="exec-mini-th" style="text-align:right;">Taxable</th>
                    <th class="exec-mini-th" style="text-align:right;">CGST</th>
                    <th class="exec-mini-th" style="text-align:right;">SGST</th>
                  </tr>
                </thead>
                <tbody>${execSlabs}</tbody>
              </table>
              <div style="margin-top:4px;padding:3px 6px;background:#f0f9ff;border-left:3px solid #1d4ed8;font-size:${isHalfPage ? "7.5px" : "8.5px"};">
                <strong>In Words:</strong> ${amountWords}
              </div>
            </div>
            <div style="font-size:${isHalfPage ? "7px" : "8px"};color:#334155;">
              <div><strong>Bank:</strong> ${bankName} &bull; <strong>A/C:</strong> ${bankAcc} &bull; <strong>IFSC:</strong> ${bankIfsc}</div>
              <div style="margin-top:2px;color:#64748b;">${termsHtml}</div>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;justify-content:space-between;">
            <table style="border:1px solid #cbd5e1;font-size:${isHalfPage ? "8px" : "9.5px"};">
              <tr><td style="padding:2px 6px;border-bottom:1px solid #e2e8f0;">Taxable Subtotal</td><td style="padding:2px 6px;border-bottom:1px solid #e2e8f0;text-align:right;">₹${totalTaxable.toFixed(2)}</td></tr>
              <tr><td style="padding:2px 6px;border-bottom:1px solid #e2e8f0;">SGST + CGST</td><td style="padding:2px 6px;border-bottom:1px solid #e2e8f0;text-align:right;">₹${(totalSgst + totalCgst).toFixed(2)}</td></tr>
              ${totalDiscountAmount > 0 ? `<tr><td style="padding:2px 6px;border-bottom:1px solid #e2e8f0;">Discount Saved</td><td style="padding:2px 6px;border-bottom:1px solid #e2e8f0;text-align:right;">-₹${totalDiscountAmount.toFixed(2)}</td></tr>` : ""}
              <tr style="background:#0f172a;color:#fff;font-weight:900;font-size:${isHalfPage ? "10px" : "12px"};">
                <td style="padding:4px 6px;">NET PAYABLE (${totalQty} Qty)</td>
                <td style="padding:4px 6px;text-align:right;">₹${finalTotal.toFixed(2)}</td>
              </tr>
              <tr style="background:#eff6ff;font-weight:800;">
                <td style="padding:3px 6px;">Closing Khata Balance</td>
                <td style="padding:3px 6px;text-align:right;">₹${partyClosingBal.toFixed(2)}</td>
              </tr>
            </table>
            <div style="display:flex;justify-content:space-between;align-items:flex-end;padding-top:4px;">
              <div style="font-size:${isHalfPage ? "7px" : "8px"};color:#64748b;">Receiver's Sign</div>
              <div style="text-align:right;">
                <div style="font-size:${isHalfPage ? "7.5px" : "8.5px"};font-weight:800;">For, ${storeName}</div>
                <div style="margin:2px 0;">${shopStampHtml}</div>
                <div style="font-size:${isHalfPage ? "7px" : "8px"};border-top:1px solid #0f172a;padding-top:1px;display:inline-block;">Authorized Signatory</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </body>
</html>`;
  }

  // =========================================================================
  // THEME 4: COMPACT LEDGER (Vyapar / Marg Teal Double-Box Format)
  // =========================================================================
  if (theme === "compact_ledger") {
    const compactRows = computedRows
      .map(
        (r) => `<tr>
          <td style="text-align:center;">${r.idx}</td>
          <td style="text-align:left;font-weight:700;">${r.name}</td>
          <td style="text-align:center;font-family:monospace;">${r.hsn}</td>
          <td style="text-align:center;font-weight:700;">${r.qty} ${r.unit}</td>
          <td style="text-align:right;">${r.mrp.toFixed(2)}</td>
          <td style="text-align:right;">${r.rate.toFixed(2)}</td>
          <td style="text-align:right;">${r.disPctDisplay ? `${r.disPctDisplay}%` : ""}</td>
          <td style="text-align:right;">${r.taxable.toFixed(2)}</td>
          <td style="text-align:right;">${(r.halfTax * 2).toFixed(2)} (${r.gstPct}%)</td>
          <td style="text-align:right;font-weight:800;">${r.lineNet.toFixed(2)}</td>
        </tr>`
      )
      .join("");

    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Tax Invoice - ${billNumber}</title>
    <style>
      ${sharedBaseCss}
      .vy-box {
        border: 1.5px solid #0f766e;
        width: 100%;
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        background: #fff;
      }
      .vy-top-title {
        background: #0f766e;
        color: #fff;
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: ${isHalfPage ? "3px 8px" : "5px 10px"};
        font-weight: 900;
      }
      .vy-header-split {
        display: flex;
        border-bottom: 1px solid #0f766e;
      }
      .vy-seller {
        flex: 1.25;
        padding: ${isHalfPage ? "4px 7px" : "7px 10px"};
        border-right: 1px solid #0f766e;
      }
      .vy-meta {
        flex: 1;
        padding: ${isHalfPage ? "4px 7px" : "7px 10px"};
        background: #f0fdfa;
        font-size: ${isHalfPage ? "8px" : "9.5px"};
      }
      .vy-party-strip {
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-bottom: 1px solid #0f766e;
        padding: ${isHalfPage ? "4px 7px" : "6px 10px"};
        background: #ffffff;
      }
      .vy-table th {
        background: #ccfbf1;
        color: #134e4a;
        border: 1px solid #0f766e;
        border-top: none;
        padding: ${isHalfPage ? "2.5px 3px" : "4px 4px"};
        font-size: ${isHalfPage ? "7.5px" : "9px"};
        font-weight: 900;
      }
      .vy-table td {
        border: 1px solid #99f6e4;
        padding: ${isHalfPage ? "2px 3px" : "3px 4px"};
        font-size: ${isHalfPage ? "7.5px" : "9px"};
      }
      .vy-table th:first-child, .vy-table td:first-child { border-left: none; }
      .vy-table th:last-child, .vy-table td:last-child { border-right: none; }
      .vy-bottom {
        display: flex;
        border-top: 1.5px solid #0f766e;
      }
      .vy-bottom-left {
        flex: 1.35;
        border-right: 1px solid #0f766e;
        padding: ${isHalfPage ? "4px 7px" : "6px 9px"};
        font-size: ${isHalfPage ? "7.5px" : "9px"};
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }
      .vy-bottom-right {
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }
    </style>
  </head>
  <body>
    <div class="page-container">
      <div class="vy-box">
        <div>
          <div class="vy-top-title">
            <span style="font-size:${isHalfPage ? "10px" : "12px"};letter-spacing:0.06em;">GST TAX INVOICE</span>
            <span style="font-family:monospace;font-size:${isHalfPage ? "11px" : "14px"};">#${billNumber} &bull; ${invDate}</span>
          </div>
          <div class="vy-header-split">
            <div class="vy-seller">
              <div style="font-size:${isHalfPage ? "13px" : "16px"};font-weight:900;color:#0f766e;">${storeName}</div>
              <div style="font-size:${isHalfPage ? "8px" : "9px"};">${storeAddress}</div>
              <div style="font-size:${isHalfPage ? "8px" : "9px"};margin-top:2px;"><strong>Mob:</strong> ${storeMobile} &bull; <strong>GSTIN:</strong> ${gstNo}</div>
            </div>
            <div class="vy-meta">
              <div><strong>Pay Mode:</strong> ${invMode} &bull; <strong>Due:</strong> ${options?.dueDate || invDate}</div>
              ${options?.vehicleNo ? `<div><strong>Vehicle:</strong> ${options.vehicleNo}</div>` : ""}
              ${options?.salesman || options?.beat ? `<div><strong>Salesman/Beat:</strong> ${options?.salesman || "—"} ${options?.beat ? `/ ${options.beat}` : ""}</div>` : ""}
              <div style="margin-top:2px;color:#0f766e;font-weight:800;">Prev Bal: ₹${partyPrevBal.toFixed(2)} | Closing: ₹${partyClosingBal.toFixed(2)}</div>
            </div>
          </div>
          <div class="vy-party-strip">
            <div>
              <span style="font-size:7.5px;font-weight:800;color:#0f766e;text-transform:uppercase;">Bill To:</span>
              <span style="font-weight:900;font-size:${isHalfPage ? "10px" : "11.5px"};margin-left:4px;">${custName}</span>
              <span style="font-size:${isHalfPage ? "8px" : "9px"};margin-left:8px;">Ph: ${custMobile}</span>
              ${options?.buyerGstin ? `<span style="font-size:${isHalfPage ? "8px" : "9px"};margin-left:8px;">GSTIN: ${options.buyerGstin}</span>` : ""}
              ${options?.buyerAddress ? `<div style="font-size:${isHalfPage ? "7.5px" : "8.5px"};color:#444;">${options.buyerAddress}</div>` : ""}
            </div>
            <div style="background:#0f766e;color:#fff;padding:2px 8px;border-radius:3px;text-align:right;flex-shrink:0;">
              <div style="font-size:7px;text-transform:uppercase;">Net Party Balance</div>
              <div style="font-size:${isHalfPage ? "10px" : "12px"};font-weight:900;">₹${partyClosingBal.toFixed(2)}</div>
            </div>
          </div>
        </div>

        <div style="flex:1;display:flex;flex-direction:column;">
          <table class="vy-table">
            <thead>
              <tr>
                <th style="width:4%;">#</th>
                <th style="width:31%;text-align:left;">Item Name</th>
                <th style="width:9%;">HSN</th>
                <th style="width:8%;">Qty</th>
                <th style="width:7%;">MRP</th>
                <th style="width:8%;">Rate</th>
                <th style="width:6%;">Dis%</th>
                <th style="width:9%;">Taxable</th>
                <th style="width:9%;">GST</th>
                <th style="width:9%;text-align:right;">Total</th>
              </tr>
            </thead>
            <tbody>
              ${compactRows}
              <tr style="background:#f0fdfa;font-weight:900;border-top:1.5px solid #0f766e;">
                <td colspan="3" style="text-align:right;">Totals:</td>
                <td style="text-align:center;">${totalQty}</td>
                <td></td>
                <td style="text-align:right;">${totalGross.toFixed(2)}</td>
                <td style="text-align:right;">${totalDiscountAmount > 0 ? totalDiscountAmount.toFixed(2) : ""}</td>
                <td style="text-align:right;">${totalTaxable.toFixed(2)}</td>
                <td style="text-align:right;">${(totalCgst + totalSgst).toFixed(2)}</td>
                <td style="text-align:right;">${totalItemAmount.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
          ${buildCompactPendingBoxHtml()}
        </div>

        <div class="vy-bottom">
          <div class="vy-bottom-left">
            <div>
              <div style="font-weight:800;color:#0f766e;margin-bottom:2px;">Amount in Words: <span style="color:#000;">${amountWords}</span></div>
              <div style="font-family:monospace;font-size:${isHalfPage ? "7.5px" : "8.5px"};"><strong>Bank:</strong> ${bankName} | <strong>A/C:</strong> ${bankAcc} | <strong>IFSC:</strong> ${bankIfsc}</div>
            </div>
            <div style="font-size:${isHalfPage ? "7px" : "8px"};color:#333;margin-top:3px;">${termsHtml}</div>
          </div>
          <div class="vy-bottom-right">
            <table style="border-collapse:collapse;font-size:${isHalfPage ? "8px" : "9.5px"};">
              <tr><td style="padding:2px 6px;border-bottom:1px solid #99f6e4;">Previous Balance</td><td style="padding:2px 6px;border-bottom:1px solid #99f6e4;text-align:right;">₹${partyPrevBal.toFixed(2)}</td></tr>
              <tr><td style="padding:2px 6px;border-bottom:1px solid #99f6e4;">Current Bill Amt</td><td style="padding:2px 6px;border-bottom:1px solid #99f6e4;text-align:right;">₹${finalTotal.toFixed(2)}</td></tr>
              <tr style="background:#0f766e;color:#fff;font-weight:900;font-size:${isHalfPage ? "10px" : "12px"};"><td style="padding:3px 6px;">NET PAYABLE</td><td style="padding:3px 6px;text-align:right;">₹${finalTotal.toFixed(2)}</td></tr>
            </table>
            <div style="padding:${isHalfPage ? "3px 6px" : "5px 8px"};text-align:right;display:flex;flex-direction:column;align-items:flex-end;justify-content:space-between;min-height:${isHalfPage ? "46px" : "68px"};">
              <div style="font-size:${isHalfPage ? "7.5px" : "9px"};font-weight:800;color:#0f766e;">For ${storeName}</div>
              <div>${shopStampHtml}</div>
              <div style="font-size:${isHalfPage ? "7px" : "8.5px"};border-top:1px solid #000;padding-top:1px;">Authorised Signatory</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </body>
</html>`;
  }

  // =========================================================================
  // THEME 1: CLASSIC WHOLESALE (Present 13-Col FMCG Wholesale GST Format)
  // =========================================================================
  const themeCss = "";

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Tax Invoice - ${billNumber}</title>
    <style>
      ${sharedBaseCss}
      .page-border {
        position: relative;
        overflow: hidden;
        border: ${isHalfPage ? "1.5px solid #000" : "2px solid #000"};
        width: 100%;
        height: 100%;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        box-sizing: border-box;
        background: #fff;
      }
      .page-border > *:not(.doc-watermark-layer) {
        position: relative;
        z-index: 1;
      }
      table {
        border-collapse: collapse;
        width: 100%;
      }
      th, td {
        border: 1px solid #000;
        padding: ${isHalfPage ? "2px 2.5px" : "3.5px 4px"};
        font-size: ${isHalfPage ? "8px" : "9.5px"};
      }
      .header-grid {
        display: flex;
        border-bottom: 1px solid #000;
      }
      .header-seller {
        flex: 1.35;
        padding: ${isHalfPage ? "4px 8px" : "8px 10px"};
        border-right: 1px solid #000;
      }
      .seller-title {
        font-size: ${isHalfPage ? "14px" : "18px"};
        font-weight: 900;
        letter-spacing: -0.01em;
        margin: 0 0 2px 0;
        text-transform: uppercase;
      }
      .seller-sub {
        font-size: ${isHalfPage ? "8px" : "9.5px"};
        margin: 1px 0;
        color: #000;
      }
      .header-meta {
        flex: 1;
        display: flex;
        flex-direction: column;
      }
      .inv-title-bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: ${isHalfPage ? "3px 8px" : "5px 10px"};
        border-bottom: 1px solid #000;
        background: #f1f5f9;
      }
      .inv-word {
        font-size: ${isHalfPage ? "12px" : "14px"};
        font-weight: 900;
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .inv-number {
        font-size: ${isHalfPage ? "16px" : "20px"};
        font-weight: 900;
        font-family: monospace, sans-serif;
      }
      .inv-details-table {
        width: 100%;
        height: 100%;
      }
      .inv-details-table td {
        border: none;
        padding: ${isHalfPage ? "1.5px 8px" : "2.5px 10px"};
        font-size: ${isHalfPage ? "8px" : "9.5px"};
      }
      .buyer-box {
        border-bottom: 1px solid #000;
        padding: ${isHalfPage ? "4px 8px" : "6px 10px"};
        background: transparent;
      }
      .buyer-to {
        font-weight: 900;
        font-size: ${isHalfPage ? "10.5px" : "12px"};
      }
      .items-table {
        width: 100%;
        border-collapse: collapse;
      }
      .items-table th {
        background: #f1f5f9;
        font-weight: 900;
        text-align: center;
        font-size: ${isHalfPage ? "8px" : "9.5px"};
        padding: ${isHalfPage ? "2.5px 2px" : "4.5px 3px"};
        border: 1px solid #000;
        border-top: none;
        text-transform: uppercase;
      }
      .items-table td {
        padding: ${isHalfPage ? "2px 2.5px" : "3.5px 4px"};
        font-size: ${isHalfPage ? "8px" : "9.5px"};
        border: 1px solid #000;
      }
      /* Outer table edges collapse seamlessly into .page-border */
      .items-table th:first-child,
      .items-table td:first-child {
        border-left: none;
      }
      .items-table th:last-child,
      .items-table td:last-child {
        border-right: none;
      }
      /* Clean, balanced accounting bold line for Totals row */
      .items-table .totals-row td {
        font-weight: 900;
        background: #f8fafc;
        border-top: 2px solid #000 !important;
        border-bottom: 2px solid #000 !important;
        font-size: ${isHalfPage ? "8.5px" : "10px"};
        padding: ${isHalfPage ? "2.5px 3px" : "4px"};
      }
      .items-table .pending-bills-row td {
        border-top: none !important;
        border-bottom: none !important;
        padding: ${isHalfPage ? "2px 3px" : "3px 4px"};
      }
      .pending-bills-container {
        width: 100%;
        max-width: ${isHalfPage ? "340px" : "380px"};
        margin: 1.5px 0 0 0;
      }
      .pending-bills-title {
        font-size: ${isHalfPage ? "8px" : "9.5px"};
        font-weight: 900;
        letter-spacing: 0.2px;
        margin-bottom: 1.5px;
        color: #000;
        text-align: left;
      }
      .pending-bills-mini-table {
        width: 100%;
        border-collapse: collapse;
        font-size: ${isHalfPage ? "7.5px" : "8.5px"};
        line-height: 1.15;
      }
      .pending-bills-mini-table th {
        font-weight: 800;
        border-top: 1px solid #000 !important;
        border-bottom: 1px solid #000 !important;
        border-left: none !important;
        border-right: none !important;
        padding: 1px 2px;
        background: transparent !important;
        text-transform: none;
        font-size: ${isHalfPage ? "7.5px" : "8.5px"};
        color: #000;
      }
      .pending-bills-mini-table td {
        border: none !important;
        padding: 1px 2px;
        font-size: ${isHalfPage ? "7.5px" : "8.5px"};
        color: #000;
      }
      .pending-bills-mini-table .pending-total-row td {
        font-weight: 800;
        border-top: 1px solid #000 !important;
        border-bottom: 1px solid #000 !important;
        padding: 1.5px 2px;
        background: transparent !important;
      }
      .pending-bills-mini-table .pending-inc-row td {
        font-weight: 800;
        border-bottom: 1px solid #000 !important;
        padding: 1.5px 2px;
        background: transparent !important;
      }
      .bottom-section {
        display: flex;
        width: 100%;
        border-top: none;
        background: transparent;
      }
      .bottom-left {
        flex: 1.45;
        border-right: 1px solid #000;
        padding: ${isHalfPage ? "3px 6px" : "5px 8px"};
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }
      .bottom-right {
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }
      .gst-slab-table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: ${isHalfPage ? "2px" : "4px"};
      }
      .gst-slab-table th {
        background: #f1f5f9;
        font-weight: 900;
        font-size: ${isHalfPage ? "7.5px" : "9px"};
        padding: ${isHalfPage ? "1.5px 3px" : "2.5px 4px"};
        border: 1px solid #000;
        text-transform: uppercase;
      }
      .gst-slab-table td {
        font-size: ${isHalfPage ? "7.5px" : "9px"};
        padding: ${isHalfPage ? "1.5px 3px" : "2px 4px"};
        border: 1px solid #000;
      }
      .words-box {
        font-size: ${isHalfPage ? "8px" : "9.5px"};
        margin: ${isHalfPage ? "2px 0" : "4px 0"};
        line-height: 1.25;
      }
      .terms-box {
        font-size: ${isHalfPage ? "7.5px" : "8.5px"};
        margin-top: ${isHalfPage ? "2px" : "3px"};
        line-height: 1.25;
        color: #000;
      }
      .bank-box {
        font-size: ${isHalfPage ? "8px" : "9px"};
        margin-top: ${isHalfPage ? "2px" : "4px"};
        line-height: 1.25;
        font-family: monospace, sans-serif;
      }
      .calc-table {
        width: 100%;
        border-collapse: collapse;
      }
      .calc-table td {
        padding: ${isHalfPage ? "2px 6px" : "3.5px 8px"};
        font-size: ${isHalfPage ? "8.5px" : "10px"};
        border: 1px solid #000;
      }
      .calc-table tr:first-child td {
        border-top: none;
      }
      .calc-table tr td:first-child {
        border-left: none;
      }
      .calc-table tr td:last-child {
        border-right: none;
      }
      .calc-table .net-row td {
        font-size: ${isHalfPage ? "11px" : "13.5px"};
        font-weight: 900;
        border-top: 2px solid #000 !important;
        border-bottom: 2px solid #000 !important;
        background: #f1f5f9;
        padding: ${isHalfPage ? "3px 6px" : "5px 8px"};
      }
      .sign-box {
        padding: ${isHalfPage ? "3px 6px 2px" : "6px 8px 4px"};
        text-align: right;
        margin-top: auto;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        align-items: flex-end;
        min-height: ${isHalfPage ? "58px" : "86px"};
      }
      .sign-stamp-wrap {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        margin: 1px 0;
      }
      .sign-label {
        font-size: ${isHalfPage ? "8.5px" : "10.5px"};
        font-weight: 800;
        text-transform: uppercase;
      }
      .sign-line {
        font-size: ${isHalfPage ? "8px" : "9.5px"};
        font-weight: 700;
        border-top: 1px solid #000;
        display: inline-block;
        padding-top: 2px;
        align-self: flex-end;
      }
      ${themeCss}
    </style>
  </head>
  <body>
    <div class="page-container">
      <div class="page-border">
        <!-- Top Section -->
        <div>
          <!-- Header Section -->
          <div class="header-grid">
            <div class="header-seller">
              <div class="seller-title">${storeName}</div>
              <div class="seller-sub">${storeAddress}</div>
              <div class="seller-sub"><strong>MO. NO.:</strong> ${storeMobile} &bull; <strong>GSTIN:</strong> ${gstNo}</div>
            </div>
            <div class="header-meta">
              <div class="inv-title-bar">
                <span class="inv-word">Tax Invoice</span>
                <span class="inv-number">${billNumber}</span>
              </div>
              <table class="inv-details-table">
                <tr>
                  <td><strong>Inv Date</strong></td>
                  <td>: ${invDate}</td>
                </tr>
                <tr>
                  <td><strong>Mode</strong></td>
                  <td>: ${invMode}</td>
                </tr>
                <tr>
                  <td><strong>Due Date</strong></td>
                  <td>: ${options?.dueDate || invDate}</td>
                </tr>
                ${options?.salesman ? `
                <tr>
                  <td><strong>Salesman</strong></td>
                  <td>: ${options.salesman}</td>
                </tr>` : ""}
                ${options?.beat ? `
                <tr>
                  <td><strong>Beat</strong></td>
                  <td>: ${options.beat}</td>
                </tr>` : ""}
              </table>
            </div>
          </div>

          <!-- Buyer / Customer Box ("To,") -->
          <div class="buyer-box">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
              <div style="flex:1;">
                <div class="buyer-to">To, ${custName}</div>
                <div style="font-size:${isHalfPage ? "8px" : "9.5px"};margin-top:1.5px;line-height:1.3;">
                  <span><strong>Mobile:</strong> ${custMobile}</span>
                  ${options?.buyerGstin ? ` &bull; <span><strong>GSTIN:</strong> ${options.buyerGstin}</span>` : ""}
                  ${options?.buyerAddress ? ` &bull; <span><strong>Address:</strong> ${options.buyerAddress}</span>` : ""}
                  ${options?.vehicleNo ? ` &bull; <span><strong>Vehicle No:</strong> ${options.vehicleNo}</span>` : ""}
                  ${sale.notes ? ` &bull; <span><strong>Notes:</strong> ${sale.notes}</span>` : ""}
                </div>
              </div>
              <div style="text-align:right;min-width:${isHalfPage ? "120px" : "145px"};background:#f8fafc;border:1px solid #000;padding:${isHalfPage ? "2px 5px" : "4px 8px"};border-radius:2px;flex-shrink:0;">
                <div style="font-size:${isHalfPage ? "7.5px" : "9px"};font-weight:800;text-transform:uppercase;color:#333;letter-spacing:0.3px;">Party Balance</div>
                <div style="font-size:${isHalfPage ? "11px" : "13px"};font-weight:900;color:#000;">₹${partyClosingBal.toFixed(2)}</div>
                <div style="font-size:${isHalfPage ? "7px" : "8.5px"};color:#555;margin-top:1px;">
                  Prev: ₹${partyPrevBal.toFixed(2)} | Bill: ₹${finalTotal.toFixed(2)}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Middle Section: Line Items Grid -->
        <div style="flex: 1; display: flex; flex-direction: column;">
          <table class="items-table">
            <thead>
              <tr>
                <th style="width:3%;">Sr.</th>
                <th style="width:9%;">HSN Code</th>
                <th style="width:31%;">Description of Goods</th>
                <th style="width:6.5%;">MRP</th>
                <th style="width:5%;">Qty</th>
                <th style="width:7%;">Rate</th>
                <th style="width:5%;">Dis.%</th>
                <th style="width:8.5%;">Taxable</th>
                <th style="width:3.5%;">(%)</th>
                <th style="width:6%;">SGST</th>
                <th style="width:3.5%;">(%)</th>
                <th style="width:6%;">CGST</th>
                <th style="width:9%;">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
              ${emptyRowsHtml}
              ${pendingBillsRowHtml}
              <!-- Totals Row -->
              <tr class="totals-row">
                <td colspan="4" style="text-align:right;">Totals:</td>
                <td style="text-align:center;">${totalQty}</td>
                <td style="text-align:right;">${totalGross.toFixed(2)}</td>
                <td style="text-align:right;">${totalDiscountAmount > 0 ? totalDiscountAmount.toFixed(2) : "0.00"}</td>
                <td style="text-align:right;">${totalTaxable.toFixed(2)}</td>
                <td></td>
                <td style="text-align:right;">${totalSgst.toFixed(2)}</td>
                <td></td>
                <td style="text-align:right;">${totalCgst.toFixed(2)}</td>
                <td style="text-align:right;">${totalItemAmount.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Bottom Summary & Terms Section -->
        <div class="bottom-section">
          <!-- Bottom Left: GST slab, Words, Terms, Bank -->
          <div class="bottom-left">
            <table class="gst-slab-table">
              <thead>
                <tr>
                  <th>GST %</th>
                  <th>Taxable</th>
                  <th>SGST</th>
                  <th>CGST</th>
                  <th>IGST</th>
                </tr>
              </thead>
              <tbody>
                ${slabsHtml}
              </tbody>
            </table>

            <div class="words-box">
              <strong>Amount in Words:</strong> ${amountWords}
            </div>

            <div class="terms-box">
              ${termsHtml}
            </div>

            <div class="bank-box">
              <strong>BANK DETAIL:</strong> ${bankName} &bull; <strong>A/C:</strong> ${bankAcc} &bull; <strong>IFSC:</strong> ${bankIfsc}${bankBranch ? ` &bull; <strong>BRANCH:</strong> ${bankBranch}` : ""}
            </div>
          </div>

          <!-- Bottom Right: Balances & Grand Net Amount -->
          <div class="bottom-right">
            <table class="calc-table">
              <tr>
                <td>Prev. Balance:</td>
                <td style="text-align:right;font-weight:700;">₹${partyPrevBal.toFixed(2)}</td>
              </tr>
              <tr>
                <td>Bill Amount:</td>
                <td style="text-align:right;font-weight:700;">₹${finalTotal.toFixed(2)}</td>
              </tr>
              ${totalDiscountAmount > 0 ? `
              <tr>
                <td>Discount:</td>
                <td style="text-align:right;font-weight:700;">-₹${totalDiscountAmount.toFixed(2)}</td>
              </tr>` : ""}
              ${Math.abs(roundOff) > 0.001 ? `
              <tr>
                <td>Round Off:</td>
                <td style="text-align:right;">${roundOff > 0 ? `+${roundOff.toFixed(2)}` : roundOff.toFixed(2)}</td>
              </tr>` : ""}
              <tr class="net-row">
                <td>Net Bill Amount:</td>
                <td style="text-align:right;font-weight:900;">₹${finalTotal.toFixed(2)}</td>
              </tr>
              <tr style="background:#eff6ff;border-top:1.5px solid #000;">
                <td style="font-weight:800;color:#000;">Party Net Balance:</td>
                <td style="text-align:right;font-weight:900;font-size:${isHalfPage ? "10px" : "12px"};color:#000;">₹${partyClosingBal.toFixed(2)}</td>
              </tr>
            </table>

            <!-- Signatory Box -->
            <div class="sign-box">
              <div class="sign-label">For, ${storeName}</div>
              <div class="sign-stamp-wrap">
                ${shopStampHtml}
              </div>
              <div class="sign-line">Authorized Signatory</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </body>
</html>`;

  return html;
}

async function hydrateAgencyInvoiceOptions(
  sale: PosSale,
  options?: AgencyInvoicePrintOptions
): Promise<AgencyInvoicePrintOptions> {
  const effectiveOptions: AgencyInvoicePrintOptions = { ...(options || {}) };
  if (
    effectiveOptions.partyPreviousBalance === undefined &&
    effectiveOptions.customerBalance === undefined &&
    (sale.customer_id || sale.customer_mobile)
  ) {
    try {
      const supabase = requireClient();
      let q = supabase.from("customers").select("id, credit_balance").limit(1);
      if (sale.customer_id) {
        q = q.eq("id", sale.customer_id);
      } else if (sale.customer_mobile) {
        q = q.eq("mobile", sale.customer_mobile);
      }
      const { data } = await q.maybeSingle();
      if (data && data.credit_balance !== undefined && data.credit_balance !== null) {
        const bal = Number(data.credit_balance) || 0;
        effectiveOptions.partyPreviousBalance = bal;
        effectiveOptions.customerBalance = bal;
        const total = Number(sale.total_amount) || 0;
        effectiveOptions.partyClosingBalance =
          sale.payment_method === "credit" || sale.payment_status === "pending"
            ? bal + total
            : bal;
      }
    } catch (e) {
      console.warn("Could not auto-fetch customer party balance:", e);
    }
  }

  if (
    effectiveOptions.pendingBills === undefined &&
    effectiveOptions.includePendingBills !== false &&
    sale.customer_id
  ) {
    try {
      const pBills = await customerService.getPendingBills(sale.customer_id, sale.id);
      const filtered = pBills.filter(
        (b) => b.billNo && !b.billNo.toLowerCase().includes("opening")
      );
      if (filtered.length > 0) {
        effectiveOptions.pendingBills = filtered;
      }
    } catch (e) {
      console.warn("Could not auto-fetch customer pending bills for invoice print:", e);
    }
  }

  return effectiveOptions;
}

function triggerHtmlPrint(html: string, title: string): boolean {
  if (isMobileDevice()) {
    return executeMobilePrint(html, "", title) as unknown as boolean;
  }

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText =
    "position:fixed;left:0;top:0;width:100%;height:100vh;border:0;opacity:0;pointer-events:none;z-index:-1;";
  document.body.appendChild(iframe);

  const frameWindow = iframe.contentWindow;
  const frameDoc = iframe.contentDocument ?? frameWindow?.document;
  if (!frameDoc || !frameWindow) {
    document.body.removeChild(iframe);
    const win = window.open("", "_blank");
    if (!win) return false;
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
    return true;
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  const cleanup = () => {
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  };

  const doPrint = () => {
    frameWindow.focus();
    frameWindow.print();
    setTimeout(cleanup, 1200);
  };

  if (frameDoc.readyState === "complete") {
    requestAnimationFrame(doPrint);
  } else {
    iframe.onload = doPrint;
  }

  return true;
}

/**
 * Prints a B2B Agency / FMCG Wholesale GST Tax Invoice in A4 Portrait (Full or Half-A4).
 */
export async function printAgencyGstInvoice(
  sale: PosSale,
  options?: AgencyInvoicePrintOptions
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const effectiveOptions = await hydrateAgencyInvoiceOptions(sale, options);
  const html = generateAgencyInvoiceHtml(sale, effectiveOptions);
  if (isMobileDevice()) {
    return executeMobilePrint(html, "", `Agency-Invoice-${sale.bill_number}`);
  }
  return triggerHtmlPrint(html, `Agency-Invoice-${sale.bill_number}`);
}

/**
 * Prints multiple GST Tax Invoices packed 2 per A4 Portrait page (top half + dashed cut line + bottom half).
 */
export async function printAgencyGstInvoicesTwoPerA4(
  sales: PosSale[],
  options?: AgencyInvoicePrintOptions
): Promise<boolean> {
  if (typeof window === "undefined" || sales.length === 0) return false;

  const docs = await Promise.all(
    sales.map(async (sale) => {
      const effectiveOptions = await hydrateAgencyInvoiceOptions(sale, {
        ...options,
        printLayout: "half",
      });
      return generateAgencyInvoiceHtml(sale, effectiveOptions);
    })
  );

  // Use head/style from first invoice and pair all .page-container bodies 2 per A4 sheet
  const firstHtml = docs[0];
  const headMatch = firstHtml.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  const headInner = headMatch ? headMatch[1] : "";

  const containers = docs.map((docHtml) => {
    const bodyMatch = docHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    return bodyMatch ? bodyMatch[1] : "";
  });

  const pairedHtml: string[] = [];
  for (let i = 0; i < containers.length; i += 2) {
    const top = containers[i] || "";
    const bottom = containers[i + 1] || "";
    pairedHtml.push(
      `<div class="a4-sheet-pair">
        ${top}
        ${bottom ? `<div class="cut-divider"><span>✂ Cut Here (Half A4)</span></div>${bottom}` : ""}
      </div>`
    );
  }

  const combinedHtml = `<!DOCTYPE html>
<html>
  <head>${headInner}</head>
  <body>${pairedHtml.join("\n")}</body>
</html>`;

  if (isMobileDevice()) {
    return executeMobilePrint(combinedHtml, "", `Tax-Invoices-2PerA4-${sales.length}`);
  }
  return triggerHtmlPrint(combinedHtml, `Tax-Invoices-2PerA4-${sales.length}`);
}
