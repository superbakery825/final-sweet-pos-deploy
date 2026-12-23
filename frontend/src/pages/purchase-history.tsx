import { useState, useEffect, useMemo, useRef, Fragment } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@shared/routes";
import { format } from "date-fns";
import { History, DollarSign, Clock, Search, Printer, ShoppingCart, Truck, Pencil, Plus, Minus, Trash2, FileDown, RefreshCw, Tag, ChevronDown, ChevronRight, ChevronLeft, RotateCcw, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { type Customer, type Vendor } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useMutation } from "@tanstack/react-query";
import { ReceiptData, downloadReceiptPDF } from "@/lib/receipt-generator";
import { ReceiptPreview } from "@/components/receipt-preview";

export default function PurchaseHistoryPage() {
  const [startDate, setStartDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [endDate, setEndDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [searchQuery, setSearchQuery] = useState("");
  const [viewPurchase, setViewPurchase] = useState<any>(null);
  const [purchaseToDelete, setPurchaseToDelete] = useState<any>(null);
  const [editingPurchase, setEditingPurchase] = useState<any>(null);
  const [editBill, setEditBill] = useState<any>(null);
  const [editItemSearch, setEditItemSearch] = useState("");
  const [selectedEditItem, setSelectedEditItem] = useState<any>(null);
  const [editPrimaryQty, setEditPrimaryQty] = useState("0");
  const [editSecondaryQty, setEditSecondaryQty] = useState("1");
  const [previewReceipt, setPreviewReceipt] = useState<ReceiptData | null>(null);
  const [editCashPaid, setEditCashPaid] = useState("0");
  const [editBankPaid, setEditBankPaid] = useState("0");
  const [editRefundMethod, setEditRefundMethod] = useState<string>("credit");
  const [expandedPurchaseIds, setExpandedPurchaseIds] = useState<Record<string, boolean>>({});
  const [purchaseDetailsCache, setPurchaseDetailsCache] = useState<Record<string, any>>({});
  const [loadingReceiptAction, setLoadingReceiptAction] = useState<string | null>(null);
  const inFlightPurchaseRequestsRef = useRef<Record<string, Promise<any>>>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const { toast } = useToast();

  const invalidatePurchaseDetailCache = (key: string) => {
    delete inFlightPurchaseRequestsRef.current[key];
    setPurchaseDetailsCache(prev => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [startDate, endDate, debouncedSearchQuery, pageSize]);

  const fetchPurchaseDetail = async (purchase: any, options?: { throwOnError?: boolean }) => {
    const key = `${purchase._entryType || "purchase"}-${purchase.id}`;
    if (purchaseDetailsCache[key]) return purchaseDetailsCache[key];
    if (Array.isArray(purchase.items) && purchase.items.length > 0) return purchase;

    const existingRequest = inFlightPurchaseRequestsRef.current[key];
    if (existingRequest) {
      try {
        return await existingRequest;
      } catch (err) {
        if (options?.throwOnError) throw err;
        return purchase;
      }
    }

    const url = purchase._entryType === "purchase_return" ? `/api/purchase-returns/${purchase.id}` : `/api/purchases/${purchase.id}`;
    const requestPromise = (async () => {
      const r = await fetch(url, { credentials: "include" });
      if (!r.ok) {
        const errBody = await r.json().catch(() => ({}));
        throw new Error(errBody.detail || errBody.message || `Failed to load receipt details (${r.status})`);
      }
      const full = await r.json();
      setPurchaseDetailsCache(prev => ({ ...prev, [key]: full }));
      return full;
    })();

    inFlightPurchaseRequestsRef.current[key] = requestPromise;
    try {
      return await requestPromise;
    } catch (err) {
      if (options?.throwOnError) throw err;
      return purchase;
    } finally {
      delete inFlightPurchaseRequestsRef.current[key];
    }
  };

  const toggleExpandPurchase = (id: string, purchase?: any) => {
    const willExpand = !expandedPurchaseIds[id];
    setExpandedPurchaseIds(prev => ({
      ...prev,
      [id]: willExpand
    }));
    if (willExpand && purchase) {
      fetchPurchaseDetail(purchase);
    }
  };

  const { data: purchasePageData, isLoading, refetch, isFetching } = useQuery<{
    items: any[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
    summary: {
      totalRecords: number;
      totalBill: number;
      totalDiscounts: number;
      totalPaid: number;
      totalPending: number;
    };
  }>({
    queryKey: ["/api/purchases/paginated", startDate, endDate, debouncedSearchQuery, page, pageSize],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
        startDate,
        endDate,
      });
      if (debouncedSearchQuery) params.set("search", debouncedSearchQuery);
      const r = await fetch(`/api/purchases/paginated?${params.toString()}`);
      if (!r.ok) {
        return {
          items: [],
          pagination: { page: 1, pageSize, total: 0, totalPages: 1 },
          summary: { totalRecords: 0, totalBill: 0, totalDiscounts: 0, totalPaid: 0, totalPending: 0 },
        };
      }
      return r.json();
    },
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });

  const purchaseList = purchasePageData?.items ?? [];
  const purchasePagination = purchasePageData?.pagination ?? { page, pageSize, total: 0, totalPages: 1 };
  const purchaseSummary = purchasePageData?.summary ?? {
    totalRecords: 0,
    totalBill: 0,
    totalDiscounts: 0,
    totalPaid: 0,
    totalPending: 0,
  };

  // Lazy-load lookup lists only when inline edit dialog is opened
  const { data: vendors = [] } = useQuery<Vendor[]>({
    queryKey: [api.vendors.list.path],
    enabled: Boolean(editingPurchase),
  });
  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: [api.customers.list.path],
    queryFn: () => fetch(api.customers.list.path).then(async (response) => { if (!response.ok) return []; return response.json(); }),
    enabled: Boolean(editingPurchase),
  });
  const { data: items = [] } = useQuery<any[]>({
    queryKey: [api.items.list.path],
    queryFn: () => fetch(api.items.list.path).then(async (response) => { if (!response.ok) return []; return response.json(); }),
    enabled: Boolean(editingPurchase),
  });
  const { data: bankAccounts = [] } = useQuery<any[]>({
    queryKey: [api.bankAccounts.list.path],
    queryFn: () => fetch(api.bankAccounts.list.path).then(async (response) => { if (!response.ok) return []; return response.json(); }),
    enabled: Boolean(editingPurchase),
  });

  const { data: companySettings } = useQuery<any>({
    queryKey: ["/api/settings/company"],
  });

  const filteredPurchases = useMemo(
    () =>
      purchaseList.map((p: any) => {
        const key = `${p._entryType || "purchase"}-${p.id}`;
        const detail = purchaseDetailsCache[key];
        return detail ? { ...p, items: detail.items || p.items } : p;
      }),
    [purchaseList, purchaseDetailsCache]
  );

  const totalBill = purchaseSummary.totalBill;
  const totalDiscounts = purchaseSummary.totalDiscounts;
  const totalPaid = purchaseSummary.totalPaid;
  const totalPending = purchaseSummary.totalPending;

  const deletePurchaseMutation = useMutation({
    mutationFn: async (purchase: any) => {
      const isReturn = purchase._entryType === "purchase_return";
      const endpoint = isReturn ? `/api/purchase-returns/${purchase.id}` : `/api/purchases/${purchase.id}`;
      const res = await fetch(endpoint, { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to delete purchase");
      }
      return res.json();
    },
    onSuccess: (_data, purchase) => {
      if (purchase) {
        invalidatePurchaseDetailCache(`${purchase._entryType || "purchase"}-${purchase.id}`);
      }
      queryClient.invalidateQueries({ queryKey: ["/api/purchases/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.purchases.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/customers/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/items/paginated"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/expiry-alerts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/reorder-alerts"] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/statement"] });
      queryClient.invalidateQueries({ queryKey: ["/api/reports/profit-summary"] });
      toast({ title: "Purchase transaction deleted successfully" });
      setPurchaseToDelete(null);
    },
    onError: (err: any) => {
      toast({ title: err.message || "Failed to delete purchase", variant: "destructive" });
    }
  });

  const updatePurchaseMutation = useMutation({
    mutationFn: async (data: { id: number; data: any }) => {
      return apiRequest("PATCH", `/api/purchases/${data.id}`, data.data);
    },
    onSuccess: (updatedPurchase: any, variables) => {
      if (variables?.id != null) {
        invalidatePurchaseDetailCache(`purchase-${variables.id}`);
      }
      queryClient.invalidateQueries({ queryKey: ["/api/purchases/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.purchases.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/items/paginated"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/expiry-alerts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/reorder-alerts"] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/statement"] });
      setEditingPurchase(null);
      setEditBill(null);
      toast({ title: "Purchase updated successfully" });
      if (updatedPurchase && updatedPurchase.id) {
        setPreviewReceipt(buildPurchaseReceipt(updatedPurchase));
      }
    },
    onError: () => {
      toast({ title: "Failed to update purchase", variant: "destructive" });
    }
  });

  const updatePurchaseReturnMutation = useMutation({
    mutationFn: async (data: { id: number; data: any }) => {
      return apiRequest("PUT", `/api/purchase-returns/${data.id}`, data.data);
    },
    onSuccess: (_data, variables) => {
      if (variables?.id != null) {
        invalidatePurchaseDetailCache(`purchase_return-${variables.id}`);
      }
      queryClient.invalidateQueries({ queryKey: ["/api/purchases/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.purchases.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/statement"] });
      queryClient.invalidateQueries({ queryKey: ["/api/reports/profit-summary"] });
      setEditingPurchase(null);
      setEditBill(null);
      toast({ title: "Purchase return updated successfully" });
    },
    onError: (err: any) => {
      toast({ title: err?.message || "Failed to update purchase return", variant: "destructive" });
    }
  });

  const openEditDialog = (purchase: any) => {
    if (purchase._entryType === "purchase_return") {
      window.location.assign(`/purchase-entry?editReturn=${purchase.id}`);
      return;
    }
    window.location.assign(`/purchase-entry?edit=${purchase.id}`);
  };

  const handleSaveEdit = () => {
    if (!editingPurchase || !editBill || editBill.items.length === 0) return;

    if (editBill.isReturn) {
      const total = editBill.items.reduce((sum: number, item: any) => sum + Number(item.quantity || 0) * Number(item.cost || 0), 0);
      updatePurchaseReturnMutation.mutate({
        id: editingPurchase.id,
        data: {
          vendorId: editBill.partyType === "vendor" && editBill.partyId ? Number(editBill.partyId) : null,
          customerId: editBill.partyType === "customer" && editBill.partyId ? Number(editBill.partyId) : null,
          totalAmount: total,
          refundMethod: editRefundMethod,
          bankAccountId: editRefundMethod === "bank" && editBill.bankAccountId ? Number(editBill.bankAccountId) : null,
          notes: editBill.notes || null,
          items: editBill.items.map((item: any) => ({
            itemId: item.itemId,
            quantity: Number(item.quantity),
            cost: Number(item.cost),
          })),
        },
      });
      return;
    }

    if (!editBill.partyId) return;
    const total = editBill.items.reduce((sum: number, item: any) => sum + Number(item.quantity || 0) * Number(item.cost || 0), 0);
    const cashPaid = Number(editCashPaid || 0);
    const bankPaid = Number(editBankPaid || 0);
    const paid = cashPaid + bankPaid;
    if (!Number.isFinite(paid) || paid < 0 || paid > total) {
      toast({ title: "Paid amount must be between 0 and total bill", variant: "destructive" });
      return;
    }
    if (!Number.isFinite(bankPaid) || bankPaid < 0 || bankPaid > paid) {
      toast({ title: "Bank paid amount must be between 0 and total paid", variant: "destructive" });
      return;
    }
    if (bankPaid > 0 && !editBill.bankAccountId) {
      toast({ title: "Select a bank account for the bank payment", variant: "destructive" });
      return;
    }
    updatePurchaseMutation.mutate({
      id: editingPurchase.id,
      data: {
        date: editBill.date,
        vendorId: editBill.partyType === "vendor" ? Number(editBill.partyId) : null,
        customerId: editBill.partyType === "customer" ? Number(editBill.partyId) : null,
        paidAmount: paid,
        bankPaid,
        bankAccountId: bankPaid > 0 ? Number(editBill.bankAccountId) : null,
        notes: editBill.notes || null,
        items: editBill.items.map((item: any) => ({
          itemId: item.itemId,
          quantity: Number(item.quantity),
          cost: Number(item.cost),
          reorderLevel: item.reorderLevel ? Number(item.reorderLevel) : null,
          expiryDate: item.expiryDate || null,
        })),
      },
    });
  };

  const addItemToEditCart = () => {
    if (!selectedEditItem) return;
    const primaryQty = parseInt(editPrimaryQty) || 0;
    const secondaryQty = parseInt(editSecondaryQty) || 0;
    const totalQuantity = primaryQty * (selectedEditItem.unitsInPrimary || 1) + secondaryQty;
    if (totalQuantity <= 0) return;

    setEditBill((current: any) => {
      const existing = current.items.find((item: any) => item.itemId === selectedEditItem.id);
      if (existing) {
        const newQuantity = existing.quantity + totalQuantity;
        return {
          ...current,
          items: current.items.map((item: any) => item.itemId === selectedEditItem.id
            ? { ...item, quantity: newQuantity }
            : item),
        };
      }
      return {
        ...current,
        items: [...current.items, {
          itemId: selectedEditItem.id,
          itemName: selectedEditItem.name,
          quantity: totalQuantity,
          cost: Number(selectedEditItem.costPrice || 0),
          primaryUnit: selectedEditItem.primaryUnit || "unit",
          secondaryUnit: selectedEditItem.secondaryUnit || "piece",
          unitsInPrimary: selectedEditItem.unitsInPrimary || 1,
          reorderLevel: "",
          expiryDate: "",
        }],
      };
    });
    setSelectedEditItem(null);
    setEditItemSearch("");
    setEditPrimaryQty("0");
    setEditSecondaryQty("1");
  };

  const updateEditQuantity = (itemId: number, delta: number) => {
    setEditBill((current: any) => ({
      ...current,
      items: current.items.map((item: any) => item.itemId === itemId
        ? { ...item, quantity: Math.max(1, Number(item.quantity || 0) + delta) }
        : item),
    }));
  };

  const updateEditCost = (itemId: number, cost: number) => {
    setEditBill((current: any) => ({
      ...current,
      items: current.items.map((item: any) => item.itemId === itemId ? { ...item, cost } : item),
    }));
  };

  const removeEditItem = (index: number) => {
    if (editBill.items.length === 1) {
      toast({ title: "A purchase must contain at least one item", variant: "destructive" });
      return;
    }
    setEditBill((current: any) => ({ ...current, items: current.items.filter((_: any, itemIndex: number) => itemIndex !== index) }));
  };

  const editBillTotal = editBill?.items.reduce((sum: number, item: any) => sum + Number(item.quantity || 0) * Number(item.cost || 0), 0) || 0;
  const filteredEditItems = items.filter((item) => item.name.toLowerCase().includes(editItemSearch.toLowerCase()));
  const editCashPaidNum = Number(editCashPaid || 0);
  const editBankPaidNum = Number(editBankPaid || 0);
  const editTotalPaid = editCashPaidNum + editBankPaidNum;

  const handlePrint = () => {
    window.print();
  };

  const buildPurchaseReceipt = (purchase: any): ReceiptData => {
    const total = Number(purchase.totalAmount ?? purchase.total_amount ?? 0);
    const received = Number(purchase.paidAmount ?? purchase.paid_amount ?? 0);
    const party = purchase.vendor || purchase.customer;
    const isVendor = Boolean(purchase.vendor);
    const currentPendingBalance = Number(party?.pendingBalance ?? party?.pending_balance ?? 0);
    const previousBalance = currentPendingBalance - (total - received);
    const rawName = party?.name || purchase.vendorName || purchase.customerName;
    const isWalkIn = !rawName || rawName.toLowerCase() === "walk-in vendor" || rawName.toLowerCase() === "walk-in" || rawName.toLowerCase() === "walk-in customer";
    const displayName = isWalkIn ? "Walk-in" : rawName;
    const hasAccountLedger = Boolean(party && (previousBalance !== 0 || currentPendingBalance !== 0));
    return {
      companyName: companySettings?.companyName || companySettings?.company_name || "SUPER BAKERY",
      address: companySettings?.address,
      phone1: companySettings?.phone1,
      phone2: companySettings?.phone2,
      receiptSettings: companySettings,
      receiptNo: String(purchase.id),
      date: purchase.date ? new Date(purchase.date) : new Date(),
      customerName: displayName,
      customerPhone: isVendor ? (party?.contact || party?.phone) : party?.phone,
      partyAddress: party?.address,
      partyLabel: isVendor ? "Vendor" : "Customer",
      hasAccountLedger,
      items: (purchase.items || []).map((item: any) => ({
        name: item.item?.name || item.itemName || item.item_name || "Item",
        quantity: Number(item.quantity || 0),
        unitsInPrimary: item.item?.unitsInPrimary || item.item?.units_in_primary || 1,
        primaryUnit: item.item?.primaryUnit || item.item?.primary_unit || "unit",
        secondaryUnit: item.item?.secondaryUnit || item.item?.secondary_unit || "piece",
        rate: Number(item.cost ?? item.rate ?? 0),
        total: Number(item.total || 0),
      })),
      totalAmount: total,
      discount: 0,
      netBill: total,
      received,
      balance: total - received,
      previousBalance,
      totalPayable: currentPendingBalance,
    };
  };

  const handlePrintPurchase = async (purchase: any) => {
    const key = `${purchase._entryType || "purchase"}-${purchase.id}`;
    const actionKey = `print-${key}`;
    if (loadingReceiptAction === actionKey) return;
    setLoadingReceiptAction(actionKey);
    try {
      const fullPurchase = await fetchPurchaseDetail(purchase, { throwOnError: true });
      const mergedPurchase = { ...purchase, ...fullPurchase, items: fullPurchase.items || purchase.items || [] };
      setPreviewReceipt(buildPurchaseReceipt(mergedPurchase));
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

  const handleDownloadPurchasePDF = async (purchase: any) => {
    const key = `${purchase._entryType || "purchase"}-${purchase.id}`;
    const actionKey = `pdf-${key}`;
    if (loadingReceiptAction === actionKey) return;
    setLoadingReceiptAction(actionKey);
    try {
      const fullPurchase = await fetchPurchaseDetail(purchase, { throwOnError: true });
      const mergedPurchase = { ...purchase, ...fullPurchase, items: fullPurchase.items || purchase.items || [] };
      downloadReceiptPDF(buildPurchaseReceipt(mergedPurchase));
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
      <div className="flex items-center gap-3">
        <History className="h-8 w-8 text-primary" />
        <h1 className="text-3xl font-bold">Purchase History</h1>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1">
          <Label className="text-xs">Search Vendor / Customer</Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Vendor or customer name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 w-64"
            />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Start Date</Label>
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">End Date</Label>
          <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
        <Button 
          variant="outline" 
          onClick={() => refetch()} 
          disabled={isFetching}
          className="flex items-center gap-1.5"
          data-testid="button-refresh-purchases"
        >
          <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-4">
            <div className="p-3 bg-blue-100 rounded-full">
              <DollarSign className="h-5 w-5 text-blue-600" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Total Bill</p>
              <p className="text-xl font-bold">Rs. {totalBill.toFixed(2)}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-4">
            <div className="p-3 bg-green-100 rounded-full">
              <ShoppingCart className="h-5 w-5 text-green-600" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Total Paid</p>
              <p className="text-xl font-bold text-green-600">Rs. {totalPaid.toFixed(2)}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-4">
            <div className="p-3 bg-purple-100 rounded-full">
              <Tag className="h-5 w-5 text-purple-600" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Total Discounts</p>
              <p className="text-xl font-bold text-purple-600">Rs. {totalDiscounts.toFixed(2)}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Purchase Transactions</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-center py-8 text-muted-foreground">Loading purchases...</div>
          ) : filteredPurchases.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">No purchases for this period</div>
          ) : (
            <div className="border rounded-md overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Receipt #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Vendor / Customer</TableHead>
                    <TableHead>Payment</TableHead>
                    <TableHead className="text-right">Bill Amount</TableHead>
                    <TableHead className="text-right">Discounts</TableHead>
                    <TableHead className="text-right">Paid</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredPurchases.map((purchase: any) => {
                    const isReturn = purchase._entryType === "purchase_return";
                    const billAmt = Number(purchase.totalAmount ?? purchase.total_amount ?? 0);
                    const paidAmt = Number(purchase.paidAmount ?? purchase.paid_amount ?? 0);
                    const discountAmt = Number(purchase.discount ?? 0);
                    const bankPaid = Number(purchase.bankPaid ?? purchase.bank_paid ?? 0);
                    const cashPaid = Number(purchase.cashPaid ?? purchase.cash_paid ?? Math.max(0, paidAmt - bankPaid));
                    const paymentMethod = (purchase.paymentMethod || purchase.payment_method || (purchase.bankAccountId ? "bank" : "cash")).toLowerCase();
                    const matchedBank = purchase.bankAccount || purchase.bank_account || bankAccounts.find((b: any) => b.id === (purchase.bankAccountId || purchase.bank_account_id));
                    const bankName = matchedBank?.bankName || matchedBank?.bank_name || matchedBank?.name || "Bank";
                    const isUnpaid = paidAmt <= 0 || paymentMethod === "unpaid";
                    const isSplit = !isUnpaid && (paymentMethod === "split" || (bankPaid > 0 && cashPaid > 0));
                    const isBankOnly = !isUnpaid && !isSplit && (paymentMethod === "bank" || bankPaid > 0);
                    const rowKey = `${purchase._entryType || 'purchase'}-${purchase.id}`;
                    const isExpanded = Boolean(expandedPurchaseIds[rowKey]);
                    const purchaseItems = purchase.items || [];
                    return (
                      <Fragment key={rowKey}>
                        <TableRow key={rowKey} className={`hover:bg-muted/40 border-b ${isReturn ? "bg-red-50 border-l-4 border-red-500 hover:bg-red-100/50" : isExpanded ? "bg-muted/40" : ""}`}>
                          <TableCell className="font-mono font-bold text-primary whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => toggleExpandPurchase(rowKey, purchase)}
                              className="inline-flex items-center gap-1.5 hover:underline focus:outline-hidden text-left"
                              title="Click to view item & payment breakdown"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-4 w-4 shrink-0 text-primary transition-transform duration-200" />
                              ) : (
                                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200" />
                              )}
                              <span>{isReturn ? `Return #${purchase.id}` : `Receipt #${purchase.receiptNumber || purchase.id}`}</span>
                            </button>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {purchase.date ? format(new Date(purchase.date), "dd/MM/yyyy HH:mm") : "-"}
                            {isReturn && (
                              <span className="ml-2 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold bg-red-100 text-red-700">RETURN</span>
                            )}
                          </TableCell>
                          <TableCell className={`${isReturn ? "text-red-700 font-medium" : ""}`}>
                            {purchase.vendor ? (
                              <div className="flex items-center gap-1.5">
                                <span>{purchase.vendor.name}</span>
                                <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">Vendor</span>
                              </div>
                            ) : purchase.customer ? (
                              <div className="flex items-center gap-1.5">
                                <span>{purchase.customer.name}</span>
                                <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">Customer</span>
                              </div>
                            ) : (
                              <span>{purchase.vendorName || purchase.customerName || "Walk-in Vendor"}</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {isReturn ? (
                              <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold bg-red-100 text-red-700">RETURN</span>
                            ) : isSplit ? (
                              <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 whitespace-nowrap">
                                Cash+{bankName}
                              </span>
                            ) : isUnpaid ? (
                              <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300">
                                Unpaid
                              </span>
                            ) : (
                              <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${isBankOnly ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300' : 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300'}`}>
                                {isBankOnly ? bankName : 'Cash'}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className={`text-right font-medium ${isReturn ? "text-red-700" : ""}`}>
                            Rs. {billAmt.toFixed(2)}
                          </TableCell>
                          <TableCell className="text-right text-purple-600">
                            {discountAmt > 0 ? `Rs. ${discountAmt.toFixed(2)}` : "-"}
                          </TableCell>
                          <TableCell className="text-right text-green-600">
                            Rs. {paidAmt.toFixed(2)}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex gap-1 justify-end">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handlePrintPurchase(purchase)}
                                disabled={loadingReceiptAction === `print-${purchase._entryType || "purchase"}-${purchase.id}` || loadingReceiptAction === `pdf-${purchase._entryType || "purchase"}-${purchase.id}`}
                                data-testid={`button-view-purchase-${purchase.id}`}
                                className={isReturn ? "border-red-200 text-red-600 hover:text-red-700 hover:bg-red-50" : ""}
                              >
                                {loadingReceiptAction === `print-${purchase._entryType || "purchase"}-${purchase.id}` ? (
                                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                                ) : (
                                  <Printer className="h-3.5 w-3.5 mr-1" />
                                )}
                                View / Print
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleDownloadPurchasePDF(purchase)}
                                disabled={loadingReceiptAction === `print-${purchase._entryType || "purchase"}-${purchase.id}` || loadingReceiptAction === `pdf-${purchase._entryType || "purchase"}-${purchase.id}`}
                                data-testid={`button-pdf-purchase-${purchase.id}`}
                                title="Download PDF"
                              >
                                {loadingReceiptAction === `pdf-${purchase._entryType || "purchase"}-${purchase.id}` ? (
                                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                                ) : (
                                  <FileDown className="h-3.5 w-3.5 mr-1" />
                                )}
                                PDF
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openEditDialog(purchase)}
                                data-testid={`button-edit-purchase-${purchase.id}`}
                                title="Edit Purchase"
                                className={isReturn ? "border-red-200 text-red-600 hover:text-red-700 hover:bg-red-50" : ""}
                              >
                                <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setPurchaseToDelete(purchase)}
                                data-testid={`button-delete-purchase-${purchase.id}`}
                                title="Delete Purchase"
                                className="border-red-200 text-red-600 hover:text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5 mr-1" /> Delete
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                        {isExpanded && (
                          <TableRow className="bg-muted/20 hover:bg-muted/20 border-b">
                            <TableCell colSpan={8} className="py-2.5 px-4">
                              <div className="text-xs space-y-2 pl-5">
                                {/* Product items lines with numbering: 1. product name : quantity * cost = total */}
                                {purchaseItems.length === 0 ? (
                                  <div className="text-muted-foreground italic">No items recorded</div>
                                ) : (
                                  <div className="space-y-1">
                                    {purchaseItems.map((it: any, itemIdx: number) => {
                                      const itName = it.item?.name || it.itemName || it.item_name || "Product";
                                      const itQty = Number(it.quantity || 0);
                                      const itCost = Number(it.cost ?? it.rate ?? 0);
                                      const itTotal = Number(it.total ?? (itQty * itCost));
                                      return (
                                        <div key={it.id || itemIdx} className="font-mono text-foreground/90">
                                          <span className="text-muted-foreground font-semibold mr-1.5">{itemIdx + 1}.</span>
                                          <span className="font-semibold text-foreground">{itName}</span> : {itQty} * Rs. {itCost.toFixed(2)} = <span className="font-semibold">Rs. {itTotal.toFixed(2)}</span>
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
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t mt-4 text-xs text-muted-foreground">
                <div className="flex items-center gap-3">
                  <span>
                    Showing{" "}
                    <span className="font-medium text-foreground">
                      {purchasePagination.total === 0 ? 0 : (purchasePagination.page - 1) * purchasePagination.pageSize + 1}
                    </span>
                    –
                    <span className="font-medium text-foreground">
                      {Math.min(purchasePagination.page * purchasePagination.pageSize, purchasePagination.total)}
                    </span>{" "}
                    of <span className="font-medium text-foreground">{purchasePagination.total}</span> records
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
                    disabled={purchasePagination.page <= 1 || isFetching}
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
                  </Button>
                  <span className="font-medium text-foreground">
                    Page {purchasePagination.page} of {purchasePagination.totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => setPage((p) => Math.min(purchasePagination.totalPages, p + 1))}
                    disabled={purchasePagination.page >= purchasePagination.totalPages || isFetching}
                  >
                    Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delete Purchase Confirmation Dialog */}
      <Dialog open={!!purchaseToDelete} onOpenChange={(open) => !open && setPurchaseToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Delete</DialogTitle>
          </DialogHeader>
          <div className="py-2 text-sm text-muted-foreground">
            Are you sure you want to delete {purchaseToDelete?._entryType === "purchase_return" ? `Purchase Return #${purchaseToDelete?.id}` : `Purchase #${purchaseToDelete?.id}`}?
            This will reverse the inventory changes and restore vendor/customer/cash balances. This action cannot be undone.
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setPurchaseToDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => purchaseToDelete && deletePurchaseMutation.mutate(purchaseToDelete)}
              disabled={deletePurchaseMutation.isPending}
              data-testid="button-confirm-delete-purchase"
            >
              {deletePurchaseMutation.isPending ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Purchase Dialog */}
      <Dialog open={!!viewPurchase} onOpenChange={() => setViewPurchase(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Truck className="h-5 w-5" />
              Purchase #{viewPurchase?.id}
            </DialogTitle>
          </DialogHeader>
          {viewPurchase && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-muted-foreground">Date:</span>
                  <div className="font-medium">{format(new Date(viewPurchase.date), "dd MMM yyyy, HH:mm")}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Vendor / Customer:</span>
                  <div className="font-medium">{viewPurchase.vendor?.name || viewPurchase.customer?.name || viewPurchase.vendorName || viewPurchase.customerName || "Walk-in Vendor"}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Payment:</span>
                  <div className="font-medium">
                    {Number(viewPurchase.paidAmount ?? viewPurchase.paid_amount ?? 0) <= 0
                      ? "Unpaid"
                      : viewPurchase.bankAccountId
                        ? "Bank"
                        : "Cash"}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Status:</span>
                  <div className="font-medium">
                    {Number(viewPurchase.totalAmount ?? viewPurchase.total_amount ?? 0) <= Number(viewPurchase.paidAmount ?? viewPurchase.paid_amount ?? 0)
                      ? "Fully Paid"
                      : "Partially Paid"}
                  </div>
                </div>
              </div>

              <div className="border rounded-md overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted text-muted-foreground text-xs uppercase font-bold border-b">
                      <th className="text-left py-2 px-3">Item</th>
                      <th className="text-right py-2 px-3">Qty</th>
                      <th className="text-right py-2 px-3">Cost</th>
                      <th className="text-right py-2 px-3">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {viewPurchase.items?.map((item: any) => (
                      <tr key={item.id} className="border-b">
                        <td className="py-2 px-3">{item.item?.name || item.itemName || item.item_name || "Item"}</td>
                        <td className="py-2 px-3 text-right">{item.quantity}</td>
                        <td className="py-2 px-3 text-right">Rs. {Number(item.cost ?? item.rate ?? 0).toFixed(2)}</td>
                        <td className="py-2 px-3 text-right font-medium">Rs. {Number(item.total || 0).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-between items-center pt-2 border-t text-sm">
                <div className="space-y-1">
                  <div>Bill Amount: <span className="font-medium">Rs. {Number(viewPurchase.totalAmount ?? viewPurchase.total_amount ?? 0).toFixed(2)}</span></div>
                  <div className="text-purple-600">Discount: <span className="font-medium">Rs. {Number(viewPurchase.discount ?? 0).toFixed(2)}</span></div>
                  <div className="text-green-600">Paid: <span className="font-medium">Rs. {Number(viewPurchase.paidAmount ?? viewPurchase.paid_amount ?? 0).toFixed(2)}</span></div>
                  <div className="text-orange-600">Pending: <span className="font-medium">Rs. {Math.max(0, Number(viewPurchase.totalAmount ?? viewPurchase.total_amount ?? 0) - Number(viewPurchase.discount ?? 0) - Number(viewPurchase.paidAmount ?? viewPurchase.paid_amount ?? 0)).toFixed(2)}</span></div>
                </div>
                <Button onClick={handlePrint} variant="outline">
                  <Printer className="h-4 w-4 mr-2" /> Print
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Purchase Dialog */}
      <Dialog open={!!editingPurchase} onOpenChange={() => { setEditingPurchase(null); setEditBill(null); }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {editBill?.isReturn ? (
                <>
                  <RotateCcw className="h-5 w-5 text-red-600" />
                  <span>Edit Purchase Return #{editingPurchase?.id}</span>
                </>
              ) : (
                <>
                  <ShoppingCart className="h-5 w-5" />
                  <span>Edit Purchase #{editingPurchase?.id}</span>
                </>
              )}
            </DialogTitle>
          </DialogHeader>
          {editingPurchase && editBill && (
            <>
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="space-y-4">
                  <Card>
                    <CardHeader className="pb-2"><CardTitle className="text-sm">{editBill.isReturn ? "Add Return Item" : "Add Item"}</CardTitle></CardHeader>
                    <CardContent className="space-y-3">
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input placeholder="Search items..." value={editItemSearch} onChange={(event) => setEditItemSearch(event.target.value)} className="pl-9" />
                      </div>
                      {editItemSearch && filteredEditItems.length > 0 && !selectedEditItem && (
                        <div className="max-h-40 overflow-y-auto rounded-md border">
                          {filteredEditItems.slice(0, 5).map((item) => (
                            <button key={item.id} type="button" className="block w-full p-2 text-left text-sm hover:bg-accent" onClick={() => { setSelectedEditItem(item); setEditItemSearch(item.name); }}>
                              <div className="font-medium">{item.name}</div>
                              <div className="text-xs text-muted-foreground">Rs. {Number(item.costPrice || 0).toFixed(2)} | Stock: {item.stock}</div>
                            </button>
                          ))}
                        </div>
                      )}
                      {selectedEditItem && (
                        <div className="space-y-2 rounded-md bg-accent/50 p-3">
                          <div className="font-medium">{selectedEditItem.name}</div>
                          <div className="grid grid-cols-2 gap-2">
                            <div><Label className="text-xs">{selectedEditItem.primaryUnit || "Primary"}</Label><Input type="number" value={editPrimaryQty} onChange={(event) => setEditPrimaryQty(event.target.value)} /></div>
                            <div><Label className="text-xs">{selectedEditItem.secondaryUnit || "Secondary"}</Label><Input type="number" value={editSecondaryQty} onChange={(event) => setEditSecondaryQty(event.target.value)} /></div>
                          </div>
                          <Button size="sm" className="w-full" onClick={addItemToEditCart}><Plus className="mr-1 h-4 w-4" /> {editBill.isReturn ? "Add to Return" : "Add to Cart"}</Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="pb-2"><CardTitle className="text-sm">{editBill.isReturn ? "Refund & Party Details" : "Payment"}</CardTitle></CardHeader>
                    <CardContent className="space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <div><Label>Date</Label><Input type="date" value={editBill.date} onChange={(event) => setEditBill({ ...editBill, date: event.target.value })} /></div>
                        <div>
                          <Label>Vendor / Customer</Label>
                          <Select value={editBill.partyId ? `${editBill.partyType}:${editBill.partyId}` : "none"} onValueChange={(value) => {
                            if (value === "none") {
                              setEditBill({ ...editBill, partyType: "vendor", partyId: "" });
                              return;
                            }
                            const [partyType, partyId] = value.split(":");
                            setEditBill({ ...editBill, partyType, partyId });
                          }}>
                            <SelectTrigger><SelectValue placeholder="Select party" /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">None / Walk-in</SelectItem>
                              {vendors.map((vendor) => <SelectItem key={`vendor-${vendor.id}`} value={`vendor:${vendor.id}`}>Vendor — {vendor.name}</SelectItem>)}
                              {customers.map((customer) => <SelectItem key={`customer-${customer.id}`} value={`customer:${customer.id}`}>Customer — {customer.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {editBill.isReturn ? (
                        <>
                          <div>
                            <Label>Refund Method</Label>
                            <Select value={editRefundMethod} onValueChange={(value) => setEditRefundMethod(value)}>
                              <SelectTrigger><SelectValue placeholder="Refund Method" /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="credit">Vendor Credit (Balance Adjust)</SelectItem>
                                <SelectItem value="cash">Cash Refund</SelectItem>
                                <SelectItem value="bank">Bank Transfer</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>

                          {editRefundMethod === "bank" && (
                            <div>
                              <Label>Bank Account</Label>
                              <Select value={editBill.bankAccountId ? String(editBill.bankAccountId) : "none"} onValueChange={(value) => setEditBill({ ...editBill, bankAccountId: value === "none" ? "" : value })}>
                                <SelectTrigger><SelectValue placeholder="Select bank" /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">Select bank</SelectItem>
                                  {bankAccounts.map((bank) => <SelectItem key={bank.id} value={bank.id.toString()}>{bank.bankName}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </div>
                          )}

                          <div className="space-y-1 border-t pt-2 text-sm">
                            <div className="flex justify-between font-semibold text-red-600">
                              <span>Total Refund Amount:</span>
                              <span>Rs. {editBillTotal.toFixed(2)}</span>
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 gap-2">
                            <div><Label>Cash Paid</Label><Input type="number" min="0" step="0.01" value={editCashPaid} onChange={(event) => setEditCashPaid(event.target.value)} /></div>
                            <div><Label>Bank Paid</Label><Input type="number" min="0" step="0.01" value={editBankPaid} onChange={(event) => setEditBankPaid(event.target.value)} /></div>
                          </div>
                          {editBankPaidNum > 0 && (
                            <div>
                              <Label>Bank Account</Label>
                              <Select value={editBill.bankAccountId ? String(editBill.bankAccountId) : "none"} onValueChange={(value) => setEditBill({ ...editBill, bankAccountId: value === "none" ? "" : value })}>
                                <SelectTrigger><SelectValue placeholder="Select bank" /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">Select bank</SelectItem>
                                  {bankAccounts.map((bank) => <SelectItem key={bank.id} value={bank.id.toString()}>{bank.bankName}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </div>
                          )}
                          <div className="space-y-1 border-t pt-2 text-sm">
                            <div className="flex justify-between"><span>Total Bill:</span><span className="font-medium">Rs. {editBillTotal.toFixed(2)}</span></div>
                            <div className="flex justify-between text-green-600"><span>Total Paid:</span><span className="font-medium">Rs. {editTotalPaid.toFixed(2)}</span></div>
                            <div className="flex justify-between text-orange-600"><span>Remaining:</span><span className="font-medium">Rs. {(editBillTotal - editTotalPaid).toFixed(2)}</span></div>
                          </div>
                        </>
                      )}
                    </CardContent>
                  </Card>
                </div>

                <Card className="h-full">
                  <CardHeader className="pb-2"><CardTitle className="flex items-center justify-between text-sm"><span>{editBill.isReturn ? "Return Items" : "Cart Items"} ({editBill.items.length})</span><span className={editBill.isReturn ? "text-red-600 font-bold" : "text-primary"}>Rs. {editBillTotal.toFixed(2)}</span></CardTitle></CardHeader>
                  <CardContent>
                    <div className="max-h-96 space-y-2 overflow-y-auto">
                      {editBill.items.map((item: any, index: number) => {
                        const unitsInPrimary = Number(item.unitsInPrimary) || 1;
                        const primaryUnits = Math.floor(Number(item.quantity) / unitsInPrimary);
                        const secondaryUnits = Number(item.quantity) % unitsInPrimary;
                        const primaryUnit = item.primaryUnit || "unit";
                        const secondaryUnit = item.secondaryUnit || "piece";
                        const qtyDisplay = primaryUnits > 0 ? `${primaryUnits} ${primaryUnit}${secondaryUnits > 0 ? ` + ${secondaryUnits} ${secondaryUnit}` : ""}` : `${item.quantity} ${secondaryUnit}`;
                        return (
                          <div key={`${item.itemId}-${index}`} className="space-y-2 rounded-md border p-3">
                            <div className="flex items-start justify-between">
                              <div><div className="text-sm font-medium">{item.itemName}</div><div className="text-xs text-muted-foreground">{qtyDisplay}</div></div>
                              <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive" onClick={() => removeEditItem(index)}><Trash2 className="h-3 w-3" /></Button>
                            </div>
                            <div className="flex items-center gap-2">
                              <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => updateEditQuantity(item.itemId, -1)}><Minus className="h-3 w-3" /></Button>
                              <span className="w-16 text-center text-sm">{item.quantity}</span>
                              <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => updateEditQuantity(item.itemId, 1)}><Plus className="h-3 w-3" /></Button>
                              <Input type="number" min="0" step="0.01" value={item.cost} onChange={(event) => updateEditCost(item.itemId, Number(event.target.value) || 0)} className="h-7 flex-1 text-sm" />
                              <span className="w-20 text-right text-sm font-medium">Rs. {(Number(item.quantity) * Number(item.cost)).toFixed(2)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              </div>
              <div>
                <Label>Notes</Label>
                <Input value={editBill.notes} onChange={(event) => setEditBill({ ...editBill, notes: event.target.value })} placeholder="Optional notes" />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => { setEditingPurchase(null); setEditBill(null); }}>Cancel</Button>
                <Button onClick={handleSaveEdit} disabled={(editBill.isReturn ? updatePurchaseReturnMutation.isPending : updatePurchaseMutation.isPending) || editBill.items.length === 0} className={editBill.isReturn ? "bg-red-600 hover:bg-red-700 text-white" : ""}>
                  {(editBill.isReturn ? updatePurchaseReturnMutation.isPending : updatePurchaseMutation.isPending) ? "Saving..." : "Save Changes"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
      <ReceiptPreview data={previewReceipt} onClose={() => setPreviewReceipt(null)} />
    </div>
  );
}

