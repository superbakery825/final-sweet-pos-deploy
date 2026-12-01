import React, { useState, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, subDays, startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfYear, endOfYear } from "date-fns";
import {
  Users, User, Truck, Calendar, CalendarRange, Download, Printer,
  ChevronDown, ChevronRight, Filter, Search, ArrowUpDown, CheckCircle2,
  Clock, CreditCard, Package, Layers, FileSpreadsheet, FileText,
  AlertCircle, RefreshCw, X, ChevronUp, Sparkles, Building2, Phone, MapPin
} from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { ManufacturerSalesAnalysis } from "./manufacturer-sales-analysis";

type PartyType = "customer" | "vendor";
type DatePreset = "today" | "week" | "month" | "year" | "all" | "custom";
type ReportMode = "product" | "category";

interface PartyInfo {
  id: number;
  name: string;
  phone: string;
  address: string;
  distributorName?: string;
  pendingBalance: number;
  partyType: string;
}

interface SummaryData {
  totalProducts: number;
  totalQuantity: number;
  totalTransactions: number;
  totalAmount: number;
  firstTransactionDate: string | null;
  lastTransactionDate: string | null;
}

interface ProductTransaction {
  type: string;
  txId: number;
  invoiceNumber: string;
  date: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  totalAmount: number;
  paymentStatus: string;
}

interface ProductReportRow {
  itemId: number;
  itemName: string;
  itemNameUrdu?: string;
  barcode?: string;
  categoryId: number | null;
  categoryName: string;
  filteredQuantity: number;
  filteredAmount: number;
  filteredAvgPrice: number;
  lifetimeQuantity: number;
  lifetimeAmount: number;
  lifetimeAvgPrice: number;
  firstPurchaseDate: string | null;
  lastPurchaseDate: string | null;
  hasFilteredActivity: boolean;
  transactions: ProductTransaction[];
}

interface CategoryProduct {
  itemId: number;
  itemName: string;
  itemNameUrdu?: string;
  barcode?: string;
  quantity: number;
  totalAmount: number;
}

interface CategoryTransaction {
  type: string;
  txId: number;
  invoiceNumber: string;
  date: string;
  itemName: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  totalAmount: number;
  paymentStatus: string;
}

interface CategoryReportRow {
  categoryId: number | null;
  categoryName: string;
  filteredProductCount: number;
  filteredQuantity: number;
  filteredAmount: number;
  filteredAvgTransactionValue: number;
  lifetimeProductCount: number;
  lifetimeQuantity: number;
  lifetimeAmount: number;
  firstTransactionDate: string | null;
  lastTransactionDate: string | null;
  hasFilteredActivity: boolean;
  products: CategoryProduct[];
  transactions: CategoryTransaction[];
}

interface AnalysisResponse {
  party: PartyInfo;
  lifetimeSummary: SummaryData;
  filteredSummary: SummaryData;
  products: ProductReportRow[];
  categories: CategoryReportRow[];
}

const money = (val: number | string | null | undefined) => `Rs. ${Number(val || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function CustomerVendorPurchaseAnalysisTab() {
  const { toast } = useToast();

  // 0. Active Analysis Section: customer | vendor | manufacturer
  const [analysisSection, setAnalysisSection] = useState<"customer" | "vendor" | "manufacturer">("customer");

  // 1. Party Type & Selection
  const [partyType, setPartyType] = useState<PartyType>("customer");
  const [selectedPartyId, setSelectedPartyId] = useState<number | null>(4); // Default to Customer 4 or first
  const [searchPartyTerm, setSearchPartyTerm] = useState("");
  const [isPartyDropdownOpen, setIsPartyDropdownOpen] = useState(false);

  // 2. Report Mode & Date Range Filter
  const [reportMode, setReportMode] = useState<ReportMode>("product");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");

  // 3. Search & Sorting Inside Report
  const [itemSearch, setItemSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"amount" | "quantity" | "name" | "date">("amount");
  const [expandedProductIds, setExpandedProductIds] = useState<Record<number, boolean>>({});
  const [expandedCategoryNames, setExpandedCategoryNames] = useState<Record<string, boolean>>({});
  const [showOnlyFilteredActivity, setShowOnlyFilteredActivity] = useState(false);

  // Fetch Customers and Vendors for search autocomplete
  const { data: customers = [] } = useQuery<any[]>({
    queryKey: ["/api/customers"],
    queryFn: () => fetch("/api/customers").then(r => r.ok ? r.json() : [])
  });

  const { data: vendors = [] } = useQuery<any[]>({
    queryKey: ["/api/vendors"],
    queryFn: () => fetch("/api/vendors").then(r => r.ok ? r.json() : [])
  });

  // When party type switches, auto-select the first party if available
  const activePartyList = partyType === "customer" ? customers : vendors;

  const handlePartyTypeChange = (newType: PartyType) => {
    setPartyType(newType);
    setSearchPartyTerm("");
    setIsPartyDropdownOpen(false);
    const list = newType === "customer" ? customers : vendors;
    if (list.length > 0) {
      setSelectedPartyId(list[0].id);
    } else {
      setSelectedPartyId(null);
    }
  };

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

  // Query Analysis Data from Backend API
  const analysisQueryKey = [
    "/api/reports/party-purchase-analysis",
    partyType,
    selectedPartyId,
    startDate,
    endDate
  ];

  const {
    data: reportData,
    isLoading: isReportLoading,
    isError: isReportError,
    refetch
  } = useQuery<AnalysisResponse>({
    queryKey: analysisQueryKey,
    queryFn: async () => {
      if (!selectedPartyId) return null as any;
      let url = `/api/reports/party-purchase-analysis?party_type=${partyType}&party_id=${selectedPartyId}`;
      if (startDate) url += `&startDate=${startDate}`;
      if (endDate) url += `&endDate=${endDate}`;
      const res = await fetch(url);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to load purchase analysis report");
      }
      return res.json();
    },
    enabled: !!selectedPartyId
  });

  // Filter and Sort Products
  const filteredProducts = useMemo(() => {
    if (!reportData?.products) return [];
    let list = [...reportData.products];

    // Filter by search term
    if (itemSearch.trim()) {
      const q = itemSearch.toLowerCase();
      list = list.filter(p =>
        p.itemName.toLowerCase().includes(q) ||
        (p.itemNameUrdu && p.itemNameUrdu.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    }

    // Filter by category
    if (categoryFilter !== "all") {
      list = list.filter(p => p.categoryName === categoryFilter);
    }

    // Filter active in date range
    if (showOnlyFilteredActivity && (startDate || endDate)) {
      list = list.filter(p => p.hasFilteredActivity);
    }

    // Sort
    list.sort((a, b) => {
      if (sortBy === "amount") {
        return (b.filteredAmount || b.lifetimeAmount) - (a.filteredAmount || a.lifetimeAmount);
      }
      if (sortBy === "quantity") {
        return (b.filteredQuantity || b.lifetimeQuantity) - (a.filteredQuantity || a.lifetimeQuantity);
      }
      if (sortBy === "name") {
        return a.itemName.localeCompare(b.itemName);
      }
      if (sortBy === "date") {
        return (b.lastPurchaseDate || "").localeCompare(a.lastPurchaseDate || "");
      }
      return 0;
    });

    return list;
  }, [reportData?.products, itemSearch, categoryFilter, sortBy, showOnlyFilteredActivity, startDate, endDate]);

  // Filter and Sort Categories
  const filteredCategories = useMemo(() => {
    if (!reportData?.categories) return [];
    let list = [...reportData.categories];

    if (itemSearch.trim()) {
      const q = itemSearch.toLowerCase();
      list = list.filter(c => c.categoryName.toLowerCase().includes(q));
    }

    if (showOnlyFilteredActivity && (startDate || endDate)) {
      list = list.filter(c => c.hasFilteredActivity);
    }

    list.sort((a, b) => {
      if (sortBy === "amount") {
        return (b.filteredAmount || b.lifetimeAmount) - (a.filteredAmount || a.lifetimeAmount);
      }
      if (sortBy === "quantity") {
        return (b.filteredQuantity || b.lifetimeQuantity) - (a.filteredQuantity || a.lifetimeQuantity);
      }
      if (sortBy === "name") {
        return a.categoryName.localeCompare(b.categoryName);
      }
      return 0;
    });

    return list;
  }, [reportData?.categories, itemSearch, sortBy, showOnlyFilteredActivity, startDate, endDate]);

  // All distinct categories for the dropdown filter
  const allCategoryNames = useMemo(() => {
    if (!reportData?.products) return [];
    const set = new Set<string>();
    reportData.products.forEach(p => {
      if (p.categoryName) set.add(p.categoryName);
    });
    return Array.from(set);
  }, [reportData?.products]);

  // Toggle row expansions
  const toggleProductExpand = (itemId: number) => {
    setExpandedProductIds(prev => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  const toggleCategoryExpand = (catName: string) => {
    setExpandedCategoryNames(prev => ({ ...prev, [catName]: !prev[catName] }));
  };

  // Autocomplete matching parties
  const matchingParties = useMemo(() => {
    if (!searchPartyTerm.trim()) return activePartyList.slice(0, 8);
    const q = searchPartyTerm.toLowerCase();
    return activePartyList.filter(p =>
      (p.name && p.name.toLowerCase().includes(q)) ||
      (p.phone && p.phone.toLowerCase().includes(q)) ||
      (p.contact && p.contact.toLowerCase().includes(q)) ||
      (p.address && p.address.toLowerCase().includes(q)) ||
      (p.distributor_name && p.distributor_name.toLowerCase().includes(q))
    ).slice(0, 10);
  }, [activePartyList, searchPartyTerm]);

  const selectedParty = useMemo(() => {
    return activePartyList.find(p => p.id === selectedPartyId) || reportData?.party || null;
  }, [activePartyList, selectedPartyId, reportData?.party]);

  // =========================================================================
  // EXPORT TO EXCEL / CSV WITH UTF-8 BOM
  // =========================================================================
  const exportToExcel = (mode: "product" | "category") => {
    if (!reportData) return;
    const p = reportData.party;
    const dateRangeLabel = startDate && endDate ? `${startDate} to ${endDate}` : (startDate ? `From ${startDate}` : (endDate ? `Up to ${endDate}` : "All Time"));
    let csv = "\uFEFF"; // UTF-8 Byte Order Mark for Excel Arabic/Urdu support

    csv += `"${partyType.toUpperCase()} PURCHASE & TRANSACTION ANALYSIS REPORT"\n`;
    csv += `"Party Name:","${p.name}","Type:","${p.partyType}","Phone:","${p.phone}"\n`;
    csv += `"Address:","${p.address}","Pending Balance:","${money(p.pendingBalance)}"\n`;
    csv += `"Date Range Filter:","${dateRangeLabel}","Generated At:","${format(new Date(), "yyyy-MM-dd HH:mm:ss")}"\n\n`;

    // Summaries
    csv += `"PERIOD SUMMARY:","Products: ${reportData.filteredSummary.totalProducts}","Quantity: ${reportData.filteredSummary.totalQuantity}","Amount: ${reportData.filteredSummary.totalAmount}","Transactions: ${reportData.filteredSummary.totalTransactions}"\n`;
    csv += `"LIFETIME SUMMARY:","Products: ${reportData.lifetimeSummary.totalProducts}","Quantity: ${reportData.lifetimeSummary.totalQuantity}","Amount: ${reportData.lifetimeSummary.totalAmount}","Transactions: ${reportData.lifetimeSummary.totalTransactions}"\n\n`;

    if (mode === "product") {
      csv += `"PRODUCT-WISE ANALYSIS"\n`;
      csv += `"Product ID","Product Name","Urdu Name","Barcode","Category","Filtered Qty","Filtered Amount","Filtered Avg Price","Lifetime Qty","Lifetime Amount","Lifetime Avg Price","First Purchase Date","Last Purchase Date"\n`;
      filteredProducts.forEach(row => {
        csv += `"${row.itemId}","${row.itemName.replace(/"/g, '""')}","${(row.itemNameUrdu || "").replace(/"/g, '""')}","${row.barcode || ""}","${row.categoryName}","${row.filteredQuantity}","${row.filteredAmount}","${row.filteredAvgPrice}","${row.lifetimeQuantity}","${row.lifetimeAmount}","${row.lifetimeAvgPrice}","${row.firstPurchaseDate || ""}","${row.lastPurchaseDate || ""}"\n`;
      });
    } else {
      csv += `"CATEGORY-WISE ANALYSIS"\n`;
      csv += `"Category ID","Category Name","Filtered Products","Filtered Qty","Filtered Amount","Avg Tx Value","Lifetime Products","Lifetime Qty","Lifetime Amount","First Tx Date","Last Tx Date"\n`;
      filteredCategories.forEach(row => {
        csv += `"${row.categoryId || ""}","${row.categoryName.replace(/"/g, '""')}","${row.filteredProductCount}","${row.filteredQuantity}","${row.filteredAmount}","${row.filteredAvgTransactionValue}","${row.lifetimeProductCount}","${row.lifetimeQuantity}","${row.lifetimeAmount}","${row.firstTransactionDate || ""}","${row.lastTransactionDate || ""}"\n`;
      });
    }

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeName = (p.name || "party").replace(/[^a-zA-Z0-9]/g, "_");
    link.href = url;
    link.download = `${partyType}_Analysis_${safeName}_${mode}_${format(new Date(), "yyyyMMdd")}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast({ title: "Excel CSV Export Generated", description: "Report downloaded with full Unicode/Urdu support." });
  };

  // =========================================================================
  // PRINT / PDF ENGINE
  // =========================================================================
  const printReport = (scope: "full" | "product" | "category", targetItem?: any) => {
    if (!reportData) return;
    const p = reportData.party;
    const dateRangeLabel = startDate && endDate ? `${startDate} to ${endDate}` : (startDate ? `From ${startDate}` : (endDate ? `Up to ${endDate}` : "All Recorded Time"));

    const printWin = window.open("", "_blank");
    if (!printWin) {
      toast({ title: "Pop-up blocked", description: "Please allow pop-ups to print the report.", variant: "destructive" });
      return;
    }

    let titleText = `${partyType === "customer" ? "Customer Sales & Purchase" : "Vendor Purchase & Supplier"} Analysis Report`;
    if (scope === "product" && targetItem) titleText = `Product Transaction History: ${targetItem.itemName}`;
    if (scope === "category" && targetItem) titleText = `Category Transaction History: ${targetItem.categoryName}`;

    let html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>${titleText}</title>
        <meta charset="utf-8" />
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; margin: 24px; color: #1e293b; line-height: 1.4; }
          .header { border-bottom: 2px solid #0d9488; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-start; }
          .title { font-size: 20px; font-weight: bold; color: #0f172a; margin: 0 0 4px 0; }
          .meta { font-size: 11px; color: #64748b; }
          .party-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px 14px; margin-bottom: 16px; font-size: 12px; }
          .summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
          .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; }
          .card-title { font-size: 10px; font-weight: bold; text-transform: uppercase; color: #64748b; margin-bottom: 2px; }
          .card-value { font-size: 16px; font-weight: bold; color: #0f172a; }
          .card-lifetime { background: #f0fdfa; border-color: #0d9488; }
          .card-lifetime .card-value { color: #0d9488; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 11px; }
          th { background: #0f172a; color: white; text-align: left; padding: 6px 8px; font-weight: 600; font-size: 10px; text-transform: uppercase; }
          td { padding: 6px 8px; border-bottom: 1px solid #e2e8f0; }
          tr:nth-child(even) { background-color: #f8fafc; }
          .text-right { text-align: right; }
          .text-center { text-align: center; }
          .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: bold; }
          .badge-paid { background: #dcfce7; color: #166534; }
          .badge-partial { background: #fef9c3; color: #854d0e; }
          .badge-unpaid { background: #fee2e2; color: #991b1b; }
          .badge-refund { background: #e2e8f0; color: #475569; }
          @media print {
            body { margin: 10mm; }
            button { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="title">${titleText}</div>
            <div class="meta">Report Generation Date: ${format(new Date(), "dd MMMM yyyy, hh:mm a")} | Filter Range: <b>${dateRangeLabel}</b></div>
          </div>
          <div style="text-align: right;">
            <div style="font-weight: bold; font-size: 14px; color: #0d9488;">POINT OF SALE MANAGEMENT SYSTEM</div>
            <div class="meta">Audit & Advisory Financial Ledgers</div>
          </div>
        </div>

        <div class="party-box">
          <div style="display: flex; justify-content: space-between;">
            <div>
              <strong>${p.partyType}:</strong> ${p.name} &nbsp;|&nbsp; 
              <strong>Phone:</strong> ${p.phone} &nbsp;|&nbsp; 
              <strong>Address:</strong> ${p.address}
              ${p.distributorName ? `&nbsp;|&nbsp; <strong>Distributor:</strong> ${p.distributorName}` : ""}
            </div>
            <div>
              <strong>Current Pending Balance:</strong> <span style="color: ${p.pendingBalance > 0 ? "#dc2626" : "#16a34a"}; font-weight: bold;">${money(p.pendingBalance)}</span>
            </div>
          </div>
        </div>

        <div class="summary-grid">
          <div class="card">
            <div class="card-title">Selected Period Products</div>
            <div class="card-value">${reportData.filteredSummary.totalProducts}</div>
          </div>
          <div class="card">
            <div class="card-title">Selected Period Qty</div>
            <div class="card-value">${reportData.filteredSummary.totalQuantity}</div>
          </div>
          <div class="card">
            <div class="card-title">Selected Period Total</div>
            <div class="card-value">${money(reportData.filteredSummary.totalAmount)}</div>
          </div>
          <div class="card card-lifetime">
            <div class="card-title">Lifetime Total Amount</div>
            <div class="card-value">${money(reportData.lifetimeSummary.totalAmount)}</div>
            <div style="font-size: 9px; color: #0d9488;">Lifetime Qty: ${reportData.lifetimeSummary.totalQuantity} units (${reportData.lifetimeSummary.totalTransactions} transactions)</div>
          </div>
        </div>
    `;

    if (scope === "full" && reportMode === "product") {
      html += `
        <h3 style="margin-bottom: 4px; font-size: 13px;">Product-Wise Purchase & Sales Breakdown</h3>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Product Name</th>
              <th>Barcode</th>
              <th>Category</th>
              <th class="text-right">Filtered Qty</th>
              <th class="text-right">Filtered Amount</th>
              <th class="text-right">Filtered Avg Rate</th>
              <th class="text-right">Lifetime Qty</th>
              <th class="text-right">Lifetime Amount</th>
              <th>First & Last Tx</th>
            </tr>
          </thead>
          <tbody>
            ${filteredProducts.map((row, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td><strong>${row.itemName}</strong> ${row.itemNameUrdu ? `<br/><span style="font-family: inherit; color: #64748b;">${row.itemNameUrdu}</span>` : ""}</td>
                <td>${row.barcode || "—"}</td>
                <td>${row.categoryName}</td>
                <td class="text-right"><strong>${row.filteredQuantity}</strong></td>
                <td class="text-right"><strong>${money(row.filteredAmount)}</strong></td>
                <td class="text-right">${money(row.filteredAvgPrice)}</td>
                <td class="text-right" style="color: #0d9488;">${row.lifetimeQuantity}</td>
                <td class="text-right" style="color: #0d9488; font-weight: bold;">${money(row.lifetimeAmount)}</td>
                <td style="font-size: 9.5px;">${row.firstPurchaseDate ? row.firstPurchaseDate.slice(0, 10) : "—"} to ${row.lastPurchaseDate ? row.lastPurchaseDate.slice(0, 10) : "—"}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    } else if (scope === "full" && reportMode === "category") {
      html += `
        <h3 style="margin-bottom: 4px; font-size: 13px;">Category-Wise Purchase Breakdown</h3>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Category Name</th>
              <th class="text-center">Products</th>
              <th class="text-right">Filtered Qty</th>
              <th class="text-right">Filtered Amount</th>
              <th class="text-right">Avg Tx Value</th>
              <th class="text-right">Lifetime Qty</th>
              <th class="text-right">Lifetime Amount</th>
              <th>First & Last Tx</th>
            </tr>
          </thead>
          <tbody>
            ${filteredCategories.map((row, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td><strong>${row.categoryName}</strong></td>
                <td class="text-center">${row.filteredProductCount}</td>
                <td class="text-right"><strong>${row.filteredQuantity}</strong></td>
                <td class="text-right"><strong>${money(row.filteredAmount)}</strong></td>
                <td class="text-right">${money(row.filteredAvgTransactionValue)}</td>
                <td class="text-right" style="color: #0d9488;">${row.lifetimeQuantity}</td>
                <td class="text-right" style="color: #0d9488; font-weight: bold;">${money(row.lifetimeAmount)}</td>
                <td style="font-size: 9.5px;">${row.firstTransactionDate ? row.firstTransactionDate.slice(0, 10) : "—"} to ${row.lastTransactionDate ? row.lastTransactionDate.slice(0, 10) : "—"}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    } else if (scope === "product" && targetItem) {
      html += `
        <h3 style="margin-bottom: 4px; font-size: 13px;">Item Transactions: ${targetItem.itemName} (${targetItem.categoryName})</h3>
        <p style="font-size: 11px; margin: 0 0 10px 0;">Lifetime Purchases/Sales: <b>${targetItem.lifetimeQuantity} units</b> | Lifetime Net Amount: <b>${money(targetItem.lifetimeAmount)}</b></p>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Invoice #</th>
              <th>Type</th>
              <th class="text-right">Quantity</th>
              <th class="text-right">Unit Rate</th>
              <th class="text-right">Discount</th>
              <th class="text-right">Total Amount</th>
              <th class="text-center">Payment Status</th>
            </tr>
          </thead>
          <tbody>
            ${targetItem.transactions.map((tx: any) => `
              <tr>
                <td>${tx.date}</td>
                <td><strong>${tx.invoiceNumber}</strong></td>
                <td>${tx.type}</td>
                <td class="text-right"><strong>${tx.quantity}</strong></td>
                <td class="text-right">${money(tx.unitPrice)}</td>
                <td class="text-right">${tx.discount > 0 ? money(tx.discount) : "—"}</td>
                <td class="text-right"><strong>${money(tx.totalAmount)}</strong></td>
                <td class="text-center"><span class="badge ${tx.paymentStatus === 'Paid' ? 'badge-paid' : (tx.paymentStatus === 'Partial' ? 'badge-partial' : 'badge-unpaid')}">${tx.paymentStatus}</span></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    } else if (scope === "category" && targetItem) {
      html += `
        <h3 style="margin-bottom: 4px; font-size: 13px;">Category Transactions: ${targetItem.categoryName}</h3>
        <p style="font-size: 11px; margin: 0 0 10px 0;">Lifetime Volume: <b>${targetItem.lifetimeQuantity} units</b> | Lifetime Net Value: <b>${money(targetItem.lifetimeAmount)}</b></p>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Invoice #</th>
              <th>Product Name</th>
              <th>Type</th>
              <th class="text-right">Quantity</th>
              <th class="text-right">Unit Rate</th>
              <th class="text-right">Total Amount</th>
              <th class="text-center">Payment Status</th>
            </tr>
          </thead>
          <tbody>
            ${targetItem.transactions.map((tx: any) => `
              <tr>
                <td>${tx.date}</td>
                <td><strong>${tx.invoiceNumber}</strong></td>
                <td>${tx.itemName}</td>
                <td>${tx.type}</td>
                <td class="text-right"><strong>${tx.quantity}</strong></td>
                <td class="text-right">${money(tx.unitPrice)}</td>
                <td class="text-right"><strong>${money(tx.totalAmount)}</strong></td>
                <td class="text-center"><span class="badge ${tx.paymentStatus === 'Paid' ? 'badge-paid' : 'badge-unpaid'}">${tx.paymentStatus}</span></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    }

    html += `
        <div style="margin-top: 30px; border-top: 1px dashed #cbd5e1; padding-top: 10px; display: flex; justify-content: space-between; font-size: 10px; color: #94a3b8;">
          <div>Verified POS Transaction Audit Trail</div>
          <div>Printed by Authorized Cashier / Store Manager</div>
        </div>
        <script>
          window.onload = function() {
            window.print();
          };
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
          0. TOP SECTION NAVIGATION: CUSTOMER / VENDOR / MANUFACTURER
          ===================================================================== */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-1.5 rounded-xl border border-border/80 bg-muted/40 backdrop-blur-sm">
        <div className="inline-flex rounded-lg border bg-background/80 p-1 shadow-2xs">
          <Button
            size="sm"
            variant={analysisSection === "customer" ? "default" : "ghost"}
            onClick={() => {
              setAnalysisSection("customer");
              handlePartyTypeChange("customer");
            }}
            data-testid="nav-customer-analysis"
            className="gap-2 h-8 text-xs font-semibold"
          >
            <User className="h-3.5 w-3.5" /> Customer Purchase Analysis
          </Button>
          <Button
            size="sm"
            variant={analysisSection === "vendor" ? "default" : "ghost"}
            onClick={() => {
              setAnalysisSection("vendor");
              handlePartyTypeChange("vendor");
            }}
            data-testid="nav-vendor-analysis"
            className="gap-2 h-8 text-xs font-semibold"
          >
            <Truck className="h-3.5 w-3.5" /> Vendor Purchase Analysis
          </Button>
          <Button
            size="sm"
            variant={analysisSection === "manufacturer" ? "default" : "ghost"}
            onClick={() => setAnalysisSection("manufacturer")}
            data-testid="nav-manufacturer-analysis"
            className="gap-2 h-8 text-xs font-semibold"
          >
            <Building2 className="h-3.5 w-3.5" /> Manufacturer Sales Analysis
          </Button>
        </div>
      </div>

      {analysisSection === "manufacturer" ? (
        <ManufacturerSalesAnalysis />
      ) : (
        <>
          {/* =====================================================================
              1. HEADER CONTROLS: PARTY TYPE SWITCHER & SEARCH AUTOCOMPLETE
              ===================================================================== */}
          <Card className="border-border shadow-sm">
            <CardContent className="p-4 sm:p-6 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                {/* Party Switcher Buttons */}
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground uppercase tracking-wider font-bold">Party Classification</Label>
                  <div className="inline-flex rounded-lg border bg-muted p-1">
                    <Button
                      size="sm"
                      variant={partyType === "customer" ? "default" : "ghost"}
                      onClick={() => handlePartyTypeChange("customer")}
                      className="gap-2 h-8 text-xs font-semibold"
                    >
                      <User className="h-3.5 w-3.5" /> Customer (Sales Analysis)
                    </Button>
                    <Button
                      size="sm"
                      variant={partyType === "vendor" ? "default" : "ghost"}
                      onClick={() => handlePartyTypeChange("vendor")}
                      className="gap-2 h-8 text-xs font-semibold"
                    >
                      <Truck className="h-3.5 w-3.5" /> Vendor (Purchase Analysis)
                    </Button>
                  </div>
                </div>

                {/* Autocomplete Search Dropdown */}
                <div className="relative flex-1 max-w-xl">
              <Label className="text-xs text-muted-foreground uppercase tracking-wider font-bold">
                Search & Select {partyType === "customer" ? "Customer" : "Vendor"}
              </Label>
              <div className="relative mt-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={searchPartyTerm}
                  placeholder={`Search ${partyType} by name, phone, or address...`}
                  onChange={(e) => {
                    setSearchPartyTerm(e.target.value);
                    setIsPartyDropdownOpen(true);
                  }}
                  onFocus={() => setIsPartyDropdownOpen(true)}
                  className="pl-9 pr-8"
                />
                {searchPartyTerm && (
                  <button
                    onClick={() => { setSearchPartyTerm(""); setIsPartyDropdownOpen(false); }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Autocomplete Dropdown List */}
              {isPartyDropdownOpen && matchingParties.length > 0 && (
                <div className="absolute z-50 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-md border bg-popover text-popover-foreground shadow-md">
                  <div className="p-1 space-y-0.5">
                    {matchingParties.map((p) => {
                      const isSelected = p.id === selectedPartyId;
                      return (
                        <div
                          key={p.id}
                          onClick={() => {
                            setSelectedPartyId(p.id);
                            setIsPartyDropdownOpen(false);
                            setSearchPartyTerm("");
                          }}
                          className={`flex items-center justify-between p-2 rounded cursor-pointer text-xs transition-colors ${
                            isSelected ? "bg-primary text-primary-foreground font-semibold" : "hover:bg-muted"
                          }`}
                        >
                          <div className="flex flex-col">
                            <span className="font-medium text-sm">{p.name}</span>
                            <span className="text-[11px] opacity-80">
                              {p.phone || p.contact || "No phone"} • {p.address || "No address"}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {Number(p.pending_balance || p.pendingBalance || 0) > 0 ? (
                              <Badge variant="outline" className={`text-[10px] ${isSelected ? "border-white text-white" : "border-red-300 text-red-600 bg-red-50"}`}>
                                Due: {money(p.pending_balance || p.pendingBalance)}
                              </Badge>
                            ) : (
                              <Badge variant="outline" className={`text-[10px] ${isSelected ? "border-white text-white" : "border-emerald-300 text-emerald-600 bg-emerald-50"}`}>
                                Clear
                              </Badge>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Active Selected Party Card */}
          {selectedParty && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-muted/40 rounded-lg border border-border">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-sm">
                  {partyType === "customer" ? <User className="h-5 w-5" /> : <Building2 className="h-5 w-5" />}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-base text-foreground">{selectedParty.name}</span>
                    <Badge variant="secondary" className="text-[10px] uppercase font-bold tracking-wider">
                      {selectedParty.partyType || (partyType === "customer" ? "Customer" : "Vendor")}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground mt-0.5">
                    {selectedParty.phone && selectedParty.phone !== "—" && (
                      <span className="flex items-center gap-1"><Phone className="h-3 w-3" /> {selectedParty.phone}</span>
                    )}
                    {selectedParty.address && selectedParty.address !== "—" && (
                      <span className="flex items-center gap-1"><MapPin className="h-3 w-3" /> {selectedParty.address}</span>
                    )}
                    {selectedParty.distributorName && selectedParty.distributorName !== "—" && (
                      <span className="flex items-center gap-1"><Building2 className="h-3 w-3" /> Dist: {selectedParty.distributorName}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div className="text-right">
                  <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Pending Ledger Balance</span>
                  <div className={`text-base font-bold font-mono ${Number(selectedParty.pendingBalance || selectedParty.pending_balance || 0) > 0 ? "text-red-600" : "text-emerald-600"}`}>
                    {money(selectedParty.pendingBalance || selectedParty.pending_balance)}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setIsPartyDropdownOpen(true)}
                  className="h-8 text-xs"
                >
                  Switch {partyType}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* =====================================================================
          2. DATE RANGE FILTER & VIEW MODE SELECTOR
          ===================================================================== */}
      <Card className="border-border shadow-sm">
        <CardContent className="p-4 sm:p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            {/* Date Range Presets */}
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground uppercase tracking-wider font-bold">Date Range Filter</Label>
              <div className="flex flex-wrap items-center gap-1.5">
                {(["today", "week", "month", "year", "all", "custom"] as DatePreset[]).map((preset) => (
                  <Button
                    key={preset}
                    size="sm"
                    variant={datePreset === preset ? "default" : "outline"}
                    onClick={() => handlePresetChange(preset)}
                    className="h-7 text-xs capitalize"
                  >
                    {preset === "all" ? "All Time" : preset === "today" ? "Today" : `This ${preset}`}
                  </Button>
                ))}
              </div>
            </div>

            {/* Custom Date Pickers */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="grid gap-1">
                <Label className="text-[11px] text-muted-foreground">Start Date</Label>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setDatePreset("custom");
                  }}
                  className="h-8 w-36 text-xs"
                />
              </div>
              <div className="grid gap-1">
                <Label className="text-[11px] text-muted-foreground">End Date</Label>
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setDatePreset("custom");
                  }}
                  className="h-8 w-36 text-xs"
                />
              </div>
              {(startDate || endDate) && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handlePresetChange("all")}
                  className="h-8 mt-5 text-xs text-muted-foreground"
                >
                  Clear Filter
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-border/60">
            {/* Report Mode Tabs */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground font-semibold">Report Analysis Mode:</span>
              <div className="inline-flex rounded-lg border bg-muted p-1">
                <Button
                  size="sm"
                  variant={reportMode === "product" ? "default" : "ghost"}
                  onClick={() => setReportMode("product")}
                  className="gap-1.5 h-7 text-xs font-semibold"
                >
                  <Package className="h-3.5 w-3.5" /> 1. Product-wise Report
                </Button>
                <Button
                  size="sm"
                  variant={reportMode === "category" ? "default" : "ghost"}
                  onClick={() => setReportMode("category")}
                  className="gap-1.5 h-7 text-xs font-semibold"
                >
                  <Layers className="h-3.5 w-3.5" /> 2. Category-wise Report
                </Button>
              </div>
            </div>

            {/* Actions: Export & Print */}
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => exportToExcel(reportMode)}
                disabled={!reportData}
                className="gap-1.5 h-8 text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border-emerald-200"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => printReport("full")}
                disabled={!reportData}
                className="gap-1.5 h-8 text-xs font-semibold text-primary hover:bg-primary/5"
              >
                <Printer className="h-3.5 w-3.5" /> Print / PDF Report
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* =====================================================================
          3. SUMMARY DASHBOARD CARDS (FILTERED VS LIFETIME)
          ===================================================================== */}
      {isReportLoading ? (
        <Card><CardContent className="p-8 text-center text-muted-foreground flex items-center justify-center gap-2"><RefreshCw className="h-4 w-4 animate-spin" /> Loading purchase analysis...</CardContent></Card>
      ) : isReportError ? (
        <Card><CardContent className="p-8 text-center text-red-600 flex items-center justify-center gap-2"><AlertCircle className="h-4 w-4" /> Unable to load purchase analysis data.</CardContent></Card>
      ) : reportData ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Card 1: Total Products */}
            <Card className="border-border">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Total Products</p>
                  <Package className="h-4 w-4 text-muted-foreground" />
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <div>
                    <span className="text-2xl font-bold font-mono">{reportData.filteredSummary.totalProducts}</span>
                    <span className="text-xs text-muted-foreground ml-1">in period</span>
                  </div>
                  <Badge variant="outline" className="text-[10px] font-mono border-primary/30 text-primary">
                    Lifetime: {reportData.lifetimeSummary.totalProducts}
                  </Badge>
                </div>
              </CardContent>
            </Card>

            {/* Card 2: Total Quantity */}
            <Card className="border-border">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Total Quantity</p>
                  <ArrowUpDown className="h-4 w-4 text-muted-foreground" />
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <div>
                    <span className="text-2xl font-bold font-mono">{reportData.filteredSummary.totalQuantity.toLocaleString()}</span>
                    <span className="text-xs text-muted-foreground ml-1">units</span>
                  </div>
                  <Badge variant="outline" className="text-[10px] font-mono border-primary/30 text-primary">
                    Lifetime: {reportData.lifetimeSummary.totalQuantity.toLocaleString()}
                  </Badge>
                </div>
              </CardContent>
            </Card>

            {/* Card 3: Total Transactions */}
            <Card className="border-border">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Total Invoices / Bills</p>
                  <Clock className="h-4 w-4 text-muted-foreground" />
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <div>
                    <span className="text-2xl font-bold font-mono">{reportData.filteredSummary.totalTransactions}</span>
                    <span className="text-xs text-muted-foreground ml-1">transactions</span>
                  </div>
                  <Badge variant="outline" className="text-[10px] font-mono border-primary/30 text-primary">
                    Lifetime: {reportData.lifetimeSummary.totalTransactions}
                  </Badge>
                </div>
              </CardContent>
            </Card>

            {/* Card 4: Total Amount (Hero) */}
            <Card className="border-primary/40 bg-primary/5">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase text-primary">
                    {partyType === "customer" ? "Period Sales Value" : "Period Purchase Cost"}
                  </p>
                  <CreditCard className="h-4 w-4 text-primary" />
                </div>
                <div className="mt-2">
                  <div className="text-2xl font-extrabold text-primary font-mono">
                    {money(reportData.filteredSummary.totalAmount)}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center justify-between font-mono">
                    <span>Lifetime Total:</span>
                    <span className="font-bold text-foreground">{money(reportData.lifetimeSummary.totalAmount)}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Historical Dates Strip */}
          <div className="flex flex-wrap items-center justify-between text-xs px-3 py-2 bg-muted/40 rounded-md border text-muted-foreground">
            <div>
              <span>First Recorded Transaction: </span>
              <strong className="text-foreground">{reportData.lifetimeSummary.firstTransactionDate || "—"}</strong>
            </div>
            <div>
              <span>Latest Recorded Transaction: </span>
              <strong className="text-foreground">{reportData.lifetimeSummary.lastTransactionDate || "—"}</strong>
            </div>
            {startDate || endDate ? (
              <div className="text-primary font-semibold">
                * Displaying date-filtered totals alongside permanent lifetime totals
              </div>
            ) : null}
          </div>

          {/* ===================================================================
              4. REPORT DATA TABLE: PRODUCT-WISE OR CATEGORY-WISE
              =================================================================== */}
          <Card className="border-border shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <CardTitle className="text-lg font-bold flex items-center gap-2">
                    {reportMode === "product" ? <Package className="h-5 w-5 text-primary" /> : <Layers className="h-5 w-5 text-primary" />}
                    {reportMode === "product" ? "Product-Wise Purchase & Sales Breakdown" : "Category-Wise Purchase & Sales Breakdown"}
                  </CardTitle>
                  <CardDescription>
                    {reportMode === "product"
                      ? "Click any product row to expand its complete chronological invoices and transaction history."
                      : "Click any category row to expand its constituent products and itemized transaction log."}
                  </CardDescription>
                </div>

                {/* In-Report Table Filters */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Search */}
                  <div className="relative w-48">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      value={itemSearch}
                      onChange={(e) => setItemSearch(e.target.value)}
                      placeholder={reportMode === "product" ? "Filter product..." : "Filter category..."}
                      className="h-8 pl-8 text-xs"
                    />
                  </div>

                  {/* Category Filter for Product Report */}
                  {reportMode === "product" && (
                    <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                      <SelectTrigger className="h-8 w-40 text-xs">
                        <SelectValue placeholder="All Categories" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Categories</SelectItem>
                        {allCategoryNames.map(c => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}

                  {/* Sort By Dropdown */}
                  <Select value={sortBy} onValueChange={(v: any) => setSortBy(v)}>
                    <SelectTrigger className="h-8 w-36 text-xs">
                      <SelectValue placeholder="Sort by" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="amount">Highest Amount</SelectItem>
                      <SelectItem value="quantity">Highest Quantity</SelectItem>
                      <SelectItem value="name">Name (A-Z)</SelectItem>
                      {reportMode === "product" && <SelectItem value="date">Latest Date</SelectItem>}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-0">
              {/* ===============================================================
                  MODE 1: PRODUCT-WISE REPORT TABLE
                  =============================================================== */}
              {reportMode === "product" && (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 hover:bg-muted/50">
                        <TableHead className="w-8"></TableHead>
                        <TableHead className="min-w-[200px]">Product Name & Details</TableHead>
                        <TableHead>SKU / Barcode</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead className="text-right">
                          {startDate || endDate ? "Period Qty" : "Quantity"}
                        </TableHead>
                        <TableHead className="text-right">
                          {startDate || endDate ? "Period Amount" : "Total Amount"}
                        </TableHead>
                        <TableHead className="text-right">Avg Rate</TableHead>
                        <TableHead className="text-right bg-primary/5 border-l border-primary/20">
                          Lifetime Qty
                        </TableHead>
                        <TableHead className="text-right bg-primary/5 border-r border-primary/20">
                          Lifetime Total
                        </TableHead>
                        <TableHead className="text-center">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredProducts.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={10} className="py-12 text-center text-muted-foreground">
                            No product purchase records found matching your filters.
                          </TableCell>
                        </TableRow>
                      ) : (
                        filteredProducts.map((row) => {
                          const isExpanded = !!expandedProductIds[row.itemId];
                          return (
                            <React.Fragment key={row.itemId}>
                              <TableRow
                                onClick={() => toggleProductExpand(row.itemId)}
                                className={`cursor-pointer transition-colors hover:bg-muted/40 ${
                                  isExpanded ? "bg-muted/30 font-medium" : ""
                                }`}
                              >
                                <TableCell className="text-center p-2">
                                  {isExpanded ? (
                                    <ChevronDown className="h-4 w-4 text-primary" />
                                  ) : (
                                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                                  )}
                                </TableCell>
                                <TableCell>
                                  <div className="font-semibold text-foreground">{row.itemName}</div>
                                  {row.itemNameUrdu && (
                                    <div className="font-urdu text-xs text-muted-foreground" dir="rtl">
                                      {row.itemNameUrdu}
                                    </div>
                                  )}
                                </TableCell>
                                <TableCell className="font-mono text-xs text-muted-foreground">
                                  {row.barcode || "—"}
                                </TableCell>
                                <TableCell>
                                  <Badge variant="outline" className="text-[10px]">
                                    {row.categoryName}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-right font-mono font-bold">
                                  {row.filteredQuantity}
                                </TableCell>
                                <TableCell className="text-right font-mono font-bold text-foreground">
                                  {money(row.filteredAmount)}
                                </TableCell>
                                <TableCell className="text-right font-mono text-xs text-muted-foreground">
                                  {money(row.filteredAvgPrice)}
                                </TableCell>
                                <TableCell className="text-right font-mono text-xs text-primary font-bold bg-primary/5 border-l border-primary/20">
                                  {row.lifetimeQuantity}
                                </TableCell>
                                <TableCell className="text-right font-mono text-xs text-primary font-bold bg-primary/5 border-r border-primary/20">
                                  {money(row.lifetimeAmount)}
                                </TableCell>
                                <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => printReport("product", row)}
                                    title="Print this product's history"
                                    className="h-7 w-7 p-0"
                                  >
                                    <Printer className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground" />
                                  </Button>
                                </TableCell>
                              </TableRow>

                              {/* EXPANDABLE SUB-TABLE: COMPLETE TRANSACTION HISTORY */}
                              {isExpanded && (
                                <TableRow className="bg-muted/20 hover:bg-muted/20">
                                  <TableCell colSpan={10} className="p-4 pl-12">
                                    <div className="rounded-md border bg-card p-4 space-y-3 shadow-inner">
                                      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                                        <div>
                                          <span className="font-bold text-sm text-foreground">
                                            Chronological Transactions for {row.itemName}
                                          </span>
                                          <span className="text-xs text-muted-foreground ml-2">
                                            ({row.transactions.length} recorded invoices)
                                          </span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                          <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => printReport("product", row)}
                                            className="h-7 text-xs gap-1"
                                          >
                                            <Printer className="h-3 w-3" /> Print Product History
                                          </Button>
                                        </div>
                                      </div>

                                      <Table>
                                        <TableHeader>
                                          <TableRow className="bg-muted/40">
                                            <TableHead className="text-xs">Date</TableHead>
                                            <TableHead className="text-xs">Invoice / Bill #</TableHead>
                                            <TableHead className="text-xs">Type</TableHead>
                                            <TableHead className="text-xs text-right">Quantity</TableHead>
                                            <TableHead className="text-xs text-right">Unit Price</TableHead>
                                            <TableHead className="text-xs text-right">Discount</TableHead>
                                            <TableHead className="text-xs text-right">Line Total</TableHead>
                                            <TableHead className="text-xs text-center">Payment Status</TableHead>
                                          </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                          {row.transactions.length === 0 ? (
                                            <TableRow>
                                              <TableCell colSpan={8} className="py-4 text-center text-muted-foreground text-xs">
                                                No transactions recorded in this period.
                                              </TableCell>
                                            </TableRow>
                                          ) : (
                                            row.transactions.map((tx, txIdx) => (
                                              <TableRow key={txIdx} className="text-xs">
                                                <TableCell className="whitespace-nowrap font-mono">{tx.date}</TableCell>
                                                <TableCell className="font-mono font-bold text-primary">{tx.invoiceNumber}</TableCell>
                                                <TableCell>
                                                  <Badge variant={tx.type === "Return" || tx.type === "Purchase Return" ? "destructive" : "secondary"} className="text-[10px]">
                                                    {tx.type}
                                                  </Badge>
                                                </TableCell>
                                                <TableCell className="text-right font-mono font-bold">{tx.quantity}</TableCell>
                                                <TableCell className="text-right font-mono">{money(tx.unitPrice)}</TableCell>
                                                <TableCell className="text-right font-mono text-muted-foreground">
                                                  {tx.discount > 0 ? money(tx.discount) : "—"}
                                                </TableCell>
                                                <TableCell className="text-right font-mono font-bold">{money(tx.totalAmount)}</TableCell>
                                                <TableCell className="text-center">
                                                  <Badge
                                                    variant="outline"
                                                    className={`text-[10px] font-bold ${
                                                      tx.paymentStatus === "Paid"
                                                        ? "border-emerald-300 text-emerald-700 bg-emerald-50"
                                                        : tx.paymentStatus === "Partial"
                                                        ? "border-amber-300 text-amber-700 bg-amber-50"
                                                        : "border-red-300 text-red-700 bg-red-50"
                                                    }`}
                                                  >
                                                    {tx.paymentStatus}
                                                  </Badge>
                                                </TableCell>
                                              </TableRow>
                                            ))
                                          )}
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
                </div>
              )}

              {/* ===============================================================
                  MODE 2: CATEGORY-WISE REPORT TABLE
                  =============================================================== */}
              {reportMode === "category" && (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 hover:bg-muted/50">
                        <TableHead className="w-8"></TableHead>
                        <TableHead className="min-w-[200px]">Product Category</TableHead>
                        <TableHead className="text-center">Different Products</TableHead>
                        <TableHead className="text-right">
                          {startDate || endDate ? "Period Qty" : "Quantity"}
                        </TableHead>
                        <TableHead className="text-right">
                          {startDate || endDate ? "Period Amount" : "Total Amount"}
                        </TableHead>
                        <TableHead className="text-right">Avg Tx Value</TableHead>
                        <TableHead className="text-right bg-primary/5 border-l border-primary/20">
                          Lifetime Qty
                        </TableHead>
                        <TableHead className="text-right bg-primary/5 border-r border-primary/20">
                          Lifetime Total
                        </TableHead>
                        <TableHead className="text-center">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredCategories.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={9} className="py-12 text-center text-muted-foreground">
                            No category purchase records found matching your filters.
                          </TableCell>
                        </TableRow>
                      ) : (
                        filteredCategories.map((row) => {
                          const isExpanded = !!expandedCategoryNames[row.categoryName];
                          return (
                            <React.Fragment key={row.categoryName}>
                              <TableRow
                                onClick={() => toggleCategoryExpand(row.categoryName)}
                                className={`cursor-pointer transition-colors hover:bg-muted/40 ${
                                  isExpanded ? "bg-muted/30 font-medium" : ""
                                }`}
                              >
                                <TableCell className="text-center p-2">
                                  {isExpanded ? (
                                    <ChevronDown className="h-4 w-4 text-primary" />
                                  ) : (
                                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                                  )}
                                </TableCell>
                                <TableCell>
                                  <div className="font-bold text-base text-foreground">{row.categoryName}</div>
                                  <div className="text-[11px] text-muted-foreground">
                                    Activity: {row.firstTransactionDate?.slice(0, 10) || "—"} to {row.lastTransactionDate?.slice(0, 10) || "—"}
                                  </div>
                                </TableCell>
                                <TableCell className="text-center font-mono">
                                  <Badge variant="secondary" className="font-mono text-xs">
                                    {row.filteredProductCount} products
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-right font-mono font-bold">
                                  {row.filteredQuantity}
                                </TableCell>
                                <TableCell className="text-right font-mono font-bold text-foreground">
                                  {money(row.filteredAmount)}
                                </TableCell>
                                <TableCell className="text-right font-mono text-xs text-muted-foreground">
                                  {money(row.filteredAvgTransactionValue)}
                                </TableCell>
                                <TableCell className="text-right font-mono text-xs text-primary font-bold bg-primary/5 border-l border-primary/20">
                                  {row.lifetimeQuantity}
                                </TableCell>
                                <TableCell className="text-right font-mono text-xs text-primary font-bold bg-primary/5 border-r border-primary/20">
                                  {money(row.lifetimeAmount)}
                                </TableCell>
                                <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => printReport("category", row)}
                                    title="Print this category's history"
                                    className="h-7 w-7 p-0"
                                  >
                                    <Printer className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground" />
                                  </Button>
                                </TableCell>
                              </TableRow>

                              {/* EXPANDABLE CATEGORY BREAKDOWN: PRODUCTS & TRANSACTIONS */}
                              {isExpanded && (
                                <TableRow className="bg-muted/20 hover:bg-muted/20">
                                  <TableCell colSpan={9} className="p-4 pl-12 space-y-4">
                                    <div className="rounded-md border bg-card p-4 space-y-4 shadow-inner">
                                      <div className="flex items-center justify-between border-b pb-2">
                                        <span className="font-bold text-sm text-foreground">
                                          Constituent Products in {row.categoryName}
                                        </span>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => printReport("category", row)}
                                          className="h-7 text-xs gap-1"
                                        >
                                          <Printer className="h-3 w-3" /> Print Category History
                                        </Button>
                                      </div>

                                      {/* Products list under category */}
                                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                                        {row.products.map(p => (
                                          <div key={p.itemId} className="p-2.5 rounded border bg-muted/30 flex justify-between items-center text-xs">
                                            <div>
                                              <p className="font-semibold text-foreground">{p.itemName}</p>
                                              <p className="font-mono text-[10px] text-muted-foreground">{p.barcode || "No Barcode"}</p>
                                            </div>
                                            <div className="text-right font-mono">
                                              <span className="font-bold">{p.quantity} units</span>
                                              <p className="text-primary font-semibold">{money(p.totalAmount)}</p>
                                            </div>
                                          </div>
                                        ))}
                                      </div>

                                      {/* Transaction History for Category */}
                                      <div className="pt-2">
                                        <p className="font-semibold text-xs text-muted-foreground uppercase mb-2">Itemized Invoices in this Category</p>
                                        <Table>
                                          <TableHeader>
                                            <TableRow className="bg-muted/40">
                                              <TableHead className="text-xs">Date</TableHead>
                                              <TableHead className="text-xs">Invoice #</TableHead>
                                              <TableHead className="text-xs">Product</TableHead>
                                              <TableHead className="text-xs">Type</TableHead>
                                              <TableHead className="text-xs text-right">Quantity</TableHead>
                                              <TableHead className="text-xs text-right">Unit Price</TableHead>
                                              <TableHead className="text-xs text-right">Total Amount</TableHead>
                                              <TableHead className="text-xs text-center">Payment Status</TableHead>
                                            </TableRow>
                                          </TableHeader>
                                          <TableBody>
                                            {row.transactions.slice(0, 15).map((tx, idx) => (
                                              <TableRow key={idx} className="text-xs">
                                                <TableCell className="font-mono">{tx.date}</TableCell>
                                                <TableCell className="font-mono font-bold text-primary">{tx.invoiceNumber}</TableCell>
                                                <TableCell className="font-medium">{tx.itemName}</TableCell>
                                                <TableCell>
                                                  <Badge variant="outline" className="text-[10px]">{tx.type}</Badge>
                                                </TableCell>
                                                <TableCell className="text-right font-mono font-bold">{tx.quantity}</TableCell>
                                                <TableCell className="text-right font-mono">{money(tx.unitPrice)}</TableCell>
                                                <TableCell className="text-right font-mono font-bold">{money(tx.totalAmount)}</TableCell>
                                                <TableCell className="text-center">
                                                  <Badge variant="outline" className="text-[10px] font-bold">
                                                    {tx.paymentStatus}
                                                  </Badge>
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
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
        </>
      )}
    </div>
  );
}
