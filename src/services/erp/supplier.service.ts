import { requireClient } from "@/lib/supabase/client";
import { encodeSupplierAddress, extractSupplierMeta, hydrateSupplier } from "@/utils/supplier-meta";
import type { PurchaseBill, Supplier, SupplierPayment, SupplierWithStats } from "@/types/erp";

export const supplierService = {
  async list(): Promise<Supplier[]> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("suppliers")
      .select("*")
      .order("name");
    if (error) throw error;
    return ((data ?? []) as Supplier[]).map(hydrateSupplier);
  },

  async listWithStats(): Promise<SupplierWithStats[]> {
    const suppliers = await this.list();
    if (suppliers.length === 0) return [];

    const supabase = requireClient();
    const ids = suppliers.map((s) => s.id);
    const [billsRes, paymentsRes, returnsRes] = await Promise.all([
      supabase
        .from("purchase_bills")
        .select("supplier_id, total_amount, invoice_date, payment_type")
        .in("supplier_id", ids),
      supabase
        .from("supplier_payments")
        .select("supplier_id, amount, reference_number")
        .in("supplier_id", ids),
      supabase
        .from("purchase_returns")
        .select("supplier_id, total_amount")
        .in("supplier_id", ids),
    ]);

    const bills = billsRes.data ?? [];
    const payments = paymentsRes.data ?? [];
    const returns = returnsRes.data ?? [];

    return suppliers.map((s) => {
      const supplierBills = bills.filter((b) => b.supplier_id === s.id);
      const supplierPayments = payments.filter((p) => p.supplier_id === s.id);
      const supplierReturns = returns.filter((r) => r.supplier_id === s.id);
      const sorted = [...supplierBills].sort(
        (a, b) => new Date(b.invoice_date).getTime() - new Date(a.invoice_date).getTime()
      );

      const totalCreditPurchases = supplierBills
        .filter((b) => b.payment_type !== "cash")
        .reduce((sum, b) => sum + Number(b.total_amount || 0), 0);

      const totalManualPayments = supplierPayments
        .filter((p) => !String(p.reference_number || "").startsWith("CASH-PUR-"))
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);

      const totalReturns = supplierReturns.reduce(
        (sum, r) => sum + Number(r.total_amount || 0),
        0
      );

      // If no bills exist at all, supplier cannot have bill-based outstanding due
      const exactOutstanding =
        supplierBills.length === 0
          ? 0
          : Math.max(
              0,
              Math.round((totalCreditPurchases - totalManualPayments - totalReturns) * 100) / 100
            );

      // Heal stale cached outstanding_amount in suppliers table if drifted
      if (Math.abs(Number(s.outstanding_amount || 0) - exactOutstanding) > 0.01) {
        void supabase
          .from("suppliers")
          .update({
            outstanding_amount: exactOutstanding,
            updated_at: new Date().toISOString(),
          })
          .eq("id", s.id);
      }

      return {
        ...s,
        outstanding_amount: exactOutstanding,
        total_purchases: supplierBills.reduce((sum, b) => sum + Number(b.total_amount || 0), 0),
        last_purchase_date: sorted[0]?.invoice_date ?? null,
        purchase_count: supplierBills.length,
      };
    });
  },

  async upsert(supplier: Partial<Supplier> & { name: string }): Promise<Supplier> {
    const supabase = requireClient();
    const plainAddress = extractSupplierMeta(supplier.address).plainAddress;

    const fullPayload: Record<string, unknown> = {
      name: supplier.name.trim(),
      mobile: supplier.mobile?.trim() || null,
      alt_mobile: supplier.alt_mobile?.trim() || null,
      gst_number: supplier.gst_number?.trim().toUpperCase() || null,
      fssai_number: supplier.fssai_number?.trim() || null,
      address: plainAddress || null,
      state: supplier.state?.trim() || null,
      state_code: supplier.state_code?.trim() || null,
      salesman_name: supplier.salesman_name?.trim() || null,
      salesman_mobile: supplier.salesman_mobile?.trim() || null,
      email: supplier.email?.trim() || null,
    };

    const coreFallbackPayload: Record<string, unknown> = {
      name: supplier.name.trim(),
      mobile: supplier.mobile?.trim() || null,
      gst_number: supplier.gst_number?.trim().toUpperCase() || null,
      email: supplier.email?.trim() || null,
      address: encodeSupplierAddress(plainAddress, {
        alt_mobile: supplier.alt_mobile,
        fssai_number: supplier.fssai_number,
        state: supplier.state,
        state_code: supplier.state_code,
        salesman_name: supplier.salesman_name,
        salesman_mobile: supplier.salesman_mobile,
      }),
    };

    const isMissingColumnErr = (err: { message?: string; code?: string } | null) => {
      if (!err) return false;
      const msg = String(err.message || "").toLowerCase();
      return (
        err.code === "PGRST204" ||
        err.code === "42703" ||
        msg.includes("column") ||
        msg.includes("schema cache")
      );
    };

    if (supplier.id) {
      let { data, error } = await supabase
        .from("suppliers")
        .update({ ...fullPayload, updated_at: new Date().toISOString() })
        .eq("id", supplier.id)
        .select()
        .single();

      if (isMissingColumnErr(error)) {
        const retry = await supabase
          .from("suppliers")
          .update({ ...coreFallbackPayload, updated_at: new Date().toISOString() })
          .eq("id", supplier.id)
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }
      if (error) throw error;
      return hydrateSupplier(data as Supplier);
    }

    let { data, error } = await supabase
      .from("suppliers")
      .insert(fullPayload)
      .select()
      .single();

    if (isMissingColumnErr(error)) {
      const retry = await supabase
        .from("suppliers")
        .insert(coreFallbackPayload)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }
    if (error) throw error;
    return hydrateSupplier(data as Supplier);
  },

  async delete(id: string): Promise<void> {
    const supabase = requireClient();
    const [billsCountRes, paymentsCountRes, returnsCountRes] = await Promise.all([
      supabase
        .from("purchase_bills")
        .select("id", { count: "exact", head: true })
        .eq("supplier_id", id),
      supabase
        .from("supplier_payments")
        .select("id", { count: "exact", head: true })
        .eq("supplier_id", id),
      supabase
        .from("purchase_returns")
        .select("id", { count: "exact", head: true })
        .eq("supplier_id", id),
    ]);

    const billCount = billsCountRes.count ?? 0;
    const payCount = paymentsCountRes.count ?? 0;
    const retCount = returnsCountRes.count ?? 0;

    if (billCount > 0 || payCount > 0 || retCount > 0) {
      const parts: string[] = [];
      if (billCount > 0) parts.push(`${billCount} purchase bill(s)`);
      if (payCount > 0) parts.push(`${payCount} payment(s)`);
      if (retCount > 0) parts.push(`${retCount} purchase return(s)`);
      throw new Error(
        `Cannot delete this supplier because they have ${parts.join(", ")} linked. Remove those transactions first or edit the supplier details.`
      );
    }

    const { error } = await supabase.from("suppliers").delete().eq("id", id);
    if (error) throw error;
  },

  async recordPayment(params: {
    supplierId: string;
    amount: number;
    paymentMethod: string;
    referenceNumber?: string;
    notes?: string;
    paymentDate?: string;
    purchaseBillId?: string;
  }): Promise<SupplierPayment> {
    const supabase = requireClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const insertPayload: Record<string, unknown> = {
      supplier_id: params.supplierId,
      amount: params.amount,
      payment_method: params.paymentMethod,
      reference_number: params.referenceNumber ?? null,
      notes: params.notes ?? null,
      payment_date: params.paymentDate ?? new Date().toISOString().slice(0, 10),
      created_by: user?.id ?? null,
    };
    if (params.purchaseBillId) {
      insertPayload.purchase_bill_id = params.purchaseBillId;
    }

    let insertRes = await supabase.from("supplier_payments").insert(insertPayload).select().single();
    if (insertRes.error && insertRes.error.message.includes("purchase_bill_id")) {
      delete insertPayload.purchase_bill_id;
      insertRes = await supabase.from("supplier_payments").insert(insertPayload).select().single();
    }
    if (insertRes.error) throw insertRes.error;

    await this.syncSupplierOutstanding(params.supplierId);

    return insertRes.data as SupplierPayment;
  },

  async updatePayment(params: {
    paymentId: string;
    supplierId: string;
    amount: number;
    paymentMethod: string;
    referenceNumber?: string | null;
    notes?: string | null;
    paymentDate?: string;
    purchaseBillId?: string | null;
  }): Promise<SupplierPayment> {
    const supabase = requireClient();
    const { data: oldPayment, error: fetchErr } = await supabase
      .from("supplier_payments")
      .select("*")
      .eq("id", params.paymentId)
      .single();
    if (fetchErr || !oldPayment) throw new Error("Payment record not found");

    const newAmount = Number(params.amount) || 0;

    const updatePayload: Record<string, unknown> = {
      supplier_id: params.supplierId,
      amount: newAmount,
      payment_method: params.paymentMethod,
      reference_number: params.referenceNumber ?? null,
      notes: params.notes ?? null,
      payment_date: params.paymentDate ?? oldPayment.payment_date,
    };
    if (params.purchaseBillId !== undefined) {
      updatePayload.purchase_bill_id = params.purchaseBillId;
    }

    let updRes = await supabase
      .from("supplier_payments")
      .update(updatePayload)
      .eq("id", params.paymentId)
      .select()
      .single();

    if (updRes.error && updRes.error.message.includes("purchase_bill_id")) {
      delete updatePayload.purchase_bill_id;
      updRes = await supabase
        .from("supplier_payments")
        .update(updatePayload)
        .eq("id", params.paymentId)
        .select()
        .single();
    }
    if (updRes.error) throw updRes.error;

    if (oldPayment.supplier_id && oldPayment.supplier_id !== params.supplierId) {
      await this.syncSupplierOutstanding(oldPayment.supplier_id);
    }
    await this.syncSupplierOutstanding(params.supplierId);

    return updRes.data as SupplierPayment;
  },

  async deletePayment(paymentId: string): Promise<void> {
    const supabase = requireClient();
    const { data: payment, error: pErr } = await supabase
      .from("supplier_payments")
      .select("*")
      .eq("id", paymentId)
      .single();
    if (pErr || !payment) throw new Error("Payment record not found");

    const { error } = await supabase.from("supplier_payments").delete().eq("id", paymentId);
    if (error) throw error;

    if (payment.supplier_id) {
      await this.syncSupplierOutstanding(payment.supplier_id);
    }
  },

  /**
   * Reconciles and persists suppliers.outstanding_amount directly from
   * credit purchase_bills minus non-auto-cash supplier_payments.
   */
  async syncSupplierOutstanding(supplierId: string): Promise<number> {
    if (!supplierId) return 0;
    const supabase = requireClient();

    const [billsRes, paymentsRes, returnsRes] = await Promise.all([
      supabase
        .from("purchase_bills")
        .select("total_amount, payment_type")
        .eq("supplier_id", supplierId),
      supabase
        .from("supplier_payments")
        .select("amount, reference_number")
        .eq("supplier_id", supplierId),
      supabase
        .from("purchase_returns")
        .select("total_amount")
        .eq("supplier_id", supplierId),
    ]);

    if (billsRes.error) throw billsRes.error;
    if (paymentsRes.error) throw paymentsRes.error;
    if (returnsRes.error) throw returnsRes.error;

    const bills = billsRes.data ?? [];
    const totalCreditPurchases = bills
      .filter((b) => b.payment_type !== "cash")
      .reduce((sum, b) => sum + Number(b.total_amount || 0), 0);

    const totalManualPayments = (paymentsRes.data ?? [])
      .filter((p) => !String(p.reference_number || "").startsWith("CASH-PUR-"))
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const totalReturns = (returnsRes.data ?? []).reduce(
      (sum, r) => sum + Number(r.total_amount || 0),
      0
    );

    const exactOutstanding =
      bills.length === 0
        ? 0
        : Math.max(
            0,
            Math.round((totalCreditPurchases - totalManualPayments - totalReturns) * 100) / 100
          );

    const { error: updErr } = await supabase
      .from("suppliers")
      .update({
        outstanding_amount: exactOutstanding,
        updated_at: new Date().toISOString(),
      })
      .eq("id", supplierId);

    if (updErr) throw updErr;
    return exactOutstanding;
  },

  async getSupplierBillsWithBalances(supplierId: string) {
    const supabase = requireClient();
    const [billsRes, paymentsRes] = await Promise.all([
      supabase
        .from("purchase_bills")
        .select("id, bill_number, invoice_date, total_amount, payment_type, notes")
        .eq("supplier_id", supplierId)
        .order("invoice_date", { ascending: false }),
      supabase
        .from("supplier_payments")
        .select("id, amount, reference_number, purchase_bill_id")
        .eq("supplier_id", supplierId),
    ]);

    const bills = billsRes.data ?? [];
    const payments = paymentsRes.data ?? [];

    return bills.map((bill) => {
      const isCash = bill.payment_type === "cash";
      if (isCash) {
        return {
          ...bill,
          paidAmount: Number(bill.total_amount),
          pendingAmount: 0,
          isFullySettled: true,
        };
      }

      const billNumber = bill.bill_number.trim().toLowerCase();
      let paid = 0;
      for (const p of payments) {
        if (p.purchase_bill_id === bill.id) {
          paid += Number(p.amount);
        } else if (p.reference_number && p.reference_number.toLowerCase().includes(billNumber)) {
          paid += Number(p.amount);
        }
      }

      const pending = Math.max(0, Math.round((Number(bill.total_amount) - paid) * 100) / 100);
      return {
        ...bill,
        paidAmount: Math.round(paid * 100) / 100,
        pendingAmount: pending,
        isFullySettled: pending <= 0.01,
      };
    }).sort((a, b) => {
      if (a.isFullySettled !== b.isFullySettled) {
        return a.isFullySettled ? 1 : -1;
      }
      return new Date(b.invoice_date).getTime() - new Date(a.invoice_date).getTime();
    });
  },

  async getPayments(supplierId: string): Promise<SupplierPayment[]> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("supplier_payments")
      .select("*")
      .eq("supplier_id", supplierId)
      .order("payment_date", { ascending: false });
    if (error) throw error;
    return (data ?? []) as SupplierPayment[];
  },

  async listAllPayments(): Promise<
    (SupplierPayment & {
      suppliers?: {
        id: string;
        name: string;
        mobile?: string | null;
        gst_number?: string | null;
        address?: string | null;
        outstanding_amount?: number;
      } | null;
    })[]
  > {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("supplier_payments")
      .select("*, suppliers(id, name, mobile, gst_number, address, outstanding_amount)")
      .order("payment_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    return (data ?? []) as (SupplierPayment & {
      suppliers?: {
        id: string;
        name: string;
        mobile?: string | null;
        gst_number?: string | null;
        address?: string | null;
        outstanding_amount?: number;
      } | null;
    })[];
  },

  async getPurchaseHistory(supplierId: string): Promise<PurchaseBill[]> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("purchase_bills")
      .select("*, purchase_items(*, products(name))")
      .eq("supplier_id", supplierId)
      .order("invoice_date", { ascending: false });
    if (error) throw error;
    return (data ?? []) as PurchaseBill[];
  },

  async getLedger(supplierId: string) {
    const supabase = requireClient();
    const [purchases, payments, returnsRes] = await Promise.all([
      this.getPurchaseHistory(supplierId),
      this.getPayments(supplierId),
      supabase
        .from("purchase_returns")
        .select("id, return_number, return_date, total_amount, reason, reason_notes, notes")
        .eq("supplier_id", supplierId)
        .order("return_date", { ascending: false }),
    ]);

    type LedgerEntry = {
      date: string;
      type: "purchase" | "payment" | "purchase_return";
      reference: string;
      debit: number;
      credit: number;
      paymentId?: string;
      paymentMethod?: string;
      notes?: string | null;
    };

    const entries: LedgerEntry[] = [
      ...purchases.map((p) => ({
        date: p.invoice_date,
        type: "purchase" as const,
        reference: `${p.bill_number}${p.payment_type === "cash" ? " (Cash Paid)" : ""}`,
        debit: Number(p.total_amount),
        credit: 0,
      })),
      ...payments.map((p) => ({
        date: p.payment_date,
        type: "payment" as const,
        reference: p.reference_number ?? p.payment_method,
        debit: 0,
        credit: Number(p.amount),
        paymentId: p.id,
        paymentMethod: p.payment_method,
        notes: p.notes,
      })),
      ...(returnsRes.data ?? []).map((pr) => ({
        date: pr.return_date,
        type: "purchase_return" as const,
        reference: `${pr.return_number} (Debit Note${pr.reason ? ` · ${pr.reason}` : ""})`,
        debit: 0,
        credit: Number(pr.total_amount || 0),
        notes: pr.reason_notes ?? pr.notes,
      })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return entries;
  },
};
