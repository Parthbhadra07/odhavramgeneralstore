"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import Link from "next/link";
import {
  FileText,
  Search,
  Plus,
  Trash2,
  Printer,
  Save,
  CheckCircle2,
  Building2,
  Calendar,
  CreditCard,
  Percent,
  Receipt,
  RotateCcw,
  Sparkles,
  ShieldCheck,
  Truck,
  ArrowRight,
  ExternalLink,
  ChevronDown,
  Loader2,
  X,
  AlertCircle,
  FileEdit,
  ScanBarcode,
  Eye,
  Maximize2,
} from "lucide-react";
import { toast } from "sonner";
import { posService } from "@/services/erp/pos.service";
import { inventoryService } from "@/services/erp/inventory.service";
import { customerService } from "@/services/erp/customer.service";
import { customerPriceService } from "@/services/erp/customer-price.service";
import { settingsService } from "@/services/erp/settings.service";
import {
  printAgencyGstInvoice,
  generateAgencyInvoiceHtml,
  AGENCY_INVOICE_THEMES,
  type AgencyInvoiceTheme,
} from "@/utils/agency-invoice-print";
import { getStampPrefs } from "@/utils/stamp-prefs";
import { formatPrice } from "@/utils/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/utils/cn";
import type {
  ErpProduct,
  Customer,
  PosCartLine,
  PosSale,
  StoreSettings,
  PosPaymentMethod,
  AgencyPendingBill,
} from "@/types/erp";

interface AgencyBillLine {
  id: string; // temporary client uuid
  originalItemId?: string; // existing pos_sale_items.id when editing in-place
  productId: string;
  name: string;
  barcode: string | null;
  hsnCode: string;
  unit: string;
  quantity: number;
  rate: number; // inclusive selling rate
  mrp: number;
  discountPercent: number;
  gstPercentage: number; // verified product gst (0, 5, 12, 18, 28)
  standardRate?: number;
  isCustomerPrice?: boolean;
  manualRateOverride?: boolean;
}

const GST_SLABS = [
  { value: 0, label: "0% - Exempt / Nil Rated", badge: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  { value: 5, label: "5% - FMCG / Groceries", badge: "bg-blue-100 text-blue-800 border-blue-300" },
  { value: 12, label: "12% - Packaged Goods", badge: "bg-indigo-100 text-indigo-800 border-indigo-300" },
  { value: 18, label: "18% - Household Goods", badge: "bg-purple-100 text-purple-800 border-purple-300" },
  { value: 28, label: "28% - Luxury / Aerated", badge: "bg-rose-100 text-rose-800 border-rose-300" },
];

export default function AgencyBillingPage() {
  const [settings, setSettings] = useState<StoreSettings | null>(null);

  // Buyer / Consignee details
  const [buyerName, setBuyerName] = useState("");
  const [buyerMobile, setBuyerMobile] = useState("");
  const [buyerGstin, setBuyerGstin] = useState("");
  const [buyerAddress, setBuyerAddress] = useState("");
  const [placeOfSupply, setPlaceOfSupply] = useState("24 - Gujarat");
  const [isInterState, setIsInterState] = useState(false);

  // Invoice parameters
  const [invoiceDate, setInvoiceDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>("cash");
  const [paymentTerms, setPaymentTerms] = useState("Immediate");
  const [vehicleNo, setVehicleNo] = useState("");
  const [salesman, setSalesman] = useState("");
  const [beat, setBeat] = useState("");
  const [billNotes, setBillNotes] = useState("");
  const [billDiscount, setBillDiscount] = useState<number>(0);

  // Pending Bills state (Matching FMCG Wholesale Bill Format)
  const [pendingBills, setPendingBills] = useState<AgencyPendingBill[]>([]);
  const [includePendingBills, setIncludePendingBills] = useState(true);
  const [printPageSize, setPrintPageSize] = useState<"auto" | "half" | "full">("auto");
  const [includeStamp, setIncludeStamp] = useState<boolean>(() =>
    getStampPrefs().includeOnAgencyInvoice
  );
  const [showAddPendingModal, setShowAddPendingModal] = useState(false);
  const [manualPendingBook, setManualPendingBook] = useState("");
  const [customInvoiceNumber, setCustomInvoiceNumber] = useState("");
  const [manualPendingBillNo, setManualPendingBillNo] = useState("");
  const [manualPendingBillDate, setManualPendingBillDate] = useState(() =>
    new Date().toLocaleDateString("en-IN")
  );
  const [manualPendingBillAmt, setManualPendingBillAmt] = useState("");
  const [manualPendingBalAmt, setManualPendingBalAmt] = useState("");
  const [manualPendingDays, setManualPendingDays] = useState("0");
  const [isPendingSectionExpanded, setIsPendingSectionExpanded] = useState(false);

  // Items in bill
  const [lines, setLines] = useState<AgencyBillLine[]>([]);

  // Search & auto-suggest state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ErpProduct[]>([]);
  const [searchSelectedIndex, setSearchSelectedIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerResults, setCustomerResults] = useState<Customer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [partyBalance, setPartyBalance] = useState<number>(0);

  // Action states
  const [saving, setSaving] = useState(false);
  const [lastCreatedSale, setLastCreatedSale] = useState<PosSale | null>(null);
  const [recentAgencySales, setRecentAgencySales] = useState<PosSale[]>([]);

  // Classic Desktop Invoice UI States
  const [bottomTab, setBottomTab] = useState<"pending" | "gst" | "comments" | "bank">("pending");
  const [shipSameAsSold, setShipSameAsSold] = useState(true);
  const [shipAddress, setShipAddress] = useState("");
  const [dueDate, setDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [showRecentDrawer, setShowRecentDrawer] = useState(false);

  // Invoice Print Theme (persisted across reloads) + Hover Live Preview state
  const [invoiceTheme, setInvoiceTheme] = useState<AgencyInvoiceTheme>(() => {
    if (typeof window === "undefined") return "classic";
    const saved = window.localStorage.getItem("ogs_agency_invoice_theme");
    return saved === "classic" ||
      saved === "tally" ||
      saved === "executive" ||
      saved === "compact_ledger"
      ? saved
      : "classic";
  });
  const [hoveredTheme, setHoveredTheme] = useState<AgencyInvoiceTheme | null>(null);
  const [showFullPreviewModal, setShowFullPreviewModal] = useState(false);

  const changeInvoiceTheme = (next: AgencyInvoiceTheme) => {
    setInvoiceTheme(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("ogs_agency_invoice_theme", next);
    }
  };

  // Barcode scan quantity prompt modal
  const [qtyPromptProduct, setQtyPromptProduct] = useState<ErpProduct | null>(null);
  const [qtyPromptValue, setQtyPromptValue] = useState("1");
  const qtyPromptInputRef = useRef<HTMLInputElement>(null);

  // In-place Edit Bill by Bill Number lookup modal (Alt+G / Ctrl+Shift+E)
  const [showEditLookupModal, setShowEditLookupModal] = useState(false);
  const [editBillDigits, setEditBillDigits] = useState("");
  const [editBillYear, setEditBillYear] = useState<string>("all");
  const [editBillSearching, setEditBillSearching] = useState(false);
  const [editBillMatches, setEditBillMatches] = useState<PosSale[]>([]);
  const [editBillMatchIndex, setEditBillMatchIndex] = useState(0);
  const [editBillError, setEditBillError] = useState("");
  const [editingSaleId, setEditingSaleId] = useState<string | null>(null);
  const [editingBillNumber, setEditingBillNumber] = useState<string | null>(null);
  const [loadingBillToForm, setLoadingBillToForm] = useState(false);
  const editBillDigitsInputRef = useRef<HTMLInputElement>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const loadRecentSales = async () => {
    try {
      const res = await posService.searchBills({ limit: 10 });
      setRecentAgencySales(res);
    } catch {}
  };

  useEffect(() => {
    settingsService.get().then(setSettings).catch(() => {});
    loadRecentSales();
  }, []);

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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showEditLookupModal) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setShowEditLookupModal(false);
          setTimeout(() => searchInputRef.current?.focus(), 40);
        }
        return;
      }
      if (qtyPromptProduct) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setQtyPromptProduct(null);
          setTimeout(() => searchInputRef.current?.focus(), 40);
        }
        return;
      }
      if (
        (e.altKey && (e.key === "g" || e.key === "G")) ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "e" || e.key === "E"))
      ) {
        e.preventDefault();
        e.stopPropagation();
        openEditBillLookup();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [showEditLookupModal, qtyPromptProduct]);

  const loadBillIntoInvoiceForm = async (saleId: string) => {
    setLoadingBillToForm(true);
    try {
      const full = await posService.getById(saleId);
      if (!full) {
        toast.error("Could not load bill details");
        return;
      }

      const parseNote = (prefix: string) => {
        if (!full.notes) return "";
        const part = full.notes
          .split("|")
          .find((p) => p.trim().toLowerCase().startsWith(prefix.toLowerCase()));
        if (!part) return "";
        const idx = part.indexOf(":");
        return idx >= 0 ? part.slice(idx + 1).trim() : "";
      };

      setEditingSaleId(full.id);
      setEditingBillNumber(full.bill_number);
      setCustomInvoiceNumber(full.bill_number);
      setInvoiceDate(
        full.created_at ? full.created_at.slice(0, 10) : new Date().toISOString().slice(0, 10)
      );
      setPaymentMethod(full.payment_method);
      setBillDiscount(Number(full.discount || 0));

      let gstin = parseNote("GSTIN");
      let addr = parseNote("Address");
      const veh = parseNote("Vehicle");
      const sm = parseNote("Salesman");
      const bt = parseNote("Beat");
      const terms = parseNote("Terms");
      const rem = parseNote("Remarks");

      setBuyerName(full.customer_name || "");
      setBuyerMobile(full.customer_mobile || "");
      setVehicleNo(veh);
      setSalesman(sm);
      setBeat(bt);
      setPaymentTerms(terms || "Immediate");
      setBillNotes(rem || (full.notes && !full.notes.includes("|") ? full.notes : ""));

      if (full.customer_id) {
        setSelectedCustomerId(full.customer_id);
        try {
          const cust = await customerService.getById(full.customer_id);
          if (cust) {
            setSelectedCustomer(cust);
            setPartyBalance(Number(cust.credit_balance) || 0);
            if (!gstin && cust.gst_number) gstin = cust.gst_number;
            if (!addr && cust.address) addr = cust.address;
            const pBills = await customerService.getPendingBills(cust.id, full.id);
            const filtered = pBills.filter(
              (b) => b.billNo && !b.billNo.toLowerCase().includes("opening")
            );
            setPendingBills(filtered);
            setIncludePendingBills(filtered.length > 0);
          }
        } catch {}
      } else {
        setSelectedCustomerId(null);
        setSelectedCustomer(null);
        setPartyBalance(0);
        setPendingBills([]);
      }

      setBuyerGstin(gstin);
      setBuyerAddress(addr);
      setShipSameAsSold(true);
      setShipAddress("");

      const mappedLines: AgencyBillLine[] = (full.pos_sale_items ?? []).map((it) => ({
        id: crypto.randomUUID(),
        originalItemId: it.id,
        productId: it.product_id,
        name: it.product_name,
        barcode: it.barcode ?? null,
        hsnCode: it.barcode ? it.barcode.slice(0, 8) : "21039020",
        unit: "pcs",
        quantity: Number(it.quantity) || 1,
        rate: Number(it.rate) || 0,
        standardRate: Number(it.rate) || 0,
        mrp: Number(it.rate) || 0,
        discountPercent: 0,
        gstPercentage: Number(it.gst_percentage) || 0,
      }));
      setLines(mappedLines);
      setSelectedLineId(null);
      setShowEditLookupModal(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
      toast.success(`Loaded Bill #${full.bill_number} directly into form for editing`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load bill for editing");
    } finally {
      setLoadingBillToForm(false);
    }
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
        await loadBillIntoInvoiceForm(found[0].id);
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

  // Live product search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearchSelectedIndex(0);
      setSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const results = await inventoryService.listProducts({
          search: q,
        });
        setSearchResults(results.slice(0, 10));
        setSearchSelectedIndex(0);
      } catch (err) {
        console.warn("[AgencyBilling] Product search gracefully handled:", err);
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Customer search
  useEffect(() => {
    if (!customerSearch.trim() || customerSearch.length < 2) {
      setCustomerResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await customerService.list(customerSearch.trim());
        setCustomerResults(res.slice(0, 5));
      } catch {}
    }, 200);

    return () => clearTimeout(timer);
  }, [customerSearch]);

  const handleSelectCustomer = async (c: Customer) => {
    setSelectedCustomerId(c.id);
    setSelectedCustomer(c);
    setBuyerName(c.name);
    setBuyerMobile(c.mobile);
    if (c.gst_number) setBuyerGstin(c.gst_number);
    if (c.address) setBuyerAddress(c.address);
    const bal = Number(c.credit_balance) || 0;
    setPartyBalance(bal);
    setCustomerSearch("");
    setCustomerResults([]);
    toast.success(`Selected party: ${c.name} (Balance: ₹${bal.toFixed(2)})`);

    // Auto-fetch pending bills for this customer (actual bills only)
    try {
      const pBills = await customerService.getPendingBills(c.id);
      const filteredBills = pBills.filter(
        (b) => b.billNo && !b.billNo.toLowerCase().includes("opening")
      );
      setPendingBills(filteredBills);
      setIncludePendingBills(filteredBills.length > 0);
    } catch {
      setPendingBills([]);
    }
  };

  // Auto-detect existing customer if mobile is typed manually
  const customerPricesMapRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (!selectedCustomerId) {
      customerPricesMapRef.current = new Map();
      setLines((prev) =>
        prev.map((l) =>
          l.isCustomerPrice && !l.manualRateOverride && l.standardRate !== undefined
            ? { ...l, rate: l.standardRate, isCustomerPrice: false }
            : l
        )
      );
      return;
    }

    let active = true;
    customerPriceService
      .getCustomerPricesMap(selectedCustomerId)
      .then((priceMap) => {
        if (!active) return;
        customerPricesMapRef.current = priceMap;
        if (priceMap.size === 0) return;
        let updatedCount = 0;
        setLines((prev) =>
          prev.map((l) => {
            if (l.manualRateOverride) return l;
            const saved = customerPriceService.lookupRate(priceMap, l.productId, l.unit);
            if (saved === null || Math.abs(saved - l.rate) < 0.001) return l;
            updatedCount += 1;
            return { ...l, rate: saved, isCustomerPrice: true };
          })
        );
        if (updatedCount > 0) {
          toast.info("Applied saved party rate(s) for customer", {
            id: "agency-party-rate",
          });
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedCustomerId]);

  useEffect(() => {
    if (selectedCustomerId) return;
    const cleanMobile = buyerMobile.trim();
    if (cleanMobile.length >= 10) {
      customerService
        .getByMobile(cleanMobile)
        .then(async (c) => {
          if (c) {
            setSelectedCustomerId(c.id);
            setSelectedCustomer(c);
            const bal = Number(c.credit_balance) || 0;
            setPartyBalance(bal);
            if (!buyerName.trim() || buyerName.trim() === "Customer") setBuyerName(c.name);
            if (!buyerGstin.trim() && c.gst_number) setBuyerGstin(c.gst_number);
            if (!buyerAddress.trim() && c.address) setBuyerAddress(c.address);
            toast.info(`Found registered party: ${c.name} (Balance: ₹${bal.toFixed(2)})`);

            try {
              const pBills = await customerService.getPendingBills(c.id);
              const filteredBills = pBills.filter(
                (b) => b.billNo && !b.billNo.toLowerCase().includes("opening")
              );
              setPendingBills(filteredBills);
              setIncludePendingBills(filteredBills.length > 0);
            } catch {
              setPendingBills([]);
            }
          }
        })
        .catch(() => {});
    }
  }, [buyerMobile, selectedCustomerId, buyerName, buyerGstin, buyerAddress]);

  const handleAddManualPendingBill = () => {
    const amt = Number(manualPendingBillAmt);
    const pend = Number(manualPendingBalAmt) || amt;
    if (!manualPendingBillNo.trim() || isNaN(amt) || amt <= 0) {
      toast.error("Please enter a valid bill number and bill amount");
      return;
    }
    if (manualPendingBillNo.trim().toLowerCase().includes("opening")) {
      toast.error("Please enter an actual bill number (e.g. 1042), not opening balance");
      return;
    }

    const newBill: AgencyPendingBill = {
      id: "manual-" + Date.now(),
      book: manualPendingBook.trim() || undefined,
      billNo: manualPendingBillNo.trim(),
      billDate: manualPendingBillDate.trim() || new Date().toLocaleDateString("en-IN"),
      billAmount: amt,
      pendingAmount: pend,
      days: Number(manualPendingDays) || 0,
    };

    setPendingBills((prev) => [...prev, newBill]);
    setIncludePendingBills(true);
    setShowAddPendingModal(false);
    setManualPendingBook("");
    setManualPendingBillNo("");
    setManualPendingBillAmt("");
    setManualPendingBalAmt("");
    setManualPendingDays("0");
    toast.success(`Added pending bill #${newBill.billNo}`);
  };

  const handleRemovePendingBill = (index: number) => {
    setPendingBills((prev) => prev.filter((_, i) => i !== index));
    toast.info("Removed pending bill entry");
  };

  const handleAddProduct = (p: ErpProduct, addQty = 1) => {
    const qtyToAdd = Math.max(0.001, Number(addQty) || 1);
    const existingIndex = lines.findIndex((l) => l.productId === p.id);
    if (existingIndex >= 0) {
      const updated = [...lines];
      updated[existingIndex].quantity =
        Math.round((updated[existingIndex].quantity + qtyToAdd) * 1000) / 1000;
      setLines(updated);
      toast.success(`Added +${qtyToAdd} to ${p.name}`);
    } else {
      const verifiedGst =
        p.gst_percentage !== undefined && p.gst_percentage !== null
          ? Number(p.gst_percentage)
          : 0;

      const defaultRate = Number(p.selling_price || p.price || 0);
      const unitStr = p.unit || "pcs";
      const savedPartyRate = customerPriceService.lookupRate(
        customerPricesMapRef.current,
        p.id,
        unitStr
      );

      const newLine: AgencyBillLine = {
        id: crypto.randomUUID(),
        productId: p.id,
        name: p.name,
        barcode: p.barcode || null,
        hsnCode: p.hsn_code || (p.barcode ? p.barcode.slice(0, 8) : "21039020"),
        unit: unitStr,
        quantity: qtyToAdd,
        rate: savedPartyRate !== null ? savedPartyRate : defaultRate,
        standardRate: defaultRate,
        isCustomerPrice: savedPartyRate !== null,
        manualRateOverride: false,
        mrp: Number(p.mrp || p.selling_price || p.price || 0),
        discountPercent: Number(p.discount_percent || 0),
        gstPercentage: verifiedGst,
      };

      setLines([...lines, newLine]);
      toast.success(
        `Added ${p.name} × ${qtyToAdd} (GST verified: ${verifiedGst}%${
          verifiedGst === 0 ? " - Exempt" : ""
        })`
      );
    }

    setSearchQuery("");
    setSearchResults([]);
    setSearchSelectedIndex(0);
    setTimeout(() => searchInputRef.current?.focus(), 40);
  };

  const openQtyPromptForBarcode = (p: ErpProduct) => {
    setSearchQuery("");
    setSearchResults([]);
    setSearchSelectedIndex(0);
    setQtyPromptProduct(p);
    setQtyPromptValue("1");
    setTimeout(() => {
      qtyPromptInputRef.current?.focus();
      qtyPromptInputRef.current?.select();
    }, 50);
  };

  const confirmBarcodeQty = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!qtyPromptProduct) return;
    const parsed = parseFloat(qtyPromptValue);
    if (isNaN(parsed) || parsed <= 0) {
      toast.error("Enter a valid quantity greater than 0");
      qtyPromptInputRef.current?.focus();
      qtyPromptInputRef.current?.select();
      return;
    }
    const target = qtyPromptProduct;
    setQtyPromptProduct(null);
    handleAddProduct(target, parsed);
  };

  const handleSearchKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (searchResults.length > 0) {
        setSearchSelectedIndex((prev) => (prev + 1) % searchResults.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (searchResults.length > 0) {
        setSearchSelectedIndex((prev) => (prev - 1 + searchResults.length) % searchResults.length);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const trimmed = searchQuery.trim();
      const picked =
        searchResults.length > 0
          ? searchResults[searchSelectedIndex] || searchResults[0]
          : null;

      // If entered text looks like a barcode or matches barcode/SKU, ask quantity via prompt
      if (trimmed) {
        const exactBarcodeMatch =
          picked &&
          (picked.barcode?.toLowerCase() === trimmed.toLowerCase() ||
            picked.sku?.toLowerCase() === trimmed.toLowerCase() ||
            /^\d{4,}$/.test(trimmed));
        if (exactBarcodeMatch) {
          openQtyPromptForBarcode(picked);
          return;
        }
      }

      if (picked) {
        handleAddProduct(picked, 1);
      } else if (trimmed) {
        try {
          const resolved = await inventoryService.resolveByBarcode(trimmed);
          if (resolved?.product) {
            openQtyPromptForBarcode(resolved.product);
            return;
          }
          const list = await inventoryService.listProducts({ search: trimmed });
          if (list.length > 0) {
            const first = list[0];
            if (
              first.barcode?.toLowerCase() === trimmed.toLowerCase() ||
              first.sku?.toLowerCase() === trimmed.toLowerCase() ||
              /^\d{4,}$/.test(trimmed)
            ) {
              openQtyPromptForBarcode(first);
            } else {
              handleAddProduct(first, 1);
            }
            return;
          }
          toast.error(`No product found matching "${trimmed}"`);
        } catch {
          toast.error("Product lookup failed");
        }
      }
    } else if (e.key === "Escape") {
      setSearchResults([]);
      setSearchQuery("");
    }
  };

  const updateLine = (id: string, updates: Partial<AgencyBillLine>) => {
    setLines((prev) =>
      prev.map((l) => (l.id === id ? { ...l, ...updates } : l))
    );
  };

  const removeLine = (id: string) => {
    setLines((prev) => prev.filter((l) => l.id !== id));
  };

  // Calculations: Accurate per-item GST Verification
  const {
    grossTotal,
    itemDiscountsTotal,
    taxableSubtotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    totalTax,
    netPayable,
    roundOff,
    gstSlabsBreakdown,
  } = useMemo(() => {
    let gross = 0;
    let itemDiscs = 0;
    let taxableSum = 0;
    let cgstSum = 0;
    let sgstSum = 0;
    let igstSum = 0;

    const slabs: Record<
      number,
      { taxable: number; cgst: number; sgst: number; igst: number; count: number }
    > = {};

    lines.forEach((l) => {
      const lineGross = Math.round(l.rate * l.quantity * 100) / 100;
      const lineDisc =
        l.discountPercent > 0
          ? Math.round(lineGross * (l.discountPercent / 100) * 100) / 100
          : 0;
      const lineNet = Math.max(0, Math.round((lineGross - lineDisc) * 100) / 100);

      gross += lineGross;
      itemDiscs += lineDisc;

      const gst = l.gstPercentage;
      let taxable = lineNet;
      let lineCgst = 0;
      let lineSgst = 0;
      let lineIgst = 0;

      if (gst > 0) {
        taxable = Math.round((lineNet / (1 + gst / 100)) * 100) / 100;
        const totalTaxAmt = Math.round((lineNet - taxable) * 100) / 100;

        if (isInterState) {
          lineIgst = totalTaxAmt;
        } else {
          const half = Math.round((totalTaxAmt / 2) * 100) / 100;
          lineCgst = half;
          lineSgst = half;
        }
      }

      taxableSum += taxable;
      cgstSum += lineCgst;
      sgstSum += lineSgst;
      igstSum += lineIgst;

      if (!slabs[gst]) {
        slabs[gst] = { taxable: 0, cgst: 0, sgst: 0, igst: 0, count: 0 };
      }
      slabs[gst].taxable += taxable;
      slabs[gst].cgst += lineCgst;
      slabs[gst].sgst += lineSgst;
      slabs[gst].igst += lineIgst;
      slabs[gst].count += 1;
    });

    const netBeforeBillDisc = Math.max(0, gross - itemDiscs);
    const finalNetRaw = Math.max(0, netBeforeBillDisc - (billDiscount || 0));
    const rounded = Math.round(finalNetRaw);
    const roundOffDiff = Math.round((rounded - finalNetRaw) * 100) / 100;

    return {
      grossTotal: gross,
      itemDiscountsTotal: itemDiscs,
      taxableSubtotal: taxableSum,
      cgstTotal: cgstSum,
      sgstTotal: sgstSum,
      igstTotal: igstSum,
      totalTax: cgstSum + sgstSum + igstSum,
      netPayable: rounded,
      roundOff: roundOffDiff,
      gstSlabsBreakdown: slabs,
    };
  }, [lines, billDiscount, isInterState]);

  const activePreviewTheme: AgencyInvoiceTheme = hoveredTheme ?? invoiceTheme;

  const previewInvoiceHtml = useMemo(() => {
    const hasRealLines = lines.length > 0;
    const sampleDate = invoiceDate
      ? new Date(invoiceDate).toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        })
      : new Date().toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        });

    const previewSale = (
      hasRealLines
        ? {
            id: "preview",
            bill_number: editingBillNumber || customInvoiceNumber.trim() || "AGY-2026-001",
            customer_name: buyerName.trim() || "SHREE GANESH TRADERS",
            customer_mobile: buyerMobile.trim() || "9876543210",
            payment_method: paymentMethod,
            payment_status: paymentMethod === "credit" ? "pending" : "paid",
            subtotal: taxableSubtotal,
            tax_amount: totalTax,
            discount: (billDiscount || 0) + itemDiscountsTotal,
            loyalty_discount: 0,
            round_off: roundOff,
            total_amount: netPayable,
            notes: billNotes || undefined,
            created_at: invoiceDate ? new Date(invoiceDate).toISOString() : new Date().toISOString(),
            pos_sale_items: lines.map((l, idx) => {
              const lineGross = Math.round(l.rate * l.quantity * 100) / 100;
              const lineDisc =
                l.discountPercent > 0
                  ? Math.round(lineGross * (l.discountPercent / 100) * 100) / 100
                  : 0;
              return {
                id: l.id || `prev-${idx}`,
                sale_id: "preview",
                product_id: l.productId || "",
                product_name: l.name,
                barcode: l.hsnCode,
                hsn_code: l.hsnCode,
                unit: l.unit,
                quantity: l.quantity,
                rate: l.rate,
                mrp: l.mrp,
                gst_percentage: l.gstPercentage,
                discount_percent: l.discountPercent,
                discount_amount: lineDisc,
                total_amount: Math.max(0, Math.round((lineGross - lineDisc) * 100) / 100),
              };
            }),
          }
        : {
            id: "sample-preview",
            bill_number: customInvoiceNumber.trim() || "AGY-2026-108",
            customer_name: buyerName.trim() || "SHREE GANESH TRADERS",
            customer_mobile: buyerMobile.trim() || "9876543210",
            payment_method: paymentMethod || "credit",
            payment_status: "pending",
            subtotal: 3180,
            tax_amount: 165.4,
            discount: 120,
            loyalty_discount: 0,
            round_off: 0,
            total_amount: 3345,
            notes: billNotes || "Sample live preview (add items to see live bill values)",
            created_at: new Date().toISOString(),
            pos_sale_items: [
              {
                id: "s1",
                sale_id: "sample-preview",
                product_id: "s1",
                product_name: "AASHIRVAAD SHUDH CHAKKI ATTA 10KG",
                hsn_code: "11010000",
                unit: "BAG",
                quantity: 5,
                rate: 420,
                mrp: 455,
                gst_percentage: 0,
                discount_percent: 2,
                total_amount: 2058,
              },
              {
                id: "s2",
                sale_id: "sample-preview",
                product_id: "s2",
                product_name: "FORTUNE SUNFLOWER OIL 1L POUCH",
                hsn_code: "15121910",
                unit: "PCS",
                quantity: 10,
                rate: 132,
                mrp: 150,
                gst_percentage: 5,
                discount_percent: 2.5,
                total_amount: 1287,
              },
            ],
          }
    ) as unknown as PosSale;

    return generateAgencyInvoiceHtml(previewSale, {
      settings,
      partyPreviousBalance: hasRealLines ? partyBalance : 4500,
      partyClosingBalance: hasRealLines
        ? partyBalance + (paymentMethod === "credit" ? netPayable : 0)
        : 7845,
      pendingBills: pendingBills.length > 0 ? pendingBills : undefined,
      includePendingBills,
      printLayout: printPageSize,
      theme: activePreviewTheme,
      includeStamp,
      buyerGstin: buyerGstin.trim() || "24AABCS1429B1Z5",
      buyerAddress:
        (shipSameAsSold ? buyerAddress : shipAddress).trim() ||
        "Main Market Road, Vapi - 396191",
      vehicleNo: vehicleNo.trim() || "GJ-15-XX-4521",
      salesman: salesman.trim() || "Ramesh Patel",
      beat: beat.trim() || "Vapi East",
      dueDate,
      invoiceDate: sampleDate,
      billNumber: previewSale.bill_number,
    });
  }, [
    activePreviewTheme,
    lines,
    invoiceDate,
    editingBillNumber,
    customInvoiceNumber,
    buyerName,
    buyerMobile,
    paymentMethod,
    taxableSubtotal,
    totalTax,
    billDiscount,
    itemDiscountsTotal,
    roundOff,
    netPayable,
    billNotes,
    settings,
    partyBalance,
    pendingBills,
    includePendingBills,
    printPageSize,
    includeStamp,
    buyerGstin,
    shipSameAsSold,
    buyerAddress,
    shipAddress,
    vehicleNo,
    salesman,
    beat,
    dueDate,
  ]);

  const handleSaveBill = async (andPrint = false) => {
    if (lines.length === 0) {
      toast.error("Please add at least one product to the agency invoice");
      return;
    }

    if (!buyerName.trim()) {
      toast.error("Buyer / Consignee name is required for wholesale agency billing");
      return;
    }

    setSaving(true);
    try {
      // 1. Resolve or Create the Party as a Customer
      let finalCustomerId = selectedCustomerId;
      let partyPrevBalance = partyBalance;

      if (!finalCustomerId) {
        // Look up by mobile or name first
        let existingCustomer: Customer | null = null;
        if (buyerMobile.trim()) {
          existingCustomer = await customerService.findForPos({ mobile: buyerMobile.trim() });
        }
        if (!existingCustomer && buyerName.trim()) {
          existingCustomer = await customerService.findForPos({ name: buyerName.trim() });
        }

        if (existingCustomer) {
          finalCustomerId = existingCustomer.id;
          partyPrevBalance = Number(existingCustomer.credit_balance) || 0;
          // Sync any new info (address or gstin) to existing record
          if (
            (buyerGstin.trim() && buyerGstin.trim() !== existingCustomer.gst_number) ||
            (buyerAddress.trim() && buyerAddress.trim() !== existingCustomer.address)
          ) {
            try {
              const updated = await customerService.updateById(existingCustomer.id, {
                name: buyerName.trim() || existingCustomer.name,
                gst_number: buyerGstin.trim() || existingCustomer.gst_number,
                address: buyerAddress.trim() || existingCustomer.address,
              });
              existingCustomer = updated;
            } catch (err) {
              console.warn("Could not sync customer details:", err);
            }
          }
        } else {
          // BRAND NEW PARTY: save them as a customer in the database!
          try {
            const rawMobile = buyerMobile.trim();
            const validMobile =
              rawMobile && rawMobile.length >= 10
                ? rawMobile
                : `999${Date.now().toString().slice(-7)}`;
            const createdParty = await customerService.upsert({
              name: buyerName.trim(),
              mobile: validMobile,
              gst_number: buyerGstin.trim() || null,
              address: buyerAddress.trim() || null,
              notes: "Auto-saved via Agency Wholesale Billing",
            });
            finalCustomerId = createdParty.id;
            partyPrevBalance = Number(createdParty.credit_balance) || 0;
            toast.success(`✨ New party "${buyerName.trim()}" saved to Customer directory!`);
          } catch (createErr) {
            console.warn("Could not auto-create customer record:", createErr);
          }
        }
      } else {
        // Customer was already selected from directory: update latest address/gstin if modified
        if (
          (buyerGstin.trim() && buyerGstin.trim() !== selectedCustomer?.gst_number) ||
          (buyerAddress.trim() && buyerAddress.trim() !== selectedCustomer?.address)
        ) {
          try {
            await customerService.updateById(finalCustomerId, {
              gst_number: buyerGstin.trim() || selectedCustomer?.gst_number,
              address: buyerAddress.trim() || selectedCustomer?.address,
            });
          } catch {}
        }
      }

      // Enforce Credit Limit & Account Status for Credit Invoices
      if (paymentMethod === "credit") {
        if (selectedCustomer?.account_status === "blocked") {
          toast.error(`Party "${buyerName.trim()}" account is blocked. Credit billing not allowed.`);
          setSaving(false);
          return;
        }

        const partyLimit = Number(selectedCustomer?.credit_limit) || 0;
        if (partyLimit > 0) {
          const currentBal = partyPrevBalance;
          const projectedBal = Math.round((currentBal + netPayable) * 100) / 100;
          if (currentBal >= partyLimit) {
            toast.error(
              `Credit limit reached for ${buyerName.trim()}! Limit: ₹${partyLimit.toFixed(2)}, Current Balance: ₹${currentBal.toFixed(2)}. Credit billing blocked.`
            );
            setSaving(false);
            return;
          }
          if (projectedBal > partyLimit) {
            const exceeded = Math.round((projectedBal - partyLimit) * 100) / 100;
            toast.error(
              `Credit limit exceeded for ${buyerName.trim()}! Limit: ₹${partyLimit.toFixed(2)}, Current: ₹${currentBal.toFixed(2)}, Bill: ₹${netPayable.toFixed(2)} (Projected: ₹${projectedBal.toFixed(2)}). Exceeds limit by ₹${exceeded.toFixed(2)}. Credit billing blocked.`
            );
            setSaving(false);
            return;
          }
        }
      }

      // Map to PosCartLine
      const cartLines: PosCartLine[] = lines.map((l) => ({
        productId: l.productId,
        name: l.name,
        barcode: l.barcode,
        unit: l.unit,
        quantity: l.quantity,
        rate: l.rate,
        discountPercent: l.discountPercent,
        gstPercentage: l.gstPercentage,
        hsnCode: l.hsnCode,
        mrp: l.mrp,
      }));

      const effectiveAddress = shipSameAsSold
        ? buyerAddress.trim()
        : shipAddress.trim() || buyerAddress.trim();

      // Full notes with agency metadata
      const agencyNotes = [
        buyerGstin ? `GSTIN: ${buyerGstin}` : "",
        effectiveAddress ? `Address: ${effectiveAddress}` : "",
        vehicleNo ? `Vehicle: ${vehicleNo}` : "",
        salesman ? `Salesman: ${salesman}` : "",
        beat ? `Beat: ${beat}` : "",
        paymentTerms ? `Terms: ${paymentTerms}` : "",
        billNotes ? `Remarks: ${billNotes}` : "",
      ]
        .filter(Boolean)
        .join(" | ");

      let savedSale: PosSale;
      if (editingSaleId) {
        savedSale = await posService.updateSale(editingSaleId, {
          customerName: buyerName.trim(),
          customerMobile: buyerMobile.trim() || null,
          paymentMethod,
          discount: Number(billDiscount) || 0,
          notes: agencyNotes || "Wholesale Agency Invoice",
          roundOff: true,
          items: lines.map((l) => ({
            id: l.originalItemId,
            productId: l.productId,
            productName: l.name,
            barcode: l.barcode,
            quantity: l.quantity,
            rate:
              l.discountPercent > 0
                ? Math.round(l.rate * (1 - l.discountPercent / 100) * 100) / 100
                : l.rate,
            gstPercentage: l.gstPercentage,
            unit: l.unit || "pcs",
            packMultiplier: 1,
          })),
        });
        toast.success(`Agency Invoice ${savedSale.bill_number} updated successfully!`);
      } else {
        savedSale = await posService.createSale({
          lines: cartLines,
          paymentMethod,
          customerId: finalCustomerId || undefined,
          customerName: buyerName.trim(),
          customerMobile: buyerMobile.trim() || undefined,
          discount: Number(billDiscount) || 0,
          notes: agencyNotes || "Wholesale Agency Invoice",
          roundOff: true,
          billNumber: customInvoiceNumber.trim() || undefined,
          createdAt: invoiceDate ? new Date(invoiceDate).toISOString() : undefined,
        });
        toast.success(`Agency Invoice ${savedSale.bill_number} created successfully!`);
      }

      setLastCreatedSale(savedSale);

      const billNet = Number(savedSale.total_amount) || netPayable;
      const closingBal = editingSaleId
        ? Number(partyPrevBalance)
        : paymentMethod === "credit"
        ? partyPrevBalance + billNet
        : partyPrevBalance;

      if (andPrint) {
        await printAgencyGstInvoice(savedSale, {
          settings,
          buyerGstin: buyerGstin.trim() || undefined,
          buyerAddress: effectiveAddress || undefined,
          vehicleNo: vehicleNo.trim() || undefined,
          salesman: salesman.trim() || undefined,
          beat: beat.trim() || undefined,
          billNumber: savedSale.bill_number,
          invoiceDate: invoiceDate
            ? new Date(invoiceDate).toLocaleDateString("en-IN")
            : undefined,
          dueDate: dueDate
            ? new Date(dueDate).toLocaleDateString("en-IN")
            : invoiceDate
            ? new Date(invoiceDate).toLocaleDateString("en-IN")
            : undefined,
          customerBalance: partyPrevBalance,
          partyPreviousBalance: partyPrevBalance,
          partyClosingBalance: closingBal,
          pendingBills: includePendingBills
            ? pendingBills.filter((b) => b.billNo && !b.billNo.toLowerCase().includes("opening"))
            : [],
          includePendingBills,
          printLayout: printPageSize,
          theme: invoiceTheme,
          includeStamp,
        });
      }

      // Reset form
      setEditingSaleId(null);
      setEditingBillNumber(null);
      setLines([]);
      setBuyerName("");
      setBuyerMobile("");
      setBuyerGstin("");
      setBuyerAddress("");
      setShipAddress("");
      setShipSameAsSold(true);
      setVehicleNo("");
      setSalesman("");
      setBeat("");
      setCustomInvoiceNumber("");
      setBillDiscount(0);
      setBillNotes("");
      setSelectedCustomerId(null);
      setSelectedCustomer(null);
      setPartyBalance(0);
      setPendingBills([]);
      setSelectedLineId(null);
      loadRecentSales();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to create agency bill";
      toast.error(msg);
      console.error("Agency billing error:", err);
    } finally {
      setSaving(false);
    }
  };

  const handleReprintSale = async (sale: PosSale) => {
    const parseNote = (prefix: string) => {
      if (!sale.notes) return undefined;
      const part = sale.notes.split("|").find((p) => p.trim().startsWith(prefix));
      return part ? part.replace(prefix, "").replace(":", "").trim() || undefined : undefined;
    };

    await printAgencyGstInvoice(sale, {
      settings,
      buyerGstin: parseNote("GSTIN"),
      buyerAddress: parseNote("Address"),
      vehicleNo: parseNote("Vehicle"),
      salesman: parseNote("Salesman"),
      beat: parseNote("Beat"),
      dueDate: sale.created_at
        ? new Date(sale.created_at).toLocaleDateString("en-IN")
        : undefined,
      printLayout: printPageSize,
      theme: invoiceTheme,
      includeStamp,
    });
  };

  const resetAllInvoice = () => {
    setEditingSaleId(null);
    setEditingBillNumber(null);
    setLines([]);
    setBuyerName("");
    setBuyerMobile("");
    setBuyerGstin("");
    setBuyerAddress("");
    setShipAddress("");
    setShipSameAsSold(true);
    setSalesman("");
    setBeat("");
    setVehicleNo("");
    setCustomInvoiceNumber("");
    setBillDiscount(0);
    setBillNotes("");
    setSelectedCustomerId(null);
    setSelectedCustomer(null);
    setPartyBalance(0);
    setPendingBills([]);
    setSelectedLineId(null);
    searchInputRef.current?.focus();
  };

  const creditLocked =
    paymentMethod === "credit" &&
    Boolean(
      selectedCustomer?.account_status === "blocked" ||
        (Number(selectedCustomer?.credit_limit) > 0 &&
          (partyBalance >= Number(selectedCustomer?.credit_limit) ||
            partyBalance + netPayable > Number(selectedCustomer?.credit_limit)))
    );

  const partyNetBalancePreview =
    paymentMethod === "credit" ? partyBalance + netPayable : partyBalance;

  return (
    <div className="space-y-4 pb-10">
      {/* CLASSIC DESKTOP INVOICE WINDOW SHELL */}
      <div className="overflow-hidden rounded-xl border-2 border-[#2a62a8] bg-[#dce8f7] shadow-lg">
        {/* Top Window Title Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-[#174a8b] via-[#225ea8] to-[#2c72c7] px-3.5 py-2 text-white border-b border-[#143d73]">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="h-4 w-4 shrink-0 text-amber-300" />
            <h1 className="truncate text-sm sm:text-base font-bold tracking-wide">
              Agency Wholesale GST Invoice — {settings?.store_name || "Odhavram General Store"}
            </h1>
            {editingSaleId && (
              <span className="inline-flex items-center gap-1 rounded bg-amber-400 px-2 py-0.5 text-[11px] font-black text-slate-950 shrink-0">
                EDITING #{editingBillNumber}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={openEditBillLookup}
              className="inline-flex items-center gap-1 rounded border border-amber-300/60 bg-amber-400/20 px-2.5 py-1 font-bold text-amber-100 hover:bg-amber-400/35 hover:text-white transition cursor-pointer"
              title="Enter bill number or last digits to edit a bill (Alt+G)"
            >
              <FileEdit className="h-3 w-3 text-amber-200" />
              <span>Edit Bill (Alt+G)</span>
            </button>
            <Link
              href="/admin/sales-history"
              className="inline-flex items-center gap-1 rounded border border-white/30 bg-white/10 px-2.5 py-1 font-semibold text-white hover:bg-white/20 transition"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Sales History</span>
            </Link>
            <Link
              href="/admin/settings"
              className="inline-flex items-center gap-1 rounded border border-white/30 bg-white/10 px-2.5 py-1 font-semibold text-white hover:bg-white/20 transition"
            >
              <Building2 className="h-3 w-3" />
              <span>GST &amp; Bank Setup</span>
            </Link>
          </div>
        </div>

        {/* TOP 3-PANEL HEADER: SOLD TO | SHIP TO | INVOICE META */}
        <div className="grid gap-2.5 p-2.5 lg:grid-cols-12">
          {/* LEFT PANEL: SOLD TO (BILL TO) */}
          <div className="lg:col-span-4 rounded-md border border-[#a9c2df] bg-[#edf4fc] p-2.5 space-y-2 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-extrabold text-[#163d6e]">Sold to</span>
                {selectedCustomer && (
                  <span className="rounded bg-blue-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    Bal: {formatPrice(partyBalance)}
                  </span>
                )}
              </div>

              <div className="relative flex-1 max-w-[210px]">
                <input
                  type="text"
                  placeholder="Select Customer..."
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-2 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
                {customerResults.length > 0 && (
                  <div className="absolute right-0 top-full z-40 mt-1 w-72 rounded-lg border border-slate-300 bg-white shadow-2xl py-1">
                    {customerResults.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleSelectCustomer(c)}
                        className="w-full text-left px-3 py-1.5 hover:bg-blue-50 text-xs transition flex justify-between"
                      >
                        <span className="font-bold text-slate-900 truncate pr-2">{c.name}</span>
                        <span className="text-slate-500 font-mono shrink-0">{c.mobile}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {selectedCustomer && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCustomerId(null);
                    setSelectedCustomer(null);
                    setPartyBalance(0);
                  }}
                  className="text-[11px] font-bold text-rose-700 hover:underline cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <input
                type="text"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="Buyer / Store Name *"
                className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-2 text-xs font-bold uppercase text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="tel"
                  value={buyerMobile}
                  onChange={(e) => setBuyerMobile(e.target.value)}
                  placeholder="Mobile No."
                  className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-2 text-xs font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <input
                  type="text"
                  value={buyerGstin}
                  onChange={(e) => setBuyerGstin(e.target.value.toUpperCase())}
                  placeholder="Buyer GSTIN"
                  className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-2 text-xs font-mono uppercase text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <textarea
                rows={2}
                value={buyerAddress}
                onChange={(e) => setBuyerAddress(e.target.value)}
                placeholder="Billing Address (City, Street, Pincode)..."
                className="w-full rounded border border-[#9cb6d6] bg-white p-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none resize-none"
              />
            </div>

            {!selectedCustomer && buyerName.trim() && (
              <p className="text-[10px] font-semibold text-emerald-800">
                ✨ New party will be auto-saved to Customer Directory on billing.
              </p>
            )}
          </div>

          {/* MIDDLE PANEL: SHIP TO / DISPATCH */}
          <div className="lg:col-span-4 rounded-md border border-[#a9c2df] bg-[#edf4fc] p-2.5 space-y-2 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[#163d6e]">Ship to</span>
              <button
                type="button"
                onClick={() => {
                  const next = !shipSameAsSold;
                  setShipSameAsSold(next);
                  if (next) setShipAddress("");
                }}
                className={cn(
                  "inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-bold transition cursor-pointer",
                  shipSameAsSold
                    ? "border-[#5d8bc4] bg-white text-[#163d6e]"
                    : "border-amber-400 bg-amber-50 text-amber-900"
                )}
              >
                <ArrowRight className="h-3 w-3 text-blue-600" />
                <span>{shipSameAsSold ? 'Same as "Sold to"' : "Custom Ship Address"}</span>
              </button>
            </div>

            <div className="space-y-1.5">
              <textarea
                rows={2}
                value={shipSameAsSold ? buyerAddress : shipAddress}
                disabled={shipSameAsSold}
                onChange={(e) => setShipAddress(e.target.value)}
                placeholder="Delivery / Consignee Address..."
                className={cn(
                  "w-full rounded border border-[#9cb6d6] p-1.5 text-xs focus:border-blue-600 focus:outline-none resize-none",
                  shipSameAsSold ? "bg-slate-100/90 text-slate-600" : "bg-white text-slate-900"
                )}
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={salesman}
                  onChange={(e) => setSalesman(e.target.value)}
                  placeholder="Salesman / Rep"
                  className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <input
                  type="text"
                  value={beat}
                  onChange={(e) => setBeat(e.target.value)}
                  placeholder="Beat / Route"
                  className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={vehicleNo}
                  onChange={(e) => setVehicleNo(e.target.value.toUpperCase())}
                  placeholder="Vehicle / Tracking #"
                  className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-2 text-xs font-mono uppercase text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <select
                  value={placeOfSupply}
                  onChange={(e) => {
                    setPlaceOfSupply(e.target.value);
                    setIsInterState(e.target.value !== "24 - Gujarat");
                  }}
                  className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-1.5 text-[11px] font-semibold text-slate-800 focus:border-blue-600 focus:outline-none"
                >
                  <option value="24 - Gujarat">24 - Gujarat (CGST+SGST)</option>
                  <option value="27 - Maharashtra">27 - MH (IGST)</option>
                  <option value="26 - DNH & Daman">26 - DNH &amp; Daman</option>
                  <option value="Other">Other State (IGST)</option>
                </select>
              </div>
            </div>
          </div>

          {/* RIGHT PANEL: INVOICE METADATA */}
          <div className="lg:col-span-4 rounded-md border border-[#a9c2df] bg-[#edf4fc] p-2.5 shadow-2xs">
            <div className="mb-1.5 flex items-center justify-between border-b border-[#b9cee7] pb-1">
              <span className="text-base font-black tracking-widest text-[#1c4b8f]">INVOICE</span>
              <span className="text-[11px] font-bold text-slate-600">
                {lastCreatedSale ? `Last: ${lastCreatedSale.bill_number}` : "Tax Invoice"}
              </span>
            </div>

            <div className="grid grid-cols-[95px_1fr] items-center gap-x-2 gap-y-1.5 text-xs">
              <span className="font-semibold text-[#163d6e]">Invoice No</span>
              <input
                type="text"
                value={customInvoiceNumber}
                onChange={(e) => setCustomInvoiceNumber(e.target.value)}
                placeholder="Auto-generate"
                className="h-7 w-full rounded border border-[#9cb6d6] bg-[#fff9df] px-2 font-mono text-xs font-bold uppercase text-slate-900 focus:border-blue-600 focus:outline-none"
              />

              <span className="font-semibold text-[#163d6e]">Date</span>
              <input
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-2 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
              />

              <span className="font-semibold text-[#163d6e]">Payment</span>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PosPaymentMethod)}
                className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-2 text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="cash">Cash Payment</option>
                <option value="credit">Credit (Khata / Udhaar)</option>
                <option value="upi">Online UPI / Bank</option>
                <option value="card">Card Payment</option>
                <option value="cheque">Cheque</option>
              </select>

              <span className="font-semibold text-[#163d6e]">Terms / Due</span>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  placeholder="Immediate"
                  className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-1.5 text-[11px] text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* ITEM TOOLBAR & PRODUCT SEARCH / BARCODE SCANNER */}
        <div className="mx-2.5 flex flex-wrap items-center gap-2 rounded-md border border-[#a9c2df] bg-[#edf4fc] px-2.5 py-1.5">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-xs font-bold text-[#163d6e]">Line count:</span>
            <span className="inline-flex h-6 min-w-7 items-center justify-center rounded border border-[#9cb6d6] bg-white px-2 font-mono text-xs font-black text-slate-900">
              {lines.length}
            </span>
          </div>

          <div className="relative flex-1 min-w-[240px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Scan barcode or search product by name to add line..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              className="h-8 w-full rounded border border-[#7ea3d1] bg-white pl-8 pr-8 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
            {searching && (
              <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-blue-600 animate-spin" />
            )}
            {!searching && searchQuery && (
              <button
                type="button"
                tabIndex={-1}
                onClick={() => {
                  setSearchQuery("");
                  setSearchResults([]);
                  setSearchSelectedIndex(0);
                  searchInputRef.current?.focus();
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {searchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-72 overflow-y-auto rounded-lg border border-slate-300 bg-white shadow-2xl divide-y divide-slate-100">
                {searchResults.map((p, idx) => {
                  const gst = Number(p.gst_percentage ?? 0);
                  const isSelected = idx === searchSelectedIndex;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        const qTrim = searchQuery.trim().toLowerCase();
                        const isBarcodeEntry =
                          Boolean(qTrim) &&
                          (p.barcode?.toLowerCase() === qTrim ||
                            p.sku?.toLowerCase() === qTrim ||
                            /^\d{4,}$/.test(qTrim));
                        if (isBarcodeEntry) {
                          openQtyPromptForBarcode(p);
                        } else {
                          handleAddProduct(p, 1);
                        }
                      }}
                      onMouseEnter={() => setSearchSelectedIndex(idx)}
                      className={cn(
                        "w-full text-left px-3 py-2 transition flex items-center justify-between gap-3",
                        isSelected ? "bg-blue-50" : "hover:bg-slate-50"
                      )}
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-xs text-slate-900 truncate">{p.name}</p>
                        <p className="text-[11px] text-slate-500">
                          Barcode: {p.barcode || "—"} · Unit: {p.unit || "pcs"} · Stock:{" "}
                          <span className={p.stock <= 5 ? "text-amber-600 font-bold" : "font-semibold"}>
                            {p.stock}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[10px] font-bold border",
                            gst === 0
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : "bg-blue-50 text-blue-800 border-blue-200"
                          )}
                        >
                          {gst}% GST
                        </span>
                        <span className="font-mono font-black text-xs text-blue-950">
                          {formatPrice(p.selling_price || p.price)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {!searching && searchQuery.trim() && searchResults.length === 0 && (
              <div className="absolute left-0 right-0 top-full z-40 mt-1 rounded-lg border border-slate-300 bg-white p-2.5 text-center text-xs text-slate-500 shadow-xl">
                No product found for &ldquo;{searchQuery}&rdquo;. Press Enter to scan exact barcode.
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => searchInputRef.current?.focus()}
              className="inline-flex h-8 items-center gap-1 rounded border border-[#8aa8ce] bg-white px-2.5 text-xs font-bold text-[#163d6e] hover:bg-blue-50 transition cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-emerald-600" />
              <span>Add item</span>
            </button>
            <button
              type="button"
              disabled={!selectedLineId}
              onClick={() => {
                if (selectedLineId) {
                  removeLine(selectedLineId);
                  setSelectedLineId(null);
                }
              }}
              className="inline-flex h-8 items-center gap-1 rounded border border-[#8aa8ce] bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-45 transition cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5 text-rose-600" />
              <span>Delete line</span>
            </button>
            {lines.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setLines([]);
                  setSelectedLineId(null);
                }}
                className="inline-flex h-8 items-center gap-1 rounded border border-rose-300 bg-white px-2.5 text-xs font-bold text-rose-700 hover:bg-rose-50 transition cursor-pointer"
              >
                Clear All
              </button>
            )}
          </div>
        </div>

        {/* LEDGER-STYLE LINE ITEMS GRID */}
        <div className="mx-2.5 mt-2 overflow-auto rounded-md border border-[#8eaad0] bg-white min-h-[210px] max-h-[340px]">
          <table className="w-full min-w-[920px] border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-gradient-to-b from-[#e8eff8] to-[#cfdcf0] text-[#163d6e] border-b border-[#8eaad0]">
              <tr className="text-[11px] font-bold">
                <th className="w-9 border-r border-[#b4cae4] px-2 py-1.5 text-center">#</th>
                <th className="w-28 border-r border-[#b4cae4] px-2 py-1.5 text-left">Item ID / HSN</th>
                <th className="min-w-[210px] border-r border-[#b4cae4] px-2 py-1.5 text-left">
                  Item Name - Description
                </th>
                <th className="w-16 border-r border-[#b4cae4] px-2 py-1.5 text-center">Qty</th>
                <th className="w-24 border-r border-[#b4cae4] px-2 py-1.5 text-right">Item Price (₹)</th>
                <th className="w-20 border-r border-[#b4cae4] px-2 py-1.5 text-right">MRP (₹)</th>
                <th className="w-16 border-r border-[#b4cae4] px-2 py-1.5 text-right">Disc %</th>
                <th className="w-28 border-r border-[#b4cae4] px-2 py-1.5 text-center">GST %</th>
                <th className="w-24 border-r border-[#b4cae4] px-2 py-1.5 text-right">Taxable</th>
                <th className="w-24 border-r border-[#b4cae4] px-2 py-1.5 text-right">Line Total (₹)</th>
                <th className="w-9 px-1 py-1.5 text-center"></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, idx) => {
                const lineGross = Math.round(l.rate * l.quantity * 100) / 100;
                const lineDisc =
                  l.discountPercent > 0
                    ? Math.round(lineGross * (l.discountPercent / 100) * 100) / 100
                    : 0;
                const lineNet = Math.max(0, Math.round((lineGross - lineDisc) * 100) / 100);
                const gst = l.gstPercentage;
                const taxable =
                  gst > 0 ? Math.round((lineNet / (1 + gst / 100)) * 100) / 100 : lineNet;

                return (
                  <tr
                    key={l.id}
                    onClick={() => setSelectedLineId(l.id)}
                    className={cn(
                      "border-b border-slate-200 transition-colors",
                      selectedLineId === l.id
                        ? "bg-amber-50/90"
                        : idx % 2 === 1
                        ? "bg-[#f6f9fd]"
                        : "bg-white hover:bg-blue-50/40"
                    )}
                  >
                    <td className="border-r border-slate-200 px-2 py-1 text-center font-mono text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="border-r border-slate-200 px-1 py-1">
                      <input
                        type="text"
                        value={l.hsnCode}
                        onChange={(e) => updateLine(l.id, { hsnCode: e.target.value })}
                        className="h-6 w-full rounded border border-transparent bg-transparent px-1 font-mono text-[11px] text-slate-700 focus:border-blue-400 focus:bg-white focus:outline-none"
                        title="HSN / SKU"
                      />
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 truncate">{l.name}</span>
                        <span className="shrink-0 text-[10px] text-slate-400">({l.unit})</span>
                      </div>
                    </td>
                    <td className="border-r border-slate-200 px-1 py-1">
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={l.quantity}
                        onChange={(e) =>
                          updateLine(l.id, {
                            quantity: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="h-6 w-full rounded border border-slate-200 bg-white px-1 text-center font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </td>
                    <td className="border-r border-slate-200 px-1 py-1">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={l.rate}
                        onChange={(e) =>
                          updateLine(l.id, {
                            rate: Math.max(0, Number(e.target.value) || 0),
                            manualRateOverride: true,
                            isCustomerPrice: false,
                          })
                        }
                        className="h-6 w-full rounded border border-slate-200 bg-white px-1.5 text-right font-mono font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                      {l.isCustomerPrice && (
                        <div className="text-right">
                          <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800">
                            Party Rate
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="border-r border-slate-200 px-1 py-1">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={l.mrp}
                        onChange={(e) =>
                          updateLine(l.id, {
                            mrp: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="h-6 w-full rounded border border-slate-200 bg-white px-1.5 text-right font-mono text-slate-600 focus:border-blue-600 focus:outline-none"
                      />
                    </td>
                    <td className="border-r border-slate-200 px-1 py-1">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={l.discountPercent}
                        onChange={(e) =>
                          updateLine(l.id, {
                            discountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                          })
                        }
                        className="h-6 w-full rounded border border-slate-200 bg-white px-1 text-right font-mono text-slate-800 focus:border-blue-600 focus:outline-none"
                      />
                    </td>
                    <td className="border-r border-slate-200 px-1 py-1">
                      <select
                        value={l.gstPercentage}
                        onChange={(e) =>
                          updateLine(l.id, { gstPercentage: Number(e.target.value) })
                        }
                        className={cn(
                          "h-6 w-full rounded border px-1 text-[11px] font-bold focus:outline-none",
                          l.gstPercentage === 0
                            ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                            : "bg-blue-50 text-blue-800 border-blue-300"
                        )}
                      >
                        {GST_SLABS.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.value}% GST
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right font-mono text-slate-700">
                      {formatPrice(taxable)}
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right font-mono font-black text-blue-950">
                      {formatPrice(lineNet)}
                    </td>
                    <td className="px-1 py-1 text-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeLine(l.id);
                          if (selectedLineId === l.id) setSelectedLineId(null);
                        }}
                        className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete row"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {/* Classic ledger blank filler rows so grid keeps structured desktop look */}
              {Array.from({ length: Math.max(0, 6 - lines.length) }).map((_, k) => (
                <tr
                  key={`blank-${k}`}
                  onClick={() => searchInputRef.current?.focus()}
                  className={cn(
                    "h-7 border-b border-slate-200 cursor-text",
                    (lines.length + k) % 2 === 1 ? "bg-[#f8fbff]" : "bg-white"
                  )}
                >
                  <td className="border-r border-slate-200 text-center text-[10px] text-slate-300">
                    {lines.length + k + 1}
                  </td>
                  <td className="border-r border-slate-200" />
                  <td className="border-r border-slate-200 px-2 text-[11px] text-slate-300">
                    {k === 0 && lines.length === 0 ? "Scan barcode or search item above..." : ""}
                  </td>
                  <td className="border-r border-slate-200" />
                  <td className="border-r border-slate-200" />
                  <td className="border-r border-slate-200" />
                  <td className="border-r border-slate-200" />
                  <td className="border-r border-slate-200" />
                  <td className="border-r border-slate-200" />
                  <td className="border-r border-slate-200" />
                  <td />
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* BOTTOM 2-PANEL ZONE: TABBED DETAILS (LEFT) + TOTALS & BALANCE CARD (RIGHT) */}
        <div className="grid gap-2.5 p-2.5 lg:grid-cols-12 items-stretch">
          {/* BOTTOM-LEFT TABBED WORKSPACE */}
          <div className="lg:col-span-7 flex flex-col rounded-md border border-[#a9c2df] bg-[#edf4fc] overflow-hidden">
            {/* Tab Strip */}
            <div className="flex flex-wrap border-b border-[#a9c2df] bg-[#d6e4f5] px-1.5 pt-1.5 gap-1">
              {(
                [
                  { id: "pending", label: "Print & Pending Bills" },
                  { id: "gst", label: `GST Slabs (${Object.keys(gstSlabsBreakdown).length})` },
                  { id: "comments", label: "Comments / Notes" },
                  { id: "bank", label: "Bank & Terms" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBottomTab(tab.id)}
                  className={cn(
                    "rounded-t border border-b-0 px-3 py-1 text-xs font-bold transition cursor-pointer",
                    bottomTab === tab.id
                      ? "border-[#8aa8ce] bg-white text-[#163d6e] -mb-px pb-1.5"
                      : "border-transparent text-slate-600 hover:bg-white/60"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Tab Content */}
            <div className="flex-1 bg-white p-3 text-xs space-y-3">
              {bottomTab === "pending" && (
                <>
                  <div className="grid gap-3 md:grid-cols-12 items-start">
                    {/* Left: Page Size, Stamp/Pending Toggles & Theme Tabs */}
                    <div className="md:col-span-6 space-y-2.5">
                      <div className="space-y-1">
                        <span className="font-bold text-slate-700 block">
                          Tax Invoice Page Size (A4 Portrait)
                        </span>
                        <div className="grid grid-cols-3 gap-1 rounded border border-slate-300 bg-slate-50 p-0.5">
                          {(
                            [
                              { id: "auto", label: "Auto" },
                              { id: "half", label: "Half A4" },
                              { id: "full", label: "Full A4" },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setPrintPageSize(opt.id)}
                              className={cn(
                                "rounded py-1 text-[11px] font-bold transition cursor-pointer",
                                printPageSize === opt.id
                                  ? "bg-[#1e5099] text-white shadow-2xs"
                                  : "text-slate-600 hover:bg-white"
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-700">
                            Invoice Layout Theme (Hover to Preview)
                          </span>
                          <span className="text-[10px] font-bold text-blue-700">
                            {hoveredTheme && hoveredTheme !== invoiceTheme
                              ? "Previewing..."
                              : "Saved"}
                          </span>
                        </div>
                        <div
                          className="grid grid-cols-2 gap-1.5"
                          onMouseLeave={() => setHoveredTheme(null)}
                        >
                          {AGENCY_INVOICE_THEMES.map((t) => {
                            const isSelected = invoiceTheme === t.id;
                            const isPreviewed = activePreviewTheme === t.id;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onMouseEnter={() => setHoveredTheme(t.id)}
                                onFocus={() => setHoveredTheme(t.id)}
                                onBlur={() => setHoveredTheme(null)}
                                onClick={() => changeInvoiceTheme(t.id)}
                                title={t.description}
                                className={cn(
                                  "flex flex-col items-start rounded-md border px-2 py-1.5 text-left transition cursor-pointer",
                                  isSelected
                                    ? "border-[#1e5099] bg-blue-50/90 ring-1 ring-[#1e5099]"
                                    : isPreviewed
                                    ? "border-amber-500 bg-amber-50"
                                    : "border-slate-300 bg-white hover:border-blue-400 hover:bg-slate-50"
                                )}
                              >
                                <div className="flex w-full items-center justify-between gap-1">
                                  <span className="text-[11px] font-bold text-slate-900 truncate">
                                    {t.label}
                                  </span>
                                  {isSelected && (
                                    <span className="rounded bg-[#1e5099] px-1 py-0.2 text-[8px] font-black uppercase text-white">
                                      Active
                                    </span>
                                  )}
                                </div>
                                <span className="text-[9px] text-slate-500 line-clamp-1">
                                  {t.id === "tally"
                                    ? "Consignee/Buyer + HSN Analysis"
                                    : t.id === "executive"
                                    ? "Navy Banner + 3-Card Header"
                                    : t.id === "compact_ledger"
                                    ? "Teal Vyapar Dual-Box Grid"
                                    : "13-Col Wholesale Format"}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1 pt-0.5">
                        <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeStamp}
                            onChange={(e) => setIncludeStamp(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                          />
                          <span className="text-[11px]">Include Official Shop Stamp on Bill</span>
                        </label>
                        <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includePendingBills}
                            onChange={(e) => setIncludePendingBills(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                          />
                          <span className="text-[11px]">Print Pending Khata Bills on Invoice</span>
                        </label>
                      </div>
                    </div>

                    {/* Right: Live Scaled Hover Preview Window */}
                    <div className="md:col-span-6 rounded-md border border-slate-300 bg-slate-100 p-1.5 flex flex-col">
                      <div className="flex items-center justify-between px-1 pb-1 text-[10px]">
                        <span className="font-bold text-slate-700 flex items-center gap-1 truncate">
                          <Eye className="h-3 w-3 text-blue-700 shrink-0" />
                          <span>
                            {hoveredTheme && hoveredTheme !== invoiceTheme
                              ? `Hover Preview: ${
                                  AGENCY_INVOICE_THEMES.find((x) => x.id === activePreviewTheme)?.label
                                }`
                              : `Live Preview: ${
                                  AGENCY_INVOICE_THEMES.find((x) => x.id === activePreviewTheme)?.label
                                }`}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowFullPreviewModal(true)}
                          className="inline-flex items-center gap-0.5 rounded bg-white border border-slate-300 px-1.5 py-0.5 text-[9px] font-bold text-[#163d6e] hover:bg-blue-50 cursor-pointer shrink-0"
                        >
                          <Maximize2 className="h-2.5 w-2.5" />
                          <span>Zoom</span>
                        </button>
                      </div>

                      <div
                        onClick={() => setShowFullPreviewModal(true)}
                        title="Click to open large preview"
                        className="relative w-full h-[210px] overflow-hidden rounded border border-slate-300 bg-white shadow-inner cursor-pointer group"
                      >
                        <iframe
                          title="Invoice Theme Live Preview"
                          srcDoc={previewInvoiceHtml}
                          sandbox=""
                          className="pointer-events-none border-0 bg-white origin-top-left"
                          style={{
                            width: "794px",
                            height: "1120px",
                            transform: "scale(0.36)",
                          }}
                        />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/60 to-transparent px-2 py-1 text-[9px] font-semibold text-white opacity-0 group-hover:opacity-100 transition flex items-center justify-between">
                          <span>{lines.length > 0 ? "Showing your live bill" : "Sample preview"}</span>
                          <span>Click to enlarge</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Pending Bills Mini Header & Table */}
                  <div className="rounded border border-amber-200 bg-amber-50/40 p-2 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Receipt className="h-3.5 w-3.5 text-amber-700" />
                        <span className="font-bold text-slate-900">
                          Pending Bills ({pendingBills.filter((b) => b.billNo && !b.billNo.toLowerCase().includes("opening")).length})
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShowAddPendingModal(true)}
                          className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-bold text-amber-900 hover:bg-amber-50 cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                          <span>Add Old Bill</span>
                        </button>
                        {pendingBills.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setIsPendingSectionExpanded(!isPendingSectionExpanded)}
                            className="text-[11px] font-bold text-blue-700 hover:underline cursor-pointer"
                          >
                            {isPendingSectionExpanded ? "Hide" : "Show"}
                          </button>
                        )}
                      </div>
                    </div>

                    {isPendingSectionExpanded && pendingBills.length > 0 && (
                      <div className="max-h-28 overflow-y-auto rounded border border-amber-200 bg-white">
                        <table className="w-full text-[11px]">
                          <thead className="bg-amber-50 text-slate-600 font-bold border-b">
                            <tr>
                              <th className="px-2 py-1 text-left">Bill No</th>
                              <th className="px-2 py-1 text-center">Date</th>
                              <th className="px-2 py-1 text-right">Amt</th>
                              <th className="px-2 py-1 text-right">Due</th>
                              <th className="w-7" />
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {pendingBills.map((b, i) => (
                              <tr key={b.id || i}>
                                <td className="px-2 py-1 font-mono font-bold">{b.billNo}</td>
                                <td className="px-2 py-1 text-center">{b.billDate}</td>
                                <td className="px-2 py-1 text-right">{formatPrice(b.billAmount)}</td>
                                <td className="px-2 py-1 text-right font-bold text-amber-900">
                                  {formatPrice(b.pendingAmount)}
                                </td>
                                <td className="px-1 py-1 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleRemovePendingBill(i)}
                                    className="text-rose-500 hover:text-rose-700"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}

              {bottomTab === "gst" && (
                <div className="overflow-x-auto">
                  {Object.keys(gstSlabsBreakdown).length === 0 ? (
                    <p className="py-6 text-center text-slate-400">
                      Add items to see per-slab SGST / CGST / IGST verification breakdown.
                    </p>
                  ) : (
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b bg-slate-50 text-[10px] font-bold uppercase text-slate-600">
                          <th className="p-1.5 text-left">GST Slab</th>
                          <th className="p-1.5 text-center">Items</th>
                          <th className="p-1.5 text-right">Taxable</th>
                          {!isInterState ? (
                            <>
                              <th className="p-1.5 text-right">SGST</th>
                              <th className="p-1.5 text-right">CGST</th>
                            </>
                          ) : (
                            <th className="p-1.5 text-right">IGST</th>
                          )}
                          <th className="p-1.5 text-right">Tax Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {Object.entries(gstSlabsBreakdown)
                          .sort(([a], [b]) => Number(a) - Number(b))
                          .map(([pct, data]) => (
                            <tr key={pct}>
                              <td className="p-1.5 font-bold">{Number(pct) === 0 ? "0% Exempt" : `${pct}% GST`}</td>
                              <td className="p-1.5 text-center">{data.count}</td>
                              <td className="p-1.5 text-right font-mono">{formatPrice(data.taxable)}</td>
                              {!isInterState ? (
                                <>
                                  <td className="p-1.5 text-right font-mono">{formatPrice(data.sgst)}</td>
                                  <td className="p-1.5 text-right font-mono">{formatPrice(data.cgst)}</td>
                                </>
                              ) : (
                                <td className="p-1.5 text-right font-mono">{formatPrice(data.igst)}</td>
                              )}
                              <td className="p-1.5 text-right font-mono font-bold">
                                {formatPrice(data.cgst + data.sgst + data.igst)}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {bottomTab === "comments" && (
                <div>
                  <label className="mb-1 block font-bold text-slate-700">
                    Invoice Remarks / Delivery Notes
                  </label>
                  <textarea
                    rows={4}
                    placeholder="Enter remarks, transporter notes, or special delivery instructions printed on tax invoice..."
                    value={billNotes}
                    onChange={(e) => setBillNotes(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white p-2 text-xs focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}

              {bottomTab === "bank" && (
                <div className="space-y-1.5 text-xs text-slate-700">
                  <p className="font-bold text-[#163d6e]">Printed Bank Details on Invoice:</p>
                  <p><b>Bank:</b> {settings?.bank_name || "TAMILNAD MERCANTILE BANK LTD"}</p>
                  <p><b>A/C No:</b> {settings?.bank_account_no || "391700050900006"}</p>
                  <p><b>IFSC:</b> {settings?.bank_ifsc || "TMBL0000391"}</p>
                  <p className="pt-1 text-[11px] text-slate-500">
                    Update bank account or terms in <Link href="/admin/settings" className="text-blue-700 underline font-semibold">Settings</Link>.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* BOTTOM-RIGHT TOTALS & BALANCE LEDGER */}
          <div className="lg:col-span-5 rounded-md border border-[#a9c2df] bg-[#edf4fc] p-3 space-y-2">
            <div className="grid grid-cols-[1fr_140px] items-center gap-x-3 gap-y-1.5 text-xs">
              <span className="font-semibold text-[#163d6e]">Special Bill Discount (₹)</span>
              <input
                type="number"
                min="0"
                step="1"
                value={billDiscount || ""}
                onChange={(e) => setBillDiscount(Math.max(0, Number(e.target.value) || 0))}
                placeholder="0.00"
                className="h-7 w-full rounded border border-[#9cb6d6] bg-white px-2 text-right font-mono font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
              />

              <span className="font-semibold text-slate-600">Sub total (Taxable)</span>
              <div className="flex h-7 items-center justify-end rounded border border-[#c5d6ea] bg-[#f8fbff] px-2 font-mono font-bold text-slate-800">
                {formatPrice(taxableSubtotal)}
              </div>

              {itemDiscountsTotal > 0 && (
                <>
                  <span className="font-semibold text-emerald-700">Item Discounts</span>
                  <div className="flex h-7 items-center justify-end rounded border border-[#c5d6ea] bg-emerald-50 px-2 font-mono font-bold text-emerald-700">
                    -{formatPrice(itemDiscountsTotal)}
                  </div>
                </>
              )}

              <span className="font-semibold text-slate-600">
                {isInterState ? "Total IGST" : "Total Tax (SGST + CGST)"}
              </span>
              <div className="flex h-7 items-center justify-end rounded border border-[#c5d6ea] bg-[#f8fbff] px-2 font-mono font-bold text-slate-800">
                {formatPrice(totalTax)}
              </div>

              {roundOff !== 0 && (
                <>
                  <span className="font-semibold text-slate-500">Round Off</span>
                  <div className="flex h-7 items-center justify-end rounded border border-[#c5d6ea] bg-[#f8fbff] px-2 font-mono text-slate-600">
                    {roundOff > 0 ? `+${roundOff.toFixed(2)}` : roundOff.toFixed(2)}
                  </div>
                </>
              )}

              <span className="text-sm font-black text-[#163d6e] pt-1 border-t border-[#b4cae4]">
                Invoice Total
              </span>
              <div className="flex h-8 items-center justify-end rounded border border-[#7ea3d1] bg-white px-2 font-mono text-base font-black text-[#163d6e] mt-1">
                {formatPrice(netPayable)}
              </div>

              <span className="font-semibold text-slate-600">Prev. Party Balance</span>
              <div className="flex h-7 items-center justify-end rounded border border-[#c5d6ea] bg-[#f8fbff] px-2 font-mono font-semibold text-slate-700">
                {formatPrice(partyBalance)}
              </div>

              <span className="font-extrabold text-rose-700">
                Party Net Balance
              </span>
              <div className="flex h-7 items-center justify-end rounded border border-rose-200 bg-rose-50 px-2 font-mono font-black text-rose-700">
                {formatPrice(partyNetBalancePreview)}
              </div>
            </div>

            {paymentMethod === "credit" && selectedCustomer && creditLocked && (
              <div className="rounded border border-rose-300 bg-rose-50 p-2 text-[11px] font-semibold text-rose-800 flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
                <span>
                  {selectedCustomer.account_status === "blocked"
                    ? "Party account blocked for credit."
                    : `Credit limit (${formatPrice(Number(selectedCustomer.credit_limit) || 0)}) exceeded.`}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* BOTTOM CLASSIC WINDOW ACTION BAR */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#9fb9d8] bg-[#c9daf0] px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={() => handleSaveBill(true)}
              loading={saving}
              disabled={creditLocked}
              className="h-9 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs gap-1.5 shadow-sm cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {editingSaleId ? `Update & Print #${editingBillNumber}` : "Save & Print Tax Invoice"}
              </span>
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => handleSaveBill(false)}
              loading={saving}
              disabled={creditLocked}
              className="h-9 border-[#7ea3d1] bg-white text-[#163d6e] hover:bg-blue-50 font-bold text-xs gap-1.5 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{editingSaleId ? "Update Bill Only" : "Save Only"}</span>
            </Button>

            {lastCreatedSale && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleReprintSale(lastCreatedSale)}
                className="h-9 border-[#7ea3d1] bg-white text-[#163d6e] hover:bg-blue-50 font-bold text-xs gap-1.5 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-blue-700" />
                <span>Print Last ({lastCreatedSale.bill_number})</span>
              </Button>
            )}

            {recentAgencySales.length > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowRecentDrawer((v) => !v)}
                className="h-9 border-[#7ea3d1] bg-white text-slate-700 hover:bg-slate-50 font-semibold text-xs gap-1 cursor-pointer"
              >
                <Receipt className="h-3.5 w-3.5 text-slate-500" />
                <span>Recent Bills ({recentAgencySales.slice(0, 5).length})</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={openEditBillLookup}
              className="h-9 border-[#7ea3d1] bg-white text-[#163d6e] hover:bg-blue-50 font-bold text-xs gap-1 cursor-pointer"
            >
              <FileEdit className="h-3.5 w-3.5 text-blue-700" />
              <span>Edit Bill (Alt+G)</span>
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={resetAllInvoice}
            className="h-9 border-rose-300 bg-white text-rose-700 hover:bg-rose-50 font-bold text-xs gap-1 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            <span>{editingSaleId ? "Cancel Edit" : "Clear / Reset"}</span>
          </Button>
        </div>
      </div>

      {/* Collapsible Recent Agency Bills for Quick Reprint */}
      {showRecentDrawer && recentAgencySales.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b pb-2">
            <h3 className="text-xs font-black uppercase tracking-wide text-slate-800">
              Recent Bills (Quick Reprint Agency Tax Invoice)
            </h3>
            <Link
              href="/admin/sales-history"
              className="text-xs font-bold text-blue-700 hover:underline flex items-center gap-1"
            >
              <span>View All in Sales History</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b text-[10px] font-bold uppercase text-slate-500">
                  <th className="py-1.5 px-2">Bill No</th>
                  <th className="py-1.5 px-2">Date</th>
                  <th className="py-1.5 px-2">Buyer / Customer</th>
                  <th className="py-1.5 px-2">Payment</th>
                  <th className="py-1.5 px-2 text-right">Amount</th>
                  <th className="py-1.5 px-2 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {recentAgencySales.slice(0, 5).map((sale) => (
                  <tr key={sale.id} className="hover:bg-slate-50">
                    <td className="py-2 px-2 font-mono font-bold text-blue-900">{sale.bill_number}</td>
                    <td className="py-2 px-2 text-slate-500">
                      {new Date(sale.created_at).toLocaleDateString("en-IN")}
                    </td>
                    <td className="py-2 px-2 font-medium text-slate-900">
                      {sale.customer_name || "Walk-in Buyer"}
                    </td>
                    <td className="py-2 px-2 uppercase text-slate-600">{sale.payment_method}</td>
                    <td className="py-2 px-2 text-right font-bold">{formatPrice(sale.total_amount)}</td>
                    <td className="py-2 px-2 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={loadingBillToForm}
                          className="h-7 text-xs font-bold gap-1 text-slate-700 border-slate-200 hover:bg-slate-100"
                          onClick={() => void loadBillIntoInvoiceForm(sale.id)}
                        >
                          <FileEdit className="h-3 w-3 text-blue-600" />
                          <span>Edit</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs font-bold gap-1 text-blue-700 border-blue-200 hover:bg-blue-50"
                          onClick={() => void handleReprintSale(sale)}
                        >
                          <Printer className="h-3 w-3" />
                          <span>Print Tax Invoice</span>
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal: Add Manual Pending Bill */}
      {showAddPendingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-gray-900 text-sm">Add Previous Pending Bill</h3>
              <button
                type="button"
                onClick={() => setShowAddPendingModal(false)}
                className="text-gray-400 hover:text-gray-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Book / Prefix (Optional)</label>
                <input
                  type="text"
                  value={manualPendingBook}
                  onChange={(e) => setManualPendingBook(e.target.value)}
                  placeholder="e.g. Series or Book (Optional)"
                  className="w-full rounded-lg border border-gray-200 p-2 font-mono uppercase"
                />
              </div>
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Bill No *</label>
                <input
                  type="text"
                  value={manualPendingBillNo}
                  onChange={(e) => setManualPendingBillNo(e.target.value)}
                  placeholder="e.g. Bill Number"
                  className="w-full rounded-lg border border-gray-200 p-2"
                />
              </div>
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Bill Date (DD/MM/YYYY)</label>
                <input
                  type="text"
                  value={manualPendingBillDate}
                  onChange={(e) => setManualPendingBillDate(e.target.value)}
                  placeholder="DD/MM/YYYY"
                  className="w-full rounded-lg border border-gray-200 p-2"
                />
              </div>
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Days</label>
                <input
                  type="number"
                  value={manualPendingDays}
                  onChange={(e) => setManualPendingDays(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-lg border border-gray-200 p-2"
                />
              </div>
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Bill Amount (₹) *</label>
                <input
                  type="number"
                  value={manualPendingBillAmt}
                  onChange={(e) => {
                    setManualPendingBillAmt(e.target.value);
                    if (!manualPendingBalAmt) setManualPendingBalAmt(e.target.value);
                  }}
                  placeholder="0.00"
                  className="w-full rounded-lg border border-gray-200 p-2"
                />
              </div>
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Pending Amount (₹) *</label>
                <input
                  type="number"
                  value={manualPendingBalAmt}
                  onChange={(e) => setManualPendingBalAmt(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-lg border border-gray-200 p-2 font-bold text-amber-900"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowAddPendingModal(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
                onClick={handleAddManualPendingBill}
              >
                Add Pending Bill
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Barcode Quantity Prompt */}
      {qtyPromptProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="agency-qty-prompt-title"
          onClick={() => {
            setQtyPromptProduct(null);
            setTimeout(() => searchInputRef.current?.focus(), 40);
          }}
        >
          <form
            onSubmit={confirmBarcodeQty}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border-2 border-[#2a62a8] bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2 border-b pb-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                  <ScanBarcode className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h3
                    id="agency-qty-prompt-title"
                    className="truncate text-sm font-bold text-slate-900"
                  >
                    {qtyPromptProduct.name}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {qtyPromptProduct.barcode ? `#${qtyPromptProduct.barcode} · ` : ""}
                    Stock: <b>{qtyPromptProduct.stock}</b> {qtyPromptProduct.unit || "pcs"} · Rate:{" "}
                    <b>{formatPrice(qtyPromptProduct.selling_price || qtyPromptProduct.price)}</b>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQtyPromptProduct(null);
                  setTimeout(() => searchInputRef.current?.focus(), 40);
                }}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700">
                Enter Quantity ({qtyPromptProduct.unit || "pcs"})
              </label>
              <input
                ref={qtyPromptInputRef}
                type="number"
                step="any"
                min="0.001"
                value={qtyPromptValue}
                onChange={(e) => setQtyPromptValue(e.target.value)}
                className="h-11 w-full rounded-lg border-2 border-blue-500 bg-blue-50/30 px-3 text-center font-mono text-xl font-black text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                autoFocus
              />
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {[1, 5, 10, 12, 24].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setQtyPromptValue(String(q));
                      qtyPromptInputRef.current?.focus();
                    }}
                    className={cn(
                      "rounded border py-1 text-xs font-bold transition cursor-pointer",
                      qtyPromptValue === String(q)
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    )}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setQtyPromptProduct(null);
                  setTimeout(() => searchInputRef.current?.focus(), 40);
                }}
              >
                Cancel (Esc)
              </Button>
              <Button type="submit" size="sm" className="bg-blue-700 hover:bg-blue-800 font-bold">
                Add to Invoice (Enter ↵)
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Edit Agency Bill by Bill Number (Alt+G) */}
      {showEditLookupModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="agency-edit-bill-title"
          onClick={() => setShowEditLookupModal(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border-2 border-[#2a62a8] bg-white p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                  <FileEdit className="h-5 w-5" />
                </span>
                <div>
                  <h3 id="agency-edit-bill-title" className="text-base font-bold text-slate-900">
                    Edit Bill by Bill Number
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
                  setTimeout(() => searchInputRef.current?.focus(), 40);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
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
                      ? "bg-blue-700 text-white"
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
                        void loadBillIntoInvoiceForm(chosen.id);
                        return;
                      }
                    }
                  }}
                  placeholder="e.g. 2027-0004, 2026-4, or 0004"
                  className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 font-mono text-sm font-bold text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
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
                        disabled={loadingBillToForm}
                        onClick={() => void loadBillIntoInvoiceForm(m.id)}
                        className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-xs transition ${
                          idx === editBillMatchIndex
                            ? "bg-blue-50 ring-1 ring-inset ring-blue-400"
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

      {/* Full-Size Invoice Theme Preview Modal */}
      {showFullPreviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs">
          <div className="flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-[#1e5099] px-4 py-2.5 text-white">
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 text-blue-200" />
                <div>
                  <h3 className="text-sm font-bold leading-tight">
                    Invoice Print Theme Preview —{" "}
                    {AGENCY_INVOICE_THEMES.find((t) => t.id === activePreviewTheme)?.label}
                  </h3>
                  <p className="text-[11px] text-blue-100">
                    Hover any theme tab below to preview its layout, or click to select
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setHoveredTheme(null);
                  setShowFullPreviewModal(false);
                }}
                className="rounded p-1 hover:bg-white/15 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Interactive Hover Theme Tab Bar */}
            <div
              className="flex flex-wrap items-center gap-2 border-b bg-slate-100 px-4 py-2"
              onMouseLeave={() => setHoveredTheme(null)}
            >
              {AGENCY_INVOICE_THEMES.map((t) => {
                const isSelected = invoiceTheme === t.id;
                const isPreviewed = activePreviewTheme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onMouseEnter={() => setHoveredTheme(t.id)}
                    onFocus={() => setHoveredTheme(t.id)}
                    onClick={() => changeInvoiceTheme(t.id)}
                    className={cn(
                      "rounded-lg border px-3 py-1.5 text-left transition cursor-pointer",
                      isSelected
                        ? "border-[#1e5099] bg-[#1e5099] text-white shadow-sm"
                        : isPreviewed
                        ? "border-amber-500 bg-amber-50 text-slate-900"
                        : "border-slate-300 bg-white text-slate-700 hover:border-blue-400"
                    )}
                  >
                    <div className="text-xs font-bold">{t.label}</div>
                    <div
                      className={cn(
                        "text-[10px]",
                        isSelected ? "text-blue-100" : "text-slate-500"
                      )}
                    >
                      {t.description}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Scaled Crisp A4 Document Viewer */}
            <div className="flex-1 overflow-auto bg-slate-200/80 p-4 flex justify-center">
              <div className="bg-white shadow-xl border border-slate-300 w-[794px] min-h-[1122px] shrink-0">
                <iframe
                  title="Full Invoice Preview"
                  srcDoc={previewInvoiceHtml}
                  sandbox=""
                  className="h-[1122px] w-[794px] border-0 bg-white"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bill Editor loads directly into main invoice form above */}
    </div>
  );
}
