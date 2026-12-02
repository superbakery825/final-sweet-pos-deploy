import React, { useState, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfYear, endOfYear, parseISO } from "date-fns";
import {
  Building2, Package, Calendar, CalendarRange, Download, Printer,
  ChevronDown, ChevronRight, Search, ArrowUpDown, CheckCircle2,
  TrendingUp, BarChart3, Layers, FileSpreadsheet, AlertCircle,
  RefreshCw, X, ChevronUp, Sparkles, Receipt, ArrowRightLeft,
  Coins, Filter, ArrowUpRight, Clock
} from "lucide-react";
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line,
  PieChart, Pie, Cell, Tooltip, XAxis, YAxis, CartesianGrid, Legend
} from "recharts";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

type DatePreset = "today" | "week" | "month" | "year" | "all" | "custom";
type ChartTab = "revenue" | "quantity" | "topProducts" | "trend";

interface ManufacturerSummary {
  manufacturerName: string;
  totalCatalogProducts: number;
  totalProductsSold: number;
  totalQuantitySold: number;
  totalSalesRevenue: number;
  totalSalesTransactions: number;
  totalReturnedQuantity: number;
  totalReturnsValue: number;
  netQuantitySold: number;
  netSalesRevenue: number;
  firstSaleDate: string | null;
  lastSaleDate: string | null;
}

interface ProductTransaction {
  type: "Sale" | "Return";
  txId: number;
  invoiceNumber: string;
  date: string;
  customerName: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  grossAmount: number;
  returnQuantity: number;
  returnAmount: number;
  netAmount: number;
}

interface ProductReportRow {
  itemId: number;
  itemName: string;
  itemNameUrdu: string;
  barcode: string;
  categoryName: string;
  manufacturerId: number | null;
  manufacturerName: string;
  primaryUnit: string;
  secondaryUnit: string;
  unitsInPrimary: number;
  stock: number;
  grossQuantitySold: number;
  totalReturnedQuantity: number;
  netQuantitySold: number;
  averageSellingPrice: number;
  grossSales: number;
  totalReturnsValue: number;
  netSalesRevenue: number;
  firstSaleDate: string | null;
  lastSaleDate: string | null;
  totalTransactions: number;
  hasSales: boolean;
  transactions: ProductTransaction[];
}

interface ManufacturerComparisonRow {
  manufacturerId: number | string;
  manufacturerName: string;
  totalCatalogProducts: number;
  totalProductsSold: number;
  totalQuantitySold: number;
  totalSalesRevenue: number;
  totalReturnedQuantity: number;
  totalReturnsValue: number;
  netQuantitySold: number;
  netSalesRevenue: number;
  totalTransactions: number;
}

interface SalesTrendPoint {
  date: string;
  grossSales: number;
  returns: number;
  netSales: number;
  quantity: number;
}

interface TopProductPoint {
  itemName: string;
  barcode: string;
  categoryName: string;
  netQuantitySold: number;
  netSalesRevenue: number;
  grossSales: number;
  returnsValue: number;
}

interface ManufacturerAnalysisResponse {
  selectedManufacturer: {
    id: number | string;
    name: string;
  };
  allManufacturers: Array<{
    id: number | string;
    name: string;
    totalCatalogProducts: number;
  }>;
  summary: ManufacturerSummary;
  products: ProductReportRow[];
  manufacturerComparison: ManufacturerComparisonRow[];
  topProducts: TopProductPoint[];
  salesTrends: SalesTrendPoint[];
  allTransactions: ProductTransaction[];
}

const money = (val: number | string | null | undefined) =>
  `Rs. ${Number(val || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const CHART_COLORS = [
  "#0ea5e9", "#10b981", "#f59e0b", "#6366f1", "#ec4899",
  "#8b5cf6", "#14b8a6", "#f97316", "#06b6d4", "#84cc16"
];

export function ManufacturerSalesAnalysis() {
  const { toast } = useToast();

  // 1. Manufacturer selection: "all" or specific manufacturer ID / name
  const [selectedMfg, setSelectedMfg] = useState<string>("all");
  const [mfgSearchTerm, setMfgSearchTerm] = useState<string>("");
  const [isMfgDropdownOpen, setIsMfgDropdownOpen] = useState<boolean>(false);

  // 2. Date presets & range
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");

  // 3. Search & sorting for product table
  const [productSearch, setProductSearch] = useState<string>("");
  const [sortBy, setSortBy] = useState<"netSales" | "grossSales" | "quantity" | "name">("netSales");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [showZeroSalesProducts, setShowZeroSalesProducts] = useState<boolean>(false);
  const [expandedProductIds, setExpandedProductIds] = useState<Record<number, boolean>>({});

  // 4. Modal for full transaction history
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState<boolean>(false);
  const [historyModalTargetItem, setHistoryModalTargetItem] = useState<ProductReportRow | null>(null);

  const openBrandHistory = () => {
    setHistoryModalTargetItem(null);
    setIsHistoryModalOpen(true);
  };

  // 5. Active chart tab
  const [activeChartTab, setActiveChartTab] = useState<ChartTab>("revenue");

  // Fetch report data
  const queryKey = [
    "/api/reports/manufacturer-sales-analysis",
    selectedMfg,
    startDate,
    endDate
  ];

  const {
    data: reportData,
    isLoading,
    isError,
    refetch
  } = useQuery<ManufacturerAnalysisResponse>({
    queryKey,
    queryFn: async () => {
      let url = `/api/reports/manufacturer-sales-analysis?manufacturerId=${encodeURIComponent(selectedMfg)}`;
      if (startDate) url += `&startDate=${encodeURIComponent(startDate)}`;
      if (endDate) url += `&endDate=${encodeURIComponent(endDate)}`;
      const res = await fetch(url);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to load manufacturer sales analysis");
      }
      return res.json();
    }
  });

  // Date Preset Handlers
  const handlePresetChange = (preset: DatePreset) => {
    setDatePreset(preset);
    const today = new Date();
    if (preset === "today") {
      const d = format(today, "yyyy-MM-dd");
      setStartDate(d);
      setEndDate(d);
    } else if (preset === "week") {
      setStartDate(format(startOfWeek(today, { weekStartsOn: 1 }), "yyyy-MM-dd"));
      setEndDate(format(endOfWeek(today, { weekStartsOn: 1 }), "yyyy-MM-dd"));
    } else if (preset === "month") {
      setStartDate(format(startOfMonth(today), "yyyy-MM-dd"));
      setEndDate(format(endOfMonth(today), "yyyy-MM-dd"));
    } else if (preset === "year") {
      setStartDate(format(startOfYear(today), "yyyy-MM-dd"));
      setEndDate(format(endOfYear(today), "yyyy-MM-dd"));
    } else if (preset === "all") {
      setStartDate("");
      setEndDate("");
    }
  };

  // Filtered manufacturer autocomplete suggestions
  const allManufacturers = reportData?.allManufacturers || [];
  const matchingManufacturers = useMemo(() => {
    if (!mfgSearchTerm.trim()) return allManufacturers.slice(0, 8);
    const q = mfgSearchTerm.toLowerCase();
    return allManufacturers.filter(m => m.name.toLowerCase().includes(q)).slice(0, 10);
  }, [allManufacturers, mfgSearchTerm]);

  // Handle manufacturer selection
  const handleSelectManufacturer = (mfgId: string | number) => {
    setSelectedMfg(String(mfgId));
    setMfgSearchTerm("");
    setIsMfgDropdownOpen(false);
  };

  // Filter and sort products
  const displayedProducts = useMemo(() => {
    if (!reportData?.products) return [];
    let list = [...reportData.products];

    // Filter by zero sales
    if (!showZeroSalesProducts) {
      list = list.filter(p => p.hasSales);
    }

    // Filter by search query
    if (productSearch.trim()) {
      const q = productSearch.toLowerCase();
      list = list.filter(p =>
        p.itemName.toLowerCase().includes(q) ||
        (p.itemNameUrdu && p.itemNameUrdu.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        (p.categoryName && p.categoryName.toLowerCase().includes(q))
      );
    }

    // Sorting
    list.sort((a, b) => {
      let comp = 0;
      if (sortBy === "netSales") comp = b.netSalesRevenue - a.netSalesRevenue;
      else if (sortBy === "grossSales") comp = b.grossSales - a.grossSales;
      else if (sortBy === "quantity") comp = b.netQuantitySold - a.netQuantitySold;
      else if (sortBy === "name") comp = a.itemName.localeCompare(b.itemName);

      return sortDirection === "desc" ? comp : -comp;
    });

    return list;
  }, [reportData?.products, showZeroSalesProducts, productSearch, sortBy, sortDirection]);

  // Toggle column sort
  const handleSortToggle = (col: "netSales" | "grossSales" | "quantity" | "name") => {
    if (sortBy === col) {
      setSortDirection(prev => prev === "desc" ? "asc" : "desc");
    } else {
      setSortBy(col);
      setSortDirection("desc");
    }
  };

  // Toggle inline row expansion
  const toggleProductExpand = (itemId: number) => {
    setExpandedProductIds(prev => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  // Top Performing Manufacturer calculation
  const highestSellingMfg = useMemo(() => {
    if (!reportData?.manufacturerComparison || reportData.manufacturerComparison.length === 0) return null;
    return reportData.manufacturerComparison.reduce((max, current) =>
      current.netSalesRevenue > (max?.netSalesRevenue || 0) ? current : max
    , reportData.manufacturerComparison[0]);
  }, [reportData?.manufacturerComparison]);

  // Date range display string
  const dateRangeLabel = useMemo(() => {
    if (startDate && endDate) return `${startDate} to ${endDate}`;
    if (startDate) return `From ${startDate}`;
    if (endDate) return `Up to ${endDate}`;
    return "All Time (Lifetime)";
  }, [startDate, endDate]);

  // =========================================================================
  // EXPORT TO EXCEL / CSV WITH UTF-8 BOM
  // =========================================================================
  const exportToExcel = () => {
    if (!reportData) return;
    const s = reportData.summary;
    let csv = "\uFEFF"; // UTF-8 BOM for Excel Urdu & symbols

    csv += `"MANUFACTURER-WISE SALES ANALYSIS REPORT"\n`;
    csv += `"Manufacturer:","${s.manufacturerName}","Date Filter:","${dateRangeLabel}","Generated At:","${format(new Date(), "yyyy-MM-dd HH:mm:ss")}"\n\n`;

    // Summary section
    csv += `"SUMMARY KPI METRICS"\n`;
    csv += `"Total Catalog Products:","${s.totalCatalogProducts}","Products Sold:","${s.totalProductsSold}"\n`;
    csv += `"Gross Quantity Sold:","${s.totalQuantitySold}","Returned Quantity:","${s.totalReturnedQuantity}","Net Quantity Sold:","${s.netQuantitySold}"\n`;
    csv += `"Gross Sales Revenue:","${s.totalSalesRevenue}","Total Returns Value:","${s.totalReturnsValue}","Net Sales Revenue:","${s.netSalesRevenue}"\n`;
    csv += `"Total Sales Transactions:","${s.totalSalesTransactions}","First Sale:","${s.firstSaleDate || "—"}","Last Sale:","${s.lastSaleDate || "—"}"\n\n`;

    // Manufacturer Comparison (if all manufacturers)
    if (selectedMfg === "all" && reportData.manufacturerComparison.length > 0) {
      csv += `"MANUFACTURER COMPARISON BREAKDOWN"\n`;
      csv += `"Manufacturer Name","Catalog Products","Products Sold","Gross Qty Sold","Returned Qty","Net Qty Sold","Gross Revenue","Returns Value","Net Revenue","Invoices Count"\n`;
      reportData.manufacturerComparison.forEach(m => {
        csv += `"${m.manufacturerName.replace(/"/g, '""')}","${m.totalCatalogProducts}","${m.totalProductsSold}","${m.totalQuantitySold}","${m.totalReturnedQuantity}","${m.netQuantitySold}","${m.totalSalesRevenue}","${m.totalReturnsValue}","${m.netSalesRevenue}","${m.totalTransactions}"\n`;
      });
      csv += `\n`;
    }

    // Product-Wise Table
    csv += `"PRODUCT-WISE SALES ANALYSIS"\n`;
    csv += `"Item ID","Product Name (English)","Product Name (Urdu)","Barcode","Category","Manufacturer","Gross Qty Sold","Returned Qty","Net Qty Sold","Avg Selling Price","Gross Sales","Returns Value","Net Sales Revenue","First Sale Date","Last Sale Date"\n`;
    displayedProducts.forEach(p => {
      csv += `"${p.itemId}","${p.itemName.replace(/"/g, '""')}","${(p.itemNameUrdu || "").replace(/"/g, '""')}","${p.barcode}","${p.categoryName}","${p.manufacturerName}","${p.grossQuantitySold}","${p.totalReturnedQuantity}","${p.netQuantitySold}","${p.averageSellingPrice}","${p.grossSales}","${p.totalReturnsValue}","${p.netSalesRevenue}","${p.firstSaleDate || ""}","${p.lastSaleDate || ""}"\n`;
    });

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeName = s.manufacturerName.replace(/[^a-zA-Z0-9]/g, "_");
    link.href = url;
    link.download = `Manufacturer_Sales_${safeName}_${format(new Date(), "yyyyMMdd_HHmm")}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast({ title: "Report Exported", description: "Excel / CSV file downloaded with complete Arabic/Urdu support." });
  };

  // =========================================================================
  // PRINT / PDF ENGINE
  // =========================================================================
  const printReport = () => {
    if (!reportData) return;
    const s = reportData.summary;
    const printWin = window.open("", "_blank");
    if (!printWin) {
      toast({ title: "Pop-up blocked", description: "Please allow pop-ups to print the report.", variant: "destructive" });
      return;
    }

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Manufacturer Sales Analysis - ${s.manufacturerName}</title>
        <meta charset="utf-8" />
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; margin: 24px; color: #1e293b; line-height: 1.4; font-size: 11px; }
          .header { border-bottom: 2px solid #0284c7; padding-bottom: 12px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-start; }
          .title { font-size: 18px; font-weight: bold; color: #0f172a; margin: 0 0 2px 0; }
          .meta { font-size: 10px; color: #64748b; }
          .summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 16px; }
          .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
          .card-title { font-size: 9px; font-weight: bold; text-transform: uppercase; color: #64748b; margin-bottom: 2px; }
          .card-value { font-size: 14px; font-weight: bold; color: #0f172a; }
          .card-primary { background: #f0f9ff; border-color: #0284c7; }
          .card-primary .card-value { color: #0284c7; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 10.5px; }
          th { background: #0f172a; color: white; text-align: left; padding: 6px 8px; font-weight: 600; font-size: 9.5px; text-transform: uppercase; }
          td { padding: 5px 8px; border-bottom: 1px solid #e2e8f0; }
          tr:nth-child(even) { background-color: #f8fafc; }
          .text-right { text-align: right; }
          .text-center { text-align: center; }
          .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: bold; }
          @media print {
            body { margin: 8mm; }
            button { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="title">Manufacturer-Wise Product Sales Analysis</div>
            <div class="meta">Scope: <b>${s.manufacturerName}</b> | Period: <b>${dateRangeLabel}</b> | Printed: ${format(new Date(), "dd MMM yyyy, hh:mm a")}</div>
          </div>
          <div style="text-align: right;">
            <div style="font-weight: bold; font-size: 13px; color: #0284c7;">POINT OF SALE MANAGEMENT SYSTEM</div>
            <div class="meta">Inventory & Manufacturer Analytics</div>
          </div>
        </div>

        <div class="summary-grid">
          <div class="card">
            <div class="card-title">Products Sold</div>
            <div class="card-value">${s.totalProductsSold} / ${s.totalCatalogProducts}</div>
          </div>
          <div class="card">
            <div class="card-title">Net Quantity Sold</div>
            <div class="card-value">${s.netQuantitySold} units</div>
          </div>
          <div class="card">
            <div class="card-title">Gross Sales Revenue</div>
            <div class="card-value">${money(s.totalSalesRevenue)}</div>
          </div>
          <div class="card card-primary">
            <div class="card-title">Net Sales Revenue</div>
            <div class="card-value">${money(s.netSalesRevenue)}</div>
          </div>
        </div>

        <h3 style="margin: 12px 0 4px 0; font-size: 12px; font-weight: bold;">Product Performance Breakdown</h3>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Product Name</th>
              <th>Barcode</th>
              <th>Category</th>
              <th class="text-right">Gross Qty</th>
              <th class="text-right">Return Qty</th>
              <th class="text-right">Net Qty</th>
              <th class="text-right">Avg Rate</th>
              <th class="text-right">Gross Sales</th>
              <th class="text-right">Returns</th>
              <th class="text-right">Net Revenue</th>
            </tr>
          </thead>
          <tbody>
            ${displayedProducts.map((p, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td><strong>${p.itemName}</strong> ${p.itemNameUrdu ? `<br/><span style="color:#64748b;">${p.itemNameUrdu}</span>` : ""}</td>
                <td>${p.barcode || "—"}</td>
                <td>${p.categoryName}</td>
                <td class="text-right">${p.grossQuantitySold}</td>
                <td class="text-right">${p.totalReturnedQuantity > 0 ? `-${p.totalReturnedQuantity}` : "0"}</td>
                <td class="text-right"><strong>${p.netQuantitySold}</strong></td>
                <td class="text-right">${money(p.averageSellingPrice)}</td>
                <td class="text-right">${money(p.grossSales)}</td>
                <td class="text-right">${p.totalReturnsValue > 0 ? `-${money(p.totalReturnsValue)}` : "—"}</td>
                <td class="text-right" style="color: #0284c7; font-weight: bold;">${money(p.netSalesRevenue)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>

        <div style="margin-top: 24px; border-top: 1px dashed #cbd5e1; padding-top: 8px; display: flex; justify-content: space-between; font-size: 9px; color: #94a3b8;">
          <div>Verified POS Manufacturer Performance Audit</div>
          <div>Page 1 of 1</div>
        </div>
        <script>
          window.onload = function() { window.print(); };
        </script>
      </body>
      </html>
    `;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  };

  return (
    <div className="space-y-6">
      {/* =====================================================================
          1. HEADER CONTROLS: MANUFACTURER SELECTOR & DATE PRESET FILTERS
          ===================================================================== */}
      <Card className="rounded-xl border border-border/80 shadow-2xs">
        <CardContent className="p-4 sm:p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Manufacturer Dropdown & Autocomplete */}
            <div className="relative flex-1 max-w-lg">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 mb-1.5">
                <Building2 className="h-3.5 w-3.5 text-primary" />
                Select Manufacturer
              </Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input
                  value={mfgSearchTerm}
                  placeholder={`Search or switch manufacturer (Currently: ${reportData?.selectedManufacturer?.name || "All Manufacturers"})...`}
                  onChange={(e) => {
                    setMfgSearchTerm(e.target.value);
                    setIsMfgDropdownOpen(true);
                  }}
                  onFocus={() => setIsMfgDropdownOpen(true)}
                  className="pl-9 pr-8 h-10 text-xs font-medium"
                />
                {mfgSearchTerm && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 text-muted-foreground"
                    onClick={() => {
                      setMfgSearchTerm("");
                      setIsMfgDropdownOpen(false);
                    }}
                  >
                    <X className="h-3 w-3" />
                  </Button>
                )}
              </div>

              {/* Autocomplete Popup List */}
              {isMfgDropdownOpen && (
                <div className="absolute z-50 mt-1 w-full rounded-xl border border-border/80 bg-popover shadow-elevated max-h-64 overflow-y-auto p-1.5">
                  <div
                    className={`flex items-center justify-between p-2 rounded-lg cursor-pointer text-xs font-semibold transition-colors ${selectedMfg === "all" ? "bg-primary text-primary-foreground" : "hover:bg-accent hover:text-accent-foreground"}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectManufacturer("all");
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4" />
                      <span>All Manufacturers (Comparison View)</span>
                    </div>
                    <Badge variant={selectedMfg === "all" ? "secondary" : "outline"} className="text-[10px]">
                      {allManufacturers.length} brands
                    </Badge>
                  </div>

                  <div className="my-1 border-t border-border/60" />

                  {matchingManufacturers.length === 0 ? (
                    <div className="p-3 text-center text-xs text-muted-foreground">
                      No manufacturers match "{mfgSearchTerm}"
                    </div>
                  ) : (
                    matchingManufacturers.map((m) => (
                      <div
                        key={String(m.id)}
                        className={`flex items-center justify-between p-2 rounded-lg cursor-pointer text-xs transition-colors ${String(selectedMfg) === String(m.id) ? "bg-primary text-primary-foreground font-semibold" : "hover:bg-accent hover:text-accent-foreground"}`}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectManufacturer(m.id);
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <Building2 className="h-3.5 w-3.5 opacity-70" />
                          <span>{m.name}</span>
                        </div>
                        <span className="text-[10px] opacity-75 font-mono">
                          {m.totalCatalogProducts} products
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Quick Actions: Export & Print */}
            <div className="flex items-center gap-2 self-end lg:self-center">
              <Button
                variant="outline"
                size="sm"
                onClick={exportToExcel}
                disabled={isLoading || !reportData}
                className="gap-2 h-9 text-xs shadow-2xs"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Export Excel / CSV
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={printReport}
                disabled={isLoading || !reportData}
                className="gap-2 h-9 text-xs shadow-2xs"
              >
                <Printer className="h-3.5 w-3.5 text-primary" /> Print Report / PDF
              </Button>
            </div>
          </div>

          {/* Date Filter Controls */}
          <div className="pt-2 border-t border-border/60">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-semibold text-muted-foreground mr-1 flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-primary" /> Date Period:
                </span>
                {(["all", "today", "week", "month", "year", "custom"] as DatePreset[]).map((p) => (
                  <Button
                    key={p}
                    size="sm"
                    variant={datePreset === p ? "default" : "outline"}
                    className="h-7 text-[11px] px-2.5 capitalize shadow-2xs"
                    onClick={() => handlePresetChange(p)}
                  >
                    {p === "all" ? "All Time" : p === "week" ? "This Week" : p === "month" ? "This Month" : p === "year" ? "This Year" : p}
                  </Button>
                ))}
              </div>

              {/* Custom Date Pickers */}
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="start-date" className="text-xs text-muted-foreground">From</Label>
                  <Input
                    id="start-date"
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      setDatePreset("custom");
                    }}
                    className="h-8 text-xs w-36"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="end-date" className="text-xs text-muted-foreground">To</Label>
                  <Input
                    id="end-date"
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setDatePreset("custom");
                    }}
                    className="h-8 text-xs w-36"
                  />
                </div>
                {(startDate || endDate) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground"
                    onClick={() => handlePresetChange("all")}
                    title="Clear date filter"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Loading state */}
      {isLoading && (
        <Card className="p-12 text-center border-dashed">
          <div className="flex flex-col items-center justify-center gap-3 text-muted-foreground">
            <RefreshCw className="h-8 w-8 animate-spin text-primary" />
            <p className="text-sm font-semibold">Generating manufacturer sales analysis...</p>
            <p className="text-xs">Computing actual transaction invoices, units, and return reconciliations</p>
          </div>
        </Card>
      )}

      {/* Error state */}
      {isError && (
        <Card className="p-8 border-destructive/50 bg-destructive/5 text-center">
          <div className="flex flex-col items-center gap-2 text-destructive">
            <AlertCircle className="h-8 w-8" />
            <h3 className="font-semibold text-sm">Failed to generate report</h3>
            <p className="text-xs text-muted-foreground">An error occurred while loading transaction data.</p>
            <Button size="sm" variant="outline" onClick={() => refetch()} className="mt-2">
              Try Again
            </Button>
          </div>
        </Card>
      )}

      {/* =====================================================================
          2. CURRENTLY SELECTED MANUFACTURER / BRAND PROFILE BANNER
          ===================================================================== */}
      {reportData && !isLoading && (
        <Card className="rounded-xl border border-primary/20 bg-muted/30 shadow-2xs overflow-hidden" data-testid="selected-manufacturer-banner">
          <div className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="h-12 w-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 border border-primary/20 shadow-2xs">
                {selectedMfg === "all" ? (
                  <Layers className="h-6 w-6 text-primary" />
                ) : (
                  <Building2 className="h-6 w-6 text-primary" />
                )}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Active Analysis:
                  </span>
                  <h3 className="text-lg font-bold text-foreground">
                    {reportData.selectedManufacturer?.name || "All Manufacturers"}
                  </h3>
                  <Badge
                    variant={selectedMfg === "all" ? "outline" : "default"}
                    className="text-[11px] font-semibold"
                  >
                    {selectedMfg === "all" ? "Consolidated Overview" : "Brand Profile"}
                  </Badge>
                  {selectedMfg !== "all" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSelectManufacturer("all")}
                      className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground gap-1"
                      title="Switch to All Manufacturers"
                    >
                      <ArrowRightLeft className="h-3 w-3" /> View All Brands
                    </Button>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1 font-medium">
                    <Package className="h-3.5 w-3.5 text-primary" />
                    <strong>{reportData.summary.totalCatalogProducts}</strong> Catalog Item{reportData.summary.totalCatalogProducts === 1 ? "" : "s"}
                  </span>
                  <span className="flex items-center gap-1 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <strong>{reportData.summary.totalProductsSold}</strong> Sold In Period
                  </span>
                  <span className="flex items-center gap-1 font-medium">
                    <Receipt className="h-3.5 w-3.5 text-indigo-600" />
                    <strong>{reportData.summary.totalSalesTransactions}</strong> Sales Invoice{reportData.summary.totalSalesTransactions === 1 ? "" : "s"}
                  </span>
                  {(reportData.summary.firstSaleDate || reportData.summary.lastSaleDate) && (
                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground/80">
                      <Clock className="h-3 w-3" />
                      Sales Range:{" "}
                      {reportData.summary.firstSaleDate
                        ? format(new Date(reportData.summary.firstSaleDate), "dd MMM yyyy")
                        : "—"}{" "}
                      to{" "}
                      {reportData.summary.lastSaleDate
                        ? format(new Date(reportData.summary.lastSaleDate), "dd MMM yyyy")
                        : "—"}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Right Side Metrics & Audit Button */}
            <div className="flex flex-wrap items-center gap-3 self-start md:self-center border-t md:border-t-0 pt-3 md:pt-0 border-border/60">
              <div className="text-left md:text-right">
                <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider block">
                  Net Revenue
                </span>
                <span className="text-base font-bold font-mono text-primary">
                  {money(reportData.summary.netSalesRevenue)}
                </span>
              </div>
              <div className="h-8 w-px bg-border hidden sm:block" />
              <div className="text-left md:text-right">
                <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider block">
                  Net Units
                </span>
                <span className="text-base font-bold font-mono text-foreground">
                  {reportData.summary.netQuantitySold} units
                </span>
              </div>
              {reportData.allTransactions.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={openBrandHistory}
                  className="gap-1.5 h-8 text-xs font-semibold shadow-2xs ml-auto md:ml-2"
                >
                  <Receipt className="h-3.5 w-3.5 text-primary" />
                  Full Brand History ({reportData.allTransactions.length})
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* =====================================================================
          3. SUMMARY KPI METRIC CARDS
          ===================================================================== */}
      {reportData && !isLoading && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Card 1: Net Sales Revenue */}
            <Card className="rounded-xl border border-primary/30 bg-primary/[0.03] shadow-2xs card-hover-lift">
              <CardHeader className="flex flex-row items-center justify-between p-4 pb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Net Sales Revenue</span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Coins className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-2xl font-bold font-mono tracking-tight text-primary">
                  {money(reportData.summary.netSalesRevenue)}
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Gross: {money(reportData.summary.totalSalesRevenue)}</span>
                  {reportData.summary.totalReturnsValue > 0 && (
                    <span className="text-red-600 font-medium font-mono">
                      -{money(reportData.summary.totalReturnsValue)}
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Card 2: Net Quantity Sold */}
            <Card className="rounded-xl border border-border/80 bg-card shadow-2xs card-hover-lift">
              <CardHeader className="flex flex-row items-center justify-between p-4 pb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Net Quantity Sold</span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <Package className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-2xl font-bold font-mono tracking-tight text-foreground">
                  {reportData.summary.netQuantitySold} <span className="text-xs font-normal text-muted-foreground">units</span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Sold: {reportData.summary.totalQuantitySold}</span>
                  {reportData.summary.totalReturnedQuantity > 0 && (
                    <span className="text-amber-600 font-medium">
                      Returned: -{reportData.summary.totalReturnedQuantity}
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Card 3: Products Sold */}
            <Card className="rounded-xl border border-border/80 bg-card shadow-2xs card-hover-lift">
              <CardHeader className="flex flex-row items-center justify-between p-4 pb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Products Sold</span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  <Layers className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-2xl font-bold font-mono tracking-tight text-foreground">
                  {reportData.summary.totalProductsSold}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    / {reportData.summary.totalCatalogProducts} catalog
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground truncate">
                  {selectedMfg === "all" ? "Across all catalog manufacturers" : `Active items for ${reportData.summary.manufacturerName}`}
                </p>
              </CardContent>
            </Card>

            {/* Card 4: Transactions / Invoices */}
            <Card className="rounded-xl border border-border/80 bg-card shadow-2xs card-hover-lift">
              <CardHeader className="flex flex-row items-center justify-between p-4 pb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Sales Transactions</span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  <Receipt className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-2xl font-bold font-mono tracking-tight text-foreground">
                  {reportData.summary.totalSalesTransactions} <span className="text-xs font-normal text-muted-foreground">invoices</span>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground truncate">
                  {reportData.summary.firstSaleDate && reportData.summary.lastSaleDate ? (
                    `${reportData.summary.firstSaleDate.slice(0, 10)} to ${reportData.summary.lastSaleDate.slice(0, 10)}`
                  ) : "No transactions recorded"}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* =====================================================================
              3. CHARTS & VISUAL ANALYSIS
              ===================================================================== */}
          <Card className="rounded-xl border border-border/80 shadow-2xs overflow-hidden">
            <CardHeader className="p-4 pb-3 border-b border-border/60 bg-muted/20">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-primary" />
                  <CardTitle className="text-sm font-semibold">Visual Analytics & Performance Trends</CardTitle>
                </div>
                <div className="inline-flex rounded-lg border bg-muted p-1">
                  {selectedMfg === "all" && (
                    <Button
                      size="sm"
                      variant={activeChartTab === "revenue" ? "default" : "ghost"}
                      onClick={() => setActiveChartTab("revenue")}
                      className="h-7 text-xs font-medium px-2.5"
                    >
                      Brand Revenue
                    </Button>
                  )}
                  {selectedMfg === "all" && (
                    <Button
                      size="sm"
                      variant={activeChartTab === "quantity" ? "default" : "ghost"}
                      onClick={() => setActiveChartTab("quantity")}
                      className="h-7 text-xs font-medium px-2.5"
                    >
                      Brand Quantity
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={activeChartTab === "topProducts" ? "default" : "ghost"}
                    onClick={() => setActiveChartTab("topProducts")}
                    className="h-7 text-xs font-medium px-2.5"
                  >
                    Top Products
                  </Button>
                  <Button
                    size="sm"
                    variant={activeChartTab === "trend" ? "default" : "ghost"}
                    onClick={() => setActiveChartTab("trend")}
                    className="h-7 text-xs font-medium px-2.5"
                  >
                    Sales Trend
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-6">
              <div className="h-72 w-full">
                {activeChartTab === "revenue" && selectedMfg === "all" && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={reportData.manufacturerComparison.filter(m => m.netSalesRevenue > 0)}
                      margin={{ top: 10, right: 30, left: 10, bottom: 25 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis
                        dataKey="manufacturerName"
                        interval={0}
                        angle={-15}
                        textAnchor="end"
                        tick={{ fontSize: 11 }}
                      />
                      <YAxis tick={{ fontSize: 11 }} tickFormatter={(val) => `Rs. ${val}`} />
                      <Tooltip
                        formatter={(val: any) => [money(val), "Net Sales Revenue"]}
                        labelStyle={{ fontWeight: "bold" }}
                      />
                      <Bar dataKey="netSalesRevenue" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}

                {activeChartTab === "quantity" && selectedMfg === "all" && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={reportData.manufacturerComparison.filter(m => m.netQuantitySold > 0)}
                      margin={{ top: 10, right: 30, left: 10, bottom: 25 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis
                        dataKey="manufacturerName"
                        interval={0}
                        angle={-15}
                        textAnchor="end"
                        tick={{ fontSize: 11 }}
                      />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(val: any) => [`${val} units`, "Net Quantity Sold"]}
                        labelStyle={{ fontWeight: "bold" }}
                      />
                      <Bar dataKey="netQuantitySold" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}

                {activeChartTab === "topProducts" && (
                  reportData.topProducts.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                      No products with sales recorded for this period.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={reportData.topProducts}
                        layout="vertical"
                        margin={{ top: 10, right: 30, left: 100, bottom: 10 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `Rs. ${v}`} />
                        <YAxis
                          type="category"
                          dataKey="itemName"
                          tick={{ fontSize: 10 }}
                          width={140}
                        />
                        <Tooltip
                          formatter={(val: any) => [money(val), "Net Sales Revenue"]}
                          labelStyle={{ fontWeight: "bold" }}
                        />
                        <Bar dataKey="netSalesRevenue" fill="#6366f1" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )
                )}

                {activeChartTab === "trend" && (
                  reportData.salesTrends.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                      No daily sales trend data available for this range.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={reportData.salesTrends}
                        margin={{ top: 10, right: 30, left: 10, bottom: 20 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `Rs. ${v}`} />
                        <Tooltip
                          formatter={(val: any, name: any) => [
                            name === "netSales" ? money(val) : `${val} units`,
                            name === "netSales" ? "Net Revenue" : "Quantity"
                          ]}
                          labelStyle={{ fontWeight: "bold" }}
                        />
                        <Legend />
                        <Line
                          type="monotone"
                          dataKey="netSales"
                          name="Net Revenue"
                          stroke="#0ea5e9"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="quantity"
                          name="Quantity Sold"
                          stroke="#10b981"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  )
                )}
              </div>
            </CardContent>
          </Card>

          {/* =====================================================================
              4. ALL MANUFACTURERS COMPARISON TABLE (Shown when "all" selected)
              ===================================================================== */}
          {selectedMfg === "all" && (
            <Card className="rounded-xl border border-border/80 shadow-2xs overflow-hidden">
              <CardHeader className="p-4 pb-3 border-b border-border/60 bg-muted/20">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm font-semibold flex items-center gap-2">
                      <Layers className="h-4 w-4 text-primary" />
                      Manufacturer Comparison Breakdown
                    </CardTitle>
                    <CardDescription className="text-xs mt-0.5">
                      Compare sales volume and revenue across all registered brands. Click any manufacturer to inspect its individual report.
                    </CardDescription>
                  </div>
                  {highestSellingMfg && (
                    <Badge variant="outline" className="gap-1 border-primary/40 bg-primary/5 text-primary text-xs py-1">
                      <Sparkles className="h-3.5 w-3.5 text-amber-500 fill-amber-500" />
                      Top Performing Brand: <strong>{highestSellingMfg.manufacturerName}</strong>
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table className="w-full text-xs">
                    <TableHeader className="bg-muted/40 text-[10px] uppercase font-bold tracking-wider">
                      <TableRow>
                        <TableHead className="w-12">#</TableHead>
                        <TableHead>Manufacturer Name</TableHead>
                        <TableHead className="text-center">Catalog Products</TableHead>
                        <TableHead className="text-center">Products Sold</TableHead>
                        <TableHead className="text-right">Gross Qty</TableHead>
                        <TableHead className="text-right">Return Qty</TableHead>
                        <TableHead className="text-right font-bold">Net Qty Sold</TableHead>
                        <TableHead className="text-right">Gross Sales</TableHead>
                        <TableHead className="text-right">Returns Value</TableHead>
                        <TableHead className="text-right font-bold text-primary">Net Sales Revenue</TableHead>
                        <TableHead className="text-center">Invoices</TableHead>
                        <TableHead className="text-right w-24">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {reportData.manufacturerComparison.map((m, idx) => {
                        const isTop = highestSellingMfg?.manufacturerName === m.manufacturerName && m.netSalesRevenue > 0;
                        return (
                          <TableRow
                            key={String(m.manufacturerId)}
                            className={`border-b border-border/60 hover:bg-muted/30 transition-colors ${isTop ? "bg-primary/[0.02]" : ""}`}
                          >
                            <TableCell className="font-mono text-muted-foreground">{idx + 1}</TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-foreground">{m.manufacturerName}</span>
                                {isTop && (
                                  <Badge variant="secondary" className="text-[9px] h-4 px-1.5 bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                                    ★ Top Brand
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-center font-mono">{m.totalCatalogProducts}</TableCell>
                            <TableCell className="text-center font-mono font-medium">{m.totalProductsSold}</TableCell>
                            <TableCell className="text-right font-mono">{m.totalQuantitySold}</TableCell>
                            <TableCell className="text-right font-mono text-amber-600">
                              {m.totalReturnedQuantity > 0 ? `-${m.totalReturnedQuantity}` : "0"}
                            </TableCell>
                            <TableCell className="text-right font-mono font-bold text-foreground">
                              {m.netQuantitySold}
                            </TableCell>
                            <TableCell className="text-right font-mono">{money(m.totalSalesRevenue)}</TableCell>
                            <TableCell className="text-right font-mono text-red-600">
                              {m.totalReturnsValue > 0 ? `-${money(m.totalReturnsValue)}` : "—"}
                            </TableCell>
                            <TableCell className="text-right font-mono font-bold text-primary">
                              {money(m.netSalesRevenue)}
                            </TableCell>
                            <TableCell className="text-center font-mono">{m.totalTransactions}</TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-[10px] px-2 gap-1"
                                onClick={() => handleSelectManufacturer(m.manufacturerId)}
                              >
                                View Brand <ChevronRight className="h-3 w-3" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* =====================================================================
              5. PRODUCT-WISE SALES ANALYSIS TABLE
              ===================================================================== */}
          <Card className="rounded-xl border border-border/80 shadow-2xs overflow-hidden">
            <CardHeader className="p-4 pb-3 border-b border-border/60 bg-muted/20">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Package className="h-4 w-4 text-primary" />
                    <CardTitle className="text-sm font-semibold">
                      Product-Wise Performance ({reportData.summary.manufacturerName})
                    </CardTitle>
                  </div>
                  <CardDescription className="text-xs mt-0.5">
                    Detailed sales breakdown by product. Click any row or view transactions to inspect full audit history.
                  </CardDescription>
                </div>

                {/* Table Filter Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-64">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                    <Input
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      placeholder="Search product name, Urdu, barcode..."
                      className="h-8 pl-8 text-xs"
                    />
                  </div>

                  <Button
                    size="sm"
                    variant={showZeroSalesProducts ? "secondary" : "outline"}
                    className="h-8 text-xs gap-1"
                    onClick={() => setShowZeroSalesProducts(prev => !prev)}
                  >
                    <Filter className="h-3 w-3" />
                    {showZeroSalesProducts ? "Showing All Products" : "Only Products Sold"}
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs gap-1.5"
                    onClick={() => {
                      setHistoryModalTargetItem(null);
                      setIsHistoryModalOpen(true);
                    }}
                  >
                    <Receipt className="h-3.5 w-3.5 text-primary" />
                    Full Brand History ({reportData.allTransactions.length} tx)
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table className="w-full text-xs">
                  <TableHeader className="bg-muted/40 text-[10px] uppercase font-bold tracking-wider">
                    <TableRow>
                      <TableHead className="w-10 text-center"></TableHead>
                      <TableHead className="w-12">#</TableHead>
                      <TableHead className="cursor-pointer" onClick={() => handleSortToggle("name")}>
                        <div className="flex items-center gap-1">
                          Product Name <ArrowUpDown className="h-3 w-3 opacity-50" />
                        </div>
                      </TableHead>
                      <TableHead>Barcode</TableHead>
                      <TableHead>Category</TableHead>
                      {selectedMfg === "all" && <TableHead>Manufacturer</TableHead>}
                      <TableHead className="text-right cursor-pointer" onClick={() => handleSortToggle("quantity")}>
                        <div className="flex items-center justify-end gap-1">
                          Gross Qty <ArrowUpDown className="h-3 w-3 opacity-50" />
                        </div>
                      </TableHead>
                      <TableHead className="text-right">Return Qty</TableHead>
                      <TableHead className="text-right font-bold">Net Qty</TableHead>
                      <TableHead className="text-right">Avg Rate</TableHead>
                      <TableHead className="text-right cursor-pointer" onClick={() => handleSortToggle("grossSales")}>
                        <div className="flex items-center justify-end gap-1">
                          Gross Sales <ArrowUpDown className="h-3 w-3 opacity-50" />
                        </div>
                      </TableHead>
                      <TableHead className="text-right">Returns Value</TableHead>
                      <TableHead className="text-right font-bold text-primary cursor-pointer" onClick={() => handleSortToggle("netSales")}>
                        <div className="flex items-center justify-end gap-1">
                          Net Revenue <ArrowUpDown className="h-3 w-3 opacity-50" />
                        </div>
                      </TableHead>
                      <TableHead className="text-center">Dates (First / Last)</TableHead>
                      <TableHead className="text-right w-20">History</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {displayedProducts.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={selectedMfg === "all" ? 15 : 14} className="py-12 text-center text-muted-foreground">
                          No products found matching your current filters.
                        </TableCell>
                      </TableRow>
                    ) : (
                      displayedProducts.map((p, idx) => {
                        const isExpanded = !!expandedProductIds[p.itemId];
                        return (
                          <React.Fragment key={p.itemId}>
                            <TableRow className="border-b border-border/60 hover:bg-muted/30 transition-colors">
                              <TableCell className="text-center p-2">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6"
                                  onClick={() => toggleProductExpand(p.itemId)}
                                  disabled={p.transactions.length === 0}
                                >
                                  {p.transactions.length === 0 ? (
                                    <span className="text-muted-foreground/30">•</span>
                                  ) : isExpanded ? (
                                    <ChevronDown className="h-3.5 w-3.5 text-primary" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                                  )}
                                </Button>
                              </TableCell>
                              <TableCell className="font-mono text-muted-foreground">{idx + 1}</TableCell>
                              <TableCell>
                                <div className="font-semibold text-foreground">{p.itemName}</div>
                                {p.itemNameUrdu && (
                                  <div className="text-[11px] font-urdu text-primary font-semibold" dir="rtl">
                                    {p.itemNameUrdu}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="font-mono text-muted-foreground">{p.barcode || "—"}</TableCell>
                              <TableCell>{p.categoryName}</TableCell>
                              {selectedMfg === "all" && (
                                <TableCell className="text-muted-foreground font-medium">{p.manufacturerName}</TableCell>
                              )}
                              <TableCell className="text-right font-mono">{p.grossQuantitySold}</TableCell>
                              <TableCell className="text-right font-mono text-amber-600">
                                {p.totalReturnedQuantity > 0 ? `-${p.totalReturnedQuantity}` : "0"}
                              </TableCell>
                              <TableCell className="text-right font-mono font-bold text-foreground">
                                {p.netQuantitySold}
                              </TableCell>
                              <TableCell className="text-right font-mono">{money(p.averageSellingPrice)}</TableCell>
                              <TableCell className="text-right font-mono">{money(p.grossSales)}</TableCell>
                              <TableCell className="text-right font-mono text-red-600">
                                {p.totalReturnsValue > 0 ? `-${money(p.totalReturnsValue)}` : "—"}
                              </TableCell>
                              <TableCell className="text-right font-mono font-bold text-primary">
                                {money(p.netSalesRevenue)}
                              </TableCell>
                              <TableCell className="text-center font-mono text-[10px] text-muted-foreground">
                                {p.firstSaleDate && p.lastSaleDate ? (
                                  p.firstSaleDate === p.lastSaleDate ? (
                                    p.firstSaleDate.slice(0, 10)
                                  ) : (
                                    `${p.firstSaleDate.slice(0, 10)} → ${p.lastSaleDate.slice(0, 10)}`
                                  )
                                ) : "—"}
                              </TableCell>
                              <TableCell className="text-right">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 text-[10px] px-2 text-primary hover:text-primary hover:bg-primary/10"
                                  onClick={() => {
                                    setHistoryModalTargetItem(p);
                                    setIsHistoryModalOpen(true);
                                  }}
                                  disabled={p.transactions.length === 0}
                                >
                                  {p.totalTransactions} tx
                                </Button>
                              </TableCell>
                            </TableRow>

                            {/* Inline Expandable Transactions View */}
                            {isExpanded && (
                              <TableRow className="bg-muted/10 border-b border-border/80">
                                <TableCell colSpan={selectedMfg === "all" ? 15 : 14} className="p-4">
                                  <div className="rounded-xl border border-border/70 bg-card p-4 space-y-3">
                                    <div className="flex items-center justify-between">
                                      <div className="flex items-center gap-2">
                                        <Receipt className="h-4 w-4 text-primary" />
                                        <span className="text-xs font-bold text-foreground">
                                          Transaction History for {p.itemName} ({p.transactions.length} entries)
                                        </span>
                                      </div>
                                      <span className="text-xs text-muted-foreground font-mono">
                                        Net Value: <strong>{money(p.netSalesRevenue)}</strong> | Net Units: <strong>{p.netQuantitySold}</strong>
                                      </span>
                                    </div>
                                    <div className="overflow-x-auto">
                                      <Table className="w-full text-xs">
                                        <TableHeader className="bg-muted/50 text-[10px] uppercase font-bold">
                                          <TableRow>
                                            <TableHead>Type</TableHead>
                                            <TableHead>Invoice #</TableHead>
                                            <TableHead>Date & Time</TableHead>
                                            <TableHead>Customer</TableHead>
                                            <TableHead className="text-right">Quantity</TableHead>
                                            <TableHead className="text-right">Unit Rate</TableHead>
                                            <TableHead className="text-right">Discount</TableHead>
                                            <TableHead className="text-right">Gross Amount</TableHead>
                                            <TableHead className="text-right">Return Amount</TableHead>
                                            <TableHead className="text-right font-bold">Net Amount</TableHead>
                                          </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                          {p.transactions.map((tx, tIdx) => (
                                            <TableRow key={`${tx.type}-${tx.txId}-${tIdx}`} className="border-b border-border/50">
                                              <TableCell>
                                                <Badge
                                                  variant="outline"
                                                  className={`text-[9px] px-1.5 py-0.5 ${tx.type === "Sale" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20" : "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20"}`}
                                                >
                                                  {tx.type}
                                                </Badge>
                                              </TableCell>
                                              <TableCell className="font-mono font-semibold">{tx.invoiceNumber}</TableCell>
                                              <TableCell className="font-mono text-muted-foreground">{tx.date}</TableCell>
                                              <TableCell>{tx.customerName}</TableCell>
                                              <TableCell className={`text-right font-mono font-medium ${tx.quantity < 0 ? "text-red-600" : ""}`}>
                                                {tx.quantity > 0 ? `+${tx.quantity}` : tx.quantity}
                                              </TableCell>
                                              <TableCell className="text-right font-mono">{money(tx.unitPrice)}</TableCell>
                                              <TableCell className="text-right font-mono">{tx.discount > 0 ? money(tx.discount) : "—"}</TableCell>
                                              <TableCell className="text-right font-mono">{money(tx.grossAmount)}</TableCell>
                                              <TableCell className="text-right font-mono text-red-600">
                                                {tx.returnAmount > 0 ? `-${money(tx.returnAmount)}` : "—"}
                                              </TableCell>
                                              <TableCell className={`text-right font-mono font-bold ${tx.netAmount < 0 ? "text-red-600" : "text-primary"}`}>
                                                {money(tx.netAmount)}
                                              </TableCell>
                                            </TableRow>
                                          ))}
                                        </TableBody>
                                      </Table>
                                    </div>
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
              </div>
            </CardContent>
          </Card>

          {/* =====================================================================
              6. MODAL: DETAILED TRANSACTION HISTORY
              ===================================================================== */}
          <Dialog open={isHistoryModalOpen} onOpenChange={setIsHistoryModalOpen}>
            <DialogContent className="sm:max-w-4xl max-h-[90vh] flex flex-col p-0 overflow-hidden rounded-2xl border border-border/80 shadow-modal">
              <DialogHeader className="p-6 pb-4 border-b border-border/70 bg-muted/20">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Receipt className="h-5 w-5" />
                  </div>
                  <div>
                    <DialogTitle className="text-lg font-bold tracking-tight">
                      {historyModalTargetItem ? `Transaction History: ${historyModalTargetItem.itemName}` : `Brand Transaction Audit Trail: ${reportData.summary.manufacturerName}`}
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                      Period: {dateRangeLabel} | Detailed line-item breakdown of sales tickets and customer returns.
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                {(() => {
                  const txList = historyModalTargetItem ? historyModalTargetItem.transactions : reportData.allTransactions;
                  if (txList.length === 0) {
                    return (
                      <div className="py-12 text-center text-xs text-muted-foreground">
                        No transactions recorded for this selection within the selected date range.
                      </div>
                    );
                  }
                  return (
                    <Table className="w-full text-xs">
                      <TableHeader className="bg-muted/40 text-[10px] uppercase font-bold sticky top-0">
                        <TableRow>
                          <TableHead>Type</TableHead>
                          <TableHead>Invoice #</TableHead>
                          <TableHead>Date & Time</TableHead>
                          {!historyModalTargetItem && <TableHead>Product Name</TableHead>}
                          <TableHead>Customer</TableHead>
                          <TableHead className="text-right">Quantity</TableHead>
                          <TableHead className="text-right">Unit Price</TableHead>
                          <TableHead className="text-right">Discount</TableHead>
                          <TableHead className="text-right">Gross Amount</TableHead>
                          <TableHead className="text-right">Return Amount</TableHead>
                          <TableHead className="text-right font-bold text-primary">Net Amount</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {txList.map((tx, idx) => (
                          <TableRow key={`${tx.type}-${tx.txId}-${idx}`} className="border-b border-border/60">
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={`text-[9px] px-1.5 py-0.5 ${tx.type === "Sale" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20" : "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20"}`}
                              >
                                {tx.type}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono font-semibold">{tx.invoiceNumber}</TableCell>
                            <TableCell className="font-mono text-muted-foreground">{tx.date}</TableCell>
                            {!historyModalTargetItem && (
                              <TableCell className="font-medium text-foreground">
                                {(tx as { itemName?: string }).itemName || "—"}
                              </TableCell>
                            )}
                            <TableCell>{tx.customerName}</TableCell>
                            <TableCell className={`text-right font-mono font-medium ${tx.quantity < 0 ? "text-red-600" : ""}`}>
                              {tx.quantity > 0 ? `+${tx.quantity}` : tx.quantity}
                            </TableCell>
                            <TableCell className="text-right font-mono">{money(tx.unitPrice)}</TableCell>
                            <TableCell className="text-right font-mono">{tx.discount > 0 ? money(tx.discount) : "—"}</TableCell>
                            <TableCell className="text-right font-mono">{money(tx.grossAmount)}</TableCell>
                            <TableCell className="text-right font-mono text-red-600">
                              {tx.returnAmount > 0 ? `-${money(tx.returnAmount)}` : "—"}
                            </TableCell>
                            <TableCell className={`text-right font-mono font-bold ${tx.netAmount < 0 ? "text-red-600" : "text-primary"}`}>
                              {money(tx.netAmount)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  );
                })()}
              </div>

              <DialogFooter className="p-4 px-6 border-t border-border/80 bg-muted/20 flex sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsHistoryModalOpen(false)}
                  className="h-9 px-4 text-xs"
                >
                  Close History
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
