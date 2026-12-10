import { useState, useRef, useEffect, useMemo } from "react";
import { useMutation, useQuery, keepPreviousData } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Pencil, Search, Trash2, Building2, User, X, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { api } from "@shared/routes";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { type BankAccount, type Customer, type Vendor } from "@shared/schema";
import { ReceiptPreview } from "@/components/receipt-preview";
import type { ReceiptData, ReceiptSettings } from "@/lib/receipt-generator";

type FinanceMode = "receive" | "payment";
type PartyType = "customer" | "vendor";
type PartyTypeFilter = "all" | "customer" | "vendor";

interface UnifiedParty {
  id: number;
  type: PartyType;
  name: string;
  contact: string;
  pendingBalance: number;
  address?: string | null;
}

interface FinancePaymentPageProps {
  mode: FinanceMode;
}

interface PaymentHistoryEntry {
  id: number;
  date: string;
  isoDate?: string;
  amount: string | number;
  accountType: "cash" | "bank";
  paymentMethod?: string;
  bankAccountId: number | null;
  bank_account_id?: number | null;
  customerId?: number | null;
  customer_id?: number | null;
  vendorId?: number | null;
  vendor_id?: number | null;
  entityType?: "customer" | "vendor";
  entity_type?: "customer" | "vendor";
  name?: string | null;
  entityName?: string | null;
  notes?: string | null;
  description?: string | null;
}

async function requestPayment(url: string, options: RequestInit) {
  const response = await fetch(url, options);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || result.message || "Unable to process payment request");
  return result;
}

export function FinancePaymentPage({ mode }: FinancePaymentPageProps) {
  const isReceive = mode === "receive";
  const { toast } = useToast();
  const today = new Date();
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
  const todayString = today.toISOString().slice(0, 10);

  // Requirement 1 & 2: Party Selection & Keyboard Navigation
  const [selectedPartyType, setSelectedPartyType] = useState<PartyType>(isReceive ? "customer" : "vendor");
  const [selectedPartyId, setSelectedPartyId] = useState<number | null>(null);
  const [partyTypeFilter, setPartyTypeFilter] = useState<PartyTypeFilter>("all");
  const [partySearch, setPartySearch] = useState("");
  const [showPartyResults, setShowPartyResults] = useState(false);
  const [activePartyIndex, setActivePartyIndex] = useState(0);
  const partyDropdownRef = useRef<HTMLDivElement>(null);

  // Form State
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [bankAccountId, setBankAccountId] = useState("");
  const [remarks, setRemarks] = useState("");

  // History State & Keyboard Navigation
  const [startDate, setStartDate] = useState(monthStart);
  const [endDate, setEndDate] = useState(todayString);
  const [historyName, setHistoryName] = useState("");
  const [debouncedHistoryName, setDebouncedHistoryName] = useState("");
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(50);
  const [showHistoryNames, setShowHistoryNames] = useState(false);
  const [activeHistoryIndex, setActiveHistoryIndex] = useState(0);
  const historyDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedHistoryName(historyName.trim()), 300);
    return () => clearTimeout(t);
  }, [historyName]);

  useEffect(() => {
    setHistoryPage(1);
  }, [debouncedHistoryName, startDate, endDate, historyPageSize, mode]);

  // Edit / Delete State
  const [editingEntry, setEditingEntry] = useState<PaymentHistoryEntry | null>(null);
  const [entryToDelete, setEntryToDelete] = useState<PaymentHistoryEntry | null>(null);
  const [editPartyType, setEditPartyType] = useState<PartyType>("customer");
  const [editPartyId, setEditPartyId] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editPaymentMethod, setEditPaymentMethod] = useState<"cash" | "bank">("cash");
  const [editBankAccountId, setEditBankAccountId] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editRemarks, setEditRemarks] = useState("");
  const [receiptData, setReceiptData] = useState<ReceiptData | null>(null);

  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: [api.customers.list.path],
    queryFn: () => fetch(api.customers.list.path).then(async (response) => { if (!response.ok) return []; return response.json(); }),
  });
  const { data: vendors = [] } = useQuery<Vendor[]>({
    queryKey: [api.vendors.list.path],
    queryFn: () => fetch(api.vendors.list.path).then(async (response) => { if (!response.ok) return []; return response.json(); }),
  });
  const { data: bankAccounts = [] } = useQuery<BankAccount[]>({
    queryKey: [api.bankAccounts.list.path],
    queryFn: () => fetch(api.bankAccounts.list.path).then(async (response) => { if (!response.ok) return []; return response.json(); }),
  });
  const { data: companySettings } = useQuery<{
    companyName?: string;
    address?: string | null;
    phone1?: string | null;
    phone2?: string | null;
  } & Partial<ReceiptSettings>>({
    queryKey: ["/api/settings/company"],
    queryFn: () => fetch("/api/settings/company").then(async (response) => { if (!response.ok) return []; return response.json(); }),
  });

  // Build unified party lists (memoized)
  const unifiedCustomers: UnifiedParty[] = useMemo(
    () =>
      customers.map((c) => ({
        id: c.id,
        type: "customer",
        name: c.name,
        contact: c.phone || "",
        pendingBalance: Number(c.pendingBalance || 0),
        address: c.address,
      })),
    [customers]
  );

  const unifiedVendors: UnifiedParty[] = useMemo(
    () =>
      vendors.map((v) => ({
        id: v.id,
        type: "vendor",
        name: v.name,
        contact: v.contact || "",
        pendingBalance: Number(v.pendingBalance || 0),
        address: v.address,
      })),
    [vendors]
  );

  const allParties: UnifiedParty[] = useMemo(
    () => [...unifiedCustomers, ...unifiedVendors],
    [unifiedCustomers, unifiedVendors]
  );

  const selectedParty = useMemo(
    () => allParties.find((p) => p.type === selectedPartyType && p.id === selectedPartyId),
    [allParties, selectedPartyType, selectedPartyId]
  );

  // Accounting resulting balance:
  // Customer (Receivable): Receive reduces balance (-); Make Payment increases balance (+)
  // Vendor (Payable): Make Payment reduces balance (-); Receive (refund from vendor) increases balance (+)
  const amtNum = Number(amount) || 0;
  const resultingBalance = selectedParty
    ? (selectedParty.type === "customer"
        ? (isReceive ? selectedParty.pendingBalance - amtNum : selectedParty.pendingBalance + amtNum)
        : (isReceive ? selectedParty.pendingBalance + amtNum : selectedParty.pendingBalance - amtNum))
    : 0;

  // Filter parties for main selection dropdown (memoized)
  const filteredParties = useMemo(() => {
    const search = partySearch.toLowerCase().trim();
    return allParties.filter((party) => {
      if (partyTypeFilter !== "all" && party.type !== partyTypeFilter) {
        return false;
      }
      if (!search) return true;
      return (
        party.name.toLowerCase().includes(search) ||
        (party.contact && party.contact.toLowerCase().includes(search))
      );
    });
  }, [allParties, partyTypeFilter, partySearch]);

  // Filter parties for history filter dropdown (memoized)
  const filteredHistoryNames = useMemo(() => {
    const search = historyName.toLowerCase().trim();
    return allParties.filter((party) => {
      if (!search) return true;
      return (
        party.name.toLowerCase().includes(search) ||
        (party.contact && party.contact.toLowerCase().includes(search))
      );
    });
  }, [allParties, historyName]);

  // Keyboard scroll into view effects
  useEffect(() => {
    if (showPartyResults && partyDropdownRef.current) {
      const el = partyDropdownRef.current.querySelector(`[data-index="${activePartyIndex}"]`);
      if (el) {
        el.scrollIntoView({ block: "nearest" });
      }
    }
  }, [activePartyIndex, showPartyResults]);

  useEffect(() => {
    if (showHistoryNames && historyDropdownRef.current) {
      const el = historyDropdownRef.current.querySelector(`[data-index="${activeHistoryIndex}"]`);
      if (el) {
        el.scrollIntoView({ block: "nearest" });
      }
    }
  }, [activeHistoryIndex, showHistoryNames]);

  const historyType = isReceive ? "received" : "payment";
  const { data: historyPageData, isFetching: isFetchingHistory } = useQuery<{
    items: PaymentHistoryEntry[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
    summary: { totalRecords: number; totalAmount: number };
  }>({
    queryKey: [
      "/api/finance/payment-history/paginated",
      historyType,
      startDate,
      endDate,
      debouncedHistoryName,
      historyPage,
      historyPageSize,
    ],
    queryFn: async () => {
      const params = new URLSearchParams({
        type: historyType,
        page: String(historyPage),
        page_size: String(historyPageSize),
        startDate,
        endDate,
      });
      if (debouncedHistoryName) params.set("name", debouncedHistoryName);
      const response = await fetch(`/api/finance/payment-history/paginated?${params.toString()}`);
      if (!response.ok) {
        return {
          items: [],
          pagination: { page: 1, pageSize: historyPageSize, total: 0, totalPages: 1 },
          summary: { totalRecords: 0, totalAmount: 0 },
        };
      }
      return response.json();
    },
    placeholderData: keepPreviousData,
  });
  const history = historyPageData?.items ?? [];
  const historyPagination = historyPageData?.pagination ?? {
    page: historyPage,
    pageSize: historyPageSize,
    total: 0,
    totalPages: 1,
  };

  const invalidatePaymentQueries = () => {
    queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
    queryClient.invalidateQueries({ queryKey: ["/api/customers"] });
    queryClient.invalidateQueries({ queryKey: ["/api/customers/paginated"] });
    queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
    queryClient.invalidateQueries({ queryKey: ["/api/vendors"] });
    queryClient.invalidateQueries({ queryKey: ["/api/vendors/paginated"] });
    queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
    queryClient.invalidateQueries({ queryKey: ["/api/finance/payment-history"] });
    queryClient.invalidateQueries({ queryKey: ["/api/finance/payment-history/paginated"] });
    queryClient.invalidateQueries({ queryKey: ["/api/finance/overview"] });
    queryClient.invalidateQueries({ queryKey: ["/api/finance/statement"] });
  };

  const paymentMutation = useMutation({
    mutationFn: () => requestPayment("/api/finance/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode,
        entityType: selectedParty?.type,
        entityId: selectedParty?.id,
        amount: Number(amount),
        paymentMethod,
        bankAccountId: paymentMethod === "bank" ? Number(bankAccountId) : null,
        notes: remarks.trim() || null,
      }),
    }),
    onSuccess: (transaction) => {
      const previousBalance = selectedParty ? selectedParty.pendingBalance : 0;
      const paidAmount = Number(amount);
      const partyLabel = selectedParty?.type === "vendor" ? "Vendor" : "Customer";

      setReceiptData({
        companyName: companySettings?.companyName || "My Company",
        address: companySettings?.address || undefined,
        phone1: companySettings?.phone1 || undefined,
        phone2: companySettings?.phone2 || undefined,
        receiptSettings: companySettings,
        receiptNo: `${isReceive ? "REC" : "PAY"}-${String(transaction.id).padStart(6, "0")}`,
        date: new Date(transaction.date || Date.now()),
        customerName: selectedParty?.name || "Unknown",
        customerPhone: selectedParty?.contact || undefined,
        partyAddress: selectedParty?.address || undefined,
        partyLabel,
        receiptType: "finance",
        items: [],
        totalAmount: 0,
        discount: 0,
        netBill: 0,
        received: paidAmount,
        balance: resultingBalance,
        previousBalance,
        totalPayable: resultingBalance,
        totalPendingAmount: previousBalance,
        paidAmount,
        remainingAmount: resultingBalance,
      });
      invalidatePaymentQueries();
      setAmount("");
      setSelectedPartyId(null);
      setPartySearch("");
      setBankAccountId("");
      setRemarks("");
      toast({ title: isReceive ? `Payment received from ${selectedParty?.type || "party"}` : `Payment made to ${selectedParty?.type || "party"}` });
    },
    onError: (error: Error) => toast({ title: error.message, variant: "destructive" }),
  });

  const handleSubmit = () => {
    if (!selectedParty || !amount || Number(amount) <= 0) return;
    if (paymentMethod === "bank" && !bankAccountId) {
      toast({ title: "Choose a bank account for a bank payment", variant: "destructive" });
      return;
    }
    paymentMutation.mutate();
  };

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editingEntry) throw new Error("Payment record not found");
      return requestPayment(`/api/finance/payments/${editingEntry.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          entityType: editPartyType,
          entityId: Number(editPartyId),
          amount: Number(editAmount),
          paymentMethod: editPaymentMethod,
          bankAccountId: editPaymentMethod === "bank" ? Number(editBankAccountId) : null,
          paymentDate: editDate,
          notes: editRemarks.trim() || null,
        }),
      });
    },
    onSuccess: () => {
      invalidatePaymentQueries();
      setEditingEntry(null);
      toast({ title: "Payment updated successfully" });
    },
    onError: (error: Error) => toast({ title: error.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (entry: PaymentHistoryEntry) => {
      const entityType = entry.customerId || entry.customer_id ? "customer" : (entry.vendorId || entry.vendor_id ? "vendor" : (entry.entityType || (isReceive ? "customer" : "vendor")));
      return requestPayment(`/api/finance/payments/${entry.id}?entityType=${entityType}`, {
        method: "DELETE",
      });
    },
    onSuccess: async (_result, deletedEntry) => {
      queryClient.setQueriesData<PaymentHistoryEntry[]>(
        { queryKey: ["/api/finance/payment-history"] },
        (cachedHistory) => Array.isArray(cachedHistory)
          ? cachedHistory.filter((entry) => entry.id !== deletedEntry.id)
          : cachedHistory,
      );
      invalidatePaymentQueries();
      await queryClient.refetchQueries({
        queryKey: ["/api/finance/payment-history"],
        type: "active",
      });
      setEntryToDelete(null);
      toast({ title: "Payment deleted and balances restored" });
    },
    onError: (error: Error) => toast({ title: error.message, variant: "destructive" }),
  });

  const openEdit = (entry: any) => {
    setEditingEntry(entry);
    const isCust = Boolean(entry.customerId ?? entry.customer_id ?? (entry.entityType === "customer"));
    const partyType: PartyType = isCust ? "customer" : "vendor";
    const partyId = isCust
      ? (entry.customerId ?? entry.customer_id)
      : (entry.vendorId ?? entry.vendor_id);

    setEditPartyType(partyType);
    setEditPartyId(partyId != null ? String(partyId) : "");
    setEditAmount(String(entry.amount ?? ""));
    const isBank = (entry.accountType || entry.paymentMethod || "").toLowerCase() === "bank";
    setEditPaymentMethod(isBank ? "bank" : "cash");
    const bankId = entry.bankAccountId ?? entry.bank_account_id;
    setEditBankAccountId(bankId != null ? String(bankId) : "");
    setEditRemarks(entry.notes ?? entry.description ?? "");
    const parsedDate = new Date(entry.isoDate || entry.date);
    setEditDate(Number.isNaN(parsedDate.getTime()) ? "" : parsedDate.toISOString().slice(0, 10));
  };

  const submitEdit = () => {
    if (!editPartyId || !editAmount || Number(editAmount) <= 0 || !editDate) {
      toast({ title: "Choose a party, amount, and date", variant: "destructive" });
      return;
    }
    if (editPaymentMethod === "bank" && !editBankAccountId) {
      toast({ title: "Choose a bank account for a bank payment", variant: "destructive" });
      return;
    }
    updateMutation.mutate();
  };

  const selectParty = (party: UnifiedParty) => {
    setSelectedPartyType(party.type);
    setSelectedPartyId(party.id);
    setPartySearch(party.name);
    setShowPartyResults(false);
  };

  const styles = isReceive ? {
    card: "border-green-200",
    header: "bg-green-50/70 border-b border-green-100",
    title: "text-green-700",
    selection: "border-green-200 bg-green-50/50",
    button: "bg-green-600 hover:bg-green-700",
    amount: "text-green-600",
  } : {
    card: "border-blue-200",
    header: "bg-blue-50/70 border-b border-blue-100",
    title: "text-blue-700",
    selection: "border-blue-200 bg-blue-50/50",
    button: "bg-blue-600 hover:bg-blue-700",
    amount: "text-blue-600",
  };

  const historyLabel = isReceive ? "Received History" : "Payment History";
  const title = isReceive ? "Receive Payment" : "Make Payment";

  return (
    <div className="p-6 space-y-6">
      <h1 className="text-3xl font-bold">{title}</h1>

      <Card className={`max-w-3xl ${styles.card}`}>
        <CardHeader className={styles.header}>
          <CardTitle className={`flex items-center gap-2 ${styles.title}`}>
            {isReceive ? <ArrowDownLeft className="h-6 w-6" /> : <ArrowUpRight className="h-6 w-6" />}
            {isReceive ? "Receive Slab (Customers & Vendors)" : "Pay Slab (Customers & Vendors)"}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-6">
          {/* Party Type Filter Buttons & Search Input */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Search Party</Label>
              <div className="flex gap-1">
                <Button
                  type="button"
                  variant={partyTypeFilter === "all" ? "default" : "outline"}
                  size="sm"
                  className="h-7 text-xs px-2.5"
                  onClick={() => {
                    setPartyTypeFilter("all");
                    setActivePartyIndex(0);
                  }}
                >
                  All
                </Button>
                <Button
                  type="button"
                  variant={partyTypeFilter === "customer" ? "default" : "outline"}
                  size="sm"
                  className="h-7 text-xs px-2.5 flex items-center gap-1"
                  onClick={() => {
                    setPartyTypeFilter("customer");
                    setActivePartyIndex(0);
                  }}
                >
                  <User className="h-3 w-3" /> Customers
                </Button>
                <Button
                  type="button"
                  variant={partyTypeFilter === "vendor" ? "default" : "outline"}
                  size="sm"
                  className="h-7 text-xs px-2.5 flex items-center gap-1"
                  onClick={() => {
                    setPartyTypeFilter("vendor");
                    setActivePartyIndex(0);
                  }}
                >
                  <Building2 className="h-3 w-3" /> Vendors
                </Button>
              </div>
            </div>

            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={partySearch}
                placeholder="Search party by name or contact (press ↓/↑ to navigate)..."
                className="pl-9 pr-9"
                onFocus={() => setShowPartyResults(true)}
                onChange={(event) => {
                  setPartySearch(event.target.value);
                  setSelectedPartyId(null);
                  setShowPartyResults(true);
                  setActivePartyIndex(0);
                }}
                onKeyDown={(e) => {
                  const total = filteredParties.length;
                  if (!showPartyResults || total === 0) {
                    if (e.key === "ArrowDown") {
                      setShowPartyResults(true);
                    }
                    return;
                  }

                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActivePartyIndex((prev) => (prev + 1) % total);
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActivePartyIndex((prev) => (prev - 1 + total) % total);
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    const chosen = filteredParties[activePartyIndex];
                    if (chosen) {
                      selectParty(chosen);
                    }
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setShowPartyResults(false);
                  }
                }}
                onBlur={() => setTimeout(() => setShowPartyResults(false), 300)}
                data-testid={`input-search-${mode}-party`}
              />
              {partySearch && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setPartySearch("");
                    setSelectedPartyId(null);
                    setShowPartyResults(false);
                  }}
                  aria-label="Clear search"
                  data-testid={`button-clear-search-${mode}-party`}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}

              {showPartyResults && (
                <div
                  ref={partyDropdownRef}
                  className="absolute left-0 right-0 top-full z-[100] mt-1 max-h-60 overflow-y-auto rounded-md border bg-background shadow-xl"
                >
                  {filteredParties.length > 0 ? (
                    filteredParties.map((party, index) => {
                      const isHighlighted = index === activePartyIndex;
                      const isCust = party.type === "customer";
                      return (
                        <div
                          key={`${party.type}-${party.id}`}
                          data-index={index}
                          className={`w-full border-b p-3 text-left last:border-0 cursor-pointer transition-colors ${
                            isHighlighted ? "bg-accent text-accent-foreground font-medium" : "hover:bg-accent/50"
                          }`}
                          onPointerDown={(event) => event.preventDefault()}
                          onMouseEnter={() => setActivePartyIndex(index)}
                          onClick={() => selectParty(party)}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded ${
                                  isCust
                                    ? "bg-purple-100 text-purple-700 border border-purple-200"
                                    : "bg-blue-100 text-blue-700 border border-blue-200"
                                }`}
                              >
                                {isCust ? "Customer" : "Vendor"}
                              </span>
                              <span className="font-medium text-foreground">{party.name}</span>
                            </div>
                            <span className="text-xs font-semibold text-muted-foreground">
                              Balance: Rs. {party.pendingBalance.toFixed(2)}
                            </span>
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5 ml-1">
                            {party.contact || "No contact info"}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-3 text-sm text-muted-foreground">No matching parties found</div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Selected Party Summary Card */}
          {selectedParty && (
            <div className={`rounded-md border p-3.5 ${styles.selection}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-bold uppercase px-2 py-0.5 rounded ${
                      selectedParty.type === "customer"
                        ? "bg-purple-100 text-purple-800 border border-purple-200"
                        : "bg-blue-100 text-blue-800 border border-blue-200"
                    }`}
                  >
                    {selectedParty.type === "customer" ? "Customer" : "Vendor"}
                  </span>
                  <span className="font-bold text-base">{selectedParty.name}</span>
                  {selectedParty.contact && (
                    <span className="text-xs text-muted-foreground">({selectedParty.contact})</span>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs text-muted-foreground">Current Balance</div>
                  <div className="text-sm font-bold">
                    Rs. {selectedParty.pendingBalance.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Payment Method */}
          <div className="space-y-2">
            <Label>Payment Method</Label>
            <Select
              value={paymentMethod}
              onValueChange={(value) => {
                setPaymentMethod(value);
                if (value !== "bank") setBankAccountId("");
              }}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">Cash</SelectItem>
                <SelectItem value="bank">Bank Transfer</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Bank Account Selection */}
          {paymentMethod === "bank" && (
            <div className="space-y-2">
              <Label>Bank Account</Label>
              <Select value={bankAccountId} onValueChange={setBankAccountId}>
                <SelectTrigger><SelectValue placeholder="Select a bank account" /></SelectTrigger>
                <SelectContent>
                  {bankAccounts.map((account) => (
                    <SelectItem key={account.id} value={String(account.id)}>
                      {account.bankName} · {account.accountNumber}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {bankAccounts.length === 0 && (
                <p className="text-sm text-destructive">Add a bank account before recording a bank payment.</p>
              )}
            </div>
          )}

          {/* Amount */}
          <div className="space-y-2">
            <Label>Amount {isReceive ? "to Receive" : "to Pay"}</Label>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
            />
          </div>

          {/* Remarks */}
          <div className="space-y-2">
            <Label>Remarks <span className="text-muted-foreground">(optional)</span></Label>
            <Textarea
              value={remarks}
              onChange={(event) => setRemarks(event.target.value)}
              placeholder="Add payment details or a reference..."
              maxLength={1000}
              className="min-h-20 resize-y"
              data-testid={`input-${mode}-remarks`}
            />
          </div>

          {/* Resulting Balance Calculation */}
          {selectedParty && (
            <div className="rounded-md bg-muted/50 p-3 text-sm">
              <div className="flex justify-between">
                <span>
                  {resultingBalance < 0
                    ? (selectedParty.type === "customer" ? "Customer Advance / Credit" : "Vendor Advance / Credit")
                    : "Remaining Balance"}
                </span>
                <span className={`font-bold ${resultingBalance < 0 ? "text-emerald-600" : "text-primary"}`}>
                  Rs. {Math.abs(resultingBalance).toFixed(2)}
                </span>
              </div>
              {resultingBalance < 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  This extra amount will be saved as {selectedParty.type} advance/credit.
                </p>
              )}
            </div>
          )}

          <Button
            className={`w-full h-12 text-lg ${styles.button}`}
            onClick={handleSubmit}
            disabled={!selectedParty || !amount || Number(amount) <= 0 || (paymentMethod === "bank" && !bankAccountId) || paymentMutation.isPending}
            data-testid={`button-confirm-${mode}`}
          >
            {isReceive
              ? `Confirm Receipt${selectedParty ? ` from ${selectedParty.type}` : ""}`
              : `Confirm Payment${selectedParty ? ` to ${selectedParty.type}` : ""}`}
          </Button>
        </CardContent>
      </Card>

      {/* Payment History Section */}
      <Card>
        <CardHeader><CardTitle className={styles.title}>{historyLabel}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative md:col-span-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={historyName}
                onChange={(event) => {
                  setHistoryName(event.target.value);
                  setShowHistoryNames(true);
                  setActiveHistoryIndex(0);
                }}
                onFocus={() => setShowHistoryNames(true)}
                onKeyDown={(e) => {
                  const total = filteredHistoryNames.length;
                  if (!showHistoryNames || total === 0) {
                    if (e.key === "ArrowDown") setShowHistoryNames(true);
                    return;
                  }
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveHistoryIndex((prev) => (prev + 1) % total);
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveHistoryIndex((prev) => (prev - 1 + total) % total);
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    const chosen = filteredHistoryNames[activeHistoryIndex];
                    if (chosen) {
                      setHistoryName(chosen.name);
                      setShowHistoryNames(false);
                    }
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setShowHistoryNames(false);
                  }
                }}
                onBlur={() => setTimeout(() => setShowHistoryNames(false), 300)}
                placeholder="Search party by name or contact (press ↓/↑)..."
                className="pl-9"
                data-testid={`input-filter-${mode}-name`}
              />
              {showHistoryNames && (
                <div
                  ref={historyDropdownRef}
                  className="absolute left-0 right-0 top-full z-[100] mt-1 max-h-60 overflow-y-auto rounded-md border bg-background shadow-xl"
                >
                  {filteredHistoryNames.length > 0 ? (
                    filteredHistoryNames.map((party, index) => {
                      const isHighlighted = index === activeHistoryIndex;
                      const isCust = party.type === "customer";
                      return (
                        <div
                          key={`hist-${party.type}-${party.id}`}
                          data-index={index}
                          className={`w-full border-b p-3 text-left last:border-0 cursor-pointer transition-colors ${
                            isHighlighted ? "bg-accent text-accent-foreground font-medium" : "hover:bg-accent/50"
                          }`}
                          onPointerDown={(event) => event.preventDefault()}
                          onMouseEnter={() => setActiveHistoryIndex(index)}
                          onClick={() => {
                            setHistoryName(party.name);
                            setShowHistoryNames(false);
                          }}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded ${
                                  isCust ? "bg-purple-100 text-purple-700" : "bg-blue-100 text-blue-700"
                                }`}
                              >
                                {isCust ? "Customer" : "Vendor"}
                              </span>
                              <span className="font-medium">{party.name}</span>
                            </div>
                            <span className="text-xs text-muted-foreground">{party.contact || ""}</span>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-3 text-sm text-muted-foreground">No parties found</div>
                  )}
                </div>
              )}
            </div>
            <Input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} aria-label={`${historyLabel} start date`} />
            <Input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} aria-label={`${historyLabel} end date`} />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="p-2">Date</th>
                  <th className="p-2">Type</th>
                  <th className="p-2">Party</th>
                  <th className="p-2">Method</th>
                  <th className="p-2">Remarks</th>
                  <th className="p-2 text-right">Amount</th>
                  <th className="p-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-4 text-center text-muted-foreground">
                      No {isReceive ? "received payments" : "vendor/customer payments"} found
                    </td>
                  </tr>
                ) : (
                  history.map((entry: any) => {
                    const isCust = Boolean(entry.customerId ?? entry.customer_id ?? (entry.entityType === "customer"));
                    return (
                      <tr key={entry.id} className="border-b last:border-0 hover:bg-muted/40">
                        <td className="p-2 whitespace-nowrap">
                          {new Date(entry.isoDate || entry.date).toLocaleDateString()}
                        </td>
                        <td className="p-2">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                              isCust ? "bg-purple-100 text-purple-800" : "bg-blue-100 text-blue-800"
                            }`}
                          >
                            {isCust ? "Customer" : "Vendor"}
                          </span>
                        </td>
                        <td className="p-2 font-medium">
                          {entry.name || entry.entityName || `Unknown party`}
                        </td>
                        <td className="p-2">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                              (entry.accountType === "bank" || entry.paymentMethod === "bank")
                                ? "bg-purple-100 text-purple-800"
                                : "bg-gray-100 text-gray-800"
                            }`}
                          >
                            {(entry.accountType === "bank" || entry.paymentMethod === "bank") ? "Bank" : "Cash"}
                          </span>
                        </td>
                        <td className="p-2 max-w-64 truncate text-muted-foreground" title={entry.notes || entry.description || ""}>
                          {entry.notes || "-"}
                        </td>
                        <td className={`p-2 text-right font-medium ${styles.amount}`}>
                          Rs. {Number(entry.amount || 0).toFixed(2)}
                        </td>
                        <td className="p-2">
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEdit(entry)}
                              data-testid={`button-edit-${mode}-payment-${entry.id}`}
                            >
                              <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                            </Button>
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => setEntryToDelete(entry)}
                              data-testid={`button-delete-${mode}-payment-${entry.id}`}
                            >
                              <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t mt-4 text-xs text-muted-foreground">
            <div className="flex items-center gap-3">
              <span>
                Showing{" "}
                <span className="font-medium text-foreground">
                  {historyPagination.total === 0 ? 0 : (historyPagination.page - 1) * historyPagination.pageSize + 1}
                </span>
                –
                <span className="font-medium text-foreground">
                  {Math.min(historyPagination.page * historyPagination.pageSize, historyPagination.total)}
                </span>{" "}
                of <span className="font-medium text-foreground">{historyPagination.total}</span> entries
              </span>
              <Select value={String(historyPageSize)} onValueChange={(v) => setHistoryPageSize(Number(v))}>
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
                onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                disabled={historyPagination.page <= 1 || isFetchingHistory}
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
              </Button>
              <span className="font-medium text-foreground">
                Page {historyPagination.page} of {historyPagination.totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => setHistoryPage((p) => Math.min(historyPagination.totalPages, p + 1))}
                disabled={historyPagination.page >= historyPagination.totalPages || isFetchingHistory}
              >
                Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Edit Payment Dialog */}
      <Dialog
        open={Boolean(editingEntry)}
        onOpenChange={(open) => !open && !updateMutation.isPending && setEditingEntry(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit {isReceive ? "Received Payment" : "Payment"}</DialogTitle>
            <DialogDescription>
              Update the party, amount, payment method, account, or date. Balances and the finance ledger will be adjusted automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Party Type</Label>
              <Select
                value={editPartyType}
                onValueChange={(val: PartyType) => {
                  setEditPartyType(val);
                  setEditPartyId("");
                }}
                disabled={updateMutation.isPending}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="customer">Customer</SelectItem>
                  <SelectItem value="vendor">Vendor</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>{editPartyType === "customer" ? "Customer" : "Vendor"}</Label>
              <Select value={editPartyId} onValueChange={setEditPartyId} disabled={updateMutation.isPending}>
                <SelectTrigger>
                  <SelectValue placeholder={`Select ${editPartyType}`} />
                </SelectTrigger>
                <SelectContent>
                  {(editPartyType === "customer" ? customers : vendors).map((party) => (
                    <SelectItem key={party.id} value={String(party.id)}>
                      {party.name} · Balance: Rs. {Number(party.pendingBalance).toFixed(2)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Amount</Label>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={editAmount}
                onChange={(event) => setEditAmount(event.target.value)}
                disabled={updateMutation.isPending}
              />
            </div>

            <div className="space-y-2">
              <Label>Payment Method</Label>
              <Select
                value={editPaymentMethod}
                onValueChange={(value: "cash" | "bank") => {
                  setEditPaymentMethod(value);
                  if (value !== "bank") setEditBankAccountId("");
                }}
                disabled={updateMutation.isPending}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="bank">Bank Transfer</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {editPaymentMethod === "bank" && (
              <div className="space-y-2">
                <Label>Bank Account</Label>
                <Select
                  value={editBankAccountId}
                  onValueChange={setEditBankAccountId}
                  disabled={updateMutation.isPending}
                >
                  <SelectTrigger><SelectValue placeholder="Select a bank account" /></SelectTrigger>
                  <SelectContent>
                    {bankAccounts.map((account) => (
                      <SelectItem key={account.id} value={String(account.id)}>
                        {account.bankName} · {account.accountNumber}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <Label>Date</Label>
              <Input
                type="date"
                value={editDate}
                onChange={(event) => setEditDate(event.target.value)}
                disabled={updateMutation.isPending}
              />
            </div>

            <div className="space-y-2">
              <Label>Remarks <span className="text-muted-foreground">(optional)</span></Label>
              <Textarea
                value={editRemarks}
                onChange={(event) => setEditRemarks(event.target.value)}
                maxLength={1000}
                disabled={updateMutation.isPending}
                className="min-h-20 resize-y"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingEntry(null)} disabled={updateMutation.isPending}>
              Cancel
            </Button>
            <Button className={styles.button} onClick={submitEdit} disabled={updateMutation.isPending}>
              {updateMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Alert Dialog */}
      <AlertDialog
        open={Boolean(entryToDelete)}
        onOpenChange={(open) => !open && !deleteMutation.isPending && setEntryToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>⚠️ Delete this payment?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the payment and restores the party's balance and the associated cash/bank balance. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => entryToDelete && deleteMutation.mutate(entryToDelete)}
              disabled={deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete Payment"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ReceiptPreview data={receiptData} onClose={() => setReceiptData(null)} />
    </div>
  );
}
