import React, { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation, keepPreviousData } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@shared/routes";
import { format } from "date-fns";
import { History, DollarSign, Clock, Edit2, Search, Plus, Minus, Trash2, ShoppingCart, Printer, FileDown, RefreshCw, Tag, Users, AlertCircle, ChevronDown, ChevronRight, ChevronLeft, Package, CreditCard, Banknote, RotateCcw, Loader2 } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { type Item, type Customer, type BankAccount } from "@shared/schema";
import { ReceiptData, downloadReceiptPDF } from "@/lib/receipt-generator";
import { ReceiptPreview } from "@/components/receipt-preview";
import Dashboard from "@/pages/dashboard";

interface CartItem {
  itemId: number;
  itemName: string;
  quantity: number;
  rate: number;
  total: number;
  primaryUnit: string;
  secondaryUnit: string;
  unitsInPrimary: number;
}

export default function SaleHistoryPage() {
  const [startDate, setStartDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [endDate, setEndDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [searchQuery, setSearchQuery] = useState("");
  const [receiptQuery, setReceiptQuery] = useState("");
  const [editingSaleId, setEditingSaleId] = useState<number | null>(null);
  const [editingIsReturn, setEditingIsReturn] = useState<boolean>(false);
  const [editReturnRefundMethod, setEditReturnRefundMethod] = useState<string>("credit");
  const [editReturnNotes, setEditReturnNotes] = useState<string>("");
  const [saleToDelete, setSaleToDelete] = useState<any>(null);
  const [editCart, setEditCart] = useState<CartItem[]>([]);
  const [editCustomerId, setEditCustomerId] = useState<number | null>(null);
  const [editCashPaid, setEditCashPaid] = useState("0");
  const [editBankPaid, setEditBankPaid] = useState("0");
  const [editBankId, setEditBankId] = useState<number | null>(null);
  const [itemSearchTerm, setItemSearchTerm] = useState("");
  const [selectedItem, setSelectedItem] = useState<Item | null>(null);
  const [primaryQty, setPrimaryQty] = useState("0");
  const [secondaryQty, setSecondaryQty] = useState("1");
  const [previewReceipt, setPreviewReceipt] = useState<ReceiptData | null>(null);
  const [expandedSaleIds, setExpandedSaleIds] = useState<Record<string, boolean>>({});
  const [saleDetailsCache, setSaleDetailsCache] = useState<Record<string, any>>({});
  const [loadingReceiptAction, setLoadingReceiptAction] = useState<string | null>(null);
  const inFlightSaleRequestsRef = useRef<Record<string, Promise<any>>>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const { toast } = useToast();

  const invalidateSaleDetailCache = (key: string) => {
    delete inFlightSaleRequestsRef.current[key];
    setSaleDetailsCache(prev => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const fetchSaleDetail = async (sale: any, options?: { throwOnError?: boolean }) => {
    const key = `${sale._entryType || "sale"}-${sale.id}`;
    if (saleDetailsCache[key]) return saleDetailsCache[key];
    if (Array.isArray(sale.items) && sale.items.length > 0) return sale;

    const existingRequest = inFlightSaleRequestsRef.current[key];
    if (existingRequest) {
      try {
        return await existingRequest;
      } catch (err) {
        if (options?.throwOnError) throw err;
        return sale;
      }
    }

    const url = sale._entryType === "sale_return" ? `/api/sale-returns/${sale.id}` : `/api/sales/${sale.id}`;
    const requestPromise = (async () => {
      const r = await fetch(url, { credentials: "include" });
      if (!r.ok) {
        const errBody = await r.json().catch(() => ({}));
        throw new Error(errBody.detail || errBody.message || `Failed to load receipt details (${r.status})`);
      }
      const full = await r.json();
      setSaleDetailsCache(prev => ({ ...prev, [key]: full }));
      return full;
    })();

    inFlightSaleRequestsRef.current[key] = requestPromise;
    try {
      return await requestPromise;
    } catch (err) {
      if (options?.throwOnError) throw err;
      return sale;
    } finally {
      delete inFlightSaleRequestsRef.current[key];
    }
  };

  const toggleExpandSale = (key: string, sale?: any) => {
    const willExpand = !expandedSaleIds[key];
    setExpandedSaleIds(prev => ({
      ...prev,
      [key]: willExpand
    }));
    if (willExpand && sale) {
      fetchSaleDetail(sale);
    }
  };

  const { data: companySettings } = useQuery<any>({
    queryKey: ["/api/settings/company"],
  });

  const [debouncedReceiptQuery, setDebouncedReceiptQuery] = useState(receiptQuery);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedReceiptQuery(receiptQuery), 300);
    return () => clearTimeout(t);
  }, [receiptQuery]);

  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(searchQuery);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchQuery(searchQuery), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [startDate, endDate, debouncedReceiptQuery, debouncedSearchQuery, pageSize]);

  const { data: salesPageData, isLoading, refetch, isFetching } = useQuery<{
    items: any[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
    summary: {
      totalRecords: number;
      totalRevenue: number;
      totalDiscounts: number;
      totalReceived: number;
      totalNetRevenue: number;
      totalPending: number;
    };
  }>({
    queryKey: ["/api/sales/paginated", startDate, endDate, debouncedReceiptQuery, debouncedSearchQuery, page, pageSize],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
        startDate,
        endDate,
      });
      if (debouncedReceiptQuery.trim()) params.set("receiptNumber", debouncedReceiptQuery.trim());
      if (debouncedSearchQuery.trim()) params.set("search", debouncedSearchQuery.trim());
      const r = await fetch(`/api/sales/paginated?${params.toString()}`);
      if (!r.ok) {
        return {
          items: [],
          pagination: { page: 1, pageSize, total: 0, totalPages: 1 },
          summary: { totalRecords: 0, totalRevenue: 0, totalDiscounts: 0, totalReceived: 0, totalNetRevenue: 0, totalPending: 0 },
        };
      }
      return r.json();
    },
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });

  const salesList = salesPageData?.items ?? [];
  const salesPagination = salesPageData?.pagination ?? { page, pageSize, total: 0, totalPages: 1 };
  const salesSummary = salesPageData?.summary ?? {
    totalRecords: 0,
    totalRevenue: 0,
    totalDiscounts: 0,
    totalReceived: 0,
    totalNetRevenue: 0,
    totalPending: 0,
  };

  // Lazy-load lookup lists only if inline edit dialog is ever opened
  const { data: items = [] } = useQuery<Item[]>({
    queryKey: [api.items.list.path],
    enabled: Boolean(editingSaleId),
  });

  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: [api.customers.list.path],
    enabled: Boolean(editingSaleId),
  });

  const { data: bankAccounts = [] } = useQuery<BankAccount[]>({
    queryKey: [api.bankAccounts.list.path],
    enabled: Boolean(editingSaleId),
  });

  const filteredSales = useMemo(
    () =>
      salesList.map((s: any) => {
        const key = `${s._entryType || "sale"}-${s.id}`;
        const detail = saleDetailsCache[key];
        return detail ? { ...s, items: detail.items || s.items } : s;
      }),
    [salesList, saleDetailsCache]
  );

  const totalRevenue = salesSummary.totalRevenue;
  const totalDiscounts = salesSummary.totalDiscounts;
  const totalReceived = salesSummary.totalReceived;
  const totalNetRevenue = salesSummary.totalNetRevenue;
  const totalPending = salesSummary.totalPending;

  const filteredItems = useMemo(
    () => items.filter(item => item.name.toLowerCase().includes(itemSearchTerm.toLowerCase())),
    [items, itemSearchTerm]
  );

  const deleteSaleMutation = useMutation({
    mutationFn: async (sale: any) => {
      const isReturn = sale._entryType === "sale_return";
      const endpoint = isReturn ? `/api/sale-returns/${sale.id}` : `/api/sales/${sale.id}`;
      const res = await fetch(endpoint, { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to delete transaction");
      }
      return res.json();
    },
    onSuccess: (_data, sale) => {
      if (sale) {
        invalidateSaleDetailCache(`${sale._entryType || "sale"}-${sale.id}`);
      }
      queryClient.invalidateQueries({ queryKey: ["/api/sales/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.sales.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/customers/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/items/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/reports/profit-summary"] });
      toast({ title: "Transaction deleted successfully" });
      setSaleToDelete(null);
    },
    onError: (err: any) => {
      toast({ title: err.message || "Failed to delete sale", variant: "destructive" });
    }
  });

  const updateSaleMutation = useMutation({
    mutationFn: async (data: any) => {
      return apiRequest("PUT", `/api/sales/${data.id}`, data);
    },
    onSuccess: (updatedSale: any, variables) => {
      if (variables?.id != null) {
        invalidateSaleDetailCache(`sale-${variables.id}`);
      }
      queryClient.invalidateQueries({ queryKey: ["/api/sales/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.sales.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      setEditingSaleId(null);
      setEditingIsReturn(false);
      toast({ title: "Sale updated successfully" });
      if (updatedSale && updatedSale.id) {
        setPreviewReceipt(buildReceipt(updatedSale));
      }
    },
    onError: () => {
      toast({ title: "Failed to update sale", variant: "destructive" });
    }
  });

  const updateSaleReturnMutation = useMutation({
    mutationFn: async (data: any) => {
      return apiRequest("PUT", `/api/sale-returns/${data.id}`, data);
    },
    onSuccess: (_data, variables) => {
      if (variables?.id != null) {
        invalidateSaleDetailCache(`sale_return-${variables.id}`);
      }
      queryClient.invalidateQueries({ queryKey: ["/api/sales/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.sales.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/reports/profit-summary"] });
      setEditingSaleId(null);
      setEditingIsReturn(false);
      toast({ title: "Sale return updated successfully" });
    },
    onError: (err: any) => {
      toast({ title: err?.message || "Failed to update sale return", variant: "destructive" });
    }
  });

  const openEditDialog = (sale: any) => {
    if (sale._entryType === "sale_return") {
      window.location.assign(`/sale-entry?editReturn=${sale.id}`);
      return;
    }
    window.location.assign(`/sale-entry?edit=${sale.id}`);
  };

  const addItemToCart = () => {
    if (!selectedItem) return;
    
    const pQty = parseInt(primaryQty) || 0;
    const sQty = parseInt(secondaryQty) || 0;
    const totalSecondaryUnits = (pQty * (selectedItem.unitsInPrimary || 1)) + sQty;
    
    if (totalSecondaryUnits <= 0) return;
    
    const rate = Number(selectedItem.salePrice1) || 0;
    
    setEditCart(prev => {
      const existing = prev.find(ci => ci.itemId === selectedItem.id);
      if (existing) {
        const newQty = existing.quantity + totalSecondaryUnits;
        return prev.map(ci => ci.itemId === selectedItem.id 
          ? { ...ci, quantity: newQty, total: newQty * ci.rate } 
          : ci
        );
      }
      return [...prev, {
        itemId: selectedItem.id,
        itemName: selectedItem.name,
        quantity: totalSecondaryUnits,
        rate: rate,
        total: rate * totalSecondaryUnits,
        primaryUnit: selectedItem.primaryUnit || "unit",
        secondaryUnit: selectedItem.secondaryUnit || "piece",
        unitsInPrimary: selectedItem.unitsInPrimary || 1
      }];
    });
    
    setSelectedItem(null);
    setItemSearchTerm("");
    setPrimaryQty("0");
    setSecondaryQty("1");
  };

  const removeFromCart = (itemId: number) => {
    setEditCart(prev => prev.filter(ci => ci.itemId !== itemId));
  };

  const updateCartQuantity = (itemId: number, delta: number) => {
    setEditCart(prev => prev.map(ci => {
      if (ci.itemId === itemId) {
        const newQty = Math.max(1, ci.quantity + delta);
        return { ...ci, quantity: newQty, total: newQty * ci.rate };
      }
      return ci;
    }));
  };

  const updateCartRate = (itemId: number, newRate: number) => {
    setEditCart(prev => prev.map(ci => 
      ci.itemId === itemId ? { ...ci, rate: newRate, total: ci.quantity * newRate } : ci
    ));
  };

  const editTotalAmount = editCart.reduce((sum, item) => sum + item.total, 0);
  const editCashPaidNum = parseFloat(editCashPaid) || 0;
  const editBankPaidNum = parseFloat(editBankPaid) || 0;
  const editTotalPaid = editCashPaidNum + editBankPaidNum;

  const handleEditSave = () => {
    if (!editingSaleId) return;
    if (editCart.length === 0) {
      toast({ title: "Please add at least one item", variant: "destructive" });
      return;
    }
    if (editingIsReturn) {
      updateSaleReturnMutation.mutate({
        id: editingSaleId,
        items: editCart.map(ci => ({
          itemId: ci.itemId,
          quantity: ci.quantity,
          rate: ci.rate,
          total: ci.total
        })),
        totalAmount: editTotalAmount,
        refundMethod: editReturnRefundMethod,
        bankAccountId: editReturnRefundMethod === "bank" ? editBankId : null,
        customerId: editCustomerId,
        notes: editReturnNotes
      });
      return;
    }

    updateSaleMutation.mutate({
      id: editingSaleId,
      items: editCart.map(ci => ({
        itemId: ci.itemId,
        quantity: ci.quantity,
        rate: ci.rate,
        total: ci.total
      })),
      totalAmount: editTotalAmount,
      paidAmount: editTotalPaid,
      cashPaid: editCashPaidNum,
      bankPaid: editBankPaidNum,
      bankAccountId: editBankId,
      paymentMethod: editBankPaidNum > 0 && editCashPaidNum > 0 ? "split" : editBankPaidNum > 0 ? "bank" : editCashPaidNum > 0 ? "cash" : "unpaid",
      customerId: editCustomerId
    });
  };

  const buildReceipt = (sale: any): ReceiptData => {
    const grossBill = Number(sale.totalAmount ?? sale.total_amount ?? 0);
    const discount = Number(sale.discount ?? 0);
    const netBill = Math.max(0, grossBill - discount);
    const received = Number(sale.paidAmount ?? sale.paid_amount ?? 0);
    const balance = Math.max(0, netBill - received);
    const party = sale.customer || sale.vendor;
    const isVendor = Boolean(sale.vendor);
    const currentPendingBalance = Number(party?.pendingBalance ?? party?.pending_balance ?? 0);
    const previousBalance = currentPendingBalance - balance;

    const rawCustomerName = party?.name || sale.customerName || sale.customer_name;
    const isWalkIn = !rawCustomerName || rawCustomerName.toLowerCase() === "walk-in customer" || rawCustomerName.toLowerCase() === "walk-in" || rawCustomerName.toLowerCase() === "walk-in vendor";
    const customerDisplayName = isWalkIn ? "Walk-in" : rawCustomerName;
    const hasAccountLedger = Boolean(party && (previousBalance !== 0 || currentPendingBalance !== 0));

    const receiptData: ReceiptData = {
      companyName: companySettings?.companyName || companySettings?.company_name || "My Company",
      address: companySettings?.address,
      phone1: companySettings?.phone1,
      phone2: companySettings?.phone2,
      receiptSettings: companySettings,
      receiptNo: (sale.id ?? "").toString(),
      date: sale.date ? new Date(sale.date) : new Date(),
      customerName: customerDisplayName,
      customerPhone: isVendor ? (party?.contact || party?.phone) : party?.phone,
      partyAddress: party?.address,
      partyLabel: isVendor ? "Vendor" : "Customer",
      hasAccountLedger,
      items: (sale.items || []).map((si: any) => ({
        name: si.item?.name || si.itemName || si.item_name || "Unknown Item",
        nameUrdu: si.item?.nameUrdu || si.item?.name_urdu || si.itemNameUrdu || si.name_urdu || si.nameUrdu,
        quantity: Number(si.quantity || 0),
        unitsInPrimary: si.item?.unitsInPrimary || si.item?.units_in_primary || 1,
        primaryUnit: si.item?.primaryUnit || si.item?.primary_unit || "unit",
        secondaryUnit: si.item?.secondaryUnit || si.item?.secondary_unit || "piece",
        rate: Number(si.rate || 0),
        total: Number(si.total || 0)
      })),
      totalAmount: grossBill,
      discount: discount,
      netBill: netBill,
      received: received,
      balance: balance,
      previousBalance: previousBalance,
      totalPayable: currentPendingBalance,
    };
    return receiptData;
  };

  const handlePrint = async (sale: any) => {
    const key = `${sale._entryType || "sale"}-${sale.id}`;
    const actionKey = `print-${key}`;
    if (loadingReceiptAction === actionKey) return;
    setLoadingReceiptAction(actionKey);
    try {
      const fullSale = await fetchSaleDetail(sale, { throwOnError: true });
      const mergedSale = { ...sale, ...fullSale, items: fullSale.items || sale.items || [] };
      setPreviewReceipt(buildReceipt(mergedSale));
    } catch (err: any) {
      toast({
        title: "Failed to load receipt details",
        description: err?.message || "Unable to fetch products for this receipt. Please try again.",
        variant: "destructive",
      });
    } finally {
      setLoadingReceiptAction(prev => (prev === actionKey ? null : prev));
    }
  };

  const handleDownloadPDF = async (sale: any) => {
    const key = `${sale._entryType || "sale"}-${sale.id}`;
    const actionKey = `pdf-${key}`;
    if (loadingReceiptAction === actionKey) return;
    setLoadingReceiptAction(actionKey);
    try {
      const fullSale = await fetchSaleDetail(sale, { throwOnError: true });
      const mergedSale = { ...sale, ...fullSale, items: fullSale.items || sale.items || [] };
      downloadReceiptPDF(buildReceipt(mergedSale));
    } catch (err: any) {
      toast({
        title: "Failed to load receipt details",
        description: err?.message || "Unable to fetch products for this receipt. Please try again.",
        variant: "destructive",
      });
    } finally {
      setLoadingReceiptAction(prev => (prev === actionKey ? null : prev));
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-center gap-3">
          <History className="h-8 w-8 text-primary" />
          <h1 className="text-3xl font-bold">Sale History</h1>
        </div>
        <div className="flex flex-wrap gap-4 items-end">
          <div className="grid gap-1">
            <Label htmlFor="search">Search Customer / Vendor</Label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input 
                id="search"
                placeholder="Customer or vendor name..." 
                value={searchQuery} 
                onChange={(e) => setSearchQuery(e.target.value)} 
                className="w-52 pl-9"
                data-testid="input-search-customer"
              />
            </div>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="search-receipt">Search Receipt #</Label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input 
                id="search-receipt"
                placeholder="e.g. 1024..." 
                value={receiptQuery} 
                onChange={(e) => setReceiptQuery(e.target.value)} 
                className="w-36 pl-9"
                data-testid="input-search-receipt"
              />
            </div>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="start">Start Date</Label>
            <Input 
              id="start" 
              type="date" 
              value={startDate} 
              onChange={(e) => setStartDate(e.target.value)} 
              className="w-40" 
              data-testid="input-start-date"
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="end">End Date</Label>
            <Input 
              id="end" 
              type="date" 
              value={endDate} 
              onChange={(e) => setEndDate(e.target.value)} 
              className="w-40"
              data-testid="input-end-date"
            />
          </div>
          <Button 
            variant="outline" 
            onClick={() => refetch()} 
            disabled={isFetching}
            className="flex items-center gap-1.5"
            data-testid="button-refresh-sales"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-primary/10 rounded-full">
                <History className="h-6 w-6 text-primary" />
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Total Sales</div>
                <div className="text-2xl font-bold">Rs. {totalRevenue.toFixed(2)}</div>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-purple-500/10 rounded-full">
                <Tag className="h-6 w-6 text-purple-600" />
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Total Discounts</div>
                <div className="text-2xl font-bold text-purple-600">Rs. {totalDiscounts.toFixed(2)}</div>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-green-500/10 rounded-full">
                <DollarSign className="h-6 w-6 text-green-600" />
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Total Received</div>
                <div className="text-2xl font-bold text-green-600">Rs. {totalReceived.toFixed(2)}</div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Sales Transactions</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Receipt #</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Customer / Vendor</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead className="text-right">Bill Amount</TableHead>
                <TableHead className="text-right">Discount</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead className="text-center">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8">Loading...</TableCell>
                </TableRow>
              ) : filteredSales.map((sale: any) => {
                const isReturn = sale._entryType === "sale_return";
                const billAmount = Number(sale.totalAmount ?? sale.total_amount ?? 0);
                const discount = Number(sale.discount ?? 0);
                const paid = Number(sale.paidAmount ?? sale.paid_amount ?? 0);
                const bankPaid = Number(sale.bankPaid ?? sale.bank_paid ?? 0);
                const cashPaid = Number(sale.cashPaid ?? sale.cash_paid ?? Math.max(0, paid - bankPaid));
                const paymentMethod = (sale.paymentMethod || sale.payment_method || "cash").toLowerCase();
                const matchedBank = sale.bankAccount || sale.bank_account || bankAccounts.find((b: any) => b.id === (sale.bankAccountId || sale.bank_account_id));
                const bankName = matchedBank?.bankName || matchedBank?.bank_name || matchedBank?.name || "Bank";
                const isUnpaid = paid <= 0 || paymentMethod === "unpaid";
                const isSplit = !isUnpaid && (paymentMethod === "split" || (bankPaid > 0 && cashPaid > 0));
                const isBankOnly = !isUnpaid && !isSplit && (paymentMethod === "bank" || bankPaid > 0);
                const rowKey = `${sale._entryType || 'sale'}-${sale.id}`;
                const isExpanded = Boolean(expandedSaleIds[rowKey]);
                const saleItems = sale.items || [];
                return (
                  <React.Fragment key={rowKey}>
                    <TableRow data-testid={`row-sale-${sale.id}`} className={`border-b ${isReturn ? "bg-red-50 border-l-4 border-red-500 hover:bg-red-100/50" : isExpanded ? "bg-muted/40" : ""}`}>
                    <TableCell className="font-mono font-bold text-primary whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleExpandSale(rowKey, sale)}
                        className="inline-flex items-center gap-1.5 hover:underline focus:outline-hidden text-left"
                        title="Click to view item & payment breakdown"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-primary transition-transform duration-200" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200" />
                        )}
                        <span>{isReturn ? `Return #${sale.id}` : `Receipt #${sale.receiptNumber || sale.id}`}</span>
                      </button>
                    </TableCell>
                    <TableCell>
                      {sale.date ? format(new Date(sale.date), 'dd/MM/yyyy HH:mm') : '-'}
                      {isReturn && (
                        <span className="ml-2 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold bg-red-100 text-red-700">RETURN</span>
                      )}
                    </TableCell>
                    <TableCell className={`font-medium ${isReturn ? "text-red-700" : ""}`}>
                      {sale.vendor ? (
                        <div className="flex items-center gap-1.5">
                          <span>{sale.vendor.name || sale.vendorName || "Vendor"}</span>
                          <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">Vendor</span>
                        </div>
                      ) : sale.customer ? (
                        <div className="flex items-center gap-1.5">
                          <span>{sale.customer.name}</span>
                          <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">Customer</span>
                        </div>
                      ) : (
                        <span>{sale.customerName || sale.customer_name || "Walk-in"}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {isReturn ? (
                        <span className="px-2 py-1 rounded text-xs bg-red-100 text-red-700 font-bold">RETURN</span>
                      ) : isSplit ? (
                        <span className="px-2 py-1 rounded text-xs bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 font-medium whitespace-nowrap">
                          Cash+{bankName}
                        </span>
                      ) : isUnpaid ? (
                        <span className="px-2 py-1 rounded text-xs bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300 font-medium">
                          Unpaid
                        </span>
                      ) : (
                        <span className={`px-2 py-1 rounded text-xs ${isBankOnly ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300' : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'}`}>
                          {isBankOnly ? bankName : 'Cash'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className={`text-right ${isReturn ? "text-red-700" : ""}`}>Rs. {billAmount.toFixed(2)}</TableCell>
                    <TableCell className="text-right text-purple-600">
                      {discount > 0 ? `Rs. ${discount.toFixed(2)}` : "-"}
                    </TableCell>
                    <TableCell className="text-right text-green-600">Rs. {paid.toFixed(2)}</TableCell>
                    <TableCell className="text-center">
                      <div className="flex justify-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => handlePrint(sale)}
                          disabled={loadingReceiptAction === `print-${sale._entryType || "sale"}-${sale.id}` || loadingReceiptAction === `pdf-${sale._entryType || "sale"}-${sale.id}`}
                          data-testid={`button-print-sale-${sale.id}`}
                          title="Print Receipt"
                          className={isReturn ? "text-red-600 hover:text-red-700 hover:bg-red-50" : ""}
                        >
                          {loadingReceiptAction === `print-${sale._entryType || "sale"}-${sale.id}` ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Printer className="h-4 w-4" />
                          )}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => handleDownloadPDF(sale)}
                          disabled={loadingReceiptAction === `print-${sale._entryType || "sale"}-${sale.id}` || loadingReceiptAction === `pdf-${sale._entryType || "sale"}-${sale.id}`}
                          data-testid={`button-pdf-sale-${sale.id}`}
                          title="Download PDF"
                        >
                          {loadingReceiptAction === `pdf-${sale._entryType || "sale"}-${sale.id}` ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <FileDown className="h-4 w-4" />
                          )}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => openEditDialog(sale)}
                          data-testid={`button-edit-sale-${sale.id}`}
                          title="Edit Sale"
                          className={isReturn ? "text-red-600 hover:text-red-700 hover:bg-red-50" : ""}
                        >
                          <Edit2 className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => setSaleToDelete(sale)}
                          data-testid={`button-delete-sale-${sale.id}`}
                          title="Delete Sale"
                          className="text-red-500 hover:text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                  {isExpanded && (
                    <TableRow className="bg-muted/20 hover:bg-muted/20 border-b">
                      <TableCell colSpan={8} className="py-2.5 px-4">
                        <div className="text-xs space-y-2 pl-5">
                          {/* Product items lines with numbering: 1. product name : quantity * saleprice = total */}
                          {saleItems.length === 0 ? (
                            <div className="text-muted-foreground italic">No items recorded</div>
                          ) : (
                            <div className="space-y-1">
                              {saleItems.map((it: any, itemIdx: number) => {
                                const itName = it.item?.name || it.itemName || it.item_name || "Product";
                                const itQty = Number(it.quantity || 0);
                                const itRate = Number(it.rate || 0);
                                const itTotal = Number(it.total ?? (itQty * itRate));
                                return (
                                  <div key={it.id || itemIdx} className="font-mono text-foreground/90">
                                    <span className="text-muted-foreground font-semibold mr-1.5">{itemIdx + 1}.</span>
                                    <span className="font-semibold text-foreground">{itName}</span> : {itQty} * Rs. {itRate.toFixed(2)} = <span className="font-semibold">Rs. {itTotal.toFixed(2)}</span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Line separator between products and payment */}
                          <div className="border-t border-border/60 pt-2 text-muted-foreground font-mono">
                            <span className="font-semibold text-foreground">Payment</span>: {
                              isUnpaid
                                ? "Unpaid"
                                : isSplit
                                  ? `Cash+${bankName}`
                                  : isBankOnly
                                    ? bankName
                                    : "Cash"
                            }
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                  </React.Fragment>
                );
              })}
              {!isLoading && filteredSales.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                    {receiptQuery ? `No sales found matching Receipt #${receiptQuery}` : searchQuery ? `No sales found matching "${searchQuery}"` : "No sales found for the selected period"}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t mt-4 text-xs text-muted-foreground">
            <div className="flex items-center gap-3">
              <span>
                Showing{" "}
                <span className="font-medium text-foreground">
                  {salesPagination.total === 0 ? 0 : (salesPagination.page - 1) * salesPagination.pageSize + 1}
                </span>
                –
                <span className="font-medium text-foreground">
                  {Math.min(salesPagination.page * salesPagination.pageSize, salesPagination.total)}
                </span>{" "}
                of <span className="font-medium text-foreground">{salesPagination.total}</span> records
              </span>
              <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                <SelectTrigger className="h-7 w-20 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="25">25</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={salesPagination.page <= 1 || isFetching}
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
              </Button>
              <span className="font-medium text-foreground">
                Page {salesPagination.page} of {salesPagination.totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => setPage((p) => Math.min(salesPagination.totalPages, p + 1))}
                disabled={salesPagination.page >= salesPagination.totalPages || isFetching}
              >
                Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Dialog open={!!saleToDelete} onOpenChange={(open) => !open && setSaleToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Delete</DialogTitle>
          </DialogHeader>
          <div className="py-2 text-sm text-muted-foreground">
            Are you sure you want to delete {saleToDelete?._entryType === "sale_return" ? `Sale Return #${saleToDelete?.id}` : `Sale #${saleToDelete?.id}`}?
            This will reverse the inventory changes and restore customer/cash balances. This action cannot be undone.
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setSaleToDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => saleToDelete && deleteSaleMutation.mutate(saleToDelete)}
              disabled={deleteSaleMutation.isPending}
              data-testid="button-confirm-delete-sale"
            >
              {deleteSaleMutation.isPending ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editingSaleId} onOpenChange={(open) => {
        if (!open) {
          setEditingSaleId(null);
          setEditingIsReturn(false);
        }
      }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {editingIsReturn ? (
                <>
                  <RotateCcw className="h-5 w-5 text-red-600" />
                  <span>Edit Sale Return #{editingSaleId}</span>
                </>
              ) : (
                <>
                  <ShoppingCart className="h-5 w-5" />
                  <span>Edit Sale #{editingSaleId}</span>
                </>
              )}
            </DialogTitle>
          </DialogHeader>
          
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{editingIsReturn ? "Add Return Item" : "Add Item"}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search items..."
                      value={itemSearchTerm}
                      onChange={(e) => setItemSearchTerm(e.target.value)}
                      className="pl-9"
                      data-testid="input-search-item-edit"
                    />
                  </div>
                  
                  {itemSearchTerm && filteredItems.length > 0 && !selectedItem && (
                    <div className="border rounded-md max-h-40 overflow-y-auto">
                      {filteredItems.slice(0, 5).map(item => (
                        <div
                          key={item.id}
                          className="p-2 hover:bg-accent cursor-pointer text-sm"
                          onClick={() => {
                            setSelectedItem(item);
                            setItemSearchTerm(item.name);
                          }}
                          data-testid={`select-item-${item.id}`}
                        >
                          <div className="font-medium">{item.name}</div>
                          <div className="text-xs text-muted-foreground">
                            P1: Rs.{Number(item.salePrice1).toFixed(2)} | P2: Rs.{Number(item.salePrice2).toFixed(2)} | P3: Rs.{Number((item as any).salePrice3 ?? (item as any).sale_price_3 ?? 0).toFixed(2)} | P4: Rs.{Number((item as any).salePrice4 ?? (item as any).sale_price_4 ?? 0).toFixed(2)} | Stock: {item.stock}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  
                  {selectedItem && (
                    <div className="space-y-2 p-3 bg-accent/50 rounded-md">
                      <div className="font-medium">{selectedItem.name}</div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs">{selectedItem.primaryUnit || "Primary"}</Label>
                          <Input
                            type="number"
                            value={primaryQty}
                            onChange={(e) => setPrimaryQty(e.target.value)}
                            data-testid="input-primary-qty"
                          />
                        </div>
                        <div>
                          <Label className="text-xs">{selectedItem.secondaryUnit || "Secondary"}</Label>
                          <Input
                            type="number"
                            value={secondaryQty}
                            onChange={(e) => setSecondaryQty(e.target.value)}
                            data-testid="input-secondary-qty"
                          />
                        </div>
                      </div>
                      <Button 
                        size="sm" 
                        className="w-full" 
                        onClick={addItemToCart}
                        data-testid="button-add-to-cart"
                      >
                        <Plus className="h-4 w-4 mr-1" />
                        {editingIsReturn ? "Add to Return" : "Add to Cart"}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
              
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{editingIsReturn ? "Refund & Party Details" : "Payment"}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div>
                    <Label>Customer</Label>
                    <Select 
                      value={editCustomerId?.toString() || "walk-in"} 
                      onValueChange={(v) => setEditCustomerId(v === "walk-in" ? null : parseInt(v))}
                    >
                      <SelectTrigger data-testid="select-customer-edit">
                        <SelectValue placeholder="Walk-in Customer" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="walk-in">Walk-in Customer</SelectItem>
                        {customers.map(c => (
                          <SelectItem key={c.id} value={c.id.toString()}>{c.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {editingIsReturn ? (
                    <>
                      <div>
                        <Label>Refund Method</Label>
                        <Select 
                          value={editReturnRefundMethod} 
                          onValueChange={(v) => setEditReturnRefundMethod(v)}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Refund Method" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="credit">Customer Credit (Balance Adjust)</SelectItem>
                            <SelectItem value="cash">Cash Refund</SelectItem>
                            <SelectItem value="bank">Bank Transfer</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {editReturnRefundMethod === "bank" && (
                        <div>
                          <Label>Bank Account</Label>
                          <Select 
                            value={editBankId ? editBankId.toString() : "none"} 
                            onValueChange={(v) => setEditBankId(v === "none" ? null : parseInt(v))}
                          >
                            <SelectTrigger data-testid="select-bank-edit">
                              <SelectValue placeholder="Select bank" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Select bank</SelectItem>
                              {bankAccounts.map(b => (
                                <SelectItem key={b.id} value={b.id.toString()}>{b.bankName}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                      <div>
                        <Label>Return Notes</Label>
                        <Input
                          placeholder="Reason or notes..."
                          value={editReturnNotes}
                          onChange={(e) => setEditReturnNotes(e.target.value)}
                        />
                      </div>

                      <div className="pt-2 border-t space-y-1 text-sm">
                        <div className="flex justify-between font-semibold text-red-600">
                          <span>Total Refund Amount:</span>
                          <span>Rs. {editTotalAmount.toFixed(2)}</span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label>Cash Paid</Label>
                          <Input
                            type="number"
                            step="0.01"
                            value={editCashPaid}
                            onChange={(e) => setEditCashPaid(e.target.value)}
                            data-testid="input-cash-paid-edit"
                          />
                        </div>
                        <div>
                          <Label>Bank Paid</Label>
                          <Input
                            type="number"
                            step="0.01"
                            value={editBankPaid}
                            onChange={(e) => setEditBankPaid(e.target.value)}
                            data-testid="input-bank-paid-edit"
                          />
                        </div>
                      </div>
                      {editBankPaidNum > 0 && (
                        <div>
                          <Label>Bank Account</Label>
                          <Select 
                            value={editBankId ? editBankId.toString() : "none"} 
                            onValueChange={(v) => setEditBankId(v === "none" ? null : parseInt(v))}
                          >
                            <SelectTrigger data-testid="select-bank-edit">
                              <SelectValue placeholder="Select bank" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Select bank</SelectItem>
                              {bankAccounts.map(b => (
                                <SelectItem key={b.id} value={b.id.toString()}>{b.bankName}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                      <div className="pt-2 border-t space-y-1 text-sm">
                        <div className="flex justify-between">
                          <span>Total Bill:</span>
                          <span className="font-medium">Rs. {editTotalAmount.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between text-green-600">
                          <span>Total Paid:</span>
                          <span className="font-medium">Rs. {editTotalPaid.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between text-orange-600">
                          <span>Remaining:</span>
                          <span className="font-medium">Rs. {(editTotalAmount - editTotalPaid).toFixed(2)}</span>
                        </div>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            </div>
            
            <div>
              <Card className="h-full">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center justify-between">
                    <span>{editingIsReturn ? "Return Items" : "Cart Items"} ({editCart.length})</span>
                    <span className={editingIsReturn ? "text-red-600 font-bold" : "text-primary"}>Rs. {editTotalAmount.toFixed(2)}</span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2 max-h-96 overflow-y-auto">
                    {editCart.length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground">
                        {editingIsReturn ? "No items in return" : "No items in cart"}
                      </div>
                    ) : editCart.map((item) => {
                      const unitsInPrimary = Number(item.unitsInPrimary) || 1;
                      const pUnits = Math.floor(item.quantity / unitsInPrimary);
                      const sUnits = item.quantity % unitsInPrimary;
                      const primaryUnit = item.primaryUnit || "unit";
                      const secondaryUnit = item.secondaryUnit || "piece";
                      const qtyDisplay = pUnits > 0 
                        ? `${pUnits} ${primaryUnit}${sUnits > 0 ? ` + ${sUnits} ${secondaryUnit}` : ''}`
                        : `${item.quantity} ${secondaryUnit}`;
                      
                      return (
                        <div key={item.itemId} className="p-3 border rounded-md space-y-2" data-testid={`cart-item-${item.itemId}`}>
                          <div className="flex justify-between items-start">
                            <div>
                              <div className="font-medium text-sm">{item.itemName}</div>
                              <div className="text-xs text-muted-foreground">{qtyDisplay}</div>
                            </div>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6 text-destructive"
                              onClick={() => removeFromCart(item.itemId)}
                              data-testid={`button-remove-${item.itemId}`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-7 w-7"
                              onClick={() => updateCartQuantity(item.itemId, -1)}
                              data-testid={`button-minus-${item.itemId}`}
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                            <span className="text-sm w-16 text-center">{item.quantity}</span>
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-7 w-7"
                              onClick={() => updateCartQuantity(item.itemId, 1)}
                              data-testid={`button-plus-${item.itemId}`}
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                            <div className="flex-1">
                              <Input
                                type="number"
                                step="0.01"
                                value={item.rate}
                                onChange={(e) => updateCartRate(item.itemId, parseFloat(e.target.value) || 0)}
                                className="h-7 text-sm"
                                data-testid={`input-rate-${item.itemId}`}
                              />
                            </div>
                            <span className="text-sm font-medium w-20 text-right">
                              Rs. {item.total.toFixed(2)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setEditingSaleId(null);
              setEditingIsReturn(false);
            }}>Cancel</Button>
            <Button 
              onClick={handleEditSave} 
              disabled={(editingIsReturn ? updateSaleReturnMutation.isPending : updateSaleMutation.isPending) || editCart.length === 0}
              data-testid="button-save-edit"
              className={editingIsReturn ? "bg-red-600 hover:bg-red-700 text-white" : ""}
            >
              {(editingIsReturn ? updateSaleReturnMutation.isPending : updateSaleMutation.isPending) ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReceiptPreview data={previewReceipt} onClose={() => setPreviewReceipt(null)} />
    </div>
  );
}

