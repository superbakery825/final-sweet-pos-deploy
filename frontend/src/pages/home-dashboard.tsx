import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { format, parseISO } from "date-fns";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  CalendarDays,
  CircleAlert,
  Receipt,
  RefreshCw,
  ShoppingCart,
  Wallet,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@shared/routes";
import { apiRequest } from "@/lib/queryClient";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const money = (value: number | string | null | undefined) => `Rs. ${Number(value || 0).toFixed(2)}`;

function SalesDateChart({ rows }: { rows: any[] }) {
  const byDate = rows.reduce<Record<string, number>>((result, row) => {
    const date = new Date(row.date);
    if (Number.isNaN(date.getTime())) return result;
    const key = format(date, "yyyy-MM-dd");
    const amount = Number(row.totalAmount ?? row.total_amount ?? 0);
    result[key] = (result[key] || 0) + (row._entryType === "sale_return" ? -amount : amount);
    return result;
  }, {});
  const chartData = Object.entries(byDate).sort(([first], [second]) => first.localeCompare(second)).map(([date, amount]) => ({
    date,
    label: format(parseISO(date), "MMM d, yyyy"),
    amount,
  }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sales by date</CardTitle>
        <p className="text-sm text-muted-foreground">Daily net sales for the selected month/year range.</p>
      </CardHeader>
      <CardContent>
        {chartData.length === 0 ? (
          <div className="flex h-64 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
            No sales found for the selected dates.
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 12, right: 16, left: 8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border/60" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(value) => format(parseISO(value), "MMM d")}
                  minTickGap={32}
                  className="text-xs"
                />
                <YAxis
                  tickFormatter={(value) => `Rs. ${Number(value).toLocaleString()}`}
                  width={90}
                  className="text-xs"
                />
                <Tooltip
                  labelFormatter={(value) => format(parseISO(String(value)), "MMMM d, yyyy")}
                  formatter={(value: number) => [money(value), "Net sales"]}
                />
                <Bar dataKey="amount" fill="#16a34a" radius={[5, 5, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function localDate(date = new Date()) {
  return format(date, "yyyy-MM-dd");
}

function monthStart(date = new Date()) {
  return format(new Date(date.getFullYear(), date.getMonth(), 1), "yyyy-MM-dd");
}

function StatCard({
  title,
  value,
  detail,
  icon: Icon,
  className = "",
  onClick,
}: {
  title: string;
  value: string;
  detail: string;
  icon: typeof Wallet;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <Card className={`transition-shadow ${onClick ? "cursor-pointer hover:shadow-md" : ""} ${className}`} onClick={onClick}>
      <CardContent className="flex items-start justify-between gap-3 p-5">
        <div>
          <p className="text-sm text-muted-foreground">{title}</p>
          <p className="mt-2 text-2xl font-bold">{value}</p>
          <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
        </div>
        <div className="rounded-lg bg-primary/10 p-3 text-primary">
          <Icon className="h-5 w-5" />
        </div>
      </CardContent>
    </Card>
  );
}

export default function HomeDashboard() {
  const [, navigate] = useLocation();
  const [startDate, setStartDate] = useState(monthStart());
  const [endDate, setEndDate] = useState(localDate());
  const dateQuery = `?startDate=${startDate}&endDate=${endDate}`;

  const { data: profitSummary } = useQuery<any>({
    queryKey: ["/api/reports/profit-summary", startDate, endDate],
    queryFn: () => apiRequest("GET", `/api/reports/profit-summary${dateQuery}`).then((res) => res.json()).catch(() => []),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const { data: sales = [] } = useQuery<any[]>({
    queryKey: [api.sales.list.path, startDate, endDate],
    queryFn: () => apiRequest("GET", `${api.sales.list.path}${dateQuery}`).then(async (response) => { const res = await response.json(); return Array.isArray(res) ? res : (res?.items || []); }).catch(() => []),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const { data: purchases = [] } = useQuery<any[]>({
    queryKey: [api.purchases.list.path, startDate, endDate],
    queryFn: () => apiRequest("GET", `${api.purchases.list.path}${dateQuery}`).then((res) => res.json()).catch(() => []),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const { data: expenses = [] } = useQuery<any[]>({
    queryKey: [api.expenses.list.path, startDate, endDate],
    queryFn: () => apiRequest("GET", `${api.expenses.list.path}${dateQuery}`).then((res) => res.json()).catch(() => []),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const { data: items = [] } = useQuery<any[]>({
    queryKey: [api.items.list.path],
    queryFn: () => apiRequest("GET", api.items.list.path).then((res) => res.json()).catch(() => []),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const saleRows = sales.filter((row) => row._entryType !== "sale_return");
  const saleReturns = sales.filter((row) => row._entryType === "sale_return");
  const purchaseRows = purchases.filter((row) => row._entryType !== "purchase_return");
  const purchaseReturns = purchases.filter((row) => row._entryType === "purchase_return");
  const expenseTotal = expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const lowStockItems = items.filter((item) => Number(item.reorderLevel || 0) > 0 && Number(item.stock || 0) <= Number(item.reorderLevel || 0));
  const expiringItems = items.filter((item) => {
    if (!item.expiryDate) return false;
    const expiry = new Date(`${item.expiryDate}T00:00:00`);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + 30);
    return expiry <= cutoff;
  });

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="text-sm font-medium text-primary">Business overview</p>
          <h1 className="mt-1 text-3xl font-bold">Dashboard</h1>
          <p className="mt-1 text-muted-foreground">Track today's activity and manage SUPER BAKERY from one place.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-card p-3">
          <div className="grid gap-1">
            <label htmlFor="dashboard-start" className="text-xs font-medium text-muted-foreground">From</label>
            <Input id="dashboard-start" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="w-40" />
          </div>
          <div className="grid gap-1">
            <label htmlFor="dashboard-end" className="text-xs font-medium text-muted-foreground">To</label>
            <Input id="dashboard-end" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="w-40" />
          </div>
          <Button variant="outline" size="icon" title="Reset to this month" onClick={() => { setStartDate(monthStart()); setEndDate(localDate()); }}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard title="Sales" value={money(profitSummary?.totalRevenue)} detail={`${saleRows.length} sale invoices`} icon={ShoppingCart} className="border-green-200" onClick={() => navigate("/sale-history")} />
        <StatCard title="Gross Profit" value={money(profitSummary?.totalProfit)} detail={`${money(profitSummary?.totalCost)} cost of goods`} icon={BarChart3} className="border-blue-200" onClick={() => navigate("/reports")} />
        <StatCard title="Purchases" value={money(purchaseRows.reduce((sum, row) => sum + Number(row.totalAmount || 0), 0) - purchaseReturns.reduce((sum, row) => sum + Number(row.totalAmount || 0), 0))} detail={`${purchaseRows.length} purchase invoices`} icon={Boxes} className="border-orange-200" onClick={() => navigate("/purchase-history")} />
        <StatCard title="Expenses" value={money(expenseTotal)} detail={`${expenses.length} expense records`} icon={Receipt} className="border-red-200" onClick={() => navigate("/expenses")} />
      </div>

      <SalesDateChart rows={sales} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className={lowStockItems.length > 0 ? "border-orange-300" : ""}>
          <CardContent className="flex items-center justify-between gap-3 p-5">
            <div><p className="text-sm text-muted-foreground">Low stock items</p><p className="mt-1 text-2xl font-bold">{lowStockItems.length}</p><p className="text-xs text-muted-foreground">Need restocking</p></div>
            <CircleAlert className="h-7 w-7 text-orange-500" />
            <Button variant="ghost" size="icon" onClick={() => navigate("/items")}><ArrowRight className="h-4 w-4" /></Button>
          </CardContent>
        </Card>
        <Card className={expiringItems.length > 0 ? "border-red-300" : ""}>
          <CardContent className="flex items-center justify-between gap-3 p-5">
            <div><p className="text-sm text-muted-foreground">Expiring items</p><p className="mt-1 text-2xl font-bold">{expiringItems.length}</p><p className="text-xs text-muted-foreground">Within 30 days</p></div>
            <CalendarDays className="h-7 w-7 text-red-500" />
            <Button variant="ghost" size="icon" onClick={() => navigate("/notifications")}><ArrowRight className="h-4 w-4" /></Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
