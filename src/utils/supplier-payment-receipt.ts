import { toast } from "sonner";
import type { Supplier, SupplierWithStats } from "@/types/erp";
import { APP_NAME } from "@/lib/constants";
import { formatDateOnly, formatPrice } from "@/utils/format";
import { printSystematicDocument } from "@/utils/document-print";
import { numberToIndianWords } from "@/utils/agency-invoice-print";
import { isMobileDevice, executeMobilePrint } from "@/utils/mobile-print";

export interface SupplierReceiptPaymentInput {
  id?: string;
  amount: number;
  payment_method?: string;
  reference_number?: string | null;
  notes?: string | null;
  payment_date?: string;
  purchase_bill_id?: string | null;
}

export interface SupplierReceiptMeta {
  receiptNo: string;
  paidBy: string;
  instrumentNo: string;
  billNo: string;
  billDate: string;
  remarks: string;
}

export type SupplierReceiptPartyInfo =
  | {
      name: string;
      mobile?: string | null;
      gst_number?: string | null;
      address?: string | null;
      outstanding_amount?: number;
    }
  | SupplierWithStats
  | null
  | undefined;

const cleanField = (val: string) => val.replace(/\|/g, " ").trim();

const escapeHtml = (val: string): string =>
  val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export function serializeSupplierReceiptReference(meta: {
  receiptNo?: string;
  billNo?: string;
}): string | null {
  const parts: string[] = [];
  if (meta.receiptNo?.trim()) parts.push(`Rcpt #${cleanField(meta.receiptNo)}`);
  if (meta.billNo?.trim()) parts.push(`Bill #${cleanField(meta.billNo)}`);
  return parts.length > 0 ? parts.join(" | ") : null;
}

export function serializeSupplierReceiptNotes(meta: SupplierReceiptMeta): string | null {
  const tokens: string[] = [];
  if (meta.receiptNo.trim()) tokens.push(`Rcpt:${cleanField(meta.receiptNo)}`);
  if (meta.paidBy.trim()) tokens.push(`PaidBy:${cleanField(meta.paidBy)}`);
  if (meta.instrumentNo.trim()) tokens.push(`ModeNo:${cleanField(meta.instrumentNo)}`);
  if (meta.billNo.trim()) tokens.push(`Bill:${cleanField(meta.billNo)}`);
  if (meta.billDate.trim()) tokens.push(`BillDate:${cleanField(meta.billDate)}`);
  if (meta.remarks.trim()) tokens.push(`Note:${cleanField(meta.remarks)}`);
  return tokens.length > 0 ? tokens.join(" | ") : null;
}

export function parseSupplierReceiptMeta(
  payment: Pick<SupplierReceiptPaymentInput, "reference_number" | "notes" | "payment_method">
): SupplierReceiptMeta {
  const notes = payment.notes || "";
  const ref = payment.reference_number || "";

  const extract = (key: string): string => {
    const match = notes.match(new RegExp(`(?:^|\\|\\s*)${key}:([^|]+)`));
    return match ? match[1].trim() : "";
  };

  let receiptNo = extract("Rcpt");
  if (!receiptNo) {
    const refRcpt = ref.match(/Rcpt\s*#\s*([^|]+)/i);
    if (refRcpt) receiptNo = refRcpt[1].trim();
  }

  let billNo = extract("Bill");
  if (!billNo) {
    const refBill = ref.match(/Bill\s*#\s*([^|]+)/i);
    if (refBill) billNo = refBill[1].trim();
  }

  const paidBy = extract("PaidBy") || APP_NAME;
  const instrumentNo =
    extract("ModeNo") ||
    (payment.payment_method === "cash"
      ? "Cash"
      : (payment.payment_method || "").toUpperCase());
  const billDate = extract("BillDate");

  let remarks = extract("Note");
  const hasStructuredTokens =
    /(?:^|\|\s*)(Rcpt|PaidBy|ModeNo|Bill|BillDate|Note):/.test(notes);
  if (!hasStructuredTokens && notes.trim()) {
    remarks = notes.trim();
  }

  return {
    receiptNo,
    paidBy,
    instrumentNo,
    billNo,
    billDate,
    remarks,
  };
}

function triggerReceiptHtmlPrint(html: string, title: string): boolean {
  if (typeof window === "undefined") return false;
  if (isMobileDevice()) {
    executeMobilePrint(html, "", title);
    return true;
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
 * Generates the exact decorative blue-framed Physical Agency Payment Receipt Slip HTML
 * used BOTH for the live preview iframe AND direct physical slip printing.
 */
export function buildPhysicalSupplierReceiptSlipBodyHtml(
  payment: SupplierReceiptPaymentInput,
  supplier: SupplierReceiptPartyInfo
): string {
  const meta = parseSupplierReceiptMeta(payment);
  const amountNum = Math.max(0, Number(payment.amount) || 0);
  const amountWords = amountNum > 0 ? numberToIndianWords(amountNum) : "—";
  const amountDisplay =
    amountNum > 0
      ? `${amountNum.toLocaleString("en-IN", { maximumFractionDigits: 2 })}/-`
      : "0/-";
  const supplierName = escapeHtml(supplier?.name || "SUPPLIER / AGENCY NAME");
  const supplierAddress = escapeHtml(
    supplier?.address || "Supplier address will appear here"
  );
  const supplierMobile = supplier?.mobile ? ` • Mob.: ${escapeHtml(supplier.mobile)}` : "";
  const receiptNo = escapeHtml(meta.receiptNo || "—");
  const dateDisplay = payment.payment_date
    ? escapeHtml(formatDateOnly(payment.payment_date))
    : "—";
  const paidBy = escapeHtml(meta.paidBy || APP_NAME);
  const instrumentNo = escapeHtml(
    meta.instrumentNo ||
      (payment.payment_method === "cash"
        ? "Cash"
        : (payment.payment_method || "CASH").toUpperCase())
  );
  const billNo = escapeHtml(meta.billNo || "On Account");
  const billDate = meta.billDate ? escapeHtml(formatDateOnly(meta.billDate)) : "—";
  const remarksHtml = meta.remarks
    ? `<div class="slip-remarks">Note: ${escapeHtml(meta.remarks)}</div>`
    : "";

  return `
    <div class="slip-outer">
      <div class="slip-inner">
        <div class="slip-header">
          <div class="slip-motto">|| PAYMENT RECEIPT VOUCHER ||</div>
          <div class="slip-agency">${supplierName}</div>
          <div class="slip-sub">${supplierAddress}${supplierMobile}</div>
        </div>

        <div class="slip-row slip-between">
          <div class="slip-field" style="flex:1;">
            <span class="slip-lbl">No. :</span>
            <span class="slip-val slip-mono">${receiptNo}</span>
          </div>
          <div class="slip-field" style="min-width:140px;justify-content:flex-end;">
            <span class="slip-lbl">Date :</span>
            <span class="slip-val slip-mono" style="text-align:center;min-width:85px;flex:0;">${dateDisplay}</span>
          </div>
        </div>

        <div class="slip-row">
          <span class="slip-lbl">Received with thanks from :</span>
          <span class="slip-val">${paidBy}</span>
        </div>

        <div class="slip-row">
          <span class="slip-lbl">Rupees :</span>
          <span class="slip-val" style="font-style:italic;">${escapeHtml(amountWords)}</span>
        </div>

        <div class="slip-row slip-between" style="align-items:center;padding-top:4px;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="slip-rs-lbl">Rs.</span>
            <div class="slip-rs-box">${escapeHtml(amountDisplay)}</div>
          </div>
          <div class="slip-field" style="flex:1;margin-left:14px;">
            <span class="slip-lbl">Cash/Cheque No. :</span>
            <span class="slip-val">${instrumentNo}</span>
          </div>
        </div>

        <div class="slip-row slip-between" style="padding-top:2px;">
          <div class="slip-field" style="flex:1;">
            <span class="slip-lbl">Bill No. :</span>
            <span class="slip-val slip-mono">${billNo}</span>
          </div>
          <div class="slip-field" style="min-width:140px;margin-left:14px;">
            <span class="slip-lbl">Date :</span>
            <span class="slip-val slip-mono" style="text-align:center;">${billDate}</span>
          </div>
        </div>

        <div class="slip-footer">
          <div>
            <div style="font-weight:700;">Subject to Realisation</div>
            ${remarksHtml}
          </div>
          <div style="text-align:right;">
            <div style="font-weight:800;">For ${supplierName}</div>
            <div class="slip-sign">Receiver's Signature</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

export const PHYSICAL_SLIP_STYLES = `
  .slip-outer {
    border: 3px solid #1e3a8a;
    border-radius: 6px;
    background: #ffffff;
    padding: 4px;
    max-width: 620px;
    margin: 0 auto;
    color: #1e3a8a;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
  }
  .slip-inner {
    border: 1px solid #1e3a8a;
    padding: 16px 18px;
  }
  .slip-header {
    text-align: center;
    border-bottom: 2px solid #1e3a8a;
    padding-bottom: 8px;
    margin-bottom: 12px;
  }
  .slip-motto {
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
    opacity: 0.85;
  }
  .slip-agency {
    font-size: 20px;
    font-weight: 900;
    text-transform: uppercase;
    letter-spacing: -0.01em;
    margin: 2px 0;
  }
  .slip-sub {
    font-size: 11px;
    opacity: 0.9;
  }
  .slip-row {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 10px;
    font-size: 13px;
  }
  .slip-between {
    justify-content: space-between;
  }
  .slip-field {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
  }
  .slip-lbl {
    font-weight: 700;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .slip-val {
    flex: 1;
    border-bottom: 1px dotted #1e3a8a;
    padding: 0 4px 1px;
    font-weight: 700;
    color: #be123c;
    min-width: 40px;
  }
  .slip-mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }
  .slip-rs-lbl {
    font-size: 16px;
    font-weight: 900;
  }
  .slip-rs-box {
    border: 2px solid #1e3a8a;
    background: #f8fafc;
    padding: 4px 14px;
    min-width: 118px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 18px;
    font-weight: 900;
    color: #be123c;
  }
  .slip-footer {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    margin-top: 18px;
    font-size: 11.5px;
  }
  .slip-remarks {
    font-size: 10.5px;
    color: #be123c;
    margin-top: 3px;
  }
  .slip-sign {
    margin-top: 22px;
    font-size: 10px;
    opacity: 0.75;
  }
`;

export function generatePhysicalSupplierReceiptSlipDocument(
  payment: SupplierReceiptPaymentInput,
  supplier: SupplierReceiptPartyInfo
): string {
  const meta = parseSupplierReceiptMeta(payment);
  const titleNo = meta.receiptNo || meta.billNo || "Receipt";
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Payment Receipt - ${escapeHtml(titleNo)}</title>
    <style>
      @page { size: A4 portrait; margin: 10mm; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      html, body { margin: 0; padding: 0; background: #fff; }
      ${PHYSICAL_SLIP_STYLES}
    </style>
  </head>
  <body>
    ${buildPhysicalSupplierReceiptSlipBodyHtml(payment, supplier)}
  </body>
</html>`;
}

export function printPhysicalSupplierReceiptSlip(
  payment: SupplierReceiptPaymentInput,
  supplier?: SupplierReceiptPartyInfo
): boolean {
  if (!supplier) {
    toast.error("Supplier details not found");
    return false;
  }
  const html = generatePhysicalSupplierReceiptSlipDocument(payment, supplier);
  return triggerReceiptHtmlPrint(html, `Supplier-Receipt-Slip-${supplier.name}`);
}

export function printSupplierPaymentReceipt(
  payment: SupplierReceiptPaymentInput,
  supplier?: SupplierReceiptPartyInfo,
  overrideRemainingBalance?: number
) {
  if (!supplier) {
    toast.error("Supplier details not found");
    return;
  }

  const parsed = parseSupplierReceiptMeta(payment);
  const receiptNo =
    parsed.receiptNo ||
    payment.reference_number ||
    `RCPT-SUPP-${Date.now().toString().slice(-6)}`;
  const payDate = payment.payment_date || new Date().toISOString().slice(0, 10);
  const balanceAfter =
    overrideRemainingBalance !== undefined
      ? Math.max(0, overrideRemainingBalance)
      : Math.max(0, Number(supplier.outstanding_amount ?? 0) - Number(payment.amount));
  const amountWords = numberToIndianWords(Number(payment.amount) || 0);

  printSystematicDocument({
    docTitle: "SUPPLIER PAYMENT RECEIPT / VOUCHER",
    docBadge: "ACCOUNTS PAYMENT RECEIPT",
    docNumber: receiptNo,
    docDate: formatDateOnly(payDate),
    partyTitle: "Agency / Supplier Details",
    partyDetails: {
      name: supplier.name,
      mobile: supplier.mobile || undefined,
      gstin: supplier.gst_number || undefined,
      address: supplier.address || undefined,
      extra: `Remaining Balance: ${formatPrice(balanceAfter)}`,
    },
    metadata: [
      { label: "Receipt No.", value: receiptNo },
      { label: "Payment Date", value: formatDateOnly(payDate) },
      { label: "Received With Thanks From", value: parsed.paidBy || APP_NAME },
      {
        label: "Cash / Cheque / UTR No.",
        value: parsed.instrumentNo || (payment.payment_method || "CASH").toUpperCase(),
      },
      ...(parsed.billNo
        ? [
            {
              label: "Against Bill No.",
              value: `${parsed.billNo}${parsed.billDate ? ` (${formatDateOnly(parsed.billDate)})` : ""}`,
            },
          ]
        : []),
      { label: "Updated Outstanding Due", value: formatPrice(balanceAfter) },
    ],
    columns: [
      { header: "#", width: "40px", align: "center" },
      { header: "Particulars", width: "48%", align: "left" },
      { header: "Cash / Cheque No.", width: "24%", align: "center" },
      { header: "Amount (Rs.)", width: "22%", align: "right" },
    ],
    rows: [
      {
        cells: [
          1,
          [
            `Paid by ${parsed.paidBy || APP_NAME}`,
            parsed.billNo ? `Against Bill #${parsed.billNo}` : "On-Account Ledger Settlement",
            parsed.remarks ? `Note: ${parsed.remarks}` : "",
          ]
            .filter(Boolean)
            .join(" — "),
          parsed.instrumentNo || (payment.payment_method || "cash").toUpperCase(),
          formatPrice(payment.amount),
        ],
      },
    ],
    summaryRows: [
      {
        label: "Amount in Words",
        value: amountWords,
      },
      {
        label: "Total Amount Paid (Rs.)",
        value: formatPrice(payment.amount),
        isBold: true,
        isHighlight: true,
      },
      {
        label: "Remaining Balance Due",
        value: formatPrice(balanceAfter),
      },
    ],
    notes: [
      "Subject to Realisation (for Cheque / Bank transfers).",
      "Payment recorded against wholesale supplier purchase account.",
      ...(parsed.remarks ? [`Remarks: ${parsed.remarks}`] : []),
    ],
    signatories: [
      `Paid By (${parsed.paidBy || APP_NAME})`,
      `For ${supplier.name} (Receiver Sign)`,
    ],
  });
}

/**
 * Prints BOTH receipt formats together cleanly on one A4 sheet:
 * Top: Decorative Agency Receipt Slip (matching Live Preview)
 * Bottom (after cut line): Formal Accounts Payment Voucher summary
 */
export function printSupplierPaymentBothReceipts(
  payment: SupplierReceiptPaymentInput,
  supplier?: SupplierReceiptPartyInfo,
  overrideRemainingBalance?: number
): boolean {
  if (!supplier) {
    toast.error("Supplier details not found");
    return false;
  }

  const parsed = parseSupplierReceiptMeta(payment);
  const receiptNo =
    parsed.receiptNo ||
    payment.reference_number ||
    `RCPT-SUPP-${Date.now().toString().slice(-6)}`;
  const payDate = payment.payment_date || new Date().toISOString().slice(0, 10);
  const balanceAfter =
    overrideRemainingBalance !== undefined
      ? Math.max(0, overrideRemainingBalance)
      : Math.max(0, Number(supplier.outstanding_amount ?? 0) - Number(payment.amount));
  const amountWords = numberToIndianWords(Number(payment.amount) || 0);
  const slipHtml = buildPhysicalSupplierReceiptSlipBodyHtml(payment, supplier);

  const combinedHtml = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Supplier Payment Receipts - ${escapeHtml(receiptNo)}</title>
    <style>
      @page { size: A4 portrait; margin: 8mm; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      html, body { margin: 0; padding: 0; background: #fff; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; }
      ${PHYSICAL_SLIP_STYLES}
      .cut-line {
        border-top: 1px dashed #64748b;
        margin: 14px auto;
        max-width: 620px;
        text-align: center;
        font-size: 9px;
        color: #475569;
      }
      .cut-line span {
        background: #fff;
        padding: 0 8px;
        position: relative;
        top: -6px;
      }
      .voucher-box {
        max-width: 620px;
        margin: 0 auto;
        border: 1.5px solid #0f172a;
        padding: 14px 16px;
        font-size: 11px;
      }
      .voucher-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-bottom: 1.5px solid #0f172a;
        padding-bottom: 6px;
        margin-bottom: 10px;
      }
      .voucher-title { font-size: 14px; font-weight: 900; text-transform: uppercase; }
      .voucher-meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; margin-bottom: 10px; }
      .voucher-tbl { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
      .voucher-tbl th, .voucher-tbl td { border: 1px solid #334155; padding: 5px 7px; font-size: 10.5px; }
      .voucher-tbl th { background: #f1f5f9; text-align: left; font-weight: 800; }
      .voucher-foot { display: flex; justify-content: space-between; margin-top: 22px; font-size: 10px; font-weight: 700; }
    </style>
  </head>
  <body>
    ${slipHtml}

    <div class="cut-line"><span>✂ Accounts Payment Voucher Copy ✂</span></div>

    <div class="voucher-box">
      <div class="voucher-head">
        <div>
          <div class="voucher-title">Supplier Payment Disbursement Voucher</div>
          <div style="font-size:10px;color:#475569;">${escapeHtml(APP_NAME)} — Accounts Copy</div>
        </div>
        <div style="text-align:right;font-family:monospace;font-weight:800;">
          <div>No: ${escapeHtml(receiptNo)}</div>
          <div style="font-size:10px;">Date: ${escapeHtml(formatDateOnly(payDate))}</div>
        </div>
      </div>

      <div class="voucher-meta">
        <div><strong>Supplier / Agency:</strong> ${escapeHtml(supplier.name)}</div>
        <div><strong>Paid By:</strong> ${escapeHtml(parsed.paidBy || APP_NAME)}</div>
        <div><strong>Cash / Cheque No.:</strong> ${escapeHtml(parsed.instrumentNo || (payment.payment_method || "cash").toUpperCase())}</div>
        <div><strong>Against Bill:</strong> ${escapeHtml(parsed.billNo ? `#${parsed.billNo}${parsed.billDate ? ` (${formatDateOnly(parsed.billDate)})` : ""}` : "On Account")}</div>
      </div>

      <table class="voucher-tbl">
        <thead>
          <tr>
            <th>Particulars</th>
            <th style="width:120px;text-align:center;">Mode / Ref</th>
            <th style="width:110px;text-align:right;">Amount Paid</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Payment towards ${escapeHtml(supplier.name)}${parsed.remarks ? ` (${escapeHtml(parsed.remarks)})` : ""}</td>
            <td style="text-align:center;">${escapeHtml(parsed.instrumentNo || (payment.payment_method || "cash").toUpperCase())}</td>
            <td style="text-align:right;font-weight:800;">${escapeHtml(formatPrice(payment.amount))}</td>
          </tr>
          <tr style="background:#f8fafc;font-weight:800;">
            <td colspan="2">Rupees: ${escapeHtml(amountWords)}</td>
            <td style="text-align:right;">${escapeHtml(formatPrice(payment.amount))}</td>
          </tr>
        </tbody>
      </table>

      <div style="display:flex;justify-content:space-between;font-size:10.5px;">
        <span><strong>Remaining Balance Due:</strong> ${escapeHtml(formatPrice(balanceAfter))}</span>
        <span>Subject to Realisation</span>
      </div>

      <div class="voucher-foot">
        <span style="border-top:1px solid #334155;padding-top:3px;">Authorized Signatory (${escapeHtml(parsed.paidBy || APP_NAME)})</span>
        <span style="border-top:1px solid #334155;padding-top:3px;">For ${escapeHtml(supplier.name)}</span>
      </div>
    </div>
  </body>
</html>`;

  return triggerReceiptHtmlPrint(combinedHtml, `Supplier-Both-Receipts-${receiptNo}`);
}
