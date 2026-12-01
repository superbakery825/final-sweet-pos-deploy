/**
 * Authentication Permissions & Route Access Registry
 * ==================================================
 * Defines system permission keys, user-friendly labels, and the
 * canonical mapping between frontend client routes and required permissions.
 */

// ============================================================================
// Granular Permission Definitions
// ============================================================================

export const AUTH_PERMISSIONS = [
  { key: "dashboard", label: "Dashboard" },
  { key: "sales", label: "Sale Entry" },
  { key: "inventory", label: "Items & Inventory" },
  { key: "customers", label: "Customers" },
  { key: "phone-book", label: "Phone Book" },
  { key: "employees", label: "Employee Management" },
  { key: "employee-history", label: "Employee History" },
  { key: "employee-payment", label: "Employee Payment" },
  { key: "sale-history", label: "Sale History" },
  { key: "vendors", label: "Vendors" },
  { key: "purchases", label: "Purchases" },
  { key: "bank-accounts", label: "Bank Accounts" },
  { key: "finance", label: "Receive & Payment" },
  { key: "expenses", label: "Expenses" },
  { key: "cashbook", label: "Cashbook" },
  { key: "reports", label: "Reports" },
  { key: "notifications", label: "Notifications" },
  { key: "settings", label: "Settings" },
  { key: "user-management", label: "User Management" },
  { key: "backup", label: "Backup & Export" },
] as const;

/**
 * Union type representing all allowable permission key strings.
 */
export type AuthPermissionKey = typeof AUTH_PERMISSIONS[number]["key"];

// ============================================================================
// Route-to-Permission Mapping
// ============================================================================

export const AUTH_ROUTE_PERMISSIONS: Record<string, AuthPermissionKey> = {
  "/": "dashboard",
  "/sale-entry": "sales",
  "/items": "inventory",
  "/customers": "customers",
  "/phone-book": "phone-book",
  "/sale-history": "sale-history",
  "/employees": "employees",
  "/employee-history": "employee-history",
  "/employee-payment": "employee-payment",
  "/vendors": "vendors",
  "/purchase-entry": "purchases",
  "/purchase-history": "purchases",
  "/bank-accounts": "bank-accounts",
  "/receive": "finance",
  "/payment": "finance",
  "/expenses": "expenses",
  "/cashbook": "cashbook",
  "/order-sheet": "inventory",
  "/reports": "reports",
  "/notifications": "notifications",
  "/settings": "settings",
  "/user-management": "user-management",
  "/backup": "backup",
};
