import { z } from 'zod';
import { 
  insertCategorySchema, categories,
  insertManufacturerSchema, manufacturers,
  insertVendorSchema, vendors,
  insertPriceGroupSchema, priceGroups,
  insertBankAccountSchema, bankAccounts,
  insertItemSchema, items,
  insertItemPriceSchema, itemPrices,
  insertCustomerSchema, customers,
  insertPhoneBookEntrySchema, phoneBookEntries,
  insertSaleSchema, sales,
  insertPurchaseSchema, purchases,
  insertExpenseSchema, expenses,
  saleItems
} from './schema';

export const errorSchemas = {
  validation: z.object({
    message: z.string(),
    field: z.string().optional(),
  }),
  notFound: z.object({
    message: z.string(),
  }),
  internal: z.object({
    message: z.string(),
  }),
};

// Extended schemas for API
const money = z.number().finite().nonnegative();
const positiveMoney = z.number().finite().positive();
const r2 = (n: number) => Math.round(n * 100) / 100;
const saleLine = z.object({
  itemId: z.number().int().positive(),
  quantity: z.number().finite()
    .refine((q) => q !== 0, { message: "Quantity cannot be zero" })
    .transform((q) => r2(q))
    .refine((q) => q !== 0, { message: "Quantity rounds to zero; minimum is ±0.01" }),
  rate: money,
  total: z.number().finite().transform((t) => r2(t)),
}).refine((line) => Math.abs(line.total - r2(line.quantity * line.rate)) <= 0.01, {
  message: "Line total must equal quantity × rate (rounded to 2dp)",
  path: ["total"],
});
const createSaleBody = z.object({
  customerId: z.number().int().positive().optional(),
  vendorId: z.number().int().positive().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  paymentMethod: z.enum(['cash', 'bank']),
  bankAccountId: z.number().int().positive().nullable().optional(),
  totalAmount: z.number().finite().transform((t) => r2(t)),
  paidAmount: money.default(0),
  bankPaid: money.default(0),
  items: z.array(saleLine).min(1),
}).refine((sale) => Math.abs(r2(sale.items.reduce((sum, line) => sum + line.total, 0)) - sale.totalAmount) <= 0.01, {
  message: "Invoice total must equal the sum of its lines",
  path: ["totalAmount"],
}).refine((sale) => sale.bankPaid <= sale.paidAmount + 0.01, {
  message: "Bank paid cannot exceed the paid amount",
  path: ["bankPaid"],
}).refine((sale) => sale.paymentMethod === "bank" ? sale.bankPaid > 0 && Boolean(sale.bankAccountId) : sale.bankPaid === 0 && !sale.bankAccountId, {
  message: "Payment method, bank amount, and bank account must agree",
  path: ["paymentMethod"],
});

const reportParams = z.object({
  date: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
}).optional();

const moneySplitSchema = z.object({
  total: z.number(),
  cash: z.number(),
  bank: z.number(),
});

const purchaseLine = z.object({
  itemId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().positive()
    .transform((q) => r2(q))
    .refine((q) => q > 0, { message: "Quantity rounds to zero; minimum is 0.01" }),
  cost: positiveMoney,
  total: money.transform((t) => r2(t)),
  reorderLevel: z.coerce.number().int().nonnegative().nullable().optional(),
  expiryDate: z.string().nullable().optional(),
});
export const createPurchaseBody = z.object({
  vendorId: z.coerce.number().int().positive().optional(),
  customerId: z.coerce.number().int().positive().optional(),
  totalAmount: money,
  paidAmount: money.default(0),
  bankPaid: money.default(0),
  bankAccountId: z.coerce.number().int().positive().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  items: z.array(purchaseLine).min(1),
}).superRefine((purchase, ctx) => {
  const total = r2(purchase.items.reduce((sum, line) => sum + line.total, 0));
  if (Math.abs(total - purchase.totalAmount) > 0.01) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invoice total must equal the sum of its lines", path: ["totalAmount"] });
  if (purchase.paidAmount > purchase.totalAmount + 0.01) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Paid amount cannot exceed the invoice total", path: ["paidAmount"] });
  if (purchase.bankPaid > purchase.paidAmount + 0.01) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Bank paid cannot exceed the paid amount", path: ["bankPaid"] });
  if (purchase.bankPaid > 0 && !purchase.bankAccountId) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A bank account is required for bank payment", path: ["bankAccountId"] });
});

export const heldPurchaseCartItemSchema = z.object({
  itemId: z.number().int().positive(),
  itemName: z.string().trim().min(1).max(300),
  primaryQty: z.number().finite().nonnegative(),
  secondaryQty: z.number().finite().nonnegative(),
  totalQuantity: z.number().finite().positive().transform((q) => r2(q)),
  cost: positiveMoney,
  total: money.transform((t) => r2(t)),
  primaryUnit: z.string().max(80),
  secondaryUnit: z.string().max(80),
  unitsInPrimary: z.number().int().positive(),
  reorderLevel: z.union([z.string().regex(/^\d*$/).max(40), z.number().int().nonnegative()]).transform((value) => String(value)),
  expiryDate: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
}).refine((line) => Math.abs(line.total - r2(line.totalQuantity * line.cost)) <= 0.01, {
  message: "Held purchase line total must match quantity × cost (rounded to 2dp)",
  path: ["total"],
});

export const createHeldPurchaseBody = z.object({
  vendorId: z.number().int().positive().nullable().optional(),
  customerId: z.number().int().positive().nullable().optional(),
  bankAccountId: z.number().int().positive().nullable().optional(),
  paymentMethod: z.enum(["cash", "bank"]).default("cash"),
  cashPaid: money.default(0),
  bankPaid: money.default(0),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  purchaseNotes: z.string().trim().max(2000).nullable().optional(),
  isReturnMode: z.boolean().default(false),
  returnNotes: z.string().trim().max(500).nullable().optional(),
  totalAmount: money,
  cartItems: z.array(heldPurchaseCartItemSchema).min(1),
}).superRefine((purchase, ctx) => {
  if ((purchase.vendorId ? 1 : 0) + (purchase.customerId ? 1 : 0) !== 1) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A held purchase must have exactly one party" });
  }
  const total = r2(purchase.cartItems.reduce((sum, item) => sum + item.total, 0));
  if (Math.abs(total - purchase.totalAmount) > 0.01) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Held purchase total must equal the sum of its lines", path: ["totalAmount"] });
  }
  const paid = r2(purchase.cashPaid + purchase.bankPaid);
  if (paid > purchase.totalAmount + 0.01) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Paid amount cannot exceed the purchase total", path: ["cashPaid"] });
  }
  if (purchase.bankPaid > 0 && !purchase.bankAccountId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A bank account is required for bank payment", path: ["bankAccountId"] });
  }
  if ((purchase.bankPaid > 0) !== (purchase.paymentMethod === "bank")) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Payment method and bank amount must agree", path: ["paymentMethod"] });
  }
});

export const cashbookReportSchema = z.object({
  selectedDate: z.string().nullable(),
  collections: z.object({
    cashSales: z.number(),
    bankSales: z.number(),
    cashCustomerReceipts: z.number(),
    bankCustomerReceipts: z.number(),
    cashTotal: z.number(),
    bankTotal: z.number(),
    total: z.number(),
  }),
  openingCash: z.object({
    sales: z.number(),
    customerReceipts: z.number(),
    total: z.number(),
  }),
  openingBalance: z.object({
    cash: z.number(),
    bank: z.number(),
    hasSnapshot: z.boolean(),
  }),
  dailyOutflows: z.object({
    expenses: moneySplitSchema,
    vendorPayments: moneySplitSchema,
    employeePayments: moneySplitSchema,
  }),
  outflows: z.object({
    expenses: moneySplitSchema,
    purchases: moneySplitSchema,
    vendorPayments: moneySplitSchema,
    employeePayments: moneySplitSchema,
  }),
  totalCashOutflows: z.number(),
  dailyOutflowTotal: z.number(),
  dailyCashOutflow: z.number(),
  netCashInHand: z.number(),
  cashBalance: z.number(),
  bankAccounts: z.array(z.object({
    id: z.number(),
    name: z.string(),
    accountNumber: z.string().nullable(),
    balance: z.number(),
  })),
  bankCollections: z.array(z.object({
    id: z.number(),
    name: z.string(),
    accountNumber: z.string().nullable(),
    amount: z.number(),
  })),
  unassignedBankBalance: z.number(),
  unassignedBankCollections: z.number(),
  totalBankBalance: z.number(),
  combinedFunds: z.number(),
});

export type CashbookReport = z.infer<typeof cashbookReportSchema>;

const dayClosingSummarySchema = z.object({
  count: z.number(),
  total: z.number(),
});

export const dayClosingReportSchema = z.object({
  businessDate: z.string(),
  sales: dayClosingSummarySchema,
  saleReturns: dayClosingSummarySchema,
  purchases: dayClosingSummarySchema,
  purchaseReturns: dayClosingSummarySchema,
  expenses: z.number(),
  employeePayments: z.number(),
  vendorPayments: z.number(),
  customerReceipts: z.number(),
  cashbook: cashbookReportSchema,
  closing: z.object({
    id: z.number().nullable(),
    actualCash: z.number().nullable(),
    variance: z.number().nullable(),
    notes: z.string().nullable(),
    closedAt: z.string().nullable(),
    closedBy: z.number().nullable(),
    closedByName: z.string().nullable(),
  }),
  expectedCash: z.number(),
});

export const saveDayClosingSchema = z.object({
  actualCash: z.number().finite().min(0),
  notes: z.string().max(2000).nullable().optional(),
});

export const companySettingsUpdateSchema = z.object({
  companyName: z.string().trim().min(1).max(160).optional(),
  logo: z.string().max(3_500_000).nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  phone1: z.string().max(80).nullable().optional(),
  phone2: z.string().max(80).nullable().optional(),
  printerType: z.enum(["a4", "thermal"]).optional(),
  receiptRowHeight: z.number().int().min(16).max(80).optional(),
  receiptItemNameWidth: z.number().int().min(20).max(70).optional(),
  receiptQuantityWidth: z.number().int().min(8).max(35).optional(),
  receiptPriceWidth: z.number().int().min(8).max(30).optional(),
  receiptTotalWidth: z.number().int().min(8).max(35).optional(),
  receiptHeaderFontSize: z.number().int().min(12).max(32).optional(),
  receiptBodyFontSize: z.number().int().min(8).max(20).optional(),
  receiptFooterFontSize: z.number().int().min(8).max(20).optional(),
  receiptFooterNote: z.string().trim().min(1).max(300).optional(),
  receiptSmsEnabled: z.boolean().optional(),
  receiptSmsTemplate: z.string().trim().min(1).max(500).optional(),
}).superRefine((settings, ctx) => {
  const widths = [
    settings.receiptItemNameWidth,
    settings.receiptQuantityWidth,
    settings.receiptPriceWidth,
    settings.receiptTotalWidth,
  ].filter((value): value is number => value !== undefined);
  if (widths.length === 4 && widths.reduce((sum, value) => sum + value, 0) !== 90) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Receipt column widths must total 90%." });
  }
});

export type DayClosingReport = z.infer<typeof dayClosingReportSchema>;

export const api = {
  // Master Data
  categories: {
    list: { method: 'GET' as const, path: '/api/categories', responses: { 200: z.array(z.custom<typeof categories.$inferSelect>()) } },
    create: { method: 'POST' as const, path: '/api/categories', input: insertCategorySchema, responses: { 201: z.custom<typeof categories.$inferSelect>() } },
  },
  manufacturers: {
    list: { method: 'GET' as const, path: '/api/manufacturers', responses: { 200: z.array(z.custom<typeof manufacturers.$inferSelect>()) } },
    create: { method: 'POST' as const, path: '/api/manufacturers', input: insertManufacturerSchema, responses: { 201: z.custom<typeof manufacturers.$inferSelect>() } },
  },
  vendors: {
    list: { method: 'GET' as const, path: '/api/vendors', responses: { 200: z.array(z.custom<typeof vendors.$inferSelect>()) } },
    create: { method: 'POST' as const, path: '/api/vendors', input: insertVendorSchema, responses: { 201: z.custom<typeof vendors.$inferSelect>() } },
    update: { method: 'PUT' as const, path: '/api/vendors/:id', input: insertVendorSchema.partial(), responses: { 200: z.custom<typeof vendors.$inferSelect>() } },
  },
  priceGroups: {
    list: { method: 'GET' as const, path: '/api/price-groups', responses: { 200: z.array(z.custom<typeof priceGroups.$inferSelect>()) } },
  },
  bankAccounts: {
    list: { method: 'GET' as const, path: '/api/bank-accounts', responses: { 200: z.array(z.custom<typeof bankAccounts.$inferSelect>()) } },
    create: { method: 'POST' as const, path: '/api/bank-accounts', input: insertBankAccountSchema, responses: { 201: z.custom<typeof bankAccounts.$inferSelect>() } },
    update: { method: 'PUT' as const, path: '/api/bank-accounts/:id', input: insertBankAccountSchema.partial(), responses: { 200: z.custom<typeof bankAccounts.$inferSelect>() } },
  },

  // Items & Pricing
  items: {
    list: { method: 'GET' as const, path: '/api/items', responses: { 200: z.array(z.custom<typeof items.$inferSelect & { category: typeof categories.$inferSelect | null, manufacturer: typeof manufacturers.$inferSelect | null, prices: typeof itemPrices.$inferSelect[] }>()) } },
    create: { method: 'POST' as const, path: '/api/items', input: insertItemSchema.extend({ prices: z.array(z.object({ priceGroupId: z.number(), price: z.number() })).optional() }), responses: { 201: z.custom<typeof items.$inferSelect>() } },
    update: { method: 'PUT' as const, path: '/api/items/:id', input: insertItemSchema.partial().extend({ prices: z.array(z.object({ priceGroupId: z.number(), price: z.number() })).optional() }), responses: { 200: z.custom<typeof items.$inferSelect>() } },
  },
  customers: {
    list: { method: 'GET' as const, path: '/api/customers', responses: { 200: z.array(z.custom<typeof customers.$inferSelect & { priceGroup: typeof priceGroups.$inferSelect | null }>()) } },
    create: { method: 'POST' as const, path: '/api/customers', input: insertCustomerSchema, responses: { 201: z.custom<typeof customers.$inferSelect>() } },
    update: { method: 'PUT' as const, path: '/api/customers/:id', input: insertCustomerSchema.partial(), responses: { 200: z.custom<typeof customers.$inferSelect>() } },
  },
  phoneBook: {
    list: { method: 'GET' as const, path: '/api/phone-book', responses: { 200: z.array(z.custom<typeof phoneBookEntries.$inferSelect>()) } },
    create: { method: 'POST' as const, path: '/api/phone-book', input: insertPhoneBookEntrySchema, responses: { 201: z.custom<typeof phoneBookEntries.$inferSelect>() } },
    update: { method: 'PUT' as const, path: '/api/phone-book/:id', input: insertPhoneBookEntrySchema.partial(), responses: { 200: z.custom<typeof phoneBookEntries.$inferSelect>() } },
    delete: { method: 'DELETE' as const, path: '/api/phone-book/:id', responses: { 200: z.object({ success: z.boolean() }) } },
  },

  // Sales & Purchases
  sales: {
    create: { method: 'POST' as const, path: '/api/sales', input: createSaleBody, responses: { 201: z.custom<typeof sales.$inferSelect>() } },
    list: { method: 'GET' as const, path: '/api/sales', input: reportParams, responses: { 200: z.array(z.any()) } }, // Simplified type for complex report join
  },
  purchases: {
    create: { method: 'POST' as const, path: '/api/purchases', input: insertPurchaseSchema, responses: { 201: z.custom<typeof purchases.$inferSelect>() } },
    list: { method: 'GET' as const, path: '/api/purchases', input: reportParams, responses: { 200: z.array(z.custom<typeof purchases.$inferSelect & { vendor: typeof vendors.$inferSelect }>()) } },
  },
  heldPurchases: {
    list: { method: 'GET' as const, path: '/api/held-purchases', responses: { 200: z.array(z.any()) } },
    create: { method: 'POST' as const, path: '/api/held-purchases', input: createHeldPurchaseBody, responses: { 201: z.any() } },
    delete: { method: 'DELETE' as const, path: '/api/held-purchases/:id', responses: { 200: z.object({ success: z.boolean() }) } },
  },

  // Expenses
  expenses: {
    list: { method: 'GET' as const, path: '/api/expenses', responses: { 200: z.array(z.custom<typeof expenses.$inferSelect>()) } },
    create: { method: 'POST' as const, path: '/api/expenses', input: insertExpenseSchema, responses: { 201: z.custom<typeof expenses.$inferSelect>() } },
    update: { method: 'PUT' as const, path: '/api/expenses/:id', input: insertExpenseSchema.partial(), responses: { 200: z.custom<typeof expenses.$inferSelect>() } },
    delete: { method: 'DELETE' as const, path: '/api/expenses/:id', responses: { 200: z.object({ success: z.boolean() }) } },
  },

  // Reports
  reports: {
    cashbook: { method: 'GET' as const, path: '/api/reports/cashbook', input: reportParams, responses: { 200: cashbookReportSchema } },
    dayClosing: { method: 'GET' as const, path: '/api/reports/day-closing', input: reportParams, responses: { 200: dayClosingReportSchema } },
    saveDayClosing: { method: 'PUT' as const, path: '/api/reports/day-closing', input: saveDayClosingSchema, responses: { 200: dayClosingReportSchema } },
    salesByItem: { method: 'GET' as const, path: '/api/reports/sales/items', input: reportParams, responses: { 200: z.array(z.any()) } },
    salesByManufacturer: { method: 'GET' as const, path: '/api/reports/sales/manufacturers', input: reportParams, responses: { 200: z.array(z.any()) } },
    salesByCategory: { method: 'GET' as const, path: '/api/reports/sales/categories', input: reportParams, responses: { 200: z.array(z.any()) } },
    profit: { method: 'GET' as const, path: '/api/reports/profit', input: reportParams, responses: { 200: z.array(z.any()) } },
    profitByManufacturer: { method: 'GET' as const, path: '/api/reports/profit/manufacturers', input: reportParams, responses: { 200: z.array(z.any()) } },
    profitByCategory: { method: 'GET' as const, path: '/api/reports/profit/categories', input: reportParams, responses: { 200: z.array(z.any()) } },
    partyPurchaseAnalysis: { method: 'GET' as const, path: '/api/reports/party-purchase-analysis', responses: { 200: z.any() } },
  }
};

export function buildUrl(path: string, params?: Record<string, string | number>): string {
  let url = path;
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (url.includes(`:${key}`)) {
        url = url.replace(`:${key}`, String(value));
      }
    });
  }
  return url;
}
