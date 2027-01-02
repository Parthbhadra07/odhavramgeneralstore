"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  Pause,
  Play,
  Printer,
  ScanBarcode,
  Trash2,
  Tag,
  MessageCircle,
  Globe,
  Scale,
  User,
  Phone,
  ArrowRight,
  CheckCircle2,
  X,
  Banknote,
  FileEdit,
  Loader2,
  Search,
} from "lucide-react";
import { EditBillModal } from "@/components/admin/edit-bill-modal";
import { toast } from "sonner";
import { openWhatsAppShare, posBillWhatsAppMessage } from "@/utils/whatsapp";
import { Button } from "@/components/ui/button";
import { BarcodeScanner } from "@/components/erp/barcode-scanner";
import { ReceiptActions } from "@/components/erp/receipt-actions";
import { printReceipt } from "@/components/erp/receipt-print";
import { ProductDetailsLookupModal } from "@/components/erp/product-details-lookup-modal";
import { PosCreateOnlineAccountModal } from "@/components/erp/pos-create-online-account-modal";
import {
  PosLooseWeightModal,
  type LooseWeightConfirmResult,
  type LooseModalProduct,
  type LooseModalLot,
} from "@/components/erp/pos-loose-weight-modal";
import { OfflineStatusBanner } from "@/components/erp/offline-status-banner";
import { normalizeScannedBarcode } from "@/lib/barcode-scan-formats";
import {
  customerService,
  customerPriceService,
  inventoryService,
  posService,
  settingsService,
} from "@/services/erp";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { useAuth } from "@/hooks/use-auth";
import type { Customer, ErpProduct, PosCartLine, PosSale } from "@/types/erp";
import type { PosPaymentMethod } from "@/lib/erp/constants";
import { LOYALTY_POINTS_PER_100, POS_PAYMENT_LABELS } from "@/lib/erp/constants";
import { isValidMobile } from "@/utils/phone";
import { formatPrice } from "@/utils/format";
import { receiptFromPosSale } from "@/utils/receipt";
import {
  resolveReceiptWidth,
  setLocalReceiptWidth,
  RECEIPT_WIDTH_OPTIONS,
  type ReceiptWidth,
} from "@/utils/printer-prefs";
import { collectCurrentStorePrintPrefs } from "@/utils/barcode-printer-prefs";
import { lineItemInclusiveGst } from "@/utils/gst";

type InvoiceRow = {
  id: string;
  productId: string | null;
  name: string;
  hsn: string;
  unit: "pcs" | "pkt" | "box" | string;
  packMultiplier?: number;
  piecesPerPacket?: number;
  packetsPerBox?: number;
  packetSellingPrice?: number | null;
  boxSellingPrice?: number | null;
  baseRate?: number;
  quantity: number;
  rate: number;
  discountPercent: number;
  gstPercentage: number;
  barcode: string | null;
  lotId: string | null;
  isLoose?: boolean;
  isCustomerPrice?: boolean;
  manualRateOverride?: boolean;
};

function newRow(): InvoiceRow {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    productId: null,
    name: "",
    hsn: "",
    unit: "pcs",
    packMultiplier: 1,
    quantity: 1,
    rate: 0,
    discountPercent: 0,
    gstPercentage: 0,
    barcode: null,
    lotId: null,
    isLoose: false,
  };
}

function lineAmount(row: InvoiceRow) {
  const gross = row.quantity * row.rate;
  return Math.round(gross * (1 - (row.discountPercent || 0) / 100) * 100) / 100;
}

function cellClass(extra = "") {
  return `h-7 w-full border-0 bg-transparent px-1.5 text-sm outline-none focus:bg-amber-100 ${extra}`;
}

function focusCell(id: string) {
  const el = document.getElementById(id) as HTMLInputElement | null;
  if (!el) return;
  el.focus();
  el.select();
}

const CHECKOUT_PAY_OPTIONS: { id: PosPaymentMethod; label: string; key: string }[] = [
  { id: "cash", label: "Cash", key: "1" },
  { id: "upi", label: "Online", key: "2" },
  { id: "credit", label: "Credit", key: "3" },
];

export function PosInvoiceBilling() {
  const { settings } = useStoreSettings();
  const { profile } = useAuth();
  const [rows, setRows] = useState<InvoiceRow[]>([newRow()]);
  const [heldBills, setHeldBills] = useState<PosSale[]>([]);
  const [lastSale, setLastSale] = useState<PosSale | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>("cash");
  const [customerMobile, setCustomerMobile] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [showOnlineAccountModal, setShowOnlineAccountModal] = useState(false);
  const [loyaltyRedeem, setLoyaltyRedeem] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [roundOff, setRoundOff] = useState(true);
  const [received, setReceived] = useState(0);
  const [billNotes, setBillNotes] = useState("");
  const [processing, setProcessing] = useState(false);
  const [printWidth, setPrintWidth] = useState<ReceiptWidth>("80mm");
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<ErpProduct[]>([]);
  const [suggestIndex, setSuggestIndex] = useState(0);
  const [showSuggest, setShowSuggest] = useState(false);
  const [rowSuggestPos, setRowSuggestPos] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const [scanCode, setScanCode] = useState("");
  const [scanResults, setScanResults] = useState<ErpProduct[]>([]);
  const [scanSuggestIndex, setScanSuggestIndex] = useState(0);
  const [showScanSuggest, setShowScanSuggest] = useState(false);
  const [scanSearching, setScanSearching] = useState(false);
  const scanSearchSeqRef = useRef(0);
  const scanContainerRef = useRef<HTMLDivElement | null>(null);
  const tableWrapRef = useRef<HTMLDivElement | null>(null);
  const [showCameraScan, setShowCameraScan] = useState(false);
  const [showProductLookup, setShowProductLookup] = useState(false);
  const [productLookupTab, setProductLookupTab] = useState<"details" | "weight">("details");
  const [looseModalItem, setLooseModalItem] = useState<{
    product: LooseModalProduct;
    lot?: LooseModalLot;
    rowId?: string;
    initialWeight?: number;
  } | null>(null);
  const [checkoutStep, setCheckoutStep] = useState<"idle" | "payment" | "save">("idle");
  const [payOptionIndex, setPayOptionIndex] = useState(0);
  const [saveBillHighlight, setSaveBillHighlight] = useState(false);

  // Customer Prompt Modal States (Triggered on blank barcode Enter or checkout when customer details are missing)
  const [showCustomerPromptModal, setShowCustomerPromptModal] = useState(false);
  const [draftCustomerMobile, setDraftCustomerMobile] = useState("");
  const [draftCustomerName, setDraftCustomerName] = useState("");
  const [draftCustomerFound, setDraftCustomerFound] = useState<Customer | null>(null);
  const modalMobileInputRef = useRef<HTMLInputElement | null>(null);
  const modalNameInputRef = useRef<HTMLInputElement | null>(null);

  const completeSaleRef = useRef<(autoPrint?: boolean, method?: PosPaymentMethod) => Promise<void>>(
    async () => {}
  );
  const promptCheckoutRef = useRef<(options?: { skipCustomerCheck?: boolean }) => void>(() => {});
  const confirmPaymentRef = useRef<(index?: number) => void>(() => {});
  const holdBillRef = useRef<() => Promise<void>>(async () => {});
  const autoPrintSaleIdRef = useRef<string | null>(null);
  const itemInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const savePrintTimerRef = useRef<number | null>(null);
  const customerPricesMapRef = useRef<Map<string, number>>(new Map());
  const [lastScannedRowId, setLastScannedRowId] = useState<string | null>(null);
  const lastScannedRowIdRef = useRef<string | null>(null);
  const qtyReturnToScanRef = useRef(false);

  // Quick Edit POS Bill by Bill Number / Year / Last Digits (Alt+G / Ctrl+Shift+E)
  const [showEditLookupModal, setShowEditLookupModal] = useState(false);
  const [editBillDigits, setEditBillDigits] = useState("");
  const [editBillYear, setEditBillYear] = useState<string>("all");
  const [editBillSearching, setEditBillSearching] = useState(false);
  const [editBillMatches, setEditBillMatches] = useState<PosSale[]>([]);
  const [editBillMatchIndex, setEditBillMatchIndex] = useState(0);
  const [editBillError, setEditBillError] = useState("");
  const [editTargetSaleId, setEditTargetSaleId] = useState<string | null>(null);
  const editBillDigitsInputRef = useRef<HTMLInputElement | null>(null);

  const markLastScannedRow = useCallback((rowId: string | null) => {
    lastScannedRowIdRef.current = rowId;
    setLastScannedRowId(rowId);
  }, []);

  const filledLines = rows.filter((r) => r.productId);
  const grossSubtotal = filledLines.reduce((s, r) => s + r.rate * r.quantity, 0);
  const itemDiscounts = filledLines.reduce((s, r) => {
    const unitDiscount =
      Math.round(r.rate * ((r.discountPercent || 0) / 100) * 100) / 100;
    return s + unitDiscount * r.quantity;
  }, 0);
  const loyaltyEnabled = settings?.enable_loyalty_points !== false;
  const pointValue = Number(settings?.loyalty_point_value ?? 1.0);
  const loyaltyDiscountAmount = loyaltyEnabled ? Math.round(loyaltyRedeem * pointValue * 100) / 100 : 0;
  const totalItemDiscount = Math.round(itemDiscounts * 100) / 100;
  const totalAllDiscounts = Math.round((totalItemDiscount + discount + loyaltyDiscountAmount) * 100) / 100;
  const gstTotal = filledLines.reduce((s, r) => {
    const unitRate = r.rate * (1 - (r.discountPercent || 0) / 100);
    const gst = lineItemInclusiveGst(unitRate, r.quantity, r.gstPercentage);
    return s + gst.totalGst;
  }, 0);
  const rawTotal = Math.max(0, Math.round((grossSubtotal - totalAllDiscounts) * 100) / 100);
  const roundOffAmount = roundOff ? Math.round((Math.round(rawTotal) - rawTotal) * 100) / 100 : 0;
  const total = roundOff ? Math.round(rawTotal) : rawTotal;
  const balance = Math.round((received - total) * 100) / 100;
  const invoiceDate = useMemo(
    () =>
      new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(new Date()),
    []
  );

  const loadHeld = useCallback(() => {
    posService.getHeldBills().then(setHeldBills);
  }, []);

  useEffect(() => {
    loadHeld();
    settingsService.get().then((s) => setPrintWidth(resolveReceiptWidth(s.receipt_width)));
    requestAnimationFrame(() => scanInputRef.current?.focus());
  }, [loadHeld]);

  // Auto-load remembered customer prices when customer is selected/changed
  useEffect(() => {
    const custId = selectedCustomer?.id;
    if (!custId) {
      customerPricesMapRef.current = new Map();
      setRows((prev) =>
        prev.map((r) => {
          if (!r.productId || !r.isCustomerPrice || r.manualRateOverride) return r;
          const base = Number(r.baseRate ?? r.rate);
          let fallbackRate = base;
          if (r.unit === "pkt") {
            const pcs = Number(r.piecesPerPacket) > 1 ? Number(r.piecesPerPacket) : 1;
            fallbackRate = Number(r.packetSellingPrice) || base * pcs;
          } else if (r.unit === "box") {
            const pcs = Number(r.piecesPerPacket) > 1 ? Number(r.piecesPerPacket) : 1;
            const pkts = Number(r.packetsPerBox) || 1;
            fallbackRate = Number(r.boxSellingPrice) || base * pcs * pkts;
          }
          return { ...r, rate: Math.round(fallbackRate * 100) / 100, isCustomerPrice: false };
        })
      );
      return;
    }

    let active = true;
    customerPriceService
      .getCustomerPricesMap(custId)
      .then((priceMap) => {
        if (!active) return;
        customerPricesMapRef.current = priceMap;
        if (priceMap.size === 0) return;
        let updatedCount = 0;
        setRows((prev) =>
          prev.map((r) => {
            if (!r.productId || r.manualRateOverride) return r;
            const saved = customerPriceService.lookupRate(priceMap, r.productId, r.unit);
            if (saved === null || Math.abs(saved - r.rate) < 0.001) return r;
            updatedCount += 1;
            return { ...r, rate: saved, isCustomerPrice: true };
          })
        );
        if (updatedCount > 0) {
          toast.info(`Applied saved party rate for ${selectedCustomer.name}`, {
            id: "pos-party-rate",
          });
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedCustomer?.id, selectedCustomer?.name]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (showEditLookupModal) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setShowEditLookupModal(false);
          setTimeout(() => scanInputRef.current?.focus(), 50);
          return;
        }
        return;
      }

      if (showCustomerPromptModal) {
        if (e.key === "Escape") {
          e.preventDefault();
          setShowCustomerPromptModal(false);
          setTimeout(() => scanInputRef.current?.focus(), 50);
          return;
        }
        return;
      }

      if (checkoutStep === "payment") {
        if (e.key === "Escape") {
          e.preventDefault();
          setCheckoutStep("idle");
          return;
        }
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault();
          setPayOptionIndex((i) => (i + 1) % CHECKOUT_PAY_OPTIONS.length);
          return;
        }
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          e.preventDefault();
          setPayOptionIndex(
            (i) => (i - 1 + CHECKOUT_PAY_OPTIONS.length) % CHECKOUT_PAY_OPTIONS.length
          );
          return;
        }
        if (e.key === "1" || e.key === "2" || e.key === "3") {
          e.preventDefault();
          confirmPaymentRef.current(Number(e.key) - 1);
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          confirmPaymentRef.current();
          return;
        }
        return;
      }

      if (e.key === "F2") {
        e.preventDefault();
        e.stopPropagation();
        qtyReturnToScanRef.current = false;
        scanInputRef.current?.focus();
        scanInputRef.current?.select();
        return;
      }
      if (
        (e.altKey && (e.key === "g" || e.key === "G")) ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "e" || e.key === "E"))
      ) {
        e.preventDefault();
        e.stopPropagation();
        setEditBillDigits("");
        setEditBillYear("all");
        setEditBillMatches([]);
        setEditBillError("");
        setEditBillMatchIndex(0);
        setShowEditLookupModal(true);
        setTimeout(() => {
          editBillDigitsInputRef.current?.focus();
          editBillDigitsInputRef.current?.select();
        }, 40);
        return;
      }
      if (e.key === "F5") {
        e.preventDefault();
        e.stopPropagation();
        const target =
          rows.find((r) => r.id === (lastScannedRowIdRef.current || lastScannedRowId) && r.productId) ||
          filledLines[filledLines.length - 1];
        if (!target) {
          toast.info("Scan or add a product first");
          return;
        }
        setActiveRowId(target.id);
        qtyReturnToScanRef.current = true;
        requestAnimationFrame(() => focusCell(`qty-${target.id}`));
        return;
      }
      if (e.key === "F4") {
        e.preventDefault();
        e.stopPropagation();
        resetInvoice();
        toast.message("New invoice");
        return;
      }
      if (activeRowId) {
        if (e.altKey && (e.key === "p" || e.key === "P")) {
          e.preventDefault();
          e.stopPropagation();
          switchRowUnit(activeRowId, "pcs");
          toast.info("Switched to Pcs (1 pc)");
          return;
        }
        if (e.altKey && (e.key === "k" || e.key === "K")) {
          e.preventDefault();
          e.stopPropagation();
          switchRowUnit(activeRowId, "pkt");
          toast.info("Switched to Packet");
          return;
        }
        if (e.altKey && (e.key === "b" || e.key === "B")) {
          e.preventDefault();
          e.stopPropagation();
          switchRowUnit(activeRowId, "box");
          toast.info("Switched to Box");
          return;
        }
        if (e.altKey && (e.key === "u" || e.key === "U")) {
          e.preventDefault();
          e.stopPropagation();
          const target = rows.find((r) => r.id === activeRowId);
          if (target) {
            const hasPkt = Number(target.piecesPerPacket) > 1;
            const next = target.unit === "pcs" ? (hasPkt ? "pkt" : "box") : target.unit === "pkt" ? "box" : "pcs";
            switchRowUnit(activeRowId, next);
          }
          return;
        }
      }

      if (e.key === "F3") {
        e.preventDefault();
        e.stopPropagation();
        setProductLookupTab("details");
        setShowProductLookup(true);
        return;
      }
      if (e.key === "F7") {
        e.preventDefault();
        e.stopPropagation();
        setProductLookupTab("weight");
        setShowProductLookup(true);
        return;
      }
      if ((e.key === "F8" || e.key === "F9") && filledLines.length) {
        e.preventDefault();
        e.stopPropagation();
        promptCheckoutRef.current();
        return;
      }
      if (e.key === "F6" && filledLines.length) {
        e.preventDefault();
        e.stopPropagation();
        void holdBillRef.current();
        return;
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [filledLines, checkoutStep, showCustomerPromptModal, showEditLookupModal, activeRowId, rows, lastScannedRowId]);

  const openEditBillLookup = () => {
    setEditBillDigits("");
    setEditBillYear("all");
    setEditBillMatches([]);
    setEditBillError("");
    setEditBillMatchIndex(0);
    setShowEditLookupModal(true);
    setTimeout(() => {
      editBillDigitsInputRef.current?.focus();
      editBillDigitsInputRef.current?.select();
    }, 40);
  };

  const runLookupBill = async (queryText: string, yearOverride?: string) => {
    const digits = queryText.trim();
    const activeYear = yearOverride ?? editBillYear;
    if (!digits) {
      setEditBillError("Enter bill number, year-number (e.g. 2027-4), or last digits.");
      editBillDigitsInputRef.current?.focus();
      return;
    }
    setEditBillSearching(true);
    setEditBillError("");
    try {
      const found = await posService.findByBillSuffix(digits, { year: activeYear });
      if (found.length === 0) {
        setEditBillMatches([]);
        setEditBillError(
          `No completed bill matching "${digits}"${activeYear !== "all" ? ` in ${activeYear}` : ""} found.`
        );
        setTimeout(() => editBillDigitsInputRef.current?.select(), 30);
        return;
      }
      if (found.length === 1) {
        setShowEditLookupModal(false);
        setEditTargetSaleId(found[0].id);
        return;
      }
      setEditBillMatches(found);
      setEditBillMatchIndex(0);
    } catch (err) {
      setEditBillError(err instanceof Error ? err.message : "Could not search bills.");
    } finally {
      setEditBillSearching(false);
    }
  };

  const handleLookupBillByDigits = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await runLookupBill(editBillDigits);
  };

  const resetInvoice = () => {
    const fresh = newRow();
    setRows([fresh]);
    setDiscount(0);
    setLoyaltyRedeem(0);
    setReceived(0);
    setBillNotes("");
    setSelectedCustomer(null);
    setCustomerMobile("");
    setCustomerName("");
    setPaymentMethod("cash");
    setActiveRowId(fresh.id);
    markLastScannedRow(null);
    qtyReturnToScanRef.current = false;
    setShowSuggest(false);
    setRowSuggestPos(null);
    setScanCode("");
    setScanResults([]);
    setShowScanSuggest(false);
    setCheckoutStep("idle");
    setSaveBillHighlight(false);
    setShowCustomerPromptModal(false);
    setDraftCustomerMobile("");
    setDraftCustomerName("");
    setDraftCustomerFound(null);
    if (savePrintTimerRef.current) {
      window.clearTimeout(savePrintTimerRef.current);
      savePrintTimerRef.current = null;
    }
    requestAnimationFrame(() => scanInputRef.current?.focus());
  };

  const updateRow = (id: string, patch: Partial<InvoiceRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const switchRowUnit = (rowId: string, nextUnit: "pcs" | "pkt" | "box") => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const rawPcsPerPkt = Number(r.piecesPerPacket);
        const hasPacketTier = rawPcsPerPkt > 1;
        const piecesPerPkt = hasPacketTier ? rawPcsPerPkt : 1;
        const pktsPerBox = Number(r.packetsPerBox) || 1;
        const totalPcsInBox = hasPacketTier ? piecesPerPkt * pktsPerBox : pktsPerBox;
        const baseRate = Number(r.baseRate ?? r.rate);

        // If requested unit is packet but product has direct Pcs -> Box (e.g. Cadbury)
        if (nextUnit === "pkt" && !hasPacketTier) {
          toast.error("This product has no packet tier (Direct Pcs → Box)");
          return r;
        }

        let packMultiplier = 1;
        let rate = baseRate;
        if (nextUnit === "pkt") {
          packMultiplier = piecesPerPkt;
          rate = Number(r.packetSellingPrice) || (baseRate * piecesPerPkt);
        } else if (nextUnit === "box") {
          packMultiplier = totalPcsInBox;
          rate = Number(r.boxSellingPrice) || (baseRate * totalPcsInBox);
        }
        const savedPartyRate = customerPriceService.lookupRate(
          customerPricesMapRef.current,
          r.productId,
          nextUnit
        );
        const finalRate = savedPartyRate !== null ? savedPartyRate : Math.round(rate * 100) / 100;
        return {
          ...r,
          unit: nextUnit,
          packMultiplier,
          rate: finalRate,
          isCustomerPrice: savedPartyRate !== null,
          manualRateOverride: false,
        };
      })
    );
  };

  const handleRowQtyInput = (rowId: string, val: string) => {
    const trimmed = val.trim().toLowerCase();
    const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*([a-z]+)?$/);
    if (match) {
      const num = parseFloat(match[1]) || 1;
      const unitPart = match[2];
      if (unitPart) {
        if (unitPart.startsWith("p")) {
          switchRowUnit(rowId, "pcs");
        } else if (unitPart.startsWith("k")) {
          switchRowUnit(rowId, "pkt");
        } else if (unitPart.startsWith("b")) {
          switchRowUnit(rowId, "box");
        }
        updateRow(rowId, { quantity: num });
      } else {
        // Automatically calculate box or packets based on quantity entered in pieces
        setRows((prev) =>
          prev.map((r) => {
            if (r.id !== rowId) return r;
            const rawPcsPerPkt = Number(r.piecesPerPacket);
            const hasPacketTier = rawPcsPerPkt > 1;
            const piecesPerPkt = hasPacketTier ? rawPcsPerPkt : 1;
            const pktsPerBox = Number(r.packetsPerBox) || 1;
            const totalPcsInBox = hasPacketTier ? piecesPerPkt * pktsPerBox : pktsPerBox;
            const baseRate = Number(r.baseRate ?? r.rate);

            // If row is already set to pkt or box, treat num as quantity of that unit
            if (r.unit === "pkt" || r.unit === "box") {
              return { ...r, quantity: Math.max(1, num) };
            }

            // In pcs mode: auto-calculate boxes or packets
            if (r.isLoose) {
              return { ...r, quantity: Math.max(0.001, num) };
            }
            if (totalPcsInBox > 1 && num >= totalPcsInBox && num % totalPcsInBox === 0) {
              const boxes = num / totalPcsInBox;
              const rate = Number(r.boxSellingPrice) || (baseRate * totalPcsInBox);
              toast.info(`Auto-calculated: ${num} pcs = ${boxes} Box`);
              return {
                ...r,
                unit: "box",
                packMultiplier: totalPcsInBox,
                rate: Math.round(rate * 100) / 100,
                quantity: boxes,
              };
            }
            if (hasPacketTier && num >= piecesPerPkt && num % piecesPerPkt === 0) {
              const pkts = num / piecesPerPkt;
              const rate = Number(r.packetSellingPrice) || (baseRate * piecesPerPkt);
              toast.info(`Auto-calculated: ${num} pcs = ${pkts} Packet`);
              return {
                ...r,
                unit: "pkt",
                packMultiplier: piecesPerPkt,
                rate: Math.round(rate * 100) / 100,
                quantity: pkts,
              };
            }

            return { ...r, quantity: Math.max(1, num) };
          })
        );
      }
    } else {
      updateRow(rowId, { quantity: parseFloat(val) || 0 });
    }
  };

  const applyProduct = (
    rowId: string,
    product: ErpProduct,
    initialUnit: "pcs" | "pkt" | "box" = "pcs",
    initialMultiplier = 1
  ) => {
    if (product.stock <= 0) {
      toast.error(`${product.name} is out of stock`);
      return;
    }

    const isLoose = Boolean(
      product.is_loose ||
        product.unit?.toLowerCase() === "kg" ||
        product.unit?.toLowerCase() === "loose"
    );

    if (isLoose) {
      setShowSuggest(false);
      setSuggestions([]);
      setLooseModalItem({ product, lot: null, rowId });
      return;
    }
    const rawPcsPerPkt = Number(product.pieces_per_packet);
    const hasPacketTier = rawPcsPerPkt > 1;
    const piecesPerPkt = hasPacketTier ? rawPcsPerPkt : 1;
    const pktsPerBox = Number(product.packets_per_box) || 1;
    const totalPcsInBox = hasPacketTier ? piecesPerPkt * pktsPerBox : pktsPerBox;
    const baseRate = Number(product.selling_price ?? product.price);

    let unit = initialUnit;
    if (unit === "pkt" && !hasPacketTier) unit = "pcs";
    let packMultiplier = 1;
    let rate = baseRate;
    if (unit === "pkt") {
      packMultiplier = piecesPerPkt;
      rate = Number(product.packet_selling_price) || (baseRate * piecesPerPkt);
    } else if (unit === "box") {
      packMultiplier = totalPcsInBox;
      rate = Number(product.box_selling_price) || (baseRate * totalPcsInBox);
    }
    const savedPartyRate = customerPriceService.lookupRate(
      customerPricesMapRef.current,
      product.id,
      unit
    );
    const isPartyRate = savedPartyRate !== null;
    if (isPartyRate) {
      rate = savedPartyRate;
    }

    setRows((prev) => {
      const next = prev.map((r) =>
        r.id === rowId
          ? {
              ...r,
              productId: product.id,
              name: product.name,
              hsn: product.hsn_code ?? "",
              unit,
              packMultiplier,
              piecesPerPacket: piecesPerPkt,
              packetsPerBox: pktsPerBox,
              packetSellingPrice: product.packet_selling_price ?? null,
              boxSellingPrice: product.box_selling_price ?? null,
              baseRate,
              quantity: initialMultiplier || r.quantity || 1,
              rate,
              isCustomerPrice: isPartyRate,
              manualRateOverride: false,
              discountPercent: Number(product.discount_percent ?? 0),
              gstPercentage: Number(product.gst_percentage ?? 0),
              barcode: product.barcode,
              lotId: null,
            }
          : r
      );
      if (next.every((r) => r.productId)) next.push(newRow());
      return next;
    });
    markLastScannedRow(rowId);
    setShowSuggest(false);
    setSuggestions([]);
    setRowSuggestPos(null);
  };

  const addResolvedProductToRows = useCallback(
    (
      product: ErpProduct,
      lot: { id: string; barcode: string; current_stock: number; selling_price: number | null } | null,
      options?: {
        multiplier?: number;
        targetUnit?: "pcs" | "pkt" | "box";
        resolvedUnit?: "pcs" | "pkt" | "box";
        clearRowId?: string;
        keepScanFocus?: boolean;
      }
    ) => {
      let multiplier = options?.multiplier ?? 1;
      const targetUnit = options?.targetUnit;
      const stock = lot ? lot.current_stock : product.stock;
      if (stock <= 0) {
        toast.error(`${product.name} is out of stock`);
        return false;
      }

      const isLoose = Boolean(
        product.is_loose ||
          product.unit?.toLowerCase() === "kg" ||
          product.unit?.toLowerCase() === "loose"
      );

      if (isLoose) {
        setLooseModalItem({
          product,
          lot: lot
            ? {
                id: lot.id,
                barcode: lot.barcode,
                current_stock: lot.current_stock,
                selling_price: lot.selling_price,
              }
            : null,
          rowId: options?.clearRowId,
        });
        setShowSuggest(false);
        setSuggestions([]);
        setRowSuggestPos(null);
        setScanResults([]);
        setShowScanSuggest(false);
        setScanCode("");
        return true;
      }

      const rawPcsPerPkt = Number(product.pieces_per_packet);
      const hasPacketTier = rawPcsPerPkt > 1;
      const piecesPerPkt = hasPacketTier ? rawPcsPerPkt : 1;
      const pktsPerBox = Number(product.packets_per_box) || 1;
      const totalPcsInBox = hasPacketTier ? piecesPerPkt * pktsPerBox : pktsPerBox;
      const baseRate = Number(lot?.selling_price ?? product.selling_price ?? product.price);

      let unit: "pcs" | "pkt" | "box" = targetUnit || options?.resolvedUnit || "pcs";
      if (unit === "pkt" && !hasPacketTier) unit = "pcs";
      let packMultiplier = 1;
      let rate = baseRate;

      // Auto-calculate packet or box from scan multiplier if no unit explicitly specified
      if (!targetUnit && unit === "pcs") {
        if (totalPcsInBox > 1 && multiplier >= totalPcsInBox && multiplier % totalPcsInBox === 0) {
          unit = "box";
          packMultiplier = totalPcsInBox;
          rate = Number(product.box_selling_price) || baseRate * totalPcsInBox;
          multiplier = multiplier / totalPcsInBox;
          toast.info(`Auto-calculated: ${multiplier} Box`);
        } else if (hasPacketTier && multiplier >= piecesPerPkt && multiplier % piecesPerPkt === 0) {
          unit = "pkt";
          packMultiplier = piecesPerPkt;
          rate = Number(product.packet_selling_price) || baseRate * piecesPerPkt;
          multiplier = multiplier / piecesPerPkt;
          toast.info(`Auto-calculated: ${multiplier} Packet`);
        }
      }

      if (unit === "pkt") {
        packMultiplier = piecesPerPkt;
        rate = Number(product.packet_selling_price) || baseRate * piecesPerPkt;
      } else if (unit === "box") {
        packMultiplier = totalPcsInBox;
        rate = Number(product.box_selling_price) || baseRate * totalPcsInBox;
      }

      const savedScanPartyRate = customerPriceService.lookupRate(
        customerPricesMapRef.current,
        product.id,
        unit
      );
      const isScanPartyRate = savedScanPartyRate !== null;
      if (isScanPartyRate) {
        rate = savedScanPartyRate;
      }

      const lotId = lot?.id ?? null;
      const barcode = lot?.barcode ?? product.barcode;
      const fallbackNewRow = newRow();
      let affectedRowId: string | null = null;

      setRows((prev) => {
        const existing = prev.find(
          (r) => r.productId === product.id && (r.lotId ?? null) === lotId && r.unit === unit
        );
        if (existing) {
          affectedRowId = existing.id;
          const totalExistingPieces = existing.quantity * (existing.packMultiplier || 1);
          const newTotalPieces = totalExistingPieces + multiplier * packMultiplier;
          if (newTotalPieces > stock) {
            toast.error("Not enough stock");
            return prev;
          }

          // If existing row is in loose pcs, check if repeated scanning reaches packet or box
          if (existing.unit === "pcs") {
            if (totalPcsInBox > 1 && newTotalPieces >= totalPcsInBox && newTotalPieces % totalPcsInBox === 0) {
              const boxes = newTotalPieces / totalPcsInBox;
              const boxRate = Number(existing.boxSellingPrice) || baseRate * totalPcsInBox;
              toast.info(`Auto-calculated: ${newTotalPieces} pcs = ${boxes} Box`);
              let next = prev.map((r) =>
                r.id === existing.id
                  ? {
                      ...r,
                      unit: "box" as const,
                      packMultiplier: totalPcsInBox,
                      rate: Math.round(boxRate * 100) / 100,
                      quantity: boxes,
                    }
                  : r
              );
              if (options?.clearRowId && options.clearRowId !== existing.id) {
                next = next.map((r) => (r.id === options.clearRowId ? { ...newRow(), id: r.id } : r));
              }
              return next;
            }
            if (hasPacketTier && newTotalPieces >= piecesPerPkt && newTotalPieces % piecesPerPkt === 0) {
              const pkts = newTotalPieces / piecesPerPkt;
              const pktRate = Number(existing.packetSellingPrice) || baseRate * piecesPerPkt;
              toast.info(`Auto-calculated: ${newTotalPieces} pcs = ${pkts} Packet`);
              let next = prev.map((r) =>
                r.id === existing.id
                  ? {
                      ...r,
                      unit: "pkt" as const,
                      packMultiplier: piecesPerPkt,
                      rate: Math.round(pktRate * 100) / 100,
                      quantity: pkts,
                    }
                  : r
              );
              if (options?.clearRowId && options.clearRowId !== existing.id) {
                next = next.map((r) => (r.id === options.clearRowId ? { ...newRow(), id: r.id } : r));
              }
              return next;
            }
          }

          let next = prev.map((r) =>
            r.id === existing.id ? { ...r, quantity: r.quantity + multiplier } : r
          );
          if (options?.clearRowId && options.clearRowId !== existing.id) {
            next = next.map((r) =>
              r.id === options.clearRowId ? { ...newRow(), id: r.id } : r
            );
          }
          return next;
        }

        const filled: Omit<InvoiceRow, "id"> = {
          productId: product.id,
          name: product.name,
          hsn: product.hsn_code ?? "",
          unit,
          packMultiplier,
          piecesPerPacket: piecesPerPkt,
          packetsPerBox: pktsPerBox,
          packetSellingPrice: product.packet_selling_price ?? null,
          boxSellingPrice: product.box_selling_price ?? null,
          baseRate,
          quantity: multiplier,
          rate,
          isCustomerPrice: isScanPartyRate,
          manualRateOverride: false,
          discountPercent: Number(product.discount_percent ?? 0),
          gstPercentage: Number(product.gst_percentage ?? 0),
          barcode,
          lotId,
        };

        const targetId =
          options?.clearRowId && prev.some((r) => r.id === options.clearRowId && !r.productId)
            ? options.clearRowId
            : prev.find((r) => !r.productId)?.id;

        affectedRowId = targetId ?? fallbackNewRow.id;

        let next = targetId
          ? prev.map((r) => (r.id === targetId ? { ...r, ...filled } : r))
          : [...prev, { ...fallbackNewRow, ...filled }];

        if (next.every((r) => r.productId)) next = [...next, newRow()];
        return next;
      });

      queueMicrotask(() => {
        if (affectedRowId) {
          markLastScannedRow(affectedRowId);
          document.getElementById(`invoice-row-${affectedRowId}`)?.scrollIntoView({
            block: "nearest",
          });
        }
      });

      const unitSuffix = unit === "pcs" ? "" : ` [${unit.toUpperCase()}]`;
      toast.success(`Added: ${product.name}${unitSuffix}`, { id: "pos-scan-added" });
      setShowSuggest(false);
      setSuggestions([]);
      setRowSuggestPos(null);
      setScanResults([]);
      setShowScanSuggest(false);
      setScanCode("");
      if (options?.keepScanFocus) {
        requestAnimationFrame(() => scanInputRef.current?.focus());
      }
      return true;
    },
    [markLastScannedRow]
  );

  const addProductFromScan = useCallback(
    async (
      rawBarcode: string,
      options?: {
        keepScanFocus?: boolean;
        clearRowId?: string;
        exactBarcodeOnly?: boolean;
        promptPickOnMultiple?: boolean;
      }
    ) => {
      let code = normalizeScannedBarcode(rawBarcode);
      if (!code) return false;

      let multiplier = 1;
      let targetUnit: "pcs" | "pkt" | "box" | undefined = undefined;
      const starMatch = code.match(/^(\d+)([pkb])?\s*\*\s*(.+)$/i);
      if (starMatch) {
        multiplier = parseInt(starMatch[1], 10) || 1;
        if (starMatch[2]) {
          const u = starMatch[2].toLowerCase();
          if (u === "p") targetUnit = "pcs";
          else if (u === "k") targetUnit = "pkt";
          else if (u === "b") targetUnit = "box";
        }
        code = starMatch[3].trim();
      }

      try {
        const resolved = await inventoryService.resolveByBarcode(code);
        if (resolved?.product) {
          return addResolvedProductToRows(
            resolved.product,
            resolved.lot
              ? {
                  id: resolved.lot.id,
                  barcode: resolved.lot.barcode,
                  current_stock: resolved.lot.current_stock,
                  selling_price: resolved.lot.selling_price,
                }
              : null,
            {
              multiplier,
              targetUnit,
              resolvedUnit: (resolved as { unit?: "pcs" | "pkt" | "box" }).unit,
              clearRowId: options?.clearRowId,
              keepScanFocus: options?.keepScanFocus,
            }
          );
        }

        if (options?.exactBarcodeOnly) {
          toast.error("Product not found for this barcode");
          return false;
        }

        const matches = await inventoryService.listProducts({ search: code });
        if (!matches.length) {
          toast.error(`No product found for "${code}"`);
          return false;
        }

        if (options?.promptPickOnMultiple && matches.length > 1) {
          setScanResults(matches.slice(0, 12));
          setScanSuggestIndex(0);
          setShowScanSuggest(true);
          return "pick" as const;
        }

        return addResolvedProductToRows(matches[0], null, {
          multiplier,
          targetUnit,
          clearRowId: options?.clearRowId,
          keepScanFocus: options?.keepScanFocus,
        });
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Product lookup failed");
        return false;
      }
    },
    [addResolvedProductToRows]
  );

  // Live product name autocomplete on the top Barcode / Product Name input
  useEffect(() => {
    const raw = scanCode.trim();
    if (!raw) {
      setScanResults([]);
      setShowScanSuggest(false);
      setScanSearching(false);
      return;
    }
    const starMatch = raw.match(/^(\d+)([pkb])?\s*\*\s*(.*)$/i);
    const searchTerm = (starMatch ? starMatch[3] : raw).trim();
    if (searchTerm.length < 2) {
      setScanResults([]);
      setShowScanSuggest(false);
      setScanSearching(false);
      return;
    }

    const seq = ++scanSearchSeqRef.current;
    // Wait slightly longer for long pure-numeric strings so instant barcode scanner Enter fires without extra query
    const looksLikeBarcode = /^\d{7,}$/.test(searchTerm);
    const delay = looksLikeBarcode ? 340 : 170;

    const timer = window.setTimeout(() => {
      setScanSearching(true);
      inventoryService
        .listProducts({ search: searchTerm })
        .then((res) => {
          if (scanSearchSeqRef.current !== seq) return;
          const sliced = res.slice(0, 12);
          setScanResults(sliced);
          setScanSuggestIndex(0);
          setShowScanSuggest(true);
        })
        .catch(() => {
          if (scanSearchSeqRef.current === seq) {
            setScanResults([]);
          }
        })
        .finally(() => {
          if (scanSearchSeqRef.current === seq) {
            setScanSearching(false);
          }
        });
    }, delay);

    return () => window.clearTimeout(timer);
  }, [scanCode]);

  // Close top search dropdown on outside click
  useEffect(() => {
    if (!showScanSuggest) return;
    const onDown = (e: MouseEvent) => {
      if (scanContainerRef.current && !scanContainerRef.current.contains(e.target as Node)) {
        setShowScanSuggest(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [showScanSuggest]);

  const updateRowSuggestPos = useCallback((rowId: string) => {
    const el = itemInputRefs.current[rowId];
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setRowSuggestPos({
      top: Math.min(rect.bottom + 2, window.innerHeight - 250),
      left: rect.left,
      width: Math.min(Math.max(rect.width, 320), window.innerWidth - rect.left - 16),
    });
  }, []);

  const searchItems = async (rowId: string, query: string) => {
    updateRow(rowId, { name: query, productId: null });
    setActiveRowId(rowId);
    let searchTerm = query.trim();
    if (!searchTerm) {
      setSuggestions([]);
      setShowSuggest(false);
      setRowSuggestPos(null);
      return;
    }
    const starMatch = searchTerm.match(/^(\d+)([pkb])?\s*\*\s*(.+)$/i);
    if (starMatch) {
      searchTerm = starMatch[3].trim();
    }
    if (!searchTerm) {
      setSuggestions([]);
      setShowSuggest(false);
      setRowSuggestPos(null);
      return;
    }
    updateRowSuggestPos(rowId);
    const products = await inventoryService.listProducts({ search: searchTerm });
    setSuggestions(products.slice(0, 12));
    setSuggestIndex(0);
    setShowSuggest(true);
    requestAnimationFrame(() => updateRowSuggestPos(rowId));
  };

  const toCartLines = (): PosCartLine[] =>
    filledLines.map((r) => ({
      productId: r.productId as string,
      lotId: r.lotId,
      name: r.name,
      barcode: r.barcode,
      rate: r.rate,
      unit: (r.unit === "pkt" || r.unit === "box" ? r.unit : "pcs") as "pcs" | "pkt" | "box",
      packMultiplier: r.packMultiplier || 1,
      piecesPerPacket: r.piecesPerPacket,
      packetsPerBox: r.packetsPerBox,
      packetSellingPrice: r.packetSellingPrice,
      boxSellingPrice: r.boxSellingPrice,
      discountPercent: r.discountPercent || 0,
      gstPercentage: r.gstPercentage,
      quantity: r.quantity,
      isLoose: r.isLoose,
    }));

  const completeSale = async (autoPrint = false, method?: PosPaymentMethod) => {
    const lines = toCartLines();
    if (!lines.length) {
      toast.error("Add at least one item");
      return;
    }
    const pay = method ?? paymentMethod;
    if (pay === "credit") {
      if (!customerMobile.trim()) {
        toast.error("Enter customer mobile for credit sale");
        setCheckoutStep("payment");
        setSaveBillHighlight(false);
        return;
      }
      if (selectedCustomer?.is_credit_blocked) {
        toast.error(`Customer '${selectedCustomer.name}' is blocked from credit purchases.`);
        setCheckoutStep("payment");
        setSaveBillHighlight(false);
        return;
      }
      const limit = Number(selectedCustomer?.credit_limit || 0);
      const curBal = Number(selectedCustomer?.credit_balance || 0);
      if (limit > 0) {
        if (curBal >= limit) {
          toast.error(
            `Credit limit exceeded for '${selectedCustomer?.name || customerName}'! Limit: ₹${limit.toFixed(2)}, Outstanding: ₹${curBal.toFixed(2)}. Cannot create credit bill.`
          );
          setCheckoutStep("payment");
          setSaveBillHighlight(false);
          return;
        } else if (curBal + total > limit) {
          const allowed = Math.max(0, limit - curBal);
          toast.error(
            `Credit limit exceeded for '${selectedCustomer?.name || customerName}'! Limit: ₹${limit.toFixed(2)}, Outstanding: ₹${curBal.toFixed(2)}, Allowed: ₹${allowed.toFixed(2)}. Bill requires ₹${total.toFixed(2)}.`
          );
          setCheckoutStep("payment");
          setSaveBillHighlight(false);
          return;
        }
      }
    }
    setProcessing(true);
    try {
      const sale = await posService.createSale({
        lines,
        paymentMethod: pay,
        customerId: selectedCustomer?.id,
        customerName: customerName.trim() || undefined,
        customerMobile: customerMobile.trim() || undefined,
        discount,
        loyaltyPointsRedeemed: loyaltyEnabled && loyaltyRedeem > 0 ? loyaltyRedeem : undefined,
        notes: billNotes.trim() || undefined,
        roundOff,
      });
      setLastSale(sale);
      if (autoPrint) autoPrintSaleIdRef.current = sale.id;
      const custMobile = customerMobile.trim() || selectedCustomer?.mobile;
      toast.success(`Invoice ${sale.bill_number} saved`, {
        action: custMobile
          ? {
              label: "WhatsApp Bill",
              onClick: () =>
                openWhatsAppShare(
                  posBillWhatsAppMessage({
                    billNumber: sale.bill_number,
                    totalAmount: sale.total_amount,
                    customerName: sale.customer_name,
                    paymentMethod: sale.payment_method,
                    itemsCount: sale.pos_sale_items?.length ?? lines.length,
                    discount: sale.discount,
                  }),
                  custMobile
                ),
            }
          : undefined,
      });
      resetInvoice();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Sale failed");
      setCheckoutStep("idle");
      setSaveBillHighlight(false);
    } finally {
      setProcessing(false);
    }
  };

  completeSaleRef.current = completeSale;

  const promptCheckout = (options?: { skipCustomerCheck?: boolean }) => {
    if (!filledLines.length) {
      toast.error("Add at least one item");
      return;
    }
    if (processing) return;

    // Check if customer details are already filled (selected customer, mobile, or name)
    const hasCustomer = Boolean(
      selectedCustomer ||
      customerMobile.trim() ||
      customerName.trim()
    );

    // If customer details are missing and not explicitly skipped, pop up modal to fill details
    if (!hasCustomer && !options?.skipCustomerCheck) {
      setDraftCustomerMobile("");
      setDraftCustomerName("");
      setDraftCustomerFound(null);
      setShowCustomerPromptModal(true);
      setTimeout(() => {
        modalMobileInputRef.current?.focus();
        modalMobileInputRef.current?.select();
      }, 60);
      return;
    }

    setPayOptionIndex(0);
    setCheckoutStep("payment");
    setSaveBillHighlight(false);
  };

  promptCheckoutRef.current = promptCheckout;

  const lookupDraftCustomer = async (mobileVal: string) => {
    const mob = mobileVal.trim();
    if (mob.length !== 10) return;
    try {
      const found = await customerService.findForPos({ mobile: mob });
      if (found) {
        setDraftCustomerFound(found);
        setDraftCustomerName(found.name);
        toast.success(`Party matched: ${found.name}`);
      } else {
        setDraftCustomerFound(null);
      }
    } catch {
      // ignore
    }
  };

  const handleConfirmCounterSale = () => {
    setShowCustomerPromptModal(false);
    toast.info("Proceeding as Cash Counter Sale");
    promptCheckout({ skipCustomerCheck: true });
  };

  const handleConfirmCustomerDetails = async () => {
    const mob = draftCustomerMobile.trim();
    const name = draftCustomerName.trim();

    if (mob && !isValidMobile(mob)) {
      toast.error("Enter a valid 10-digit mobile number, or press Enter on blank for Counter Sale");
      return;
    }

    if (draftCustomerFound) {
      setSelectedCustomer(draftCustomerFound);
      setCustomerName(draftCustomerFound.name);
      setCustomerMobile(draftCustomerFound.mobile);
    } else if (mob || name) {
      setCustomerMobile(mob);
      setCustomerName(name || "Customer");
      try {
        const found = await customerService.findForPos({ mobile: mob, name });
        if (found) {
          setSelectedCustomer(found);
          setCustomerName(found.name);
        }
      } catch {
        // ignore
      }
    }

    setShowCustomerPromptModal(false);
    promptCheckout({ skipCustomerCheck: true });
  };

  const confirmPayment = (index = payOptionIndex) => {
    const option = CHECKOUT_PAY_OPTIONS[index] ?? CHECKOUT_PAY_OPTIONS[0];
    setPaymentMethod(option.id);
    setPayOptionIndex(index);
    if (option.id === "credit") {
      if (!customerMobile.trim()) {
        toast.error("Enter customer mobile for credit sale");
        return;
      }
      if (selectedCustomer?.is_credit_blocked) {
        toast.error(`Customer '${selectedCustomer.name}' is blocked from credit purchases.`);
        return;
      }
      const limit = Number(selectedCustomer?.credit_limit || 0);
      const curBal = Number(selectedCustomer?.credit_balance || 0);
      if (limit > 0) {
        if (curBal >= limit) {
          toast.error(
            `Credit limit reached for '${selectedCustomer?.name || customerName}'! Limit: ₹${limit.toFixed(2)}, Due: ₹${curBal.toFixed(2)}.`
          );
          return;
        } else if (curBal + total > limit) {
          const allowed = Math.max(0, limit - curBal);
          toast.error(
            `Credit limit exceeded! Limit: ₹${limit.toFixed(2)}, Allowed: ₹${allowed.toFixed(2)}. Bill: ₹${total.toFixed(2)}.`
          );
          return;
        }
      }
    }
    setCheckoutStep("save");
    setSaveBillHighlight(true);
    if (savePrintTimerRef.current) window.clearTimeout(savePrintTimerRef.current);
    savePrintTimerRef.current = window.setTimeout(() => {
      void completeSaleRef.current(true, option.id);
    }, 400);
  };

  confirmPaymentRef.current = confirmPayment;

  useEffect(() => {
    if (!lastSale || lastSale.id !== autoPrintSaleIdRef.current) return;
    autoPrintSaleIdRef.current = null;
    const timer = window.setTimeout(() => {
      const printed = printReceipt("pos-invoice-receipt", printWidth);
      if (!printed) toast.error("Could not print — use Print below");
    }, 450);
    return () => window.clearTimeout(timer);
  }, [lastSale, printWidth]);

  const holdBill = async () => {
    const lines = toCartLines();
    if (!lines.length) return;
    setProcessing(true);
    try {
      await posService.holdBill({
        lines,
        customerName: customerName || "Held Invoice",
        customerMobile: customerMobile.trim() || undefined,
        customerId: selectedCustomer?.id,
        notes: "Held invoice",
      });
      toast.success("Invoice held");
      resetInvoice();
      loadHeld();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to hold");
    } finally {
      setProcessing(false);
    }
  };

  holdBillRef.current = holdBill;

  const lookupCustomer = async () => {
    const mobile = customerMobile.trim();
    const name = customerName.trim();
    if (!mobile && !name) {
      setSelectedCustomer(null);
      return;
    }
    if (mobile && !isValidMobile(mobile)) {
      toast.error("Enter a valid 10-digit mobile number");
      return;
    }
    try {
      const found = await customerService.findForPos({ mobile, name });
      if (found) {
        setSelectedCustomer(found);
        setCustomerName(found.name);
        setCustomerMobile(found.mobile);
        toast.success(`Party: ${found.name}`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Customer lookup failed");
    }
  };

  const resumeHeld = async (saleId: string) => {
    try {
      const sale = await posService.getById(saleId);
      if (!sale?.pos_sale_items) return;
      const restored = sale.pos_sale_items.map((i) => ({
        id: `${i.product_id}-${Math.random().toString(36).slice(2, 6)}`,
        productId: i.product_id,
        name: i.product_name,
        hsn: "",
        unit: "pcs",
        quantity: i.quantity,
        rate: Number(i.rate),
        discountPercent: 0,
        gstPercentage: Number(i.gst_percentage),
        barcode: i.barcode,
        lotId: (i as { lot_id?: string }).lot_id ?? null,
      }));
      setRows([...restored, newRow()]);
      setCustomerName(sale.customer_name ?? "");
      setCustomerMobile(sale.customer_mobile ?? "");
      await posService.resumeBill(saleId);
      loadHeld();
      toast.success("Invoice resumed");
    } catch {
      toast.error("Could not resume invoice");
    }
  };

  const handleRowQtyKeyDown = (row: InvoiceRow, e: KeyboardEvent<HTMLInputElement>) => {
    setActiveRowId(row.id);
    if (e.key === "ArrowUp" || e.key === "+") {
      e.preventDefault();
      updateRow(row.id, {
        quantity: row.isLoose
          ? Math.round(((row.quantity || 0) + 0.25) * 1000) / 1000
          : (row.quantity || 0) + 1,
      });
      return;
    }
    if (e.key === "ArrowDown" || e.key === "-") {
      e.preventDefault();
      updateRow(row.id, {
        quantity: row.isLoose
          ? Math.max(0.001, Math.round(((row.quantity || 1) - 0.25) * 1000) / 1000)
          : Math.max(1, (row.quantity || 1) - 1),
      });
      return;
    }
    if ((e.key === "p" || e.key === "P") && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      switchRowUnit(row.id, "pcs");
      toast.info("Switched to Pcs (1 pc)");
      return;
    }
    if ((e.key === "k" || e.key === "K") && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      switchRowUnit(row.id, "pkt");
      toast.info("Switched to Packet");
      return;
    }
    if ((e.key === "b" || e.key === "B") && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      switchRowUnit(row.id, "box");
      toast.info("Switched to Box");
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (qtyReturnToScanRef.current) {
        qtyReturnToScanRef.current = false;
        scanInputRef.current?.focus();
        scanInputRef.current?.select();
        return;
      }
      focusCell(`rate-${row.id}`);
    }
  };

  const handleItemKey = (row: InvoiceRow, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && (!showSuggest || !suggestions.length || activeRowId !== row.id)) {
      e.preventDefault();
      const typed = row.name.trim();
      if (!typed) {
        if (filledLines.length) promptCheckoutRef.current();
        return;
      }
      if (/^[0-9A-Za-z._-]{6,}$/.test(typed)) {
        void addProductFromScan(typed, { clearRowId: row.id, exactBarcodeOnly: true }).then(
          () => focusCell(`qty-${row.id}`)
        );
      } else {
        focusCell(`qty-${row.id}`);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSuggestIndex((i) => Math.min(suggestions.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSuggestIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = suggestions[suggestIndex];
      if (pick) {
        let multiplier = 1;
        let targetUnit: "pcs" | "pkt" | "box" = "pcs";
        const starMatch = row.name.match(/^(\d+)([pkb])?\s*\*\s*(.+)$/i);
        if (starMatch) {
          multiplier = parseInt(starMatch[1], 10) || 1;
          if (starMatch[2]) {
            const u = starMatch[2].toLowerCase();
            if (u === "p") targetUnit = "pcs";
            else if (u === "k") targetUnit = "pkt";
            else if (u === "b") targetUnit = "box";
          }
        }
        applyProduct(row.id, pick, targetUnit, multiplier);
        requestAnimationFrame(() => focusCell(`qty-${row.id}`));
      }
    } else if (e.key === "Escape") {
      setShowSuggest(false);
    }
  };

  const lastScannedRow =
    rows.find((r) => r.id === (lastScannedRowId || lastScannedRowIdRef.current) && r.productId) ||
    filledLines[filledLines.length - 1] ||
    null;

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-xl border border-slate-700 bg-white shadow-sm ${
        lastSale ? "lg:min-h-[calc(100dvh-7.6rem)]" : "lg:h-[calc(100dvh-7.6rem)]"
      }`}
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 bg-[#1a365d] px-4 py-1.5 text-white">
        <div className="flex items-center gap-3">
          <div>
            <h1 className="text-base sm:text-lg font-semibold tracking-wide">Sales Invoice</h1>
            <p className="hidden sm:block text-[11px] text-slate-300">
              F2 Scan · F5 Last Qty · Alt+G Edit Bill · F3 Details · F4 New · F6 Hold · F8/F9 Pay
            </p>
          </div>
          <OfflineStatusBanner compact />
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-sm">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={openEditBillLookup}
            className="border-sky-300/70 bg-sky-500/20 text-sky-100 hover:bg-sky-500/35 hover:text-white font-semibold text-xs gap-1"
            title="Enter last bill digits to open & edit a past bill (Alt+G)"
          >
            <FileEdit className="h-3.5 w-3.5 text-sky-200" />
            Edit Bill (Alt+G)
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowProductLookup(true)}
            className="border-amber-400 bg-amber-400/20 text-amber-200 hover:bg-amber-400/30 hover:text-white font-semibold text-xs gap-1"
          >
            <Tag className="h-3.5 w-3.5 text-amber-300" />
            Check Details (F3)
          </Button>
          <div className="flex items-center gap-1.5 rounded bg-slate-800/90 px-2 py-1 border border-slate-600">
            <span className="text-[11px] font-medium text-slate-300">Roll:</span>
            <select
              value={printWidth}
              onChange={(e) => {
                const next = e.target.value as ReceiptWidth;
                setPrintWidth(next);
                setLocalReceiptWidth(next);
                void settingsService
                  .update({
                    receipt_width: next,
                    print_prefs: collectCurrentStorePrintPrefs({ receiptWidth: next }),
                  })
                  .catch(() => {});
              }}
              className="h-6 rounded border border-slate-500 bg-slate-900 px-1.5 text-xs font-semibold text-white focus:border-amber-400 focus:outline-none"
              aria-label="Thermal roll paper width"
            >
              {RECEIPT_WIDTH_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.shortLabel}
                </option>
              ))}
            </select>
          </div>
          <div>
            <p className="text-[10px] uppercase text-slate-300">Invoice No.</p>
            <div className="flex items-center gap-1.5">
              <p className="font-mono font-semibold">{lastSale?.bill_number ?? "Auto"}</p>
              {lastSale && (
                <button
                  type="button"
                  title="WhatsApp Bill to Customer"
                  onClick={() =>
                    openWhatsAppShare(
                      posBillWhatsAppMessage({
                        billNumber: lastSale.bill_number,
                        totalAmount: lastSale.total_amount,
                        customerName: lastSale.customer_name,
                        paymentMethod: lastSale.payment_method,
                        itemsCount: lastSale.pos_sale_items?.length,
                        discount: lastSale.discount,
                      }),
                      lastSale.customer_mobile ?? undefined
                    )
                  }
                  className="rounded p-1 text-green-300 hover:bg-green-800/50 hover:text-white transition"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
          <div>
            <p className="text-[10px] uppercase text-slate-300">Date</p>
            <p className="font-semibold">{invoiceDate}</p>
          </div>
        </div>
      </header>

      <div className="grid shrink-0 gap-2 border-b bg-slate-50 px-3 sm:px-4 py-1.5 sm:grid-cols-2 lg:grid-cols-12 items-end">
        <div ref={scanContainerRef} className="relative text-xs font-medium text-slate-600 sm:col-span-2 lg:col-span-5">
          <div className="flex items-center justify-between">
            <span>Barcode or Product Name (F2)</span>
            <span className="hidden sm:inline text-[10px] font-normal text-slate-400">
              Tip: type name or <code className="font-mono text-slate-500">5*name</code>
            </span>
          </div>
          <div className="mt-0.5 flex flex-col sm:flex-row gap-1.5">
            <div className="relative w-full sm:flex-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                ref={scanInputRef}
                value={scanCode}
                onFocus={() => {
                  if (scanResults.length > 0 && scanCode.trim()) setShowScanSuggest(true);
                }}
                onChange={(e) => setScanCode(e.target.value)}
                onKeyDown={(e) => {
                  const rawVal = scanCode.trim() || e.currentTarget.value.trim();

                  if (showScanSuggest && scanResults.length > 0) {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      e.stopPropagation();
                      setScanSuggestIndex((i) => Math.min(scanResults.length - 1, i + 1));
                      return;
                    }
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      e.stopPropagation();
                      setScanSuggestIndex((i) => Math.max(0, i - 1));
                      return;
                    }
                    if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      setShowScanSuggest(false);
                      return;
                    }
                  }

                  if (!rawVal && lastScannedRow) {
                    if (e.key === "+" || e.key === "=") {
                      e.preventDefault();
                      e.stopPropagation();
                      const step = lastScannedRow.isLoose ? 0.25 : 1;
                      const nextQty = lastScannedRow.isLoose
                        ? Math.round(((lastScannedRow.quantity || 0) + step) * 1000) / 1000
                        : (lastScannedRow.quantity || 0) + step;
                      updateRow(lastScannedRow.id, { quantity: nextQty });
                      toast.success(`${lastScannedRow.name} Qty: ${nextQty}`, { id: "pos-quick-qty" });
                      return;
                    }
                    if (e.key === "-") {
                      e.preventDefault();
                      e.stopPropagation();
                      const minQty = lastScannedRow.isLoose ? 0.25 : 1;
                      const step = lastScannedRow.isLoose ? 0.25 : 1;
                      const nextQty = lastScannedRow.isLoose
                        ? Math.max(minQty, Math.round(((lastScannedRow.quantity || 1) - step) * 1000) / 1000)
                        : Math.max(minQty, (lastScannedRow.quantity || 1) - step);
                      updateRow(lastScannedRow.id, { quantity: nextQty });
                      toast.success(`${lastScannedRow.name} Qty: ${nextQty}`, { id: "pos-quick-qty" });
                      return;
                    }
                    if (e.key === "*") {
                      e.preventDefault();
                      e.stopPropagation();
                      setActiveRowId(lastScannedRow.id);
                      qtyReturnToScanRef.current = true;
                      requestAnimationFrame(() => focusCell(`qty-${lastScannedRow.id}`));
                      return;
                    }
                  }
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (rawVal) {
                    const starMatch = rawVal.match(/^(\d+)([pkb])?\s*\*\s*(.+)$/i);
                    const queryOnly = (starMatch ? starMatch[3] : rawVal).trim();
                    const picked =
                      showScanSuggest && scanResults.length > 0 && !/^\d{6,}$/.test(queryOnly)
                        ? scanResults[scanSuggestIndex]
                        : null;

                    if (picked) {
                      let mult = 1;
                      let tUnit: "pcs" | "pkt" | "box" | undefined;
                      if (starMatch) {
                        mult = parseInt(starMatch[1], 10) || 1;
                        const u = starMatch[2]?.toLowerCase();
                        if (u === "p") tUnit = "pcs";
                        else if (u === "k") tUnit = "pkt";
                        else if (u === "b") tUnit = "box";
                      }
                      addResolvedProductToRows(picked, null, {
                        multiplier: mult,
                        targetUnit: tUnit,
                        keepScanFocus: true,
                      });
                      return;
                    }

                    void addProductFromScan(rawVal, {
                      keepScanFocus: true,
                      promptPickOnMultiple: true,
                    });
                    return;
                  }
                  if (filledLines.length) promptCheckoutRef.current();
                }}
                placeholder="Scan barcode OR search product by name..."
                className="h-8 w-full rounded border border-slate-300 bg-white pl-7 pr-7 text-sm focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400"
              />
              {scanCode && (
                <button
                  type="button"
                  onClick={() => {
                    setScanCode("");
                    setScanResults([]);
                    setShowScanSuggest(false);
                    scanInputRef.current?.focus();
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title="Clear search"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}

              {showScanSuggest && scanCode.trim().length >= 2 && (
                <div className="absolute left-0 top-full z-50 mt-1 w-full min-w-[20rem] sm:min-w-[28rem] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
                  <div className="flex items-center justify-between border-b bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-500">
                    <span>
                      {scanSearching
                        ? "Searching products..."
                        : scanResults.length > 0
                        ? `${scanResults.length} matching item${scanResults.length === 1 ? "" : "s"}`
                        : "No matches"}
                    </span>
                    <span className="font-normal text-slate-400">↑/↓ select · Enter add · Esc close</span>
                  </div>
                  {!scanSearching && scanResults.length === 0 ? (
                    <div className="px-3 py-3 text-xs text-slate-500">
                      No product found matching &ldquo;{scanCode.trim()}&rdquo;. Check spelling or try another word.
                    </div>
                  ) : (
                  <ul className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {scanResults.map((p, i) => {
                      const outOfStock = Number(p.stock) <= 0;
                      const isLooseItem = Boolean(
                        p.is_loose || p.unit?.toLowerCase() === "kg" || p.unit?.toLowerCase() === "loose"
                      );
                      return (
                        <li key={p.id}>
                          <button
                            id={`pos-scan-opt-${i}`}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onMouseEnter={() => setScanSuggestIndex(i)}
                            onClick={() => {
                              const starMatch = scanCode.trim().match(/^(\d+)([pkb])?\s*\*\s*(.+)$/i);
                              let mult = 1;
                              let tUnit: "pcs" | "pkt" | "box" | undefined;
                              if (starMatch) {
                                mult = parseInt(starMatch[1], 10) || 1;
                                const u = starMatch[2]?.toLowerCase();
                                if (u === "p") tUnit = "pcs";
                                else if (u === "k") tUnit = "pkt";
                                else if (u === "b") tUnit = "box";
                              }
                              addResolvedProductToRows(p, null, {
                                multiplier: mult,
                                targetUnit: tUnit,
                                keepScanFocus: true,
                              });
                            }}
                            className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition ${
                              i === scanSuggestIndex ? "bg-amber-50" : "hover:bg-slate-50"
                            } ${outOfStock ? "opacity-55" : ""}`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-sm font-semibold text-slate-900">
                                  {p.name}
                                </span>
                                {isLooseItem && (
                                  <span className="shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                                    Loose
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                {p.barcode && <span className="font-mono">#{p.barcode}</span>}
                                {p.brand && <span>· {p.brand}</span>}
                                <span
                                  className={`font-semibold ${
                                    outOfStock ? "text-rose-600" : "text-emerald-700"
                                  }`}
                                >
                                  · {outOfStock ? "Out of stock" : `Stock: ${p.stock} ${p.unit || "pcs"}`}
                                </span>
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="text-sm font-bold text-[#1a365d]">
                                {formatPrice(p.selling_price ?? p.price)}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                {isLooseItem ? "per kg" : `per ${p.unit || "pc"}`}
                              </p>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  )}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1 overflow-x-auto scrollbar-none whitespace-nowrap">
              <Button
                type="button"
                size="sm"
                variant={showCameraScan ? "primary" : "outline"}
                className="h-8 shrink-0 px-2 text-xs"
                onClick={() => setShowCameraScan((s) => !s)}
              >
                <ScanBarcode className="mr-1 h-3.5 w-3.5" />
                {showCameraScan ? "Hide" : "Camera"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 shrink-0 border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-100 font-semibold text-xs gap-1 px-2"
                onClick={() => {
                  setProductLookupTab("details");
                  setShowProductLookup(true);
                }}
                title="Product Details & Pricing Check (F3)"
              >
                <Tag className="h-3.5 w-3.5 text-blue-600" />
                <span>Details</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 shrink-0 border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 font-semibold text-xs gap-1 px-2"
                onClick={() => {
                  setProductLookupTab("weight");
                  setShowProductLookup(true);
                }}
                title="Weigh loose item & scale calculation (F7)"
              >
                <Scale className="h-3.5 w-3.5 text-emerald-600" />
                <span>Weight</span>
              </Button>
            </div>
          </div>
        </div>
        <label className="text-xs font-medium text-slate-600 lg:col-span-2">
          Party / Customer
          <input
            value={customerName}
            onChange={(e) => {
              setCustomerName(e.target.value);
              setSelectedCustomer(null);
            }}
            onBlur={() => void lookupCustomer()}
            placeholder="Name"
            className="mt-0.5 h-8 w-full rounded border border-slate-300 bg-white px-2 text-sm focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400"
          />
        </label>
        <label className="text-xs font-medium text-slate-600 lg:col-span-2">
          Mobile
          <input
            value={customerMobile}
            onChange={(e) => {
              setCustomerMobile(e.target.value);
              setSelectedCustomer(null);
            }}
            onBlur={() => void lookupCustomer()}
            placeholder="10-digit mobile"
            className="mt-0.5 h-8 w-full rounded border border-slate-300 bg-white px-2 text-sm focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400"
          />
        </label>
        <label className="text-xs font-medium text-slate-600 lg:col-span-3">
          Narration
          <input
            value={billNotes}
            onChange={(e) => setBillNotes(e.target.value)}
            placeholder="Optional notes"
            className="mt-0.5 h-8 w-full rounded border border-slate-300 bg-white px-2 text-sm focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400"
          />
        </label>
      </div>
      {showCameraScan && (
        <div className="border-b bg-white px-4 py-3">
          <BarcodeScanner
            defaultMode="keyboard"
            onScan={(code) => {
              void addProductFromScan(code, { keepScanFocus: true });
            }}
            onClose={() => setShowCameraScan(false)}
          />
        </div>
      )}
      {selectedCustomer ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-amber-50 px-4 py-1.5 text-xs text-amber-900">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>Linked: <strong>{selectedCustomer.name}</strong> · Points {selectedCustomer.loyalty_points}</span>
            {selectedCustomer.credit_balance > 0 && (
              <span className="font-semibold text-amber-800">
                · Credit due {formatPrice(selectedCustomer.credit_balance)}
              </span>
            )}
            {Number(selectedCustomer.credit_limit || 0) > 0 && (
              <span className="font-semibold text-indigo-850">
                · Limit {formatPrice(selectedCustomer.credit_limit)}
              </span>
            )}
            {selectedCustomer.is_credit_blocked && (
              <span className="rounded bg-rose-100 px-1.5 py-0.5 font-bold text-rose-700">
                ⛔ Credit Blocked
              </span>
            )}
            {!selectedCustomer.is_credit_blocked &&
              Number(selectedCustomer.credit_limit || 0) > 0 &&
              Number(selectedCustomer.credit_balance || 0) >= Number(selectedCustomer.credit_limit) && (
                <span className="rounded bg-rose-100 px-1.5 py-0.5 font-bold text-rose-700">
                  ⚠️ Credit Limit Reached
                </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {selectedCustomer.user_id ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                🟢 Online Store Member
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setShowOnlineAccountModal(true)}
                className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-300 hover:bg-emerald-50"
              >
                <Globe className="h-3 w-3" />
                + Create Online Account
              </button>
            )}
          </div>
        </div>
      ) : customerMobile.trim().length === 10 ? (
        <div className="flex items-center justify-between border-b bg-slate-50 px-4 py-1 text-xs text-slate-600">
          <span>Party mobile entered</span>
          <button
            type="button"
            onClick={() => setShowOnlineAccountModal(true)}
            className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-300 hover:bg-emerald-50"
          >
            <Globe className="h-3 w-3" />
            + Create Online Account
          </button>
        </div>
      ) : null}

      {lastScannedRow && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/70 px-3 sm:px-4 py-1.5 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="rounded bg-amber-200/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-950 shrink-0">
              LAST ITEM
            </span>
            <span className="truncate font-semibold text-slate-900">
              {lastScannedRow.name}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const step = lastScannedRow.isLoose ? 0.25 : 1;
                const minQty = lastScannedRow.isLoose ? 0.25 : 1;
                const nextQty = lastScannedRow.isLoose
                  ? Math.max(minQty, Math.round(((lastScannedRow.quantity || 1) - step) * 1000) / 1000)
                  : Math.max(minQty, (lastScannedRow.quantity || 1) - step);
                updateRow(lastScannedRow.id, { quantity: nextQty });
              }}
              className="flex h-6 w-6 items-center justify-center rounded border border-slate-300 bg-white font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
              title="Decrease quantity (-)"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveRowId(lastScannedRow.id);
                qtyReturnToScanRef.current = true;
                requestAnimationFrame(() => focusCell(`qty-${lastScannedRow.id}`));
              }}
              className="rounded border border-amber-300 bg-white px-2 py-0.5 font-mono font-bold text-slate-900 hover:bg-amber-100 cursor-pointer"
              title="Press F5 or * to edit quantity directly"
            >
              {lastScannedRow.quantity} {lastScannedRow.unit} (F5)
            </button>
            <button
              type="button"
              onClick={() => {
                const step = lastScannedRow.isLoose ? 0.25 : 1;
                const nextQty = lastScannedRow.isLoose
                  ? Math.round(((lastScannedRow.quantity || 0) + step) * 1000) / 1000
                  : (lastScannedRow.quantity || 0) + step;
                updateRow(lastScannedRow.id, { quantity: nextQty });
              }}
              className="flex h-6 w-6 items-center justify-center rounded border border-slate-300 bg-white font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
              title="Increase quantity (+)"
            >
              +
            </button>
          </div>
        </div>
      )}

      <div
        ref={tableWrapRef}
        onScroll={() => {
          if (showSuggest && activeRowId) updateRowSuggestPos(activeRowId);
        }}
        className="min-h-[160px] flex-1 overflow-auto"
      >
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-[#2c5282] text-white">
            <tr className="text-left text-[11px] uppercase tracking-wide">
              <th className="w-10 border-r border-slate-500 px-2 py-1.5">#</th>
              <th className="min-w-[220px] border-r border-slate-500 px-2 py-1.5">Name of Item</th>
              <th className="w-24 border-r border-slate-500 px-2 py-1.5">HSN</th>
              <th className="w-20 border-r border-slate-500 px-2 py-1.5 text-right">Qty</th>
              <th className="w-16 border-r border-slate-500 px-2 py-1.5">Unit</th>
              <th className="w-24 border-r border-slate-500 px-2 py-1.5 text-right">Rate</th>
              <th className="w-16 border-r border-slate-500 px-2 py-1.5 text-right">Disc %</th>
              <th className="w-28 border-r border-slate-500 px-2 py-1.5 text-right">Amount</th>
              <th className="w-10 px-1 py-1.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => (
              <tr
                id={`invoice-row-${row.id}`}
                key={row.id}
                className={`border-b border-slate-200 ${
                  activeRowId === row.id ? "bg-amber-50/80" : idx % 2 ? "bg-slate-50" : "bg-white"
                }`}
              >
                <td className="px-2 py-0.5 text-center text-slate-500">{idx + 1}</td>
                <td className="px-0 py-0.5">
                  <input
                    ref={(el) => {
                      itemInputRefs.current[row.id] = el;
                    }}
                    value={row.name}
                    placeholder="Or search item here..."
                    onFocus={() => {
                      setActiveRowId(row.id);
                      if (suggestions.length > 0 && row.name.trim() && !row.productId) {
                        updateRowSuggestPos(row.id);
                      }
                    }}
                    onBlur={() => {
                      setTimeout(() => setShowSuggest(false), 120);
                    }}
                    onChange={(e) => void searchItems(row.id, e.target.value)}
                    onKeyDown={(e) => handleItemKey(row, e)}
                    className={cellClass()}
                  />
                  {showSuggest && activeRowId === row.id && suggestions.length > 0 && rowSuggestPos && (
                    <ul
                      style={{
                        top: rowSuggestPos.top,
                        left: rowSuggestPos.left,
                        width: rowSuggestPos.width,
                      }}
                      className="fixed z-50 max-h-60 overflow-auto rounded-lg border border-slate-200 bg-white shadow-2xl divide-y divide-slate-100"
                    >
                      {suggestions.map((p, i) => (
                        <li key={p.id}>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onMouseEnter={() => setSuggestIndex(i)}
                            onClick={() => {
                              applyProduct(row.id, p);
                              requestAnimationFrame(() =>
                                document.getElementById(`qty-${row.id}`)?.focus()
                              );
                            }}
                            className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${
                              i === suggestIndex ? "bg-amber-100" : "hover:bg-slate-50"
                            }`}
                          >
                            <span className="truncate font-medium text-slate-900">{p.name}</span>
                            <span className="ml-2 shrink-0 text-xs text-slate-500">
                              {formatPrice(p.selling_price ?? p.price)} · {p.stock}{" "}
                              {p.unit ?? ""}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="px-0 py-0.5">
                  <input
                    value={row.hsn}
                    onChange={(e) => updateRow(row.id, { hsn: e.target.value })}
                    className={cellClass()}
                  />
                </td>
                <td className="px-0 py-0.5">
                  <input
                    id={`qty-${row.id}`}
                    type="text"
                    inputMode="numeric"
                    value={row.quantity}
                    onFocus={() => setActiveRowId(row.id)}
                    onChange={(e) => handleRowQtyInput(row.id, e.target.value)}
                    onKeyDown={(e) => handleRowQtyKeyDown(row, e)}
                    className={cellClass("text-right font-semibold")}
                    title="Qty (type 5, or 12p / 2k / 1b). Keys: +/- or Up/Down, P/K/B"
                  />
                </td>
                <td className="px-1 py-0.5">
                  {row.isLoose ? (
                    <button
                      type="button"
                      onClick={() => {
                        const prod: LooseModalProduct = {
                          id: row.productId || "",
                          name: row.name,
                          slug: "",
                          sku: null,
                          barcode: row.barcode,
                          brand: null,
                          unit: row.unit || "kg",
                          price: row.rate,
                          selling_price: row.rate,
                          stock: 9999,
                          image_url: null,
                          category_id: null,
                          featured: false,
                          is_active: true,
                          created_at: "",
                          is_loose: true,
                        };
                        setLooseModalItem({
                          product: prod,
                          lot: row.lotId
                            ? {
                                id: row.lotId,
                                barcode: row.barcode || "",
                                current_stock: 9999,
                                selling_price: row.rate,
                              }
                            : null,
                          rowId: row.id,
                          initialWeight: row.quantity,
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded bg-indigo-100 px-2 py-1 text-xs font-bold text-indigo-800 hover:bg-indigo-200 transition"
                      title="Click to adjust weight in grams / kg"
                    >
                      <Scale className="h-3.5 w-3.5 text-indigo-600" /> Loose ({row.unit || "kg"})
                    </button>
                  ) : row.productId ? (
                    (() => {
                      const rawPcsPerPkt = Number(row.piecesPerPacket);
                      const hasPkt = rawPcsPerPkt > 1;
                      const piecesPerPkt = hasPkt ? rawPcsPerPkt : 1;
                      const pktsPerBox = Number(row.packetsPerBox) || 1;
                      const totalPcsInBox = hasPkt ? piecesPerPkt * pktsPerBox : pktsPerBox;
                      return (
                        <select
                          value={row.unit || "pcs"}
                          onChange={(e) => switchRowUnit(row.id, e.target.value as any)}
                          onFocus={() => setActiveRowId(row.id)}
                          className="h-7 w-full rounded border border-slate-300 bg-white px-1 text-xs font-semibold text-slate-700 focus:border-amber-500 focus:outline-none"
                        >
                          <option value="pcs">Pcs (1 pc)</option>
                          {hasPkt && <option value="pkt">Pkt ({piecesPerPkt} pcs)</option>}
                          {totalPcsInBox > 1 && (
                            <option value="box">
                              {hasPkt
                                ? `Box (${pktsPerBox} pkts · ${totalPcsInBox} pcs)`
                                : `Box (${totalPcsInBox} pcs)`}
                            </option>
                          )}
                        </select>
                      );
                    })()
                  ) : (
                    <span className="text-xs text-slate-400">{row.unit || "pcs"}</span>
                  )}
                  {row.unit && row.unit !== "pcs" && !row.isLoose && (
                    <div className="text-[10px] text-amber-700 font-medium whitespace-nowrap">
                      ={row.quantity * (row.packMultiplier || 1)} pcs
                    </div>
                  )}
                </td>
                <td className="px-0 py-0.5">
                  <input
                    id={`rate-${row.id}`}
                    type="number"
                    min={0}
                    step="0.01"
                    value={row.rate}
                    onFocus={() => setActiveRowId(row.id)}
                    onChange={(e) =>
                      updateRow(row.id, {
                        rate: Number(e.target.value) || 0,
                        manualRateOverride: true,
                        isCustomerPrice: false,
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (filledLines.length) {
                          promptCheckoutRef.current();
                          return;
                        }
                        const next = rows[idx + 1];
                        if (next) itemInputRefs.current[next.id]?.focus();
                      }
                    }}
                    className={cellClass("text-right font-medium")}
                  />
                  {row.isCustomerPrice && (
                    <div className="px-1.5 text-right leading-none">
                      <span className="inline-block rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-800">
                        Party Rate
                      </span>
                    </div>
                  )}
                </td>
                <td className="px-0 py-0.5">
                  <input
                    id={`disc-${row.id}`}
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={row.discountPercent || ""}
                    onChange={(e) =>
                      updateRow(row.id, {
                        discountPercent: Number(e.target.value) || 0,
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (filledLines.length) promptCheckoutRef.current();
                      }
                    }}
                    className={cellClass("text-right")}
                  />
                </td>
                <td className="px-2 py-0.5 text-right font-medium tabular-nums">
                  {lineAmount(row).toFixed(2)}
                </td>
                <td className="px-1 py-0.5 text-center">
                  {row.productId ? (
                    <button
                      type="button"
                      onClick={() =>
                        setRows((prev) => {
                          const next = prev.filter((r) => r.id !== row.id);
                          return next.length ? next : [newRow()];
                        })
                      }
                      className="rounded p-1 text-red-600 hover:bg-red-50"
                      aria-label="Delete line"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid shrink-0 gap-3 border-t bg-slate-50 px-3 py-2.5 sm:px-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-2">
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase text-slate-500">
              Mode of payment
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(["cash", "upi", "card", "credit"] as PosPaymentMethod[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`rounded px-3 py-1.5 text-sm font-medium ${
                    paymentMethod === m
                      ? "bg-[#1a365d] text-white"
                      : "border bg-white text-slate-700"
                  }`}
                >
                  {POS_PAYMENT_LABELS[m]}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => void holdBill()}
              disabled={processing || !filledLines.length}
            >
              <Pause className="mr-1 h-4 w-4" />
              Hold
              <span className="ml-1 text-[10px] opacity-60">F6</span>
            </Button>
            <Button
              onClick={() => promptCheckout()}
              disabled={processing || !filledLines.length}
              className="bg-[#1a365d] hover:bg-[#153054]"
            >
              Save Invoice
              <span className="ml-1 text-[10px] opacity-70">F8</span>
            </Button>
            <Button
              onClick={() => promptCheckout()}
              disabled={processing || !filledLines.length}
              className={
                saveBillHighlight || checkoutStep === "save"
                  ? "scale-105 bg-green-600 text-white ring-4 ring-amber-400 ring-offset-2"
                  : undefined
              }
            >
              <Printer className="mr-1 h-4 w-4" />
              Save Bill
              <span className="ml-1 text-[10px] opacity-70">F9</span>
            </Button>
            <Button type="button" variant="ghost" onClick={resetInvoice}>
              New (F4)
            </Button>
          </div>
          {heldBills.length > 0 && (
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase text-slate-500">
                Held invoices
              </p>
              {heldBills.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => resumeHeld(b.id)}
                  className="mb-1 mr-1 inline-flex items-center gap-1 rounded border bg-white px-2 py-1 text-xs hover:bg-slate-100"
                >
                  {b.bill_number}
                  <Play className="h-3 w-3 text-green-600" />
                </button>
              ))}
            </div>
          )}
          {lastSale && (
            <ReceiptActions
              data={{
                ...receiptFromPosSale(lastSale),
                cashierName: profile?.name ?? null,
              }}
              settings={settings}
              defaultWidth={printWidth}
              receiptId="pos-invoice-receipt"
            />
          )}
        </div>

        <div className="rounded-lg border bg-white p-2.5 text-xs sm:text-sm">
          <div className="grid grid-cols-2 gap-x-4 text-xs">
            <div className="flex justify-between py-0.5">
              <span className="text-slate-600">Subtotal</span>
              <span className="tabular-nums font-medium">{grossSubtotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between py-0.5 text-slate-500">
              <span>GST (incl.)</span>
              <span className="tabular-nums">{gstTotal.toFixed(2)}</span>
            </div>
          </div>
          {totalItemDiscount > 0 && (
            <div className="flex justify-between py-0.5 text-xs font-medium text-emerald-700">
              <span>Item Discounts</span>
              <span className="tabular-nums">- {formatPrice(totalItemDiscount)}</span>
            </div>
          )}
          {loyaltyEnabled && selectedCustomer && selectedCustomer.loyalty_points > 0 && (
            <div className="my-2 rounded-lg border border-amber-200 bg-amber-50/70 p-2 text-xs">
              <div className="flex items-center justify-between text-amber-900 font-medium">
                <span>Loyalty Points ({selectedCustomer.loyalty_points} pts)</span>
                <span className="font-bold">{formatPrice(selectedCustomer.loyalty_points * pointValue)}</span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const maxPoints = Math.min(
                      selectedCustomer.loyalty_points,
                      Math.floor((grossSubtotal - totalItemDiscount - discount) / pointValue)
                    );
                    setLoyaltyRedeem(loyaltyRedeem > 0 ? 0 : Math.max(0, maxPoints));
                  }}
                  className={`rounded px-2 py-1 text-[11px] font-semibold transition ${
                    loyaltyRedeem > 0
                      ? "bg-amber-600 text-white"
                      : "bg-white text-amber-800 border border-amber-300 hover:bg-amber-100"
                  }`}
                >
                  {loyaltyRedeem > 0 ? "Remove Points" : "Use Points"}
                </button>
                <div className="flex items-center gap-1">
                  <span className="text-gray-500 text-[11px]">Pts:</span>
                  <input
                    type="number"
                    min={0}
                    max={selectedCustomer.loyalty_points}
                    value={loyaltyRedeem || ""}
                    onChange={(e) => {
                      const val = Math.min(
                        selectedCustomer.loyalty_points,
                        Math.max(0, Number(e.target.value) || 0)
                      );
                      setLoyaltyRedeem(val);
                    }}
                    placeholder="0"
                    className="h-6 w-16 rounded border border-amber-300 bg-white px-1 text-right text-xs font-bold text-amber-900 focus:outline-none"
                  />
                </div>
              </div>
              {loyaltyDiscountAmount > 0 && (
                <p className="mt-1 text-right text-[11px] font-semibold text-emerald-700">
                  Discount: -{formatPrice(loyaltyDiscountAmount)}
                </p>
              )}
            </div>
          )}
          <div className="mt-1.5 grid grid-cols-2 items-center gap-2 border-t pt-1.5 text-xs">
            <label className="flex items-center justify-between gap-1.5">
              <span className="text-slate-600 font-medium">Discount</span>
              <input
                type="number"
                min={0}
                placeholder="0"
                value={discount || ""}
                onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                className="h-7 w-20 rounded border border-slate-300 px-1.5 text-right text-xs font-semibold text-green-700 focus:border-amber-400 focus:outline-none"
              />
            </label>
            <div className="flex items-center justify-between gap-1 text-slate-600">
              <label className="flex items-center gap-1 cursor-pointer select-none font-medium text-slate-700">
                <input
                  type="checkbox"
                  id="invoice-round-off"
                  checked={roundOff}
                  onChange={(e) => setRoundOff(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-green-700 focus:ring-green-600"
                />
                <span>Round Off</span>
              </label>
              {roundOff && (
                <span className="font-semibold tabular-nums text-slate-600">
                  {roundOffAmount >= 0 ? `+${formatPrice(roundOffAmount)}` : `- ${formatPrice(Math.abs(roundOffAmount))}`}
                </span>
              )}
            </div>
          </div>
          {totalAllDiscounts > 0 && (
            <div className="flex justify-between py-0.5 text-[11px] font-semibold text-green-600">
              <span>Total Savings</span>
              <span className="tabular-nums">- {formatPrice(totalAllDiscounts)}</span>
            </div>
          )}
          <div className="mt-1.5 flex justify-between border-t border-slate-200 pt-1 text-base font-extrabold text-[#1a365d]">
            <span>Grand Total</span>
            <span className="tabular-nums">{formatPrice(total)}</span>
          </div>
          <div className="flex justify-between text-[11px] font-medium text-slate-600">
            <span>Total Items: {filledLines.length}</span>
            <span className="tabular-nums">
              Total Qty:{" "}
              {Math.round(
                filledLines.reduce((s, r) => s + Number(r.quantity || 0), 0) * 1000
              ) / 1000}
            </span>
          </div>
          <div className="mt-1.5 grid grid-cols-2 items-center gap-2 border-t pt-1.5 text-xs">
            <label className="flex items-center justify-between gap-1">
              <span className="text-slate-600">Received</span>
              <input
                type="number"
                min={0}
                value={received || ""}
                onChange={(e) => setReceived(Number(e.target.value) || 0)}
                className="h-7 w-20 rounded border px-1.5 text-right text-xs focus:border-amber-400 focus:outline-none"
              />
            </label>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600">{balance >= 0 ? "Change" : "Due"}</span>
              <span className={`font-bold tabular-nums ${balance < 0 ? "text-red-600" : ""}`}>
                {formatPrice(Math.abs(balance))}
              </span>
            </div>
          </div>
          {selectedCustomer && total > 0 && (
            <p className="mt-2 text-[11px] text-slate-500">
              Loyalty earn: {Math.floor(total / 100) * LOYALTY_POINTS_PER_100} pts
            </p>
          )}
        </div>
      </div>
      {/* Customer Details Prompt Modal (Triggered on blank barcode Enter or checkout when customer is missing) */}
      {showCustomerPromptModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="customer-prompt-title"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150 space-y-4"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setShowCustomerPromptModal(false);
                setTimeout(() => scanInputRef.current?.focus(), 50);
              }
            }}
          >
            {/* Header */}
            <div className="flex items-start justify-between border-b pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-white shadow-xs">
                  <User className="h-5 w-5" />
                </div>
                <div>
                  <h2 id="customer-prompt-title" className="text-base font-bold text-gray-900">
                    Customer Information
                  </h2>
                  <p className="text-xs text-gray-500">
                    Enter customer phone for bill, or press Enter for Counter Sale
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowCustomerPromptModal(false);
                  setTimeout(() => scanInputRef.current?.focus(), 50);
                }}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition"
                title="Close (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Bill Summary Banner */}
            <div className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2 text-xs">
              <span className="text-slate-600 font-medium">Invoice Items ({filledLines.length}):</span>
              <span className="text-base font-black text-slate-900">{formatPrice(total)}</span>
            </div>

            {/* Inputs */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Customer Mobile Number
                  <span className="text-[11px] font-normal text-gray-400 ml-1.5">(10 Digits)</span>
                </label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    ref={modalMobileInputRef}
                    type="tel"
                    maxLength={10}
                    value={draftCustomerMobile}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, "").slice(0, 10);
                      setDraftCustomerMobile(val);
                      if (val.length === 10) {
                        void lookupDraftCustomer(val);
                      } else if (draftCustomerFound) {
                        setDraftCustomerFound(null);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (!draftCustomerMobile.trim() && !draftCustomerName.trim()) {
                          handleConfirmCounterSale();
                        } else {
                          void handleConfirmCustomerDetails();
                        }
                      }
                    }}
                    placeholder="e.g. 9876543210 (Leave blank for Cash Sale)"
                    className="h-10 w-full rounded-xl border border-gray-300 pl-9 pr-3 text-sm font-medium focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              {/* Existing Party Matched Banner */}
              {draftCustomerFound && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 p-2.5 text-xs text-emerald-900 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <div>
                      <p className="font-bold">{draftCustomerFound.name}</p>
                      <p className="text-[11px] text-emerald-700">
                        Loyalty: {draftCustomerFound.loyalty_points || 0} pts
                        {Number(draftCustomerFound.credit_balance || 0) > 0 &&
                          ` · Khata Due: ₹${Number(draftCustomerFound.credit_balance).toFixed(2)}`}
                      </p>
                    </div>
                  </div>
                  <span className="rounded bg-emerald-200 text-emerald-900 font-bold px-2 py-0.5 text-[10px]">
                    Matched
                  </span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Customer / Party Name
                  <span className="text-[11px] font-normal text-gray-400 ml-1.5">(Optional)</span>
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    ref={modalNameInputRef}
                    type="text"
                    value={draftCustomerName}
                    onChange={(e) => setDraftCustomerName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (!draftCustomerMobile.trim() && !draftCustomerName.trim()) {
                          handleConfirmCounterSale();
                        } else {
                          void handleConfirmCustomerDetails();
                        }
                      }
                    }}
                    placeholder="e.g. Rahul Sharma"
                    className="h-10 w-full rounded-xl border border-gray-300 pl-9 pr-3 text-sm font-medium focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>
            </div>

            {/* Quick Blank Enter Tip */}
            <div className="rounded-xl bg-amber-50/80 border border-amber-200/80 p-2.5 text-xs text-amber-900">
              <span className="font-bold block mb-0.5">💡 Blank Enter Shortcut</span>
              If this is a quick walk-in cash customer, simply press{" "}
              <kbd className="px-1.5 py-0.5 rounded bg-amber-200 font-mono text-[10px] font-bold">Enter ↵</kbd>{" "}
              without typing to continue as <strong>Cash Counter Sale</strong>.
            </div>

            {/* Action Buttons */}
            <div className="pt-2 flex flex-col sm:flex-row items-center gap-2">
              <button
                type="button"
                onClick={handleConfirmCounterSale}
                className="w-full sm:flex-1 h-10 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition shadow-2xs"
              >
                <Banknote className="h-4 w-4 text-emerald-600" />
                <span>Cash Counter Sale</span>
                <kbd className="ml-1 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-500 border border-slate-200">
                  ↵ Enter
                </kbd>
              </button>

              <button
                type="button"
                onClick={() => void handleConfirmCustomerDetails()}
                className="w-full sm:flex-1 h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition shadow-xs"
              >
                <span>Continue to Pay</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {checkoutStep === "payment" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            role="dialog"
            aria-labelledby="pos-pay-title"
            className="w-full max-w-md rounded-xl bg-white p-6 shadow-2xl"
          >
            <h2 id="pos-pay-title" className="text-lg font-bold text-slate-900">
              Make payment
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Total <span className="font-semibold text-slate-900">{formatPrice(total)}</span>
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {CHECKOUT_PAY_OPTIONS.map((opt, i) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => confirmPayment(i)}
                  className={`rounded-lg px-3 py-6 text-center text-sm font-semibold ${
                    i === payOptionIndex
                      ? "bg-[#1a365d] text-white ring-4 ring-amber-400"
                      : "border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100"
                  }`}
                >
                  {opt.label}
                  <span className="mt-1 block text-xs font-normal opacity-80">
                    {opt.key}
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-4 text-xs text-slate-500">
              Arrow keys to change · Enter to confirm · Esc to cancel
            </p>
          </div>
        </div>
      )}

      <PosCreateOnlineAccountModal
        open={showOnlineAccountModal}
        onClose={() => setShowOnlineAccountModal(false)}
        customer={selectedCustomer}
        draftName={customerName}
        draftMobile={customerMobile}
        onAccountCreated={(updated) => {
          setSelectedCustomer(updated);
          setCustomerName(updated.name);
          setCustomerMobile(updated.mobile);
        }}
      />

      <ProductDetailsLookupModal
        open={showProductLookup}
        initialTab={productLookupTab}
        onClose={() => setShowProductLookup(false)}
        onAddToCart={(p, options) => {
          if (options?.weightInKg) {
            const emptyTarget = rows.find((r) => !r.productId)?.id;
            const filled: Omit<InvoiceRow, "id"> = {
              productId: p.id,
              name: p.name,
              hsn: p.hsn_code ?? "",
              unit: options.unit || p.unit || "kg",
              packMultiplier: 1,
              piecesPerPacket: 1,
              packetsPerBox: 1,
              packetSellingPrice: null,
              boxSellingPrice: null,
              baseRate: options.rate,
              quantity: options.weightInKg,
              rate: options.rate,
              discountPercent: Number(p.discount_percent ?? 0),
              gstPercentage: Number(p.gst_percentage ?? 0),
              barcode: p.barcode ?? null,
              lotId: null,
              isLoose: true,
            };

            if (emptyTarget) {
              setRows((prev) => prev.map((r) => (r.id === emptyTarget ? { ...r, ...filled } : r)));
            } else {
              setRows((prev) => [...prev, { ...newRow(), ...filled }, newRow()]);
            }
            toast.success(`Added ${p.name} (${options.weightInKg} kg)`);
          } else {
            const emptyTarget = rows.find((r) => !r.productId)?.id;
            if (emptyTarget) {
              applyProduct(emptyTarget, p);
            } else {
              const nextR = newRow();
              setRows((prev) => [...prev, nextR]);
              applyProduct(nextR.id, p);
            }
          }
        }}
      />

      {/* Loose Item Weight Input Popup */}
      <PosLooseWeightModal
        isOpen={Boolean(looseModalItem)}
        product={looseModalItem?.product ?? null}
        lot={looseModalItem?.lot}
        initialWeight={looseModalItem?.initialWeight}
        onConfirm={(res: LooseWeightConfirmResult) => {
          if (!looseModalItem) return;
          const { product, lot, rowId } = looseModalItem;

          const fallbackLoose = newRow();
          let affectedLooseId: string | null = null;
          setRows((prev) => {
            const targetId =
              rowId && prev.some((r) => r.id === rowId)
                ? rowId
                : prev.find((r) => !r.productId)?.id;
            affectedLooseId = targetId ?? fallbackLoose.id;

            const looseUnit = res.unit || product.unit || "kg";
            const savedLoosePartyRate = customerPriceService.lookupRate(
              customerPricesMapRef.current,
              product.id,
              looseUnit
            );
            const finalLooseRate = savedLoosePartyRate !== null ? savedLoosePartyRate : res.rate;

            const filled: Omit<InvoiceRow, "id"> = {
              productId: product.id ?? null,
              name: product.name,
              hsn: product.hsn_code ?? "",
              unit: looseUnit,
              packMultiplier: 1,
              piecesPerPacket: 1,
              packetsPerBox: 1,
              packetSellingPrice: null,
              boxSellingPrice: null,
              baseRate: res.rate,
              quantity: res.weightInKg,
              rate: finalLooseRate,
              isCustomerPrice: savedLoosePartyRate !== null,
              manualRateOverride: false,
              discountPercent: Number(product.discount_percent ?? 0),
              gstPercentage: Number(product.gst_percentage ?? 0),
              barcode: lot?.barcode ?? product.barcode ?? null,
              lotId: lot?.id ?? null,
              isLoose: true,
            };

            let next = targetId
              ? prev.map((r) => (r.id === targetId ? { ...r, ...filled } : r))
              : [...prev, { ...fallbackLoose, ...filled }];

            if (next.every((r) => r.productId)) next = [...next, newRow()];
            return next;
          });
          queueMicrotask(() => {
            if (affectedLooseId) markLastScannedRow(affectedLooseId);
          });

          toast.success(`Added: ${product.name} (${res.weightInKg} kg)`);
          setLooseModalItem(null);
        }}
        onClose={() => setLooseModalItem(null)}
      />

      {/* Quick Edit POS Bill Lookup Modal (Alt+G) */}
      {showEditLookupModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-bill-lookup-title"
          onClick={() => setShowEditLookupModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
                  <FileEdit className="h-5 w-5" />
                </span>
                <div>
                  <h3 id="edit-bill-lookup-title" className="text-base font-bold text-slate-900">
                    Edit POS Bill
                  </h3>
                  <p className="text-xs text-slate-500">
                    Enter year-number (e.g. 2027-4, 2026-0004), full bill #, or last digits
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowEditLookupModal(false);
                  setTimeout(() => scanInputRef.current?.focus(), 50);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-semibold text-slate-500 mr-1">Bill Year:</span>
              {[
                { id: "all", label: "All Years" },
                { id: String(new Date().getFullYear()), label: String(new Date().getFullYear()) },
                {
                  id: String(new Date().getFullYear() - 1),
                  label: String(new Date().getFullYear() - 1),
                },
              ].map((yr) => (
                <button
                  key={yr.id}
                  type="button"
                  onClick={() => {
                    setEditBillYear(yr.id);
                    if (editBillDigits.trim()) {
                      void runLookupBill(editBillDigits, yr.id);
                    }
                  }}
                  className={`rounded-full px-2.5 py-0.5 font-bold transition cursor-pointer ${
                    editBillYear === yr.id
                      ? "bg-sky-700 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {yr.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleLookupBillByDigits} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={editBillDigitsInputRef}
                  value={editBillDigits}
                  onChange={(e) => {
                    setEditBillDigits(e.target.value);
                    setEditBillMatches([]);
                    setEditBillMatchIndex(0);
                    setEditBillError("");
                  }}
                  onKeyDown={(e) => {
                    if (editBillMatches.length > 0) {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setEditBillMatchIndex((i) => Math.min(editBillMatches.length - 1, i + 1));
                        return;
                      }
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setEditBillMatchIndex((i) => Math.max(0, i - 1));
                        return;
                      }
                      if (e.key === "Enter" && editBillMatches[editBillMatchIndex]) {
                        e.preventDefault();
                        const chosen = editBillMatches[editBillMatchIndex];
                        setShowEditLookupModal(false);
                        setEditTargetSaleId(chosen.id);
                        return;
                      }
                    }
                  }}
                  placeholder="e.g. 2027-0004, 2026-4, or 0004"
                  className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 font-mono text-sm font-bold text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  autoFocus
                />
              </div>
              <Button type="submit" disabled={editBillSearching}>
                {editBillSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Find"}
              </Button>
            </form>

            {editBillError && (
              <p className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">
                {editBillError}
              </p>
            )}

            {editBillMatches.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Multiple Bills Matched ({editBillMatches.length}) — Choose Correct Year / Bill
                </p>
                <div className="max-h-56 overflow-y-auto divide-y rounded-xl border border-slate-200">
                  {editBillMatches.map((m, idx) => {
                    const yrMatch = m.bill_number.match(/\b(20\d{2})\b/);
                    const billYearLabel = yrMatch?.[1] ?? String(new Date(m.created_at).getFullYear());
                    const itemCount = m.pos_sale_items?.length ?? 0;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setShowEditLookupModal(false);
                          setEditTargetSaleId(m.id);
                        }}
                        className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-xs transition ${
                          idx === editBillMatchIndex
                            ? "bg-sky-50 ring-1 ring-inset ring-sky-400"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                billYearLabel === String(new Date().getFullYear())
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {billYearLabel}
                            </span>
                            <p className="font-mono font-bold text-slate-900">{m.bill_number}</p>
                            {idx === 0 && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                Latest
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {new Date(m.created_at).toLocaleString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}{" "}
                            · {m.customer_name || "Walk-in Customer"}
                            {itemCount > 0 ? ` · ${itemCount} item${itemCount > 1 ? "s" : ""}` : ""}
                          </p>
                        </div>
                        <div className="ml-3 text-right shrink-0">
                          <p className="font-bold text-slate-900">{formatPrice(m.total_amount)}</p>
                          <p className="text-[10px] uppercase text-slate-500">{m.payment_method}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bill Editor Modal opened after selecting bill */}
      <EditBillModal
        saleId={editTargetSaleId}
        open={Boolean(editTargetSaleId)}
        onClose={() => {
          setEditTargetSaleId(null);
          setTimeout(() => scanInputRef.current?.focus(), 60);
        }}
        onUpdated={async () => {
          if (lastSale && editTargetSaleId === lastSale.id) {
            const refreshed = await posService.getById(editTargetSaleId);
            if (refreshed) setLastSale(refreshed);
          }
          toast.success("POS bill updated successfully");
        }}
      />
    </div>
  );
}
