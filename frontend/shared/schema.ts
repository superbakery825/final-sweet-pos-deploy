import { pgTable, text, serial, integer, boolean, timestamp, decimal, date, pgEnum, primaryKey } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// === BASE TABLES ===

export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
});

export const manufacturers = pgTable("manufacturers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
});

export const vendors = pgTable("vendors", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  contact: text("contact"),
  address: text("address"),
  distributorName: text("distributor_name"),
  pendingBalance: decimal("pending_balance", { precision: 10, scale: 2 }).default("0").notNull(),
  lastVisit: timestamp("last_visit"),
});

export const priceGroups = pgTable("price_groups", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
});

export const bankAccounts = pgTable("bank_accounts", {
  id: serial("id").primaryKey(),
  bankName: text("bank_name").notNull(),
  accountNumber: text("account_number").notNull(),
  balance: decimal("balance", { precision: 10, scale: 2 }).default("0").notNull(),
});

// === MAIN ENTITIES ===

export const items = pgTable("items", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  categoryId: integer("category_id").references(() => categories.id),
  manufacturerId: integer("manufacturer_id").references(() => manufacturers.id),
  categoryName: text("category_name"),
  manufacturerName: text("manufacturer_name"),
  costPrice: decimal("cost_price", { precision: 10, scale: 2 }).notNull(),
  salePrice1: decimal("sale_price_1", { precision: 10, scale: 2 }).default("0"),
  salePrice2: decimal("sale_price_2", { precision: 10, scale: 2 }).default("0"),
  salePrice3: decimal("sale_price_3", { precision: 10, scale: 2 }).default("0"),
  salePrice4: decimal("sale_price_4", { precision: 10, scale: 2 }).default("0"),
  stock: decimal("stock", { precision: 10, scale: 2 }).default("0").notNull(),
  primaryUnit: text("primary_unit"),
  secondaryUnit: text("secondary_unit"),
  primaryPurchaseRate: decimal("primary_purchase_rate", { precision: 10, scale: 2 }).default("0"),
  unitsInPrimary: integer("units_in_primary").default(1),
  reorderLevel: integer("reorder_level").default(0),
  expiryDate: date("expiry_date"),
  barcode: text("barcode").unique(),
  nameUrdu: text("name_urdu"),
  isActive: boolean("is_active").default(true),
});

export const itemPrices = pgTable("item_prices", {
  id: serial("id").primaryKey(),
  itemId: integer("item_id").references(() => items.id).notNull(),
  priceGroupId: integer("price_group_id").references(() => priceGroups.id).notNull(),
  price: decimal("price", { precision: 10, scale: 2 }).notNull(),
});

export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone"),
  address: text("address"),
  type: text("type").default("customer").notNull(),
  pendingBalance: decimal("pending_balance", { precision: 10, scale: 2 }).default("0").notNull(),
  priceGroupId: integer("price_group_id"),
  lastVisit: timestamp("last_visit"),
});

export const phoneBookEntries = pgTable("phone_book_entries", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  category: text("category").default("Other").notNull(),
  address: text("address"),
  cityName: text("city_name"),
  businessName: text("business_name"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const sales = pgTable("sales", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id").references(() => customers.id),
  vendorId: integer("vendor_id").references(() => vendors.id),
  date: timestamp("date").defaultNow().notNull(),
  totalAmount: decimal("total_amount", { precision: 10, scale: 2 }).notNull(),
  discount: decimal("discount", { precision: 10, scale: 2 }).default("0").notNull(),
  paidAmount: decimal("paid_amount", { precision: 10, scale: 2 }).default("0").notNull(),
  paymentMethod: text("payment_method").notNull(),
  bankAccountId: integer("bank_account_id").references(() => bankAccounts.id),
});

export const saleItems = pgTable("sale_items", {
  id: serial("id").primaryKey(),
  saleId: integer("sale_id").references(() => sales.id).notNull(),
  itemId: integer("item_id").references(() => items.id).notNull(),
  quantity: decimal("quantity", { precision: 10, scale: 2 }).notNull(),
  rate: decimal("rate", { precision: 10, scale: 2 }).notNull(),
  cost: decimal("cost", { precision: 10, scale: 2 }).notNull(),
  total: decimal("total", { precision: 10, scale: 2 }).notNull(),
});

export const purchases = pgTable("purchases", {
  id: serial("id").primaryKey(),
  vendorId: integer("vendor_id").references(() => vendors.id),
  customerId: integer("customer_id").references(() => customers.id),
  date: timestamp("date").defaultNow().notNull(),
  totalAmount: decimal("total_amount", { precision: 10, scale: 2 }).notNull(),
  discount: decimal("discount", { precision: 10, scale: 2 }).default("0").notNull(),
  paidAmount: decimal("paid_amount", { precision: 10, scale: 2 }).default("0").notNull(),
  bankPaid: decimal("bank_paid", { precision: 10, scale: 2 }).default("0"),
  bankAccountId: integer("bank_account_id").references(() => bankAccounts.id),
  notes: text("notes"),
});

export const purchaseItems = pgTable("purchase_items", {
  id: serial("id").primaryKey(),
  purchaseId: integer("purchase_id").references(() => purchases.id).notNull(),
  itemId: integer("item_id").references(() => items.id).notNull(),
  quantity: decimal("quantity", { precision: 10, scale: 2 }).notNull(),
  cost: decimal("cost", { precision: 10, scale: 2 }).notNull(),
  total: decimal("total", { precision: 10, scale: 2 }).notNull(),
  reorderLevel: integer("reorder_level"),
  expiryDate: date("expiry_date"),
});

export const saleReturns = pgTable("sale_returns", {
  id: serial("id").primaryKey(),
  saleId: integer("sale_id").references(() => sales.id),
  customerId: integer("customer_id").references(() => customers.id),
  date: timestamp("date").defaultNow().notNull(),
  totalAmount: decimal("total_amount", { precision: 10, scale: 2 }).notNull(),
  notes: text("notes"),
});

export const saleReturnItems = pgTable("sale_return_items", {
  id: serial("id").primaryKey(),
  returnId: integer("return_id").references(() => saleReturns.id).notNull(),
  itemId: integer("item_id").references(() => items.id).notNull(),
  quantity: integer("quantity").notNull(),
  rate: decimal("rate", { precision: 10, scale: 2 }).notNull(),
  total: decimal("total", { precision: 10, scale: 2 }).notNull(),
});

export const purchaseReturns = pgTable("purchase_returns", {
  id: serial("id").primaryKey(),
  purchaseId: integer("purchase_id").references(() => purchases.id),
  vendorId: integer("vendor_id").references(() => vendors.id),
  customerId: integer("customer_id").references(() => customers.id),
  date: timestamp("date").defaultNow().notNull(),
  totalAmount: decimal("total_amount", { precision: 10, scale: 2 }).notNull(),
  notes: text("notes"),
});

export const purchaseReturnItems = pgTable("purchase_return_items", {
  id: serial("id").primaryKey(),
  returnId: integer("return_id").references(() => purchaseReturns.id).notNull(),
  itemId: integer("item_id").references(() => items.id).notNull(),
  quantity: integer("quantity").notNull(),
  cost: decimal("cost", { precision: 10, scale: 2 }).notNull(),
  total: decimal("total", { precision: 10, scale: 2 }).notNull(),
});

export const cashBalance = pgTable("cash_balance", {
  id: serial("id").primaryKey(),
  balance: decimal("balance", { precision: 10, scale: 2 }).default("0").notNull(),
});

export const accountTransfers = pgTable("account_transfers", {
  id: serial("id").primaryKey(),
  date: timestamp("date").defaultNow().notNull(),
  fromType: text("from_type").notNull(),
  fromBankId: integer("from_bank_id").references(() => bankAccounts.id),
  toType: text("to_type").notNull(),
  toBankId: integer("to_bank_id").references(() => bankAccounts.id),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  notes: text("notes"),
});

export const financialTransactions = pgTable("financial_transactions", {
  id: serial("id").primaryKey(),
  date: timestamp("date").defaultNow().notNull(),
  accountType: text("account_type").notNull(),
  bankAccountId: integer("bank_account_id").references(() => bankAccounts.id),
  transactionType: text("transaction_type").notNull(),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  description: text("description"),
  notes: text("notes"),
  referenceId: integer("reference_id"),
  referenceType: text("reference_type"),
  customerId: integer("customer_id").references(() => customers.id),
  vendorId: integer("vendor_id").references(() => vendors.id),
});

export const heldSales = pgTable("held_sales", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id").references(() => customers.id),
  vendorId: integer("vendor_id").references(() => vendors.id),
  bankAccountId: integer("bank_account_id").references(() => bankAccounts.id),
  paymentMethod: text("payment_method").notNull().default("cash"),
  cashPaid: decimal("cash_paid", { precision: 10, scale: 2 }).default("0").notNull(),
  bankPaid: decimal("bank_paid", { precision: 10, scale: 2 }).default("0").notNull(),
  isReturnMode: boolean("is_return_mode").default(false).notNull(),
  returnNotes: text("return_notes"),
  cartData: text("cart_data").notNull(),
  totalAmount: decimal("total_amount", { precision: 10, scale: 2 }).default("0").notNull(),
  discount: decimal("discount", { precision: 10, scale: 2 }).default("0").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const heldPurchases = pgTable("held_purchases", {
  id: serial("id").primaryKey(),
  vendorId: integer("vendor_id").references(() => vendors.id),
  customerId: integer("customer_id").references(() => customers.id),
  bankAccountId: integer("bank_account_id").references(() => bankAccounts.id),
  paymentMethod: text("payment_method").notNull().default("cash"),
  cashPaid: decimal("cash_paid", { precision: 10, scale: 2 }).default("0").notNull(),
  bankPaid: decimal("bank_paid", { precision: 10, scale: 2 }).default("0").notNull(),
  purchaseDate: date("purchase_date").notNull(),
  purchaseNotes: text("purchase_notes"),
  isReturnMode: boolean("is_return_mode").default(false).notNull(),
  returnNotes: text("return_notes"),
  cartData: text("cart_data").notNull(),
  totalAmount: decimal("total_amount", { precision: 10, scale: 2 }).default("0").notNull(),
  discount: decimal("discount", { precision: 10, scale: 2 }).default("0").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const companySettings = pgTable("company_settings", {
  id: serial("id").primaryKey(),
  companyName: text("company_name").default("My Company").notNull(),
  logo: text("logo"),
  address: text("address"),
  phone1: text("phone_1"),
  phone2: text("phone_2"),
  printerType: text("printer_type").default("a4").notNull(),
  receiptRowHeight: integer("receipt_row_height").default(28).notNull(),
  receiptItemNameWidth: integer("receipt_item_name_width").default(39).notNull(),
  receiptQuantityWidth: integer("receipt_quantity_width").default(16).notNull(),
  receiptPriceWidth: integer("receipt_price_width").default(15).notNull(),
  receiptTotalWidth: integer("receipt_total_width").default(20).notNull(),
  receiptHeaderFontSize: integer("receipt_header_font_size").default(19).notNull(),
  receiptBodyFontSize: integer("receipt_body_font_size").default(10).notNull(),
  receiptFooterFontSize: integer("receipt_footer_font_size").default(10).notNull(),
  receiptFooterNote: text("receipt_footer_note").default("Thanks for shopping with us! Visit again.").notNull(),
  receiptSmsEnabled: boolean("receipt_sms_enabled").default(false).notNull(),
  receiptSmsTemplate: text("receipt_sms_template").default("Thanks for shopping with us! Visit again. — {companyName}").notNull(),
});

export const dayClosings = pgTable("day_closings", {
  id: serial("id").primaryKey(),
  businessDate: date("business_date").notNull().unique(),
  actualCash: decimal("actual_cash", { precision: 12, scale: 2 }).notNull(),
  variance: decimal("variance", { precision: 12, scale: 2 }).notNull(),
  notes: text("notes"),
  closedAt: timestamp("closed_at").defaultNow().notNull(),
  closedBy: integer("closed_by"),
  closedByName: text("closed_by_name"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const reminders = pgTable("reminders", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  remindAt: timestamp("remind_at").notNull(),
  priority: text("priority").default("normal").notNull(),
  isCompleted: boolean("is_completed").default(false).notNull(),
  createdBy: integer("created_by"),
  createdByName: text("created_by_name"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// === AUTHENTICATION & AUTHORIZATION ===

export const authUsers = pgTable("auth_users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const authRoles = pgTable("auth_roles", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  label: text("label").notNull(),
  isSystem: boolean("is_system").default(false).notNull(),
});

export const authPermissions = pgTable("auth_permissions", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  label: text("label").notNull(),
});

export const authUserRoles = pgTable("auth_user_roles", {
  userId: integer("user_id").references(() => authUsers.id, { onDelete: "cascade" }).notNull(),
  roleId: integer("role_id").references(() => authRoles.id, { onDelete: "cascade" }).notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.userId, table.roleId] }),
}));

export const authRolePermissions = pgTable("auth_role_permissions", {
  roleId: integer("role_id").references(() => authRoles.id, { onDelete: "cascade" }).notNull(),
  permissionId: integer("permission_id").references(() => authPermissions.id, { onDelete: "cascade" }).notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.roleId, table.permissionId] }),
}));

export const authUserPermissions = pgTable("auth_user_permissions", {
  userId: integer("user_id").references(() => authUsers.id, { onDelete: "cascade" }).notNull(),
  permissionId: integer("permission_id").references(() => authPermissions.id, { onDelete: "cascade" }).notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.userId, table.permissionId] }),
}));

export const authUsersRelations = relations(authUsers, ({ many }) => ({
  roles: many(authUserRoles),
}));

export const authRolesRelations = relations(authRoles, ({ many }) => ({
  users: many(authUserRoles),
  permissions: many(authRolePermissions),
}));

export const authPermissionsRelations = relations(authPermissions, ({ many }) => ({
  roles: many(authRolePermissions),
}));

export const authUserRolesRelations = relations(authUserRoles, ({ one }) => ({
  user: one(authUsers, { fields: [authUserRoles.userId], references: [authUsers.id] }),
  role: one(authRoles, { fields: [authUserRoles.roleId], references: [authRoles.id] }),
}));

export const authRolePermissionsRelations = relations(authRolePermissions, ({ one }) => ({
  role: one(authRoles, { fields: [authRolePermissions.roleId], references: [authRoles.id] }),
  permission: one(authPermissions, { fields: [authRolePermissions.permissionId], references: [authPermissions.id] }),
}));

export const authUserPermissionsRelations = relations(authUserPermissions, ({ one }) => ({
  user: one(authUsers, { fields: [authUserPermissions.userId], references: [authUsers.id] }),
  permission: one(authPermissions, { fields: [authUserPermissions.permissionId], references: [authPermissions.id] }),
}));

// === EMPLOYEE MANAGEMENT ===

export const employees = pgTable("employees", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  designation: text("designation"),
  phone: text("phone"),
  cnicNumber: text("cnic_number"),
  profilePhoto: text("profile_photo"),
  address: text("address"),
  previousBalance: decimal("previous_balance", { precision: 10, scale: 2 }).default("0").notNull(),
  salary: decimal("salary", { precision: 10, scale: 2 }).default("0").notNull(),
  joiningDate: date("joining_date").defaultNow(),
  relievingDate: date("relieving_date"),
  status: text("status").default("active").notNull(),
});

export const attendance = pgTable("attendance", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  date: date("date").defaultNow().notNull(),
  status: text("status").notNull(),
  checkIn: text("check_in"),
  checkOut: text("check_out"),
  notes: text("notes"),
});

export const salaries = pgTable("salaries", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").references(() => employees.id).notNull(),
  month: text("month").notNull(),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  paymentDate: timestamp("payment_date").defaultNow().notNull(),
  paymentMethod: text("payment_method").notNull(),
  bankAccountId: integer("bank_account_id").references(() => bankAccounts.id),
  notes: text("notes"),
  status: text("status").default("paid").notNull(),
});

export const employeesRelations = relations(employees, ({ many }) => ({
  attendance: many(attendance),
  salaries: many(salaries),
}));

export const attendanceRelations = relations(attendance, ({ one }) => ({
  employee: one(employees, { fields: [attendance.employeeId], references: [employees.id] }),
}));

export const salariesRelations = relations(salaries, ({ one }) => ({
  employee: one(employees, { fields: [salaries.employeeId], references: [employees.id] }),
  bankAccount: one(bankAccounts, { fields: [salaries.bankAccountId], references: [bankAccounts.id] }),
}));

// === ZOD SCHEMAS ===

export const insertEmployeeSchema = createInsertSchema(employees)
  .omit({ id: true })
  .extend({
    name: z.string().trim().min(1, "Employee name is required"),
  });
export const insertAttendanceSchema = createInsertSchema(attendance).omit({ id: true });
export const insertSalarySchema = createInsertSchema(salaries).omit({ id: true, paymentDate: true });

// === TYPES ===

export type Employee = typeof employees.$inferSelect;
export type Attendance = typeof attendance.$inferSelect;
export type Salary = typeof salaries.$inferSelect;

export type InsertEmployee = z.infer<typeof insertEmployeeSchema>;
export type InsertAttendance = z.infer<typeof insertAttendanceSchema>;
export type InsertSalary = z.infer<typeof insertSalarySchema>;

// === RELATIONS (Existing) ===

export const itemsRelations = relations(items, ({ one, many }) => ({
  category: one(categories, { fields: [items.categoryId], references: [categories.id] }),
  manufacturer: one(manufacturers, { fields: [items.manufacturerId], references: [manufacturers.id] }),
  prices: many(itemPrices),
}));

export const itemPricesRelations = relations(itemPrices, ({ one }) => ({
  item: one(items, { fields: [itemPrices.itemId], references: [items.id] }),
  priceGroup: one(priceGroups, { fields: [itemPrices.priceGroupId], references: [priceGroups.id] }),
}));

export const customersRelations = relations(customers, ({ one }) => ({
  priceGroup: one(priceGroups, { fields: [customers.priceGroupId], references: [priceGroups.id] }),
}));

export const salesRelations = relations(sales, ({ one, many }) => ({
  customer: one(customers, { fields: [sales.customerId], references: [customers.id] }),
  bankAccount: one(bankAccounts, { fields: [sales.bankAccountId], references: [bankAccounts.id] }),
  items: many(saleItems),
}));

export const heldSalesRelations = relations(heldSales, ({ one }) => ({
  customer: one(customers, { fields: [heldSales.customerId], references: [customers.id] }),
  vendor: one(vendors, { fields: [heldSales.vendorId], references: [vendors.id] }),
  bankAccount: one(bankAccounts, { fields: [heldSales.bankAccountId], references: [bankAccounts.id] }),
}));

export const heldPurchasesRelations = relations(heldPurchases, ({ one }) => ({
  vendor: one(vendors, { fields: [heldPurchases.vendorId], references: [vendors.id] }),
  customer: one(customers, { fields: [heldPurchases.customerId], references: [customers.id] }),
  bankAccount: one(bankAccounts, { fields: [heldPurchases.bankAccountId], references: [bankAccounts.id] }),
}));

export const saleItemsRelations = relations(saleItems, ({ one }) => ({
  sale: one(sales, { fields: [saleItems.saleId], references: [sales.id] }),
  item: one(items, { fields: [saleItems.itemId], references: [items.id] }),
}));

export const purchasesRelations = relations(purchases, ({ one, many }) => ({
  vendor: one(vendors, { fields: [purchases.vendorId], references: [vendors.id] }),
  items: many(purchaseItems),
}));

export const purchaseItemsRelations = relations(purchaseItems, ({ one }) => ({
  purchase: one(purchases, { fields: [purchaseItems.purchaseId], references: [purchases.id] }),
  item: one(items, { fields: [purchaseItems.itemId], references: [items.id] }),
}));

export const saleReturnsRelations = relations(saleReturns, ({ one, many }) => ({
  sale: one(sales, { fields: [saleReturns.saleId], references: [sales.id] }),
  customer: one(customers, { fields: [saleReturns.customerId], references: [customers.id] }),
  items: many(saleReturnItems),
}));

export const saleReturnItemsRelations = relations(saleReturnItems, ({ one }) => ({
  return: one(saleReturns, { fields: [saleReturnItems.returnId], references: [saleReturns.id] }),
  item: one(items, { fields: [saleReturnItems.itemId], references: [items.id] }),
}));

export const purchaseReturnsRelations = relations(purchaseReturns, ({ one, many }) => ({
  purchase: one(purchases, { fields: [purchaseReturns.purchaseId], references: [purchases.id] }),
  vendor: one(vendors, { fields: [purchaseReturns.vendorId], references: [vendors.id] }),
  items: many(purchaseReturnItems),
}));

export const purchaseReturnItemsRelations = relations(purchaseReturnItems, ({ one }) => ({
  return: one(purchaseReturns, { fields: [purchaseReturnItems.returnId], references: [purchaseReturns.id] }),
  item: one(items, { fields: [purchaseReturnItems.itemId], references: [items.id] }),
}));

// === EXPENSES ===

export const expenses = pgTable("expenses", {
  id: serial("id").primaryKey(),
  date: date("date").notNull(),
  category: text("category").notNull(),
  description: text("description"),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  paymentMethod: text("payment_method").notNull().default("cash"),
  bankAccountId: integer("bank_account_id").references(() => bankAccounts.id),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

// === ZOD SCHEMAS ===

export const insertExpenseSchema = createInsertSchema(expenses).omit({ id: true, createdAt: true });
export type InsertExpense = typeof expenses.$inferInsert;
export const insertCategorySchema = createInsertSchema(categories).omit({ id: true });
export const insertManufacturerSchema = createInsertSchema(manufacturers).omit({ id: true });
export const insertVendorSchema = createInsertSchema(vendors).omit({ id: true });
export const insertPriceGroupSchema = createInsertSchema(priceGroups).omit({ id: true });
export const insertBankAccountSchema = createInsertSchema(bankAccounts).omit({ id: true });

export const insertItemSchema = createInsertSchema(items).omit({ id: true });

// Convenience types for frontend/backend
export type Item = typeof items.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Manufacturer = typeof manufacturers.$inferSelect;
export type Vendor = typeof vendors.$inferSelect;
export type PriceGroup = typeof priceGroups.$inferSelect;
export type BankAccount = typeof bankAccounts.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type PhoneBookEntry = typeof phoneBookEntries.$inferSelect;
export type InsertPhoneBookEntry = typeof phoneBookEntries.$inferInsert;
export type Purchase = typeof purchases.$inferSelect;
export type Sale = typeof sales.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type CompanySettings = typeof companySettings.$inferSelect;
export type Reminder = typeof reminders.$inferSelect;
export type InsertReminder = typeof reminders.$inferInsert;
export type AuthUser = typeof authUsers.$inferSelect;
export type AuthRole = typeof authRoles.$inferSelect;
export type AuthPermission = typeof authPermissions.$inferSelect;
export const insertItemPriceSchema = createInsertSchema(itemPrices).omit({ id: true });
export const insertCustomerSchema = createInsertSchema(customers).omit({ id: true });
export const insertPhoneBookEntrySchema = createInsertSchema(phoneBookEntries)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    name: z.string().trim().min(1, "Name is required"),
    phone: z.string().trim().min(1, "Phone number is required"),
  });
export const insertSaleSchema = createInsertSchema(sales).omit({ id: true, date: true });
export const insertPurchaseSchema = createInsertSchema(purchases).omit({ id: true, date: true });
export const insertPurchaseItemSchema = createInsertSchema(purchaseItems).omit({ id: true });
export const insertSaleReturnSchema = createInsertSchema(saleReturns).omit({ id: true, date: true });
export const insertSaleReturnItemSchema = createInsertSchema(saleReturnItems).omit({ id: true });
export const insertPurchaseReturnSchema = createInsertSchema(purchaseReturns).omit({ id: true, date: true });
export const insertPurchaseReturnItemSchema = createInsertSchema(purchaseReturnItems).omit({ id: true });