import React, { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfYear, endOfYear, subMonths } from "date-fns";
import {
  Users, User, Calendar, CalendarRange, Download, Printer,
  Filter, Search, ArrowUpDown, CheckCircle2,
  Package, Layers, FileSpreadsheet, FileText,
  AlertCircle, RefreshCw, X, ChevronDown, ChevronRight,
  TrendingUp, TrendingDown, DollarSign, Percent, BadgePercent
} from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";

type DatePreset = "today" | "week" | "month" | "last_month" | "year" | "all" | "custom";

const money = (val: number | string | null | undefined) => `Rs. ${Number(val || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function CustomerProfitDiscountSummaryTab() {
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("all");
  const [customerSearchTerm, setCustomerSearchTerm] = useState("");
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);

  const [datePreset, setDatePreset] = useState<DatePreset>("month");
  const [startDate, setStartDate] = useState(format(startOfMonth(new Date()), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<number | null>(null);

  const { toast } = useToast();

  // Fetch customers
  const { data: customers = [] } = useQuery<any[]>({
    queryKey: ["/api/customers"],
    queryFn: () => fetch("/api/customers").then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });

  // Filtered customer list for search
  const filteredCustomers = useMemo(() => {
    if (!customerSearchTerm.trim()) return customers;
    const term = customerSearchTerm.toLowerCase();
    return customers.filter((c) =>
      c.name?.toLowerCase().includes(term) ||
      c.nameUrdu?.includes(term) ||
      c.name_urdu?.includes(term) ||
      c.phone?.toLowerCase().includes(term) ||
      c.address?.toLowerCase().includes(term)
    );
  }, [customers, customerSearchTerm]);

  const selectedCustomerObj = useMemo(() => {
    if (selectedCustomerId === "all") return null;
    return customers.find((c) => c.id.toString() === selectedCustomerId) || null;
  }, [customers, selectedCustomerId]);

  // Handle Preset change
  const applyPreset = (preset: DatePreset) => {
    setDatePreset(preset);
    const now = new Date();
    if (preset === "today") {
      const todayStr = format(now, "yyyy-MM-dd");
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === "week") {
      setStartDate(format(startOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd"));
      setEndDate(format(endOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd"));
    } else if (preset === "month") {
      setStartDate(format(startOfMonth(now), "yyyy-MM-dd"));
      setEndDate(format(endOfMonth(now), "yyyy-MM-dd"));
    } else if (preset === "last_month") {
      const prev = subMonths(now, 1);
      setStartDate(format(startOfMonth(prev), "yyyy-MM-dd"));
      setEndDate(format(endOfMonth(prev), "yyyy-MM-dd"));
    } else if (preset === "year") {
      setStartDate(format(startOfYear(now), "yyyy-MM-dd"));
      setEndDate(format(endOfYear(now), "yyyy-MM-dd"));
    } else if (preset === "all") {
      setStartDate("2020-01-01");
      setEndDate(format(now, "yyyy-MM-dd"));
    }
  };

  // Report query params
  const queryParams = useMemo(() => {
    const params = new URLSearchParams();
    if (selectedCustomerId !== "all" && selectedCustomerId) {
      params.append("customerId", selectedCustomerId);
    }
    if (startDate) params.append("startDate", startDate);
    if (endDate) params.append("endDate", endDate);
    return params.toString();
  }, [selectedCustomerId, startDate, endDate]);

  const { data: reportData, isLoading, isFetching, refetch } = useQuery<{
    customer: any;
    period: { startDate: string; endDate: string };
    summary: {
      grossSales: number;
      totalDiscount: number;
      netSales: number;
      totalCost: number;
      grossProfit: number;
      otherDeductions: number;
      netProfit: number;
      profitMargin: number;
      invoiceCount: number;
      returnCount: number;
      rawGrossSales: number;
      returnGrossDeduction: number;
      returnCostDeduction: number;
    };
    invoices: any[];
    returns: any[];
    topProducts: any[];
  }>({
    queryKey: ["/api/reports/customer-profit-summary", selectedCustomerId, startDate, endDate],
    queryFn: () => fetch(`/api/reports/customer-profit-summary?${queryParams}`).then(async (r) => {
      if (!r.ok) throw new Error("Failed to fetch customer profit summary");
      return r.json();
    }),
  });

  const summary = reportData?.summary || {
    grossSales: 0,
    totalDiscount: 0,
    netSales: 0,
    totalCost: 0,
    grossProfit: 0,
    otherDeductions: 0,
    netProfit: 0,
    profitMargin: 0,
    invoiceCount: 0,
    returnCount: 0,
    rawGrossSales: 0,
    returnGrossDeduction: 0,
    returnCostDeduction: 0,
  };

  // Export to CSV
  const exportToCsv = () => {
    if (!reportData) return;
    const lines: string[] = [];
    lines.push(`"CUSTOMER PROFIT & DISCOUNT SUMMARY"`);
    lines.push(`"Customer","${selectedCustomerObj ? selectedCustomerObj.name : "All Customers"}"`);
    lines.push(`"Period","${startDate} to ${endDate}"`);
    lines.push("");
    lines.push(`"SUMMARY METRICS","VALUE (PKR)"`);
    lines.push(`"Total Gross Sales (before discounts)","${summary.grossSales.toFixed(2)}"`);
    lines.push(`"Total Discount Given (Line & Invoice)","${summary.totalDiscount.toFixed(2)}"`);
    lines.push(`"Net Sales (Gross - Discounts)","${summary.netSales.toFixed(2)}"`);
    lines.push(`"Total Cost (COGS)","${summary.totalCost.toFixed(2)}"`);
    lines.push(`"Gross Profit (Gross Sales - COGS)","${summary.grossProfit.toFixed(2)}"`);
    lines.push(`"Returns / Less Deductions","${summary.otherDeductions.toFixed(2)}"`);
    lines.push(`"Net Profit Generated","${summary.netProfit.toFixed(2)}"`);
    lines.push(`"Profit Margin %","${summary.profitMargin.toFixed(2)}%"`);
    lines.push("");
    lines.push(`"INVOICE BREAKDOWN"`);
    lines.push(`"Date","Invoice #","Customer","Gross (Rs)","Discount (Rs)","Net (Rs)","Cost (Rs)","Profit (Rs)","Margin (%)"`);
    (reportData.invoices || []).forEach((inv) => {
      lines.push(`"${inv.date}","INV-${inv.invoiceId}","${inv.customerName}","${inv.grossAmount.toFixed(2)}","${inv.discount.toFixed(2)}","${inv.netAmount.toFixed(2)}","${inv.cost.toFixed(2)}","${inv.profit.toFixed(2)}","${inv.margin.toFixed(2)}%"`);
    });

    const csvContent = "data:text/csv;charset=utf-8," + lines.join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Customer_Profit_Summary_${selectedCustomerObj ? selectedCustomerObj.name.replace(/\s+/g, "_") : "All"}_${startDate}_${endDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast({ title: "Report exported to CSV" });
  };

  return (
    <div className="customer-profit-summary-shell space-y-6">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .customer-profit-summary-shell { padding: 0 !important; }
          .print-card { box-shadow: none !important; break-inside: avoid; border: 1px solid #ccc !important; }
        }
      `}</style>

      {/* Top Filter Controls */}
      <Card className="no-print rounded-xl border border-border/80 bg-card shadow-2xs">
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-xl flex items-center gap-2">
                <BadgePercent className="h-5 w-5 text-primary" />
                Customer Profit & Discount Summary
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Calculate comprehensive customer gross revenue, discounts given, product cost of goods sold (COGS), and net profit.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} className="h-9 gap-1.5" data-testid="button-refresh-customer-profit">
                <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
                Show Result
              </Button>
              <Button variant="outline" size="sm" onClick={exportToCsv} disabled={!reportData} className="h-9 gap-1.5" data-testid="button-export-customer-profit-csv">
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                Export CSV
              </Button>
              <Button variant="outline" size="sm" onClick={() => window.print()} className="h-9 gap-1.5" data-testid="button-print-customer-profit">
                <Printer className="h-3.5 w-3.5" />
                Print / PDF
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-1">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            {/* Customer Selector with Autocomplete Search */}
            <div className="md:col-span-5 relative">
              <Label htmlFor="customer-selector" className="text-xs font-semibold">Select Customer</Label>
              <div className="relative mt-1">
                <Input
                  id="customer-selector"
                  placeholder="Search customer by name, Urdu, or phone..."
                  value={customerSearchTerm}
                  onChange={(e) => {
                    setCustomerSearchTerm(e.target.value);
                    setShowCustomerDropdown(true);
                  }}
                  onFocus={() => setShowCustomerDropdown(true)}
                  className="pr-8 text-sm"
                  data-testid="input-customer-profit-search"
                />
                <Search className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              </div>

              {showCustomerDropdown && (
                <div className="absolute z-50 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-xl border border-border/80 bg-popover p-1 shadow-lg">
                  <div
                    onClick={() => {
                      setSelectedCustomerId("all");
                      setCustomerSearchTerm("");
                      setShowCustomerDropdown(false);
                    }}
                    className={`cursor-pointer rounded-lg px-3 py-2 text-xs flex items-center justify-between hover:bg-muted ${selectedCustomerId === "all" ? "bg-primary/10 font-semibold text-primary" : ""}`}
                  >
                    <span>All Customers (Consolidated)</span>
                    <Badge variant="outline" className="text-[10px]">All</Badge>
                  </div>
                  {filteredCustomers.length === 0 ? (
                    <div className="py-3 text-center text-xs text-muted-foreground">No customers match search</div>
                  ) : (
                    filteredCustomers.map((c) => (
                      <div
                        key={c.id}
                        onClick={() => {
                          setSelectedCustomerId(c.id.toString());
                          setCustomerSearchTerm(c.name);
                          setShowCustomerDropdown(false);
                        }}
                        className={`cursor-pointer rounded-lg px-3 py-2 text-xs flex items-center justify-between hover:bg-muted ${selectedCustomerId === c.id.toString() ? "bg-primary/10 font-semibold text-primary" : ""}`}
                      >
                        <div className="flex flex-col">
                          <span className="font-medium text-foreground">{c.name} {c.nameUrdu ? `(${c.nameUrdu})` : ""}</span>
                          <span className="text-[11px] text-muted-foreground">{c.phone || "No phone"} {c.address ? `• ${c.address}` : ""}</span>
                        </div>
                        <span className="text-[11px] font-mono font-medium text-muted-foreground">Bal: Rs. {Number(c.pendingBalance || 0).toFixed(2)}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Date From */}
            <div className="md:col-span-3">
              <Label htmlFor="date-from" className="text-xs font-semibold">Date From</Label>
              <Input
                id="date-from"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setDatePreset("custom");
                }}
                className="mt-1"
                data-testid="input-customer-profit-start-date"
              />
            </div>

            {/* Date To */}
            <div className="md:col-span-3">
              <Label htmlFor="date-to" className="text-xs font-semibold">Date To</Label>
              <Input
                id="date-to"
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setDatePreset("custom");
                }}
                className="mt-1"
                data-testid="input-customer-profit-end-date"
              />
            </div>

            {/* Action Button */}
            <div className="md:col-span-1">
              <Button
                onClick={() => refetch()}
                disabled={isLoading || isFetching}
                className="w-full"
                data-testid="button-generate-customer-profit-report"
              >
                Generate
              </Button>
            </div>
          </div>

          {/* Quick Date Presets */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-xs font-medium text-muted-foreground mr-1">Presets:</span>
            {(["today", "week", "month", "last_month", "year", "all"] as DatePreset[]).map((p) => {
              const labelMap: Record<DatePreset, string> = {
                today: "Today",
                week: "This Week",
                month: "This Month",
                last_month: "Last Month",
                year: "This Year",
                all: "All Time",
                custom: "Custom",
              };
              return (
                <Button
                  key={p}
                  variant={datePreset === p ? "default" : "outline"}
                  size="sm"
                  onClick={() => applyPreset(p)}
                  className="h-7 text-xs rounded-lg px-2.5"
                >
                  {labelMap[p]}
                </Button>
              );
            })}
          </div>

          {/* Selected Customer Info Badge */}
          {selectedCustomerObj && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border/60 text-xs">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold">
                  {selectedCustomerObj.name.charAt(0)}
                </div>
                <div>
                  <div className="font-semibold text-foreground">
                    {selectedCustomerObj.name} {selectedCustomerObj.nameUrdu ? `(${selectedCustomerObj.nameUrdu})` : ""}
                  </div>
                  <div className="text-muted-foreground text-[11px]">
                    Phone: {selectedCustomerObj.phone || "N/A"} {selectedCustomerObj.address ? `• ${selectedCustomerObj.address}` : ""}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-muted-foreground text-[11px]">Outstanding Balance</div>
                <div className={`font-mono font-bold ${Number(selectedCustomerObj.pendingBalance) > 0 ? "text-red-600" : "text-green-600"}`}>
                  Rs. {Number(selectedCustomerObj.pendingBalance || 0).toFixed(2)}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Main Results Display */}
      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : (
        <>
          {/* Print View Header */}
          <div className="hidden print:block text-center mb-6">
            <h1 className="text-2xl font-bold">Customer Profit & Discount Summary</h1>
            <p className="text-sm text-gray-600">
              Customer: <strong>{selectedCustomerObj ? selectedCustomerObj.name : "All Customers"}</strong> • Period: {startDate} to {endDate}
            </p>
          </div>

          {/* SECTION 4: RESULTS DISPLAY (READ-ONLY SUMMARY CARDS & TABLE) */}
          <div className="space-y-4">
            <div className="text-sm font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <DollarSign className="h-4 w-4 text-primary" />
              Profitability & Discount Metrics
            </div>

            {/* Read-Only Summary Metric Table matching exact requirement */}
            <Card className="print-card rounded-xl border border-border/80 shadow-2xs overflow-hidden">
              <Table>
                <TableHeader className="bg-muted/60">
                  <TableRow>
                    <TableHead className="font-bold text-foreground w-1/2">Metric Description</TableHead>
                    <TableHead className="text-right font-bold text-foreground w-1/2">Value (PKR / Currency)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow className="hover:bg-muted/30">
                    <TableCell className="font-medium text-foreground py-2.5">
                      <div className="flex flex-col">
                        <span>Total Invoiced Amount (Gross Sales)</span>
                        <span className="text-[11px] text-muted-foreground">Sum of (Item Quantity × Unit Selling Price) before discounts</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-base text-indigo-600 dark:text-indigo-400 py-2.5" data-testid="metric-gross-sales">
                      {money(summary.grossSales)}
                    </TableCell>
                  </TableRow>

                  <TableRow className="hover:bg-muted/30">
                    <TableCell className="font-medium text-foreground py-2.5">
                      <div className="flex flex-col">
                        <span>Total Discount Given</span>
                        <span className="text-[11px] text-muted-foreground">Line-item discounts + bill summary / flat discounts</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-base text-amber-600 dark:text-amber-400 py-2.5" data-testid="metric-total-discount">
                      {money(summary.totalDiscount)}
                    </TableCell>
                  </TableRow>

                  <TableRow className="hover:bg-muted/30 bg-muted/20">
                    <TableCell className="font-semibold text-foreground py-2.5">
                      <div className="flex flex-col">
                        <span>Net Sales</span>
                        <span className="text-[11px] text-muted-foreground">Gross Sales − Total Discount Given</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-lg text-foreground py-2.5" data-testid="metric-net-sales">
                      {money(summary.netSales)}
                    </TableCell>
                  </TableRow>

                  <TableRow className="hover:bg-muted/30">
                    <TableCell className="font-medium text-foreground py-2.5">
                      <div className="flex flex-col">
                        <span>Cost of Goods Sold (COGS)</span>
                        <span className="text-[11px] text-muted-foreground">Sum of (Item Quantity × Unit Cost/Purchase Price)</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-base text-rose-600 dark:text-rose-400 py-2.5" data-testid="metric-total-cogs">
                      {money(summary.totalCost)}
                    </TableCell>
                  </TableRow>

                  <TableRow className="hover:bg-muted/30 border-t-2">
                    <TableCell className="font-semibold text-foreground py-2.5">
                      <div className="flex flex-col">
                        <span>Total Gross Profit</span>
                        <span className="text-[11px] text-muted-foreground">Gross Sales − Total Cost (COGS)</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-base text-emerald-600 dark:text-emerald-400 py-2.5" data-testid="metric-gross-profit">
                      {money(summary.grossProfit)}
                    </TableCell>
                  </TableRow>

                  <TableRow className="hover:bg-muted/30">
                    <TableCell className="font-medium text-foreground py-2.5">
                      <div className="flex flex-col">
                        <span>Less / Returns Deductions</span>
                        <span className="text-[11px] text-muted-foreground">Customer returns & credit notes deducted in period ({summary.returnCount} returns)</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-base text-muted-foreground py-2.5" data-testid="metric-less-returns">
                      {summary.otherDeductions > 0 ? `−${money(summary.otherDeductions)}` : "Rs. 0.00"}
                    </TableCell>
                  </TableRow>

                  <TableRow className="bg-emerald-500/[0.08] dark:bg-emerald-500/[0.15] border-t-2 border-emerald-500/40">
                    <TableCell className="font-bold text-emerald-800 dark:text-emerald-300 py-3">
                      <div className="flex flex-col">
                        <span className="text-base flex items-center gap-1.5">
                          <TrendingUp className="h-4 w-4" />
                          Net Profit Generated
                        </span>
                        <span className="text-xs font-normal text-emerald-700/80 dark:text-emerald-300/80">Net Sales − Cost of Goods Sold (COGS)</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono font-extrabold text-2xl text-emerald-700 dark:text-emerald-300 py-3" data-testid="metric-net-profit">
                      {money(summary.netProfit)}
                    </TableCell>
                  </TableRow>

                  <TableRow className="bg-muted/40">
                    <TableCell className="font-semibold text-foreground py-2">
                      <span>Profit Margin %</span>
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-base text-foreground py-2" data-testid="metric-profit-margin">
                      {summary.profitMargin.toFixed(2)}%
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </Card>

            {/* Visual KPI Cards for fast scanning */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
              <Card className="print-card rounded-xl border border-indigo-500/20 bg-indigo-500/[0.04] dark:bg-indigo-500/[0.08] shadow-2xs">
                <CardContent className="p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Gross Sales</p>
                  <p className="mt-1 text-2xl font-bold font-mono tracking-tight text-indigo-600 dark:text-indigo-400">{money(summary.grossSales)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{summary.invoiceCount} invoices recorded</p>
                </CardContent>
              </Card>

              <Card className="print-card rounded-xl border border-amber-500/20 bg-amber-500/[0.04] dark:bg-amber-500/[0.08] shadow-2xs">
                <CardContent className="p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Discounts Given</p>
                  <p className="mt-1 text-2xl font-bold font-mono tracking-tight text-amber-600 dark:text-amber-400">{money(summary.totalDiscount)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{summary.grossSales > 0 ? `${((summary.totalDiscount / summary.grossSales) * 100).toFixed(1)}% of gross` : "0% discount"}</p>
                </CardContent>
              </Card>

              <Card className="print-card rounded-xl border border-rose-500/20 bg-rose-500/[0.04] dark:bg-rose-500/[0.08] shadow-2xs">
                <CardContent className="p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Cost of Goods (COGS)</p>
                  <p className="mt-1 text-2xl font-bold font-mono tracking-tight text-rose-600 dark:text-rose-400">{money(summary.totalCost)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Acquisition & ingredient costs</p>
                </CardContent>
              </Card>

              <Card className="print-card rounded-xl border border-emerald-500/30 bg-emerald-500/[0.08] dark:bg-emerald-500/[0.14] shadow-2xs">
                <CardContent className="p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">Net Profit</p>
                  <p className="mt-1 text-2xl font-bold font-mono tracking-tight text-emerald-700 dark:text-emerald-300">{money(summary.netProfit)}</p>
                  <p className="mt-1 text-xs font-semibold text-emerald-700/90 dark:text-emerald-300/90">Margin: {summary.profitMargin.toFixed(2)}%</p>
                </CardContent>
              </Card>
            </div>
          </div>

          {/* SECTION 5: INVOICE BREAKDOWN TABLE */}
          <Card className="print-card rounded-xl border border-border/80 shadow-2xs">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  Invoiced Sales Breakdown ({reportData?.invoices?.length || 0})
                </CardTitle>
                <CardDescription className="text-xs">
                  Click any invoice row to expand its line items, individual costs, and product rates.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10"></TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Invoice #</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead className="text-right">Gross</TableHead>
                    <TableHead className="text-right">Discount</TableHead>
                    <TableHead className="text-right">Net Sales</TableHead>
                    <TableHead className="text-right">Cost</TableHead>
                    <TableHead className="text-right">Profit</TableHead>
                    <TableHead className="text-right">Margin</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reportData?.invoices?.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">
                        No sales found for this customer in the selected date range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    reportData?.invoices?.map((inv) => {
                      const isExpanded = expandedInvoiceId === inv.invoiceId;
                      return (
                        <React.Fragment key={inv.invoiceId}>
                          <TableRow
                            onClick={() => setExpandedInvoiceId(isExpanded ? null : inv.invoiceId)}
                            className="cursor-pointer hover:bg-muted/40 transition-colors"
                            data-testid={`row-customer-profit-invoice-${inv.invoiceId}`}
                          >
                            <TableCell className="py-2.5">
                              {isExpanded ? <ChevronDown className="h-4 w-4 text-primary" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                            </TableCell>
                            <TableCell className="py-2.5 text-xs whitespace-nowrap">{inv.date}</TableCell>
                            <TableCell className="py-2.5 font-mono text-xs font-semibold">#{inv.invoiceId}</TableCell>
                            <TableCell className="py-2.5 text-xs font-medium">{inv.customerName}</TableCell>
                            <TableCell className="py-2.5 text-right font-mono text-xs">{money(inv.grossAmount)}</TableCell>
                            <TableCell className="py-2.5 text-right font-mono text-xs text-amber-600">{inv.discount > 0 ? money(inv.discount) : "—"}</TableCell>
                            <TableCell className="py-2.5 text-right font-mono text-xs font-semibold">{money(inv.netAmount)}</TableCell>
                            <TableCell className="py-2.5 text-right font-mono text-xs text-muted-foreground">{money(inv.cost)}</TableCell>
                            <TableCell className={`py-2.5 text-right font-mono text-xs font-bold ${inv.profit >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                              {money(inv.profit)}
                            </TableCell>
                            <TableCell className="py-2.5 text-right font-mono text-xs">{inv.margin.toFixed(1)}%</TableCell>
                          </TableRow>

                          {/* Line items details */}
                          {isExpanded && inv.items && (
                            <TableRow className="bg-muted/20">
                              <TableCell colSpan={10} className="p-3">
                                <div className="rounded-lg border bg-background p-3 space-y-2">
                                  <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                                    <Package className="h-3.5 w-3.5 text-primary" />
                                    Invoice #{inv.invoiceId} Line Items
                                  </div>
                                  <Table>
                                    <TableHeader>
                                      <TableRow className="text-[11px]">
                                        <TableHead>Item Name</TableHead>
                                        <TableHead className="text-right">Qty</TableHead>
                                        <TableHead className="text-right">Unit Rate</TableHead>
                                        <TableHead className="text-right">Unit Cost</TableHead>
                                        <TableHead className="text-right">Total Line Price</TableHead>
                                        <TableHead className="text-right">Total Line Cost</TableHead>
                                        <TableHead className="text-right">Line Profit</TableHead>
                                      </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                      {inv.items.map((item: any, idx: number) => {
                                        const lineGross = Number(item.total || 0);
                                        const lineCost = Number(item.quantity || 0) * Number(item.cost || 0);
                                        const lineProfit = lineGross - lineCost;
                                        return (
                                          <TableRow key={idx} className="text-xs">
                                            <TableCell className="font-medium">{item.itemName}</TableCell>
                                            <TableCell className="text-right font-mono">{item.quantity}</TableCell>
                                            <TableCell className="text-right font-mono">{money(item.rate)}</TableCell>
                                            <TableCell className="text-right font-mono text-muted-foreground">{money(item.cost)}</TableCell>
                                            <TableCell className="text-right font-mono font-medium">{money(lineGross)}</TableCell>
                                            <TableCell className="text-right font-mono text-muted-foreground">{money(lineCost)}</TableCell>
                                            <TableCell className={`text-right font-mono font-semibold ${lineProfit >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                                              {money(lineProfit)}
                                            </TableCell>
                                          </TableRow>
                                        );
                                      })}
                                    </TableBody>
                                  </Table>
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* SECTION 6: RETURNS BREAKDOWN IF ANY */}
          {reportData?.returns && reportData.returns.length > 0 && (
            <Card className="print-card rounded-xl border border-red-500/20 bg-red-500/[0.02] shadow-2xs">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2 text-rose-700 dark:text-rose-400">
                  <AlertCircle className="h-4 w-4" />
                  Sale Returns & Deductions ({reportData.returns.length})
                </CardTitle>
                <CardDescription className="text-xs">
                  Goods returned by this customer that were deducted from gross sales and cost of goods sold.
                </CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Return #</TableHead>
                      <TableHead>Sale Ref #</TableHead>
                      <TableHead>Refund Type</TableHead>
                      <TableHead className="text-right">Deducted Amount</TableHead>
                      <TableHead className="text-right">Reversed Cost</TableHead>
                      <TableHead>Notes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reportData.returns.map((ret: any) => (
                      <TableRow key={ret.returnId} className="text-xs">
                        <TableCell className="whitespace-nowrap">{ret.date}</TableCell>
                        <TableCell className="font-mono font-semibold">#{ret.returnId}</TableCell>
                        <TableCell className="font-mono">{ret.saleId ? `#${ret.saleId}` : "—"}</TableCell>
                        <TableCell><Badge variant="outline" className="text-[10px] uppercase">{ret.refundMethod}</Badge></TableCell>
                        <TableCell className="text-right font-mono font-semibold text-rose-600">−{money(ret.grossAmount)}</TableCell>
                        <TableCell className="text-right font-mono text-muted-foreground">−{money(ret.cost)}</TableCell>
                        <TableCell className="text-muted-foreground">{ret.notes || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {/* SECTION 7: TOP PRODUCTS PROFITABILITY */}
          {reportData?.topProducts && reportData.topProducts.length > 0 && (
            <Card className="print-card rounded-xl border border-border/80 shadow-2xs">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-primary" />
                  Top Purchased Products by Profitability
                </CardTitle>
                <CardDescription className="text-xs">
                  Itemized profitability of goods purchased by this customer in this period.
                </CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product Name</TableHead>
                      <TableHead className="text-right">Quantity Sold</TableHead>
                      <TableHead className="text-right">Gross Revenue</TableHead>
                      <TableHead className="text-right">Cost (COGS)</TableHead>
                      <TableHead className="text-right">Gross Profit</TableHead>
                      <TableHead className="text-right">Margin %</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reportData.topProducts.slice(0, 10).map((prod: any) => (
                      <TableRow key={prod.itemId} className="text-xs">
                        <TableCell className="font-medium">{prod.itemName}</TableCell>
                        <TableCell className="text-right font-mono">{prod.quantity}</TableCell>
                        <TableCell className="text-right font-mono">{money(prod.gross)}</TableCell>
                        <TableCell className="text-right font-mono text-muted-foreground">{money(prod.cost)}</TableCell>
                        <TableCell className="text-right font-mono font-bold text-emerald-600">{money(prod.profit)}</TableCell>
                        <TableCell className="text-right font-mono">{prod.margin}%</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
