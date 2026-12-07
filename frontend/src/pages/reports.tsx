import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { AlertCircle, BadgePercent, BarChart3, CalendarRange, CheckCircle2, ClipboardCheck, Printer, RefreshCw, Search, ShoppingBag, Truck, Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { CustomerVendorPurchaseAnalysisTab } from "@/components/party-purchase-analysis-tab";
import { CustomerProfitDiscountSummaryTab } from "@/components/customer-profit-discount-summary-tab";

type ProfitSummary = {
  totalRevenue: number;
  totalCost: number;
  totalProfit: number;
  invoiceCount: number;
};

const money = (value: number | string | null | undefined) => `Rs. ${Number(value || 0).toFixed(2)}`;

function SummaryCards({ summary }: { summary?: ProfitSummary }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
      <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Sale Invoices</p><p className="mt-1 text-2xl font-bold">{summary?.invoiceCount || 0}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Total Revenue</p><p className="mt-1 text-2xl font-bold">{money(summary?.totalRevenue)}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Total Cost</p><p className="mt-1 text-2xl font-bold">{money(summary?.totalCost)}</p></CardContent></Card>
      <Card className="border-green-200 bg-green-50/50"><CardContent className="p-4"><p className="text-sm text-green-700">Total Profit</p><p className="mt-1 text-2xl font-bold text-green-700">{money(summary?.totalProfit)}</p></CardContent></Card>
    </div>
  );
}

function EmptyRow({ colSpan }: { colSpan: number }) {
  return <TableRow><TableCell colSpan={colSpan} className="py-8 text-center text-muted-foreground">No records found for the selected dates</TableCell></TableRow>;
}

const localDate = () => format(new Date(), "yyyy-MM-dd");

function DayMetric({ label, value, note, tone = "neutral" }: { label: string; value: number; note: string; tone?: "neutral" | "positive" | "warning" | "negative" }) {
  const styles = {
    neutral: "border-slate-200 bg-white",
    positive: "border-emerald-200 bg-emerald-50/70",
    warning: "border-amber-200 bg-amber-50/70",
    negative: "border-rose-200 bg-rose-50/70",
  };
  const valueStyles = tone === "negative" ? "text-rose-700" : tone === "positive" ? "text-emerald-700" : tone === "warning" ? "text-amber-700" : "text-slate-900";
  return <Card className={styles[tone]}><CardContent className="p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p><p className={`mt-2 text-2xl font-bold tabular-nums ${valueStyles}`}>{money(value)}</p><p className="mt-1 text-xs text-muted-foreground">{note}</p></CardContent></Card>;
}

function DayClosingTab() {
  const [date, setDate] = useState(localDate);
  const [actualCash, setActualCash] = useState("");
  const [notes, setNotes] = useState("");
  const { toast } = useToast();
  const { user } = useAuth();
  const canClose = user?.roleNames.includes("admin") ?? false;
  const query = useQuery<any>({
    queryKey: ["/api/reports/day-closing", date],
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/reports/day-closing?date=${encodeURIComponent(date)}`);
      return response.json();
    },
    enabled: Boolean(date),
  });
  const report = query.data;
  const expectedCash = Number(report?.expectedCash || 0);
  const actualCashNumber = actualCash === "" ? null : Number(actualCash);
  const liveVariance = actualCashNumber === null || !Number.isFinite(actualCashNumber) ? null : actualCashNumber - expectedCash;
  const saveMutation = useMutation({
    mutationFn: async () => apiRequest("PUT", `/api/reports/day-closing?date=${encodeURIComponent(date)}`, {
      actualCash: actualCashNumber,
      notes: notes.trim() || null,
    }),
    onSuccess: (saved) => {
      queryClient.setQueryData(["/api/reports/day-closing", date], saved);
      toast({ title: "Day closing saved successfully" });
    },
    onError: (error: Error) => toast({ title: error.message || "Unable to save day closing", variant: "destructive" }),
  });

  useEffect(() => {
    const saved = report?.closing;
    setActualCash(saved?.actualCash === null || saved?.actualCash === undefined ? "" : String(saved.actualCash));
    setNotes(saved?.notes || "");
  }, [report?.closing?.id, report?.businessDate]);

  const varianceTone = liveVariance === null ? "neutral" : liveVariance === 0 ? "positive" : liveVariance < 0 ? "negative" : "warning";
  const cashbook = report?.cashbook;
  const formatVariance = (value: number | null) => value === null ? "—" : `${value >= 0 ? "+" : ""}${money(value)}`;

  return (
    <div className="day-closing-shell space-y-5">
      <style>{`@media print { .day-closing-no-print { display:none !important; } .day-closing-shell { padding:0 !important; } .day-closing-card { box-shadow:none !important; break-inside:avoid; } }`}</style>
      <div className="day-closing-no-print flex flex-wrap items-end justify-between gap-3 rounded-xl border bg-card p-4">
        <div className="grid gap-1">
          <Label htmlFor="day-closing-date">Business Date</Label>
          <Input id="day-closing-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} className="w-48" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => query.refetch()} disabled={query.isFetching}><RefreshCw className={`mr-2 h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} />Refresh</Button>
          <Button variant="outline" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print / PDF</Button>
        </div>
      </div>

      {query.isLoading ? <div className="grid gap-4 md:grid-cols-4">{[1, 2, 3, 4].map((item) => <div key={item} className="h-28 animate-pulse rounded-xl bg-muted" />)}</div> : query.isError ? (
        <Card className="border-rose-200 bg-rose-50"><CardContent className="flex flex-col items-center gap-3 p-10 text-center"><AlertCircle className="h-8 w-8 text-rose-600" /><p className="font-semibold text-rose-900">Day closing report unavailable</p><Button variant="outline" onClick={() => query.refetch()}>Try again</Button></CardContent></Card>
      ) : report && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-sm font-semibold">{format(new Date(`${report.businessDate}T12:00:00`), "EEEE, dd MMMM yyyy")}</p><p className="text-xs text-muted-foreground">End-of-day reconciliation report</p></div>
            {report.closing.id ? <div className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Closed {report.closing.closedByName ? `by ${report.closing.closedByName}` : ""}</div> : <div className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700">Open — not closed</div>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <DayMetric label="Total sales" value={report.sales.total} note={`${report.sales.count} invoice${report.sales.count === 1 ? "" : "s"}`} tone="positive" />
            <DayMetric label="Total purchases" value={report.purchases.total} note={`${report.purchases.count} invoice${report.purchases.count === 1 ? "" : "s"}`} />
            <DayMetric label="Expected cash" value={expectedCash} note="Cashbook calculated position" tone={expectedCash < 0 ? "negative" : "neutral"} />
            <DayMetric label="Cash variance" value={liveVariance ?? Number(report.closing.variance || 0)} note={liveVariance === null ? "Enter actual cash below" : liveVariance === 0 ? "Balanced" : liveVariance < 0 ? "Shortage" : "Overage"} tone={varianceTone} />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="day-closing-card">
              <CardHeader><CardTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" />Money In</CardTitle></CardHeader>
              <CardContent className="overflow-x-auto">
                <Table><TableHeader><TableRow><TableHead>Source</TableHead><TableHead className="text-right">Cash</TableHead><TableHead className="text-right">Bank</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader><TableBody>
                  <TableRow><TableCell>Sales</TableCell><TableCell className="text-right">{money(cashbook.collections.cashSales)}</TableCell><TableCell className="text-right">{money(cashbook.collections.bankSales)}</TableCell><TableCell className="text-right font-medium">{money(cashbook.collections.cashSales + cashbook.collections.bankSales)}</TableCell></TableRow>
                  <TableRow><TableCell>Customer receipts</TableCell><TableCell className="text-right">{money(cashbook.collections.cashCustomerReceipts)}</TableCell><TableCell className="text-right">{money(cashbook.collections.bankCustomerReceipts)}</TableCell><TableCell className="text-right font-medium">{money(report.customerReceipts)}</TableCell></TableRow>
                  <TableRow className="font-bold"><TableCell>Total collections</TableCell><TableCell className="text-right">{money(cashbook.collections.cashTotal)}</TableCell><TableCell className="text-right">{money(cashbook.collections.bankTotal)}</TableCell><TableCell className="text-right">{money(cashbook.collections.total)}</TableCell></TableRow>
                </TableBody></Table>
              </CardContent>
            </Card>
            <Card className="day-closing-card">
              <CardHeader><CardTitle className="flex items-center gap-2"><AlertCircle className="h-5 w-5 text-amber-600" />Money Out</CardTitle></CardHeader>
              <CardContent className="overflow-x-auto">
                <Table><TableHeader><TableRow><TableHead>Source</TableHead><TableHead className="text-right">Cash</TableHead><TableHead className="text-right">Bank</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader><TableBody>
                  <TableRow><TableCell>Expenses</TableCell><TableCell className="text-right">{money(cashbook.outflows.expenses.cash)}</TableCell><TableCell className="text-right">{money(cashbook.outflows.expenses.bank)}</TableCell><TableCell className="text-right">{money(report.expenses)}</TableCell></TableRow>
                  <TableRow><TableCell>Purchase payments</TableCell><TableCell className="text-right">{money(cashbook.outflows.purchases.cash)}</TableCell><TableCell className="text-right">{money(cashbook.outflows.purchases.bank)}</TableCell><TableCell className="text-right">{money(cashbook.outflows.purchases.total)}</TableCell></TableRow>
                  <TableRow><TableCell>Vendor payments</TableCell><TableCell className="text-right">{money(cashbook.outflows.vendorPayments.cash)}</TableCell><TableCell className="text-right">{money(cashbook.outflows.vendorPayments.bank)}</TableCell><TableCell className="text-right">{money(report.vendorPayments)}</TableCell></TableRow>
                  <TableRow><TableCell>Employee payments</TableCell><TableCell className="text-right">{money(cashbook.outflows.employeePayments.cash)}</TableCell><TableCell className="text-right">{money(cashbook.outflows.employeePayments.bank)}</TableCell><TableCell className="text-right">{money(report.employeePayments)}</TableCell></TableRow>
                  <TableRow className="font-bold"><TableCell>Total outflows</TableCell><TableCell className="text-right">{money(cashbook.dailyOutflowTotal - (cashbook.dailyOutflows.expenses.bank + cashbook.dailyOutflows.vendorPayments.bank + cashbook.dailyOutflows.employeePayments.bank))}</TableCell><TableCell className="text-right">{money(cashbook.dailyOutflows.expenses.bank + cashbook.dailyOutflows.vendorPayments.bank + cashbook.dailyOutflows.employeePayments.bank)}</TableCell><TableCell className="text-right">{money(cashbook.dailyOutflowTotal)}</TableCell></TableRow>
                </TableBody></Table>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="day-closing-card">
              <CardHeader><CardTitle>Cash Reconciliation</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between border-b pb-3"><span>Expected cash in hand</span><strong>{money(expectedCash)}</strong></div>
                <div className="space-y-2"><Label htmlFor="actual-cash">Actual cash counted</Label><Input id="actual-cash" type="number" min="0" step="0.01" value={actualCash} onChange={(event) => setActualCash(event.target.value)} placeholder="Enter physical cash count" /></div>
                <div className={`flex items-center justify-between rounded-lg border p-3 ${varianceTone === "negative" ? "border-rose-200 bg-rose-50" : varianceTone === "warning" ? "border-amber-200 bg-amber-50" : "border-emerald-200 bg-emerald-50"}`}><span className="font-medium">Difference</span><strong>{formatVariance(liveVariance)}</strong></div>
                <div className="space-y-2"><Label htmlFor="closing-notes">Closing notes</Label><Textarea id="closing-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Shortage reason, handover notes, or anything important..." rows={3} maxLength={2000} /></div>
                {canClose ? <Button className="w-full day-closing-no-print" onClick={() => saveMutation.mutate()} disabled={actualCashNumber === null || !Number.isFinite(actualCashNumber) || saveMutation.isPending}>{saveMutation.isPending ? "Saving..." : report.closing.id ? "Update Day Closing" : "Close This Day"}</Button> : <p className="day-closing-no-print rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Only an administrator can save or update the day closing.</p>}
              </CardContent>
            </Card>
            <Card className="day-closing-card">
              <CardHeader><CardTitle>Bank Accounts</CardTitle></CardHeader>
              <CardContent className="p-0">
                {cashbook.bankAccounts.length === 0 && !cashbook.unassignedBankBalance && !cashbook.unassignedBankCollections ? <p className="p-6 text-sm text-muted-foreground">No bank movement recorded for this date.</p> : <Table><TableHeader><TableRow><TableHead>Account</TableHead><TableHead className="text-right">Collected</TableHead><TableHead className="text-right">Net Movement</TableHead></TableRow></TableHeader><TableBody>{cashbook.bankAccounts.map((account: any) => {
                  const collection = cashbook.bankCollections.find((row: any) => row.id === account.id);
                  return <TableRow key={account.id}><TableCell><p className="font-medium">{account.name}</p><p className="text-xs text-muted-foreground">{account.accountNumber || "Account number not provided"}</p></TableCell><TableCell className="text-right">{money(collection?.amount || 0)}</TableCell><TableCell className="text-right font-medium">{money(account.balance)}</TableCell></TableRow>;
                })}{(cashbook.unassignedBankBalance || cashbook.unassignedBankCollections) ? <TableRow><TableCell><p className="font-medium text-amber-800">Unassigned bank activity</p><p className="text-xs text-amber-700">No bank account selected</p></TableCell><TableCell className="text-right">{money(cashbook.unassignedBankCollections)}</TableCell><TableCell className="text-right font-medium">{money(cashbook.unassignedBankBalance)}</TableCell></TableRow> : null}</TableBody></Table>}
              </CardContent>
            </Card>
          </div>

          <Card className="day-closing-card">
            <CardHeader><CardTitle>Other Day Activity</CardTitle></CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Sale returns</p><p className="mt-1 font-semibold">{money(report.saleReturns.total)} <span className="text-xs font-normal">({report.saleReturns.count})</span></p></div>
              <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Purchase returns</p><p className="mt-1 font-semibold">{money(report.purchaseReturns.total)} <span className="text-xs font-normal">({report.purchaseReturns.count})</span></p></div>
              <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Combined funds movement</p><p className="mt-1 font-semibold">{money(cashbook.combinedFunds)}</p></div>
              <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Closed at</p><p className="mt-1 font-semibold">{report.closing.closedAt ? format(new Date(report.closing.closedAt), "dd MMM yyyy, h:mm a") : "Not closed"}</p></div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

export default function ReportsPage() {
  const [activeTab, setActiveTab] = useState("all-time");
  const [startDate, setStartDate] = useState(format(new Date(), "yyyy-MM-01"));
  const [endDate, setEndDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [saleItemSearch, setSaleItemSearch] = useState("");
  const [purchaseItemSearch, setPurchaseItemSearch] = useState("");
  const dateQuery = `?startDate=${startDate}&endDate=${endDate}`;

  const { data: allTimeProfit } = useQuery<ProfitSummary>({
    queryKey: ["/api/reports/profit-summary", "all-time"],
    queryFn: () => fetch("/api/reports/profit-summary").then(async (response) => { if (!response.ok) return []; return response.json(); }),
    enabled: activeTab === "all-time",
    staleTime: 60_000,
  });
  const { data: dateRangeProfit } = useQuery<ProfitSummary>({
    queryKey: ["/api/reports/profit-summary", startDate, endDate],
    queryFn: () => fetch(`/api/reports/profit-summary${dateQuery}`).then(async (response) => { if (!response.ok) return []; return response.json(); }),
    enabled: activeTab === "date-profit",
    staleTime: 60_000,
  });
  const { data: profitInvoices = [], isLoading: loadingProfitInvoices } = useQuery<any[]>({
    queryKey: ["/api/reports/profit-invoices", startDate, endDate],
    queryFn: () => fetch(`/api/reports/profit-invoices${dateQuery}`).then(async (response) => { if (!response.ok) return []; return response.json(); }),
    enabled: activeTab === "date-profit",
    staleTime: 60_000,
  });
  const { data: saleInvoiceItems = [], isLoading: loadingSaleItems } = useQuery<any[]>({
    queryKey: ["/api/reports/sale-invoice-items", startDate, endDate],
    queryFn: () => fetch(`/api/reports/sale-invoice-items${dateQuery}`).then(async (response) => { if (!response.ok) return []; return response.json(); }),
    enabled: activeTab === "sale-items",
    staleTime: 60_000,
  });
  const { data: purchaseInvoiceItems = [], isLoading: loadingPurchaseItems } = useQuery<any[]>({
    queryKey: ["/api/reports/purchase-invoice-items", startDate, endDate],
    queryFn: () => fetch(`/api/reports/purchase-invoice-items${dateQuery}`).then(async (response) => { if (!response.ok) return []; return response.json(); }),
    enabled: activeTab === "purchase-items",
    staleTime: 60_000,
  });
  const filteredSaleInvoiceItems = saleInvoiceItems.filter((row) =>
    row.itemName.toLowerCase().includes(saleItemSearch.toLowerCase())
  );
  const totalSaleItemQuantity = filteredSaleInvoiceItems.reduce(
    (sum, row) => sum + (Number(row.quantity) || 0),
    0
  );
  const filteredPurchaseInvoiceItems = purchaseInvoiceItems.filter((row) =>
    row.itemName.toLowerCase().includes(purchaseItemSearch.toLowerCase())
  );

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-3xl font-bold">Reports</h1>
        <p className="mt-1 text-muted-foreground">Profit summaries and item-level sale and purchase invoice reports.</p>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="all-time" className="gap-2"><BarChart3 className="h-4 w-4" /> Total Profit (All Time)</TabsTrigger>
          <TabsTrigger value="date-profit" className="gap-2"><CalendarRange className="h-4 w-4" /> Profit Between Dates</TabsTrigger>
          <TabsTrigger value="customer-profit" className="gap-2" data-testid="tab-customer-profit"><BadgePercent className="h-4 w-4" /> Customer Profit & Discount Summary</TabsTrigger>
          <TabsTrigger value="sale-items" className="gap-2"><ShoppingBag className="h-4 w-4" /> Sale Invoice Items</TabsTrigger>
          <TabsTrigger value="purchase-items" className="gap-2"><Truck className="h-4 w-4" /> Purchase Invoice Items</TabsTrigger>
          <TabsTrigger value="day-closing" className="gap-2"><ClipboardCheck className="h-4 w-4" /> Day Closing</TabsTrigger>
          <TabsTrigger value="party-analysis" className="gap-2" data-testid="tab-party-analysis"><Users className="h-4 w-4" /> Customer & Vendor Purchase Analysis</TabsTrigger>
        </TabsList>

        <TabsContent value="all-time" className="mt-6">
          <Card>
            <CardHeader><CardTitle>Total Profit of All Time</CardTitle></CardHeader>
            <CardContent><SummaryCards summary={allTimeProfit} /></CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="day-closing" className="mt-6">
          <DayClosingTab />
        </TabsContent>

        <TabsContent value="party-analysis" className="mt-6">
          <CustomerVendorPurchaseAnalysisTab />
        </TabsContent>

        <TabsContent value="customer-profit" className="mt-6">
          <CustomerProfitDiscountSummaryTab />
        </TabsContent>

        {["date-profit", "sale-items", "purchase-items"].map((tab) => (
          <TabsContent key={tab} value={tab} className="mt-6">
            <div className="mb-4 flex flex-wrap items-end gap-4 rounded-lg border bg-card p-4">
              <div className="grid gap-1">
                <Label htmlFor={`${tab}-start`}>Start Date</Label>
                <Input id={`${tab}-start`} type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="w-44" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor={`${tab}-end`}>End Date</Label>
                <Input id={`${tab}-end`} type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="w-44" />
              </div>
            </div>

            {tab === "date-profit" && (
              <div className="space-y-6">
                <Card>
                  <CardHeader><CardTitle>Profit Report Between Selected Dates</CardTitle></CardHeader>
                  <CardContent><SummaryCards summary={dateRangeProfit} /></CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle>Profit by Sale Invoice</CardTitle></CardHeader>
                  <CardContent className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Invoice #</TableHead><TableHead className="text-right">Revenue</TableHead><TableHead className="text-right">Cost</TableHead><TableHead className="text-right">Profit</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {loadingProfitInvoices ? <EmptyRow colSpan={5} /> : profitInvoices.length === 0 ? <EmptyRow colSpan={5} /> : profitInvoices.map((row) => (
                          <TableRow key={row.invoiceId}>
                            <TableCell>{format(new Date(row.date), "dd MMM yyyy")}</TableCell>
                            <TableCell>#{row.invoiceId}</TableCell>
                            <TableCell className="text-right">{money(row.revenue)}</TableCell>
                            <TableCell className="text-right">{money(row.cost)}</TableCell>
                            <TableCell className="text-right font-medium text-green-600">{money(row.profit)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            )}

            {tab === "sale-items" && (
              <Card>
                <CardHeader><CardTitle>Items in Sale Invoices</CardTitle></CardHeader>
                <CardContent className="overflow-x-auto">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="relative w-full max-w-md">
                      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={saleItemSearch}
                        onChange={(event) => setSaleItemSearch(event.target.value)}
                        placeholder="Search item name..."
                        className="pl-9"
                        data-testid="input-search-sale-invoice-item"
                      />
                    </div>
                    <div
                      className="flex items-center gap-2 rounded-lg border bg-muted/40 px-4 py-2 text-sm"
                      data-testid="sale-invoice-items-total-qty"
                    >
                      <span className="text-muted-foreground">
                        {saleItemSearch.trim() ? `Total Qty ("${saleItemSearch.trim()}"):` : "Total Quantity (All Items):"}
                      </span>
                      <span className="text-base font-semibold tabular-nums">
                        {Number(totalSaleItemQuantity.toFixed(4)).toLocaleString()}
                      </span>
                    </div>
                  </div>
                  <Table>
                    <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Invoice #</TableHead><TableHead>Item</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Rate</TableHead><TableHead className="text-right">Total</TableHead><TableHead>Sold To</TableHead><TableHead>Type</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {loadingSaleItems ? <EmptyRow colSpan={8} /> : filteredSaleInvoiceItems.length === 0 ? <EmptyRow colSpan={8} /> : filteredSaleInvoiceItems.map((row, index) => (
                        <TableRow key={`${row.invoiceId}-${row.itemId}-${index}`}>
                          <TableCell className="whitespace-nowrap">{format(new Date(row.date), "dd MMM yyyy")}</TableCell>
                          <TableCell>#{row.invoiceId}</TableCell>
                          <TableCell className="font-medium">{row.itemName}</TableCell>
                          <TableCell className="text-right">{row.quantity}</TableCell>
                          <TableCell className="text-right">{money(row.rate)}</TableCell>
                          <TableCell className="text-right">{money(row.total)}</TableCell>
                          <TableCell>{row.partyName}</TableCell>
                          <TableCell>{row.partyType}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}

            {tab === "purchase-items" && (
              <Card>
                <CardHeader><CardTitle>Items in Purchase Invoices</CardTitle></CardHeader>
                <CardContent className="overflow-x-auto">
                  <div className="relative mb-4 max-w-md">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={purchaseItemSearch}
                      onChange={(event) => setPurchaseItemSearch(event.target.value)}
                      placeholder="Search item name..."
                      className="pl-9"
                      data-testid="input-search-purchase-invoice-item"
                    />
                  </div>
                  <Table>
                    <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Invoice #</TableHead><TableHead>Item</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Cost</TableHead><TableHead className="text-right">Total</TableHead><TableHead>Purchased From</TableHead><TableHead>Type</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {loadingPurchaseItems ? <EmptyRow colSpan={8} /> : filteredPurchaseInvoiceItems.length === 0 ? <EmptyRow colSpan={8} /> : filteredPurchaseInvoiceItems.map((row, index) => (
                        <TableRow key={`${row.invoiceId}-${row.itemId}-${index}`}>
                          <TableCell className="whitespace-nowrap">{format(new Date(row.date), "dd MMM yyyy")}</TableCell>
                          <TableCell>#{row.invoiceId}</TableCell>
                          <TableCell className="font-medium">{row.itemName}</TableCell>
                          <TableCell className="text-right">{row.quantity}</TableCell>
                          <TableCell className="text-right">{money(row.rate)}</TableCell>
                          <TableCell className="text-right">{money(row.total)}</TableCell>
                          <TableCell>{row.partyName}</TableCell>
                          <TableCell>{row.partyType}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
