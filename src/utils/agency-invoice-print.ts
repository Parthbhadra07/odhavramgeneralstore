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

export interface AgencyInvoicePrintOptions {
  settings?: StoreSettings | null;
  customerBalance?: number;
  partyPreviousBalance?: number;
  partyClosingBalance?: number;
  pendingBills?: AgencyPendingBill[];
  includePendingBills?: boolean;
  printLayout?: "auto" | "half" | "full";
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

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Tax Invoice - ${billNumber}</title>
    <style>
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
        font-size: ${isHalfPage ? "8.5px" : "10px"};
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
