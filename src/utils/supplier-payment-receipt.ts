import { toast } from "sonner";
import type { Supplier, SupplierWithStats } from "@/types/erp";
import { formatDate, formatPrice } from "@/utils/format";
import { printSystematicDocument } from "@/utils/document-print";

export interface SupplierReceiptPaymentInput {
  id?: string;
  amount: number;
  payment_method?: string;
  reference_number?: string | null;
  notes?: string | null;
  payment_date?: string;
}

export function printSupplierPaymentReceipt(
  payment: SupplierReceiptPaymentInput,
  supplier?: Pick<Supplier, "name" | "mobile" | "gst_number" | "address" | "outstanding_amount"> | SupplierWithStats | null,
  overrideRemainingBalance?: number
) {
  if (!supplier) {
    toast.error("Supplier details not found");
    return;
  }

  const receiptNo =
    payment.reference_number || `RCPT-SUPP-${Date.now().toString().slice(-6)}`;
  const payDate = payment.payment_date || new Date().toISOString().slice(0, 10);
  const balanceAfter =
    overrideRemainingBalance !== undefined
      ? Math.max(0, overrideRemainingBalance)
      : Math.max(0, Number(supplier.outstanding_amount ?? 0) - Number(payment.amount));

  printSystematicDocument({
    docTitle: "SUPPLIER PAYMENT DISBURSEMENT RECEIPT / VOUCHER",
    docBadge: "ACCOUNTS PAYMENT VOUCHER",
    docNumber: receiptNo,
    docDate: formatDate(payDate),
    partyTitle: "Supplier / Beneficiary Details",
    partyDetails: {
      name: supplier.name,
      mobile: supplier.mobile || undefined,
      gstin: supplier.gst_number || undefined,
      address: supplier.address || undefined,
      extra: `Remaining Balance: ${formatPrice(balanceAfter)}`,
    },
    metadata: [
      { label: "Receipt / Voucher #", value: receiptNo },
      { label: "Payment Date", value: formatDate(payDate) },
      { label: "Payment Mode", value: (payment.payment_method || "cash").toUpperCase() },
      { label: "Beneficiary Vendor", value: supplier.name },
      { label: "Updated Outstanding Due", value: formatPrice(balanceAfter) },
    ],
    columns: [
      { header: "#", width: "40px", align: "center" },
      { header: "Disbursement Particulars", width: "50%", align: "left" },
      { header: "Payment Mode", width: "20%", align: "center" },
      { header: "Amount Paid", width: "25%", align: "right" },
    ],
    rows: [
      {
        cells: [
          1,
          `Payment towards inward purchases ledger account${payment.notes ? ` (${payment.notes})` : ""}`,
          (payment.payment_method || "cash").toUpperCase(),
          formatPrice(payment.amount),
        ],
      },
    ],
    summaryRows: [
      {
        label: "Total Amount Disbursed",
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
      "Official disbursement receipt issued by Odhavram General Store accounts department.",
      "Payment disbursed and credited against wholesale inward purchases ledger.",
      payment.notes ? `Remarks: ${payment.notes}` : "Verified and recorded in accounting books.",
    ],
    signatories: [
      "Authorized Signatory (Odhavram Store)",
      "Receiver Signature (Supplier / Representative)",
    ],
  });
}
