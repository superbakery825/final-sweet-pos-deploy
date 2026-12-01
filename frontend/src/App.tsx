/**
 * Sweet POS - Frontend Application Shell & Client Routing
 * ========================================================
 * Technology Stack: React 18, Vite, Wouter Routing, TanStack Query, Radix UI
 * 
 * Provides global application providers (React Query, Tooltip, Authentication, Sidebar, Toaster),
 * enforces role-based permission route guards, and mounts the persistent navigation shell.
 */

import React from "react";
import { Switch, Route, useLocation } from "wouter";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";

// Global Context Providers & Alerts
import { AuthProvider, PermissionRoute } from "@/lib/auth-context";
import { ReminderAlert } from "@/components/reminder-alert";

// UI Framework Components & Layout Shell
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { Button } from "@/components/ui/button";
import { ShoppingCart } from "lucide-react";

// Primary Application Route Pages (Lazy-loaded for optimal chunk splitting)
const HomeDashboard = React.lazy(() => import("@/pages/home-dashboard"));
const Dashboard = React.lazy(() => import("@/pages/dashboard"));
const Items = React.lazy(() => import("@/pages/items"));
const Customers = React.lazy(() => import("@/pages/customers"));
const Vendors = React.lazy(() => import("@/pages/vendors"));
const PurchaseEntry = React.lazy(() => import("@/pages/purchase-entry"));
const PurchaseHistory = React.lazy(() => import("@/pages/purchase-history"));
const Receive = React.lazy(() => import("@/pages/receive"));
const Payment = React.lazy(() => import("@/pages/payment"));
const Reports = React.lazy(() => import("@/pages/reports"));
const Notifications = React.lazy(() => import("@/pages/notifications"));
const EmployeeManagement = React.lazy(() => import("@/pages/employee-management"));
const EmployeeHistory = React.lazy(() => import("@/pages/employee-history"));
const EmployeePayment = React.lazy(() => import("@/pages/employee-payment"));
const SaleHistory = React.lazy(() => import("@/pages/sale-history"));
const OrderSheet = React.lazy(() => import("@/pages/order-sheet"));
const BankAccounts = React.lazy(() => import("@/pages/bank-accounts"));
const Settings = React.lazy(() => import("@/pages/settings"));
const Expenses = React.lazy(() => import("@/pages/expenses"));
const Cashbook = React.lazy(() => import("@/pages/cashbook"));
const UserManagement = React.lazy(() => import("@/pages/user-management"));
const PhoneBook = React.lazy(() => import("@/pages/phone-book"));
const BackupPage = React.lazy(() => import("@/pages/backup"));
const NotFound = React.lazy(() => import("@/pages/not-found"));

/**
 * Centered animated spinner placeholder rendered during dynamic route loading.
 */
function PageSpinner() {
  return (
    <div className="flex h-[calc(100vh-4rem)] w-full items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        <p className="text-sm text-muted-foreground">Loading workspace...</p>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 1. APPLICATION ROUTER WITH PERMISSION ROUTE GUARDS
// -----------------------------------------------------------------------------
function Router() {
  return (
    <React.Suspense fallback={<PageSpinner />}>
      <Switch>
      {/* Executive Overview & Dashboard */}
      <Route path="/">
        <PermissionRoute permission="dashboard">
          <HomeDashboard />
        </PermissionRoute>
      </Route>

      {/* POS Point of Sale Checkout & Sales Entry */}
      <Route path="/sale-entry">
        <PermissionRoute permission="sales">
          <Dashboard />
        </PermissionRoute>
      </Route>

      {/* Product Catalog & Inventory Management */}
      <Route path="/items">
        <PermissionRoute permission="inventory">
          <Items />
        </PermissionRoute>
      </Route>

      {/* Customer Relationship Management */}
      <Route path="/customers">
        <PermissionRoute permission="customers">
          <Customers />
        </PermissionRoute>
      </Route>

      <Route path="/phone-book">
        <PermissionRoute permission="phone-book">
          <PhoneBook />
        </PermissionRoute>
      </Route>

      {/* Sales Historical Ledger & Transaction Details */}
      <Route path="/sale-history">
        <PermissionRoute permission="sale-history">
          <SaleHistory />
        </PermissionRoute>
      </Route>

      {/* Human Resources & Payroll Management */}
      <Route path="/employees">
        <PermissionRoute permission="employees">
          <EmployeeManagement />
        </PermissionRoute>
      </Route>

      <Route path="/employee-history">
        <PermissionRoute permission="employee-history">
          <EmployeeHistory />
        </PermissionRoute>
      </Route>

      <Route path="/employee-payment">
        <PermissionRoute permission="employee-payment">
          <EmployeePayment />
        </PermissionRoute>
      </Route>

      {/* Vendor & Supplier Management */}
      <Route path="/vendors">
        <PermissionRoute permission="vendors">
          <Vendors />
        </PermissionRoute>
      </Route>

      {/* Purchase Order Entry & Inward Stock Receiving */}
      <Route path="/purchase-entry">
        <PermissionRoute permission="purchases">
          <PurchaseEntry />
        </PermissionRoute>
      </Route>

      <Route path="/purchase-history">
        <PermissionRoute permission="purchases">
          <PurchaseHistory />
        </PermissionRoute>
      </Route>

      {/* Banking & Double-Entry Financial Journals */}
      <Route path="/bank-accounts">
        <PermissionRoute permission="bank-accounts">
          <BankAccounts />
        </PermissionRoute>
      </Route>

      <Route path="/receive">
        <PermissionRoute permission="finance">
          <Receive />
        </PermissionRoute>
      </Route>

      <Route path="/payment">
        <PermissionRoute permission="finance">
          <Payment />
        </PermissionRoute>
      </Route>

      <Route path="/expenses">
        <PermissionRoute permission="expenses">
          <Expenses />
        </PermissionRoute>
      </Route>

      <Route path="/cashbook">
        <PermissionRoute permission="cashbook">
          <Cashbook />
        </PermissionRoute>
      </Route>

      {/* Stock Replenishment & Order Sheets */}
      <Route path="/order-sheet">
        <PermissionRoute permission="inventory">
          <OrderSheet />
        </PermissionRoute>
      </Route>

      {/* Analytics, Reports & Audit Records */}
      <Route path="/reports">
        <PermissionRoute permission="reports">
          <Reports />
        </PermissionRoute>
      </Route>

      {/* System Notifications & Low Stock Alerts */}
      <Route path="/notifications">
        <PermissionRoute permission="notifications">
          <Notifications />
        </PermissionRoute>
      </Route>

      {/* Store Configuration & Printing Settings */}
      <Route path="/settings">
        <PermissionRoute permission="settings">
          <Settings />
        </PermissionRoute>
      </Route>

      {/* Administrative User Roles & Access Control */}
      <Route path="/user-management">
        <PermissionRoute permission="user-management">
          <UserManagement />
        </PermissionRoute>
      </Route>

      {/* System Data Backup & Compressed Archive Export */}
      <Route path="/backup">
        <PermissionRoute permission="settings">
          <BackupPage />
        </PermissionRoute>
      </Route>

      {/* Fallback 404 Route */}
      <Route component={NotFound} />
    </Switch>
    </React.Suspense>
  );
}

function AppHeader() {
  const [location, navigate] = useLocation();

  // Exclude Sale Entry (/sale-entry) and Backup (/backup)
  const isExcluded = location === "/sale-entry" || location === "/backup";

  return (
    <header className="flex items-center justify-between gap-4 p-4 border-b bg-card">
      <div className="flex items-center gap-4">
        <SidebarTrigger />
        <h2 className="text-lg font-semibold text-foreground">SUPER BAKERY</h2>
      </div>
      {!isExcluded && (
        <Button
          size="sm"
          className="gap-2 font-medium shadow-sm transition-all hover:shadow bg-primary text-primary-foreground hover:bg-primary/90"
          onClick={() => navigate("/sale-entry")}
          data-testid="button-nav-sale-entry"
        >
          <ShoppingCart className="h-4 w-4" />
          <span>Sale Entry</span>
        </Button>
      )}
    </header>
  );
}

// -----------------------------------------------------------------------------
// 2. ROOT APPLICATION SHELL
// -----------------------------------------------------------------------------
export default function App() {
  const sidebarDimensions = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "4rem",
  };

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          {/* Scheduled business reminders & payment alerts */}
          <ReminderAlert />
          <SidebarProvider style={sidebarDimensions as React.CSSProperties}>
            <div className="flex h-screen w-full bg-background">
              {/* Collapsible Left Navigation Sidebar */}
              <AppSidebar />
              {/* Main Content Viewport */}
              <div className="flex flex-col flex-1 overflow-hidden">
                <AppHeader />
                <main className="flex-1 overflow-auto">
                  <Router />
                </main>
              </div>
            </div>
          </SidebarProvider>
        </AuthProvider>
        {/* Global Toast Notification Container */}
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
