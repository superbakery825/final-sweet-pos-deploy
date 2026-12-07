import { ShoppingCart, Package, Users, Truck, BarChart3, Settings, Home, ArrowDownLeft, ArrowUpRight, Bell, History, Building2, Receipt, ClipboardList, UserRoundCheck, HandCoins, BookOpenText, ShieldCheck, LogOut, ContactRound, Database } from "lucide-react";
import { Link, useLocation } from "wouter";
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import type { Reminder } from "@shared/schema";
import { useEffect, useState } from "react";

const menuItems = [
  { title: "Dashboard", url: "/", icon: Home, permission: "dashboard" },
  { title: "Sale Entry", url: "/sale-entry", icon: ShoppingCart, permission: "sales" },
  { title: "Items & Inventory", url: "/items", icon: Package, permission: "inventory" },
  { title: "Customers", url: "/customers", icon: Users, permission: "customers" },
  { title: "Phone Book", url: "/phone-book", icon: ContactRound, permission: "phone-book" },
  { title: "Employee Management", url: "/employees", icon: Users, permission: "employees" },
  { title: "Employee History", url: "/employee-history", icon: UserRoundCheck, permission: "employee-history" },
  { title: "Employee Payment", url: "/employee-payment", icon: HandCoins, permission: "employee-payment" },
  { title: "Sale History", url: "/sale-history", icon: History, permission: "sale-history" },
  { title: "Vendors", url: "/vendors", icon: Truck, permission: "vendors" },
  { title: "Purchase Entry", url: "/purchase-entry", icon: Truck, permission: "purchases" },
  { title: "Purchase History", url: "/purchase-history", icon: History, permission: "purchases" },
  { title: "Order Sheet", url: "/order-sheet", icon: ClipboardList, permission: "inventory" },
  { title: "Bank Accounts", url: "/bank-accounts", icon: Building2, permission: "bank-accounts" },
  { title: "Receive", url: "/receive", icon: ArrowDownLeft, permission: "finance" },
  { title: "Payment", url: "/payment", icon: ArrowUpRight, permission: "finance" },
  { title: "Expenses", url: "/expenses", icon: Receipt, permission: "expenses" },
  { title: "Cashbook", url: "/cashbook", icon: BookOpenText, permission: "cashbook" },
  { title: "Reports", url: "/reports", icon: BarChart3, permission: "reports" },
  { title: "Notifications", url: "/notifications", icon: Bell, permission: "notifications" },
  { title: "Settings", url: "/settings", icon: Settings, permission: "settings" },
  { title: "User Management", url: "/user-management", icon: ShieldCheck, permission: "user-management" },
  { title: "Backup & Restore", url: "/backup", icon: Database, permission: "settings" },
];

export function AppSidebar() {
  const [location] = useLocation();
  const { user, hasPermission, logout } = useAuth();
  const [now, setNow] = useState(Date.now());
  const canViewNotifications = Boolean(user && hasPermission("notifications"));

  const { data: reminders = [] } = useQuery<Reminder[]>({
    queryKey: ["/api/notifications/reminders"],
    enabled: canViewNotifications,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  const { data: reorderAlerts = [] } = useQuery<any[]>({
    queryKey: ["/api/notifications/reorder-alerts"],
    enabled: canViewNotifications,
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const { data: expiryAlerts = [] } = useQuery<any[]>({
    queryKey: ["/api/notifications/expiry-alerts"],
    enabled: canViewNotifications,
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const { data: customerBalanceReminders = [] } = useQuery<any[]>({
    queryKey: ["/api/notifications/customer-balance-reminders"],
    enabled: canViewNotifications,
    staleTime: 60_000,
    refetchInterval: 120_000,
  });

  useEffect(() => {
    if (!canViewNotifications) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [canViewNotifications]);

  const dueReminderCount = reminders.filter(
    (reminder) => !reminder.isCompleted && new Date(reminder.remindAt).getTime() <= now,
  ).length;
  const notificationCount = dueReminderCount + reorderAlerts.length + expiryAlerts.length + customerBalanceReminders.length;

  return (
    <Sidebar>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>SUPER BAKERY</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {menuItems.filter((item) => hasPermission(item.permission)).map((item) => {
                const showNotificationCount = item.url === "/notifications" && notificationCount > 0;
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton asChild isActive={location === item.url} className={showNotificationCount ? "pr-10" : undefined}>
                      <Link href={item.url} className="flex items-center gap-3">
                        <item.icon className="h-4 w-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                    {showNotificationCount && (
                      <SidebarMenuBadge
                        className="rounded-full bg-red-600 text-white shadow-sm peer-hover/menu-button:bg-red-700 peer-hover/menu-button:text-white peer-data-[active=true]/menu-button:bg-red-600 peer-data-[active=true]/menu-button:text-white"
                        data-testid="notification-count-badge"
                        aria-label={`${notificationCount} pending notifications`}
                      >
                        {notificationCount > 99 ? "99+" : notificationCount}
                      </SidebarMenuBadge>
                    )}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
            <div className="mt-4 border-t p-3">
              <div className="mb-2 truncate text-xs text-muted-foreground">{user?.displayName} · {user?.roleNames.join(", ")}</div>
              <Button variant="outline" size="sm" className="w-full justify-start" onClick={logout}><LogOut className="mr-2 h-4 w-4" />Sign out</Button>
            </div>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
