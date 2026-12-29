import {
  ADMIN_ROLES,
  CASHIER_ROLES,
  STAFF_ROLES,
  type ErpRole,
} from "@/lib/erp/constants";
import type { UserRole } from "@/types/database";

export function isErpStaff(role?: UserRole | string | null): boolean {
  return STAFF_ROLES.includes(role as ErpRole);
}

export function isErpAdmin(role?: UserRole | string | null): boolean {
  return ADMIN_ROLES.includes(role as ErpRole);
}

export function isSuperAdmin(role?: UserRole | string | null): boolean {
  return role === "super_admin";
}

export function canAccessPos(role?: UserRole | string | null): boolean {
  return CASHIER_ROLES.includes(role as ErpRole);
}

export function canManageInventory(role?: UserRole | string | null): boolean {
  return ["super_admin", "admin", "staff", "stock_purchase_manager"].includes(
    role ?? ""
  );
}

export function canManageAccounting(role?: UserRole | string | null): boolean {
  return isErpAdmin(role) || role === "accountant";
}

export function isCashier(role?: UserRole | string | null): boolean {
  return role === "cashier";
}

export function isStockPurchaseManager(role?: UserRole | string | null): boolean {
  return role === "stock_purchase_manager";
}

export function isAccountant(role?: UserRole | string | null): boolean {
  return role === "accountant";
}

export const CASHIER_ALLOWED_ROUTES = [
  "/admin/pos",
  "/admin/quick-pos",
  "/admin/sales-history",
] as const;

export const STOCK_PURCHASE_ALLOWED_ROUTES = [
  "/admin/inventory",
  "/admin/stock-history",
  "/admin/stock-adjustment",
  "/admin/dead-stock",
  "/admin/barcode",
  "/admin/barcode-label",
  "/admin/barcode-labels",
  "/admin/barcode-lable",
  "/admin/expiry",
  "/admin/reorder",
  "/admin/purchases",
  "/admin/purchase-returns",
  "/admin/suppliers",
  "/admin/supplier-payments",
  "/admin/products",
  "/admin/categories",
] as const;

export const ACCOUNTANT_ALLOWED_ROUTES = [
  "/admin", // Exact Dashboard match (handled specially so it doesn't grant all /admin/*)
  "/admin/reports",
  "/admin/profit-loss",
  "/admin/sales-history",
  "/admin/sales-returns",
  "/admin/refunds",
  "/admin/cash-closing",
  "/admin/agency-billing",
  "/admin/purchases",
  "/admin/purchase-returns",
  "/admin/suppliers",
  "/admin/supplier-payments",
  "/admin/customers",
  "/admin/credit",
  "/admin/party-statements",
  "/admin/customer-statements",
  "/admin/expenses",
  "/admin/inventory",
  "/admin/stock-history",
  "/admin/dead-stock",
  "/admin/expiry",
] as const;

export function getDefaultAdminRoute(role?: UserRole | string | null): string {
  if (role === "cashier") return "/admin/pos";
  if (role === "stock_purchase_manager") return "/admin/inventory";
  if (role === "accountant") return "/admin/reports";
  return "/admin";
}

export function getRolePortalLabel(role?: UserRole | string | null): string {
  if (role === "cashier") return "Cashier POS";
  if (role === "stock_purchase_manager") return "Stock & Purchase";
  if (role === "accountant") return "Accounts & Reports";
  if (role === "super_admin") return "Super Admin";
  return "Admin Portal";
}

export function getRoleRestrictedInfo(role?: UserRole | string | null): {
  summary: string;
  ctaLabel: string;
} {
  if (role === "cashier") {
    return {
      summary:
        "Your role (Cashier) only has access to POS Billing, Quick Billing, and Sales History.",
      ctaLabel: "Go to POS Billing",
    };
  }
  if (role === "stock_purchase_manager") {
    return {
      summary:
        "Your role (Stock & Purchase Manager) only has access to Inventory, Purchasing, Suppliers, Products, Categories, and Barcode Labels.",
      ctaLabel: "Go to Inventory",
    };
  }
  if (role === "accountant") {
    return {
      summary:
        "Your role (Accountant) only has access to Dashboard, Reports, Profit & Loss, Accounting Registers, Credit Khata, Party Statements, Expenses, Cash Closing, and Stock Audits.",
      ctaLabel: "Go to Reports",
    };
  }
  return {
    summary: "You do not have permission to view this section.",
    ctaLabel: "Go to Home",
  };
}

function matchesAllowedPath(
  cleanPath: string,
  allowedRoute: string,
  exactOnly = false
): boolean {
  if (cleanPath === allowedRoute) return true;
  if (exactOnly) return false;
  return cleanPath.startsWith(`${allowedRoute}/`);
}

export function canAccessAdminRoute(
  role: UserRole | string | null | undefined,
  pathname: string
): boolean {
  if (!isErpStaff(role)) return false;

  const [rawPath, rawQuery = ""] = pathname.split("#")[0].split("?");
  const cleanPath = rawPath.replace(/\/+$/, "") || "/";

  if (role === "cashier") {
    return CASHIER_ALLOWED_ROUTES.some((route) =>
      matchesAllowedPath(cleanPath, route)
    );
  }

  if (role === "stock_purchase_manager") {
    // Keep Store Offers & Home Page Banners restricted to admins
    if (
      cleanPath === "/admin/products" &&
      (rawQuery.includes("tab=offers") || rawQuery.includes("tab=banners"))
    ) {
      return false;
    }
    return STOCK_PURCHASE_ALLOWED_ROUTES.some((route) =>
      matchesAllowedPath(cleanPath, route)
    );
  }

  if (role === "accountant") {
    return ACCOUNTANT_ALLOWED_ROUTES.some((route) =>
      matchesAllowedPath(cleanPath, route, route === "/admin")
    );
  }

  return true;
}
