import { useState, useRef, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { api } from "@shared/routes";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Plus, Minus, Trash2, Printer, FileDown, Search, MapPin, Phone, User, ScanLine, RotateCcw, Archive, FolderOpen, RefreshCw } from "lucide-react";
import { type Item, type Customer, type BankAccount, type Vendor } from "@shared/schema";
import { CameraScanner } from "@/components/camera-scanner";
import { transliterateText } from "@/lib/urdu-transliteration";
import { filterAndSortItems } from "@/lib/item-search";
import { ReceiptPreview } from "@/components/receipt-preview";
import { type ReceiptData, type ReceiptSettings } from "@/lib/receipt-generator";

interface CartItem {
  itemId: number;
  itemName: string;
  itemNameUrdu?: string;
  quantity: number; // in secondary units
  rate: number; // per secondary unit
  total: number;
  primaryUnit: string;
  secondaryUnit: string;
  unitsInPrimary: number;
  costPrice: number;
  lastSalePrice?: number;
}

interface CompanySettings extends Partial<ReceiptSettings> {
  companyName?: string;
  address?: string;
  phone1?: string;
  phone2?: string;
  printerType?: string;
}

interface HeldSale {
  id: number;
  customerId: number | null;
  vendorId: number | null;
  bankAccountId: number | null;
  paymentMethod: "cash" | "bank";
  cashPaid: string | number;
  bankPaid: string | number;
  isReturnMode: boolean;
  returnNotes: string | null;
  cartData: string;
  totalAmount: string | number;
  discount?: string | number;
  createdAt: string;
  customer?: Customer | null;
  vendor?: Vendor | null;
}

const EMPTY_ITEMS: Item[] = [];

const getDateInputValue = (value?: string | Date | null) => {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const formatLastVisit = (value?: string | Date | null) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const extractErrorMessage = (body: any, fallback: string): string => {
  if (!body) return fallback;
  if (typeof body.detail === "string") return body.detail;
  if (Array.isArray(body.detail) && body.detail.length > 0) {
    return body.detail.map((d: any) => d.msg || (typeof d === "string" ? d : JSON.stringify(d))).join(", ");
  }
  if (typeof body.message === "string") return body.message;
  return fallback;
};

interface DashboardProps {
  editSaleIdOverride?: number | null;
  editReturnIdOverride?: number | null;
}

export default function Dashboard({ editSaleIdOverride = null, editReturnIdOverride = null }: DashboardProps) {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const searchParams = new URLSearchParams(window.location.search);
  const editSaleId = editSaleIdOverride ?? (Number(searchParams.get("edit")) || null);
  const editReturnId = editReturnIdOverride ?? (Number(searchParams.get("editReturn")) || null);
  const isEditMode = !!editSaleId;
  const isEditReturnMode = !!editReturnId;
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [partySearchTerm, setPartySearchTerm] = useState("");
  const [customPartyName, setCustomPartyName] = useState("");
  const [showPartyDropdown, setShowPartyDropdown] = useState(false);
  const partyContainerRef = useRef<HTMLDivElement>(null);
  const [saleDate, setSaleDate] = useState(() => getDateInputValue());
  const [primaryQty, setPrimaryQty] = useState("0");
  const [secondaryQty, setSecondaryQty] = useState("1");
  const [selectedPartyId, setSelectedPartyId] = useState<number | null>(null);
  const [selectedPartyType, setSelectedPartyType] = useState<"customer" | "vendor" | null>(null);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [selectedBankId, setSelectedBankId] = useState<number | null>(null);
  const [selectedItem, setSelectedItem] = useState<Item | null>(null);
  const [customItemRate, setCustomItemRate] = useState<number | null>(null);
  const [rateInput, setRateInput] = useState("");
  const [cashPaid, setCashPaid] = useState("0");
  const [bankPaid, setBankPaid] = useState("0");
  const [discount, setDiscount] = useState<string>("0");
  const [lastSalePrices, setLastSalePrices] = useState<Record<number, number | null>>({});
  const [showBuyPrice, setShowBuyPrice] = useState(false);
  const [receiptNumber, setReceiptNumber] = useState("");
  const [previewReceipt, setPreviewReceipt] = useState<ReceiptData | null>(null);
  const navigateToHistoryAfterReceiptRef = useRef(false);
  const [activePartyIndex, setActivePartyIndex] = useState(0);
  const [activeItemIndex, setActiveItemIndex] = useState(0);
  const partyDropdownRef = useRef<HTMLDivElement>(null);
  const [isReturnMode, setIsReturnMode] = useState(false);
  const [returnNotes, setReturnNotes] = useState("");
  const [showHeldBills, setShowHeldBills] = useState(false);
  const itemDropdownRef = useRef<HTMLDivElement>(null);
  const loadedEditSaleId = useRef<number | null>(null);
  const cartScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (showPartyDropdown && partyDropdownRef.current) {
      const el = partyDropdownRef.current.querySelector(`[data-index="${activePartyIndex}"]`);
      if (el) el.scrollIntoView({ block: "nearest" });
    }
  }, [activePartyIndex, showPartyDropdown]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (partyContainerRef.current && !partyContainerRef.current.contains(e.target as Node)) {
        setShowPartyDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (searchTerm && itemDropdownRef.current) {
      const el = itemDropdownRef.current.querySelector(`[data-index="${activeItemIndex}"]`);
      if (el) el.scrollIntoView({ block: "nearest" });
    }
  }, [activeItemIndex, searchTerm]);

  const primaryQtyRef = useRef<HTMLInputElement>(null);
  const secondaryQtyRef = useRef<HTMLInputElement>(null);
  const rateInputRef = useRef<HTMLInputElement>(null);
  const addToCartBtnRef = useRef<HTMLButtonElement>(null);
  const itemSearchRef = useRef<HTMLInputElement>(null);

  const scrollCartToTop = () => {
    requestAnimationFrame(() => {
      if (cartScrollRef.current) {
        cartScrollRef.current.scrollTop = 0;
      }
    });
  };

  useEffect(() => {
    const handleF2 = (event: KeyboardEvent) => {
      if (event.key === "F2") {
        event.preventDefault();
        itemSearchRef.current?.focus();
        itemSearchRef.current?.select();
      }
    };

    window.addEventListener("keydown", handleF2);
    return () => window.removeEventListener("keydown", handleF2);
  }, []);

  const { data: items = EMPTY_ITEMS } = useQuery<Item[]>({
    queryKey: [api.items.list.path],
    queryFn: () => fetch(api.items.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });

  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: [api.customers.list.path],
    queryFn: () => fetch(api.customers.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const { data: vendors = [] } = useQuery<Vendor[]>({
    queryKey: [api.vendors.list.path],
    queryFn: () => fetch(api.vendors.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const { data: bankAccounts = [] } = useQuery<BankAccount[]>({
    queryKey: [api.bankAccounts.list.path],
    queryFn: async () => {
      const response = await fetch(api.bankAccounts.list.path);
      if (!response.ok) return [];
      const data = await response.json();
      return Array.isArray(data) ? data : [];
    },
  });

  useEffect(() => {
    if (!isEditMode && !selectedBankId && bankAccounts.length > 0) {
      setSelectedBankId(bankAccounts[0].id);
    }
  }, [bankAccounts, selectedBankId, isEditMode]);

  const { data: heldSales = [] } = useQuery<HeldSale[]>({
    queryKey: ["/api/held-sales"],
    queryFn: async () => {
      const response = await fetch("/api/held-sales");
      if (!response.ok) throw new Error("Unable to load held bills");
      return response.json();
    },
    enabled: !isEditMode,
  });

  const { data: companySettings } = useQuery<CompanySettings>({
    queryKey: ["/api/settings/company"],
  });

  const { data: editSale, isLoading: isLoadingEditSale } = useQuery<any>({
    queryKey: ["/api/sales", editSaleId],
    queryFn: () => fetch(`/api/sales/${editSaleId}`).then(async (response) => {
      if (!response.ok) throw new Error("Unable to load sale");
      return response.json();
    }),
    enabled: isEditMode,
  });

  const { data: editReturn, isLoading: isLoadingEditReturn } = useQuery<any>({
    queryKey: ["/api/sale-returns", editReturnId],
    queryFn: () => fetch(`/api/sale-returns/${editReturnId}`).then(async (response) => {
      if (!response.ok) throw new Error("Unable to load sale return");
      return response.json();
    }),
    enabled: isEditReturnMode,
  });

  useEffect(() => {
    if (!editSale || loadedEditSaleId.current === editSale.id) return;
    loadedEditSaleId.current = editSale.id;
    setSaleDate(getDateInputValue(editSale.date));
    setSelectedPartyId(editSale.customerId || editSale.vendorId || null);
    setSelectedPartyType(editSale.customerId ? "customer" : editSale.vendorId ? "vendor" : null);
    const savedBankPaid = Number(editSale.bankPaid || 0);
    setCashPaid(Math.max(0, Number(editSale.paidAmount || 0) - savedBankPaid).toString());
    setBankPaid(savedBankPaid.toString());
    setDiscount(String(editSale.discount || 0));
    setSelectedBankId(editSale.bankAccountId || null);
    setPaymentMethod(savedBankPaid > 0 ? "bank" : "cash");
    setSelectedItem(null);
    setSearchTerm("");
    setPrimaryQty("0");
    setSecondaryQty("1");
    // Consolidate items defensively by product itemId so products never duplicate or double
    const consolidatedMap = new Map<number, CartItem>();
    for (const saleItem of editSale.items || []) {
      const rawItemId = saleItem.itemId ?? saleItem.item_id ?? saleItem.item?.id;
      if (!rawItemId) continue;
      const itemId = Number(rawItemId);
      const qty = Number(saleItem.quantity || 0);
      const rate = Number(saleItem.rate || 0);
      const lineTotal = Number(saleItem.total || (qty * rate));
      if (consolidatedMap.has(itemId)) {
        const existing = consolidatedMap.get(itemId)!;
        existing.quantity += qty;
        existing.total = Math.round(existing.quantity * existing.rate * 100) / 100;
      } else {
        consolidatedMap.set(itemId, {
          itemId,
          itemName: saleItem.item?.name || saleItem.itemName || saleItem.item_name || `Item #${itemId}`,
          itemNameUrdu: saleItem.item?.nameUrdu || saleItem.item?.name_urdu || saleItem.itemNameUrdu || saleItem.name_urdu || saleItem.nameUrdu,
          quantity: qty,
          rate: rate,
          total: lineTotal,
          primaryUnit: saleItem.item?.primaryUnit || "unit",
          secondaryUnit: saleItem.item?.secondaryUnit || "piece",
          unitsInPrimary: saleItem.item?.unitsInPrimary || 1,
          costPrice: Number(saleItem.cost || saleItem.item?.costPrice || 0),
        });
      }
    }
    setCartItems(Array.from(consolidatedMap.values()));
  }, [editSale]);

  useEffect(() => {
    if (!editReturn || loadedEditSaleId.current === editReturn.id) return;
    loadedEditSaleId.current = editReturn.id;
    setIsReturnMode(true);
    setSaleDate(getDateInputValue(editReturn.date));
    setSelectedPartyId(editReturn.customerId || editReturn.vendorId || null);
    setSelectedPartyType(editReturn.customerId ? "customer" : editReturn.vendorId ? "vendor" : null);
    setSelectedBankId(editReturn.bankAccountId || null);
    setReturnNotes(editReturn.notes || "");
    setCashPaid(String(editReturn.cashPaid || editReturn.cash_paid || 0));
    setBankPaid(String(editReturn.bankPaid || editReturn.bank_paid || 0));
    setDiscount("0");
    setSelectedItem(null);
    setSearchTerm("");
    setPrimaryQty("0");
    setSecondaryQty("1");

    const consolidatedMap = new Map<number, CartItem>();
    for (const returnItem of editReturn.items || []) {
      const rawItemId = returnItem.itemId ?? returnItem.item_id ?? returnItem.item?.id;
      if (!rawItemId) continue;
      const itemId = Number(rawItemId);
      const itm = items.find(i => i.id === itemId);
      const qty = Number(returnItem.quantity || 0);
      const rate = Number(returnItem.rate || returnItem.cost || 0);
      const lineTotal = Number(returnItem.total || (qty * rate));
      const unitsInPrimary = Number(itm?.unitsInPrimary || (itm as any)?.units_in_primary || 1) || 1;

      if (consolidatedMap.has(itemId)) {
        const existing = consolidatedMap.get(itemId)!;
        existing.quantity += qty;
        existing.total = Math.round(existing.quantity * existing.rate * 100) / 100;
      } else {
        consolidatedMap.set(itemId, {
          itemId,
          itemName: returnItem.item?.name || returnItem.itemName || returnItem.item_name || itm?.name || `Item #${itemId}`,
          itemNameUrdu: returnItem.item?.nameUrdu || returnItem.item?.name_urdu || returnItem.itemNameUrdu || itm?.nameUrdu || (itm as any)?.name_urdu,
          quantity: qty,
          rate: rate,
          total: lineTotal,
          primaryUnit: itm?.primaryUnit || (itm as any)?.primary_unit || "unit",
          secondaryUnit: itm?.secondaryUnit || (itm as any)?.secondary_unit || "piece",
          unitsInPrimary,
          costPrice: Number(itm?.costPrice || 0),
        });
      }
    }
    setCartItems(Array.from(consolidatedMap.values()));
  }, [editReturn, items]);

  const receiptDataRef = useRef<{ items: CartItem[], customer: any, partyType: "customer" | "vendor" | null, customCustomerName?: string, discount?: number, cashPaid: number, bankPaid: number, bankName?: string, receiptNumber?: string } | null>(null);

  const buildSaleReceipt = (savedId?: number): ReceiptData | null => {
    const receipt = receiptDataRef.current;
    if (!receipt) return null;
    const billTotal = receipt.items.reduce((sum, item) => sum + item.total, 0);
    const disc = receipt.discount || 0;
    const net = Math.max(0, billTotal - disc);
    const previousBalance = Number(receipt.customer?.pendingBalance) || 0;
    const received = receipt.cashPaid + receipt.bankPaid;
    const isVendor = receipt.partyType === "vendor";
    const resolvedName = receipt.customer?.name || receipt.customCustomerName || (isVendor ? "Walk-in Vendor" : "Walk-in");
    const hasAccountLedger = Boolean(receipt.customer && (previousBalance !== 0 || (net - received) !== 0));
    const now = new Date();
    const [sy, sm, sd] = (saleDate || "").split("-").map(Number);
    const receiptDate = sy && sm && sd
      ? new Date(sy, sm - 1, sd, now.getHours(), now.getMinutes(), now.getSeconds())
      : now;
    return {
      companyName: companySettings?.companyName || (companySettings as any)?.company_name || "SUPER BAKERY",
      address: companySettings?.address,
      phone1: companySettings?.phone1,
      phone2: companySettings?.phone2,
      receiptSettings: companySettings,
      receiptNo: savedId ? String(savedId) : receipt.receiptNumber || "SALE",
      date: receiptDate,
      customerName: resolvedName,
      customerPhone: isVendor ? receipt.customer?.contact : receipt.customer?.phone,
      partyAddress: receipt.customer?.address,
      partyLabel: isVendor ? "Vendor" : "Customer",
      hasAccountLedger,
      items: receipt.items.map((item) => ({
        name: item.itemName,
        nameUrdu: item.itemNameUrdu,
        quantity: item.quantity,
        unitsInPrimary: item.unitsInPrimary || 1,
        primaryUnit: item.primaryUnit,
        secondaryUnit: item.secondaryUnit,
        rate: item.rate,
        total: item.total,
      })),
      totalAmount: billTotal,
      discount: disc,
      netBill: net,
      received,
      balance: net - received,
      previousBalance,
      totalPayable: net + previousBalance - received,
    };
  };

  const createSaleMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await fetch(api.sales.create.path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(extractErrorMessage(body, "Sale could not be saved"));
      }
      return body;
    },
    onSuccess: (savedSale: any) => {
      if (receiptDataRef.current) {
        setPreviewReceipt(buildSaleReceipt(savedSale?.id));
        receiptDataRef.current = null;
      }
      queryClient.invalidateQueries({ queryKey: [api.sales.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      setCartItems([]);
      setSelectedPartyId(null);
      setSelectedPartyType(null);
      setCustomPartyName("");
      setPartySearchTerm("");
      setCashPaid("0");
      setBankPaid("0");
      setDiscount("0");
      setSelectedBankId(bankAccounts.length > 0 ? bankAccounts[0].id : null);
      setPaymentMethod("cash");
      setReceiptNumber("");
      setSaleDate(getDateInputValue());
    },
    onError: (error: any) => {
      alert(`Error: ${error.message}`);
    }
  });

  const updateSaleMutation = useMutation({
    mutationFn: (data: any) =>
      fetch(`/api/sales/${editSaleId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }).then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(extractErrorMessage(body, "Failed to update sale"));
        return body;
      }),
    onSuccess: (updatedSale: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/sales/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.sales.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/items/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      if (receiptDataRef.current) {
        const originalId = updatedSale?.id ?? (editSaleId ? Number(editSaleId) : undefined);
        navigateToHistoryAfterReceiptRef.current = true;
        setPreviewReceipt(buildSaleReceipt(originalId));
        receiptDataRef.current = null;
      } else {
        navigate("/sale-history");
      }
    },
    onError: (error: Error) => {
      receiptDataRef.current = null;
      navigateToHistoryAfterReceiptRef.current = false;
      alert(error.message);
    },
  });

  const clearActiveSale = () => {
    setCartItems([]);
    setSearchTerm("");
    setSelectedItem(null);
    setCustomItemRate(null);
    setRateInput("");
    setPrimaryQty("0");
    setSecondaryQty("1");
    setSelectedPartyId(null);
    setSelectedPartyType(null);
    setCustomPartyName("");
    setPartySearchTerm("");
    setCashPaid("0");
    setBankPaid("0");
    setDiscount("0");
    setSelectedBankId(bankAccounts.length > 0 ? bankAccounts[0].id : null);
    setPaymentMethod("cash");
    setReturnNotes("");
    setIsReturnMode(false);
    setReceiptNumber("");
    setSaleDate(getDateInputValue());
  };

  const createSaleReturnMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await fetch("/api/sale-returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(extractErrorMessage(body, "Sale return could not be saved"));
      }
      return body;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.sales.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/reports/profit-summary"] });
      clearActiveSale();
      alert("Sale return recorded successfully!");
    },
    onError: (error: any) => {
      alert(`Error: ${error.message}`);
    }
  });

  const updateSaleReturnMutation = useMutation({
    mutationFn: (data: any) =>
      fetch(`/api/sale-returns/${editReturnId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }).then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(extractErrorMessage(body, "Failed to update sale return"));
        return body;
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.sales.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/reports/profit-summary"] });
      alert("Sale return updated successfully!");
      navigate("/sale-history");
    },
    onError: (error: Error) => alert(error.message),
  });

  const holdSaleMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await fetch("/api/held-sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractErrorMessage(body, "Unable to hold bill"));
      return body;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/held-sales"] });
      clearActiveSale();
      alert("Bill held successfully. You can process another customer now.");
      setTimeout(() => itemSearchRef.current?.focus(), 0);
    },
    onError: (error: Error) => alert(error.message),
  });

  const deleteHeldSaleMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await fetch(`/api/held-sales/${id}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractErrorMessage(body, "Unable to remove held bill"));
      return body;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/held-sales"] }),
    onError: (error: Error) => alert(error.message),
  });

  const holdCurrentSale = () => {
    if (isEditMode) return;
    if (!cartItems.length) {
      alert("Add at least one item before holding a bill.");
      return;
    }
    const resolvedBankId = selectedBankId || (bankAccounts.length > 0 ? bankAccounts[0].id : null);
    if (bankPaidNum > 0 && !resolvedBankId) {
      alert("Please select a bank account for bank transfer payment.");
      return;
    }
    holdSaleMutation.mutate({
      customerId: selectedPartyType === "customer" && selectedPartyId ? selectedPartyId : null,
      vendorId: selectedPartyType === "vendor" && selectedPartyId ? selectedPartyId : null,
      bankAccountId: bankPaidNum > 0 ? resolvedBankId : null,
      paymentMethod,
      cashPaid: cashPaidNum,
      bankPaid: bankPaidNum,
      discount: discountNum,
      isReturnMode,
      returnNotes: returnNotes.trim() || null,
      totalAmount: r2(totalAmount),
      cartItems,
    });
  };

  const retrieveHeldSale = async (heldSale: HeldSale) => {
    try {
      const parsedCart = JSON.parse(heldSale.cartData);
      if (!Array.isArray(parsedCart) || parsedCart.length === 0) throw new Error("This held bill has no valid items.");
      const response = await fetch(`/api/held-sales/${heldSale.id}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractErrorMessage(body, "Unable to retrieve held bill"));
      setCartItems(parsedCart);
      setSelectedPartyId(heldSale.customerId || heldSale.vendorId || null);
      setSelectedPartyType(heldSale.customerId ? "customer" : heldSale.vendorId ? "vendor" : null);
      setSelectedBankId(heldSale.bankAccountId || null);
      setPaymentMethod(heldSale.paymentMethod || "cash");
      setCashPaid(String(heldSale.cashPaid || 0));
      setBankPaid(String(heldSale.bankPaid || 0));
      setDiscount(String(heldSale.discount || 0));
      setIsReturnMode(Boolean(heldSale.isReturnMode));
      setReturnNotes(heldSale.returnNotes || "");
      setShowHeldBills(false);
      queryClient.invalidateQueries({ queryKey: ["/api/held-sales"] });
      setTimeout(() => itemSearchRef.current?.focus(), 0);
    } catch (error: any) {
      alert(error.message || "Unable to retrieve held bill");
    }
  };

  const filteredItems = useMemo(
    () => filterAndSortItems(items, searchTerm),
    [items, searchTerm]
  );

  const selectedParty = selectedPartyType === "customer"
    ? customers.find(c => c.id === selectedPartyId)
    : selectedPartyType === "vendor"
    ? vendors.find(v => v.id === selectedPartyId)
    : null;

  const filteredCustomers = customers.filter(c =>
    c.name.toLowerCase().includes(partySearchTerm.toLowerCase()) ||
    (c.phone && c.phone.includes(partySearchTerm))
  );
  const filteredVendors = vendors.filter(v =>
    v.name.toLowerCase().includes(partySearchTerm.toLowerCase()) ||
    (v.contact && v.contact.includes(partySearchTerm))
  );

  useEffect(() => {
    if (selectedPartyType === "customer" && selectedPartyId && items.length > 0) {
      const fetchLastPrices = async () => {
        try {
          const res = await fetch(`/api/last-sale-price/${selectedPartyId}`);
          if (!res.ok) {
            setLastSalePrices({});
            return;
          }
          const data = await res.json();
          const rawPrices = data.prices || {};
          const prices: Record<number, number | null> = {};
          for (const [k, v] of Object.entries(rawPrices)) {
            prices[Number(k)] = v !== null && v !== undefined ? Number(v) : null;
          }
          setLastSalePrices(prices);
        } catch {
          setLastSalePrices({});
        }
      };
      fetchLastPrices();
    } else {
      setLastSalePrices({});
    }
  }, [selectedPartyType, selectedPartyId, items.length]);

  const getEffectiveRate = (item: Item, partyId: number | null) => {
    let rate = 0;
    if (!partyId || !selectedPartyType || selectedPartyType !== "customer") {
      rate = Number(item.salePrice1) || 0;
    } else {
      const customer = customers.find(c => c.id === partyId);
      const pgId = customer?.priceGroupId;
      if (!pgId || pgId === 1) {
        rate = Number(item.salePrice1) || 0;
      } else if (pgId === 2) {
        rate = Number(item.salePrice2) || 0;
      } else if (pgId === 3) {
        rate = Number((item as any).salePrice3 ?? (item as any).sale_price_3 ?? 0);
      } else if (pgId === 4) {
        rate = Number((item as any).salePrice4 ?? (item as any).sale_price_4 ?? 0);
      } else {
        rate = Number(item.salePrice1) || 0;
      }
    }
    return rate;
  };

  const selectItem = (item: Item) => {
    setSelectedItem(item);
    const prevRate = lastSalePrices[item.id];
    const effectiveRate = getEffectiveRate(item, selectedPartyId);
    // In Return Mode, automatically default to the customer's previous purchased rate if available
    if (isReturnMode && prevRate !== null && prevRate !== undefined) {
      setCustomItemRate(prevRate);
      setRateInput(String(prevRate));
    } else {
      setCustomItemRate(null);
      setRateInput(String(effectiveRate));
    }
    setSearchTerm(item.name);
    setTimeout(() => {
      primaryQtyRef.current?.focus();
      primaryQtyRef.current?.select();
    }, 0);
  };

  const addToCart = () => {
    if (!selectedItem) return;

    const effectiveBaseRate = getEffectiveRate(selectedItem, selectedPartyId);
    const rate = customItemRate !== null && customItemRate !== undefined ? customItemRate : effectiveBaseRate;

    if (!isReturnMode && (rate <= 0 || isNaN(rate))) {
      toast({
        title: "Invalid Selling Price",
        description: `The assigned price for "${selectedItem.name}" is Rs. 0 or missing. Please set a valid selling price.`,
        variant: "destructive"
      });
      return;
    }

    const pQty = parseFloat(primaryQty) || 0;
    const sQty = parseFloat(secondaryQty) || 0;
    const totalSecondaryUnits = r2((pQty * (selectedItem.unitsInPrimary || 1)) + sQty);

    if (totalSecondaryUnits === 0) return; // allow negative (return lines)

    setCartItems(prev => {
      const selectedId = Number(selectedItem.id);
      const existingIndex = prev.findIndex(ci => Number(ci.itemId) === selectedId);
      if (existingIndex !== -1) {
        const existing = prev[existingIndex];
        const newQty = r2(existing.quantity + totalSecondaryUnits);
        const updatedItem = { ...existing, quantity: newQty, rate: rate, total: r2(newQty * rate) };
        const updatedList = [...prev];
        updatedList[existingIndex] = updatedItem;
        return updatedList;
      }
      return [...prev, {
        itemId: selectedId,
        itemName: selectedItem.name,
        itemNameUrdu: (selectedItem as any).nameUrdu || (selectedItem as any).name_urdu || undefined,
        quantity: totalSecondaryUnits,
        rate: rate,
        total: r2(rate * totalSecondaryUnits),
        primaryUnit: selectedItem.primaryUnit || "unit",
        secondaryUnit: selectedItem.secondaryUnit || "piece",
        unitsInPrimary: selectedItem.unitsInPrimary || 1,
        costPrice: Number(selectedItem.costPrice) || 0,
        lastSalePrice: lastSalePrices[selectedItem.id] ?? undefined,
      }];
    });

    setSearchTerm("");
    setSelectedItem(null);
    setCustomItemRate(null);
    setRateInput("");
    setPrimaryQty("0");
    setSecondaryQty("1");
    // Auto-focus item search after adding to cart
    setTimeout(() => {
      itemSearchRef.current?.focus();
    }, 0);
  };

  const removeFromCart = (itemId: number) => {
    setCartItems(prev => prev.filter(ci => Number(ci.itemId) !== Number(itemId)));
  };

  const r2 = (n: number) => Math.round(n * 100) / 100;
  const updateCartQuantity = (itemId: number, delta: number) => {
    const targetId = Number(itemId);
    setCartItems(prev => {
      const existing = prev.find(ci => Number(ci.itemId) === targetId);
      if (!existing) return prev;
      const newQty = r2(existing.quantity + delta);
      const updatedItem = { ...existing, quantity: newQty, total: r2(newQty * existing.rate) };
      return prev.map(ci => Number(ci.itemId) === targetId ? updatedItem : ci);
    });
  };

  const setCartQuantityDirect = (itemId: number, newQty: number) => {
    const targetId = Number(itemId);
    const qty = r2(newQty);
    setCartItems(prev => {
      const existing = prev.find(ci => Number(ci.itemId) === targetId);
      if (!existing) return prev;
      const updatedItem = { ...existing, quantity: qty, total: r2(qty * existing.rate) };
      return prev.map(ci => Number(ci.itemId) === targetId ? updatedItem : ci);
    });
    const existingItem = cartItems.find(ci => Number(ci.itemId) === targetId);
    if (existingItem && qty > existingItem.quantity) scrollCartToTop();
  };

  const updateCartRate = (itemId: number, rate: number) => {
    const targetId = Number(itemId);
    setCartItems(prev => prev.map(ci => Number(ci.itemId) === targetId ? { ...ci, rate, total: r2(ci.quantity * rate) } : ci));
  };

  const totalAmount = r2(cartItems.reduce((sum, item) => sum + item.total, 0));
  const discountNum = Math.max(0, r2(parseFloat(discount) || 0));
  const netBill = Math.max(0, r2(totalAmount - discountNum));
  const totalCartQuantity = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const totalItems = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  // In Edit Mode, the current bill being edited (unpaid portion) is already included in selectedParty.pendingBalance.
  // Therefore, subtract the original unpaid remainder of this bill so it isn't counted twice!
  const editSaleRemaining = isEditMode && editSale
    ? (Number(editSale.totalAmount || editSale.total_amount || 0) - Number(editSale.discount || 0)) - Number(editSale.paidAmount || editSale.paid_amount || 0)
    : 0;
  const returnAmount = r2(cartItems.reduce((sum, item) => sum + item.total, 0));
  const rawPrevBalance = Number(selectedParty?.pendingBalance ?? (selectedParty as any)?.pending_balance ?? 0);
  const prevBalance = Math.round((rawPrevBalance - editSaleRemaining) * 100) / 100;
  const grandTotal = isReturnMode ? returnAmount : r2(netBill + prevBalance);
  const cashPaidNum = parseFloat(cashPaid) || 0;
  const bankPaidNum = parseFloat(bankPaid) || 0;
  const remainingAfterCash = grandTotal - cashPaidNum;
  const remainingAfterBank = remainingAfterCash - bankPaidNum;
  const totalPaid = cashPaidNum + bankPaidNum;
  const remaining = grandTotal - totalPaid;
  const hasCustomerCredit = isReturnMode ? (remaining > 0.005) : (remaining < -0.005);
  const returnStoreCredit = isReturnMode ? Math.max(0, r2(returnAmount - totalPaid)) : 0;

  const createReceiptNumber = () => `INV-${Date.now().toString().slice(-8)}`;

  const handleSale = async () => {
    // Validate: if bank payment is entered, bank account must be selected or resolved
    const resolvedBankId = selectedBankId || (bankAccounts.length > 0 ? bankAccounts[0].id : null);
    const effectiveBankPaid = resolvedBankId ? bankPaidNum : 0;
    const effectiveTotalPaid = cashPaidNum + effectiveBankPaid;
    // Keep the full amount received. Any signed remainder is applied to the
    // customer's existing balance and can become a customer credit.
    const appliedTotalPaid = effectiveTotalPaid;
    const appliedBankPaid = effectiveBankPaid;
    const appliedCashPaid = cashPaidNum;
    
    if (bankPaidNum > 0 && !resolvedBankId) {
      alert("Please select or add a bank account for bank transfer payment");
      return;
    }
    
    const selectedBank = bankAccounts.find(b => b.id === (effectiveBankPaid > 0 ? resolvedBankId : selectedBankId));
    const activeReceiptNumber = receiptNumber || createReceiptNumber();
    const cleanCustom = customPartyName || (!selectedParty && partySearchTerm.trim() && partySearchTerm.trim().toLowerCase() !== "walk-in" && partySearchTerm.trim().toLowerCase() !== "walkin" ? partySearchTerm.trim() : undefined);
    receiptDataRef.current = {
      items: [...cartItems],
      customer: selectedParty,
      partyType: selectedPartyType,
      customCustomerName: cleanCustom,
      discount: discountNum,
      cashPaid: appliedCashPaid,
      bankPaid: appliedBankPaid,
      bankName: selectedBank?.bankName,
      receiptNumber: activeReceiptNumber,
    };
    
    const saleData: any = {
      paymentMethod: effectiveBankPaid > 0 && appliedCashPaid > 0 ? 'split' : (effectiveBankPaid > 0 ? 'bank' : (appliedCashPaid > 0 ? 'cash' : 'unpaid')),
      bankAccountId: effectiveBankPaid > 0 ? resolvedBankId : null,
      date: saleDate,
      totalAmount: r2(Number(totalAmount)),
      discount: discountNum,
      paidAmount: r2(Number(appliedTotalPaid)),
      bankPaid: r2(Number(appliedBankPaid)),
      items: cartItems.map(ci => ({
        itemId: ci.itemId,
        quantity: ci.quantity,
        rate: ci.rate,
        total: ci.total,
      }))
    };
    if (selectedPartyType === "customer" && selectedPartyId) {
      saleData.customerId = Number(selectedPartyId);
    } else if (selectedPartyType === "vendor" && selectedPartyId) {
      saleData.vendorId = Number(selectedPartyId);
    }
    if (isEditMode) {
      updateSaleMutation.mutate({ id: editSaleId, ...saleData, cashPaid: r2(appliedCashPaid) });
    } else {
      createSaleMutation.mutate(saleData);
    }
  };

  const handleSaleReturn = () => {
    if (cartItems.length === 0) {
      alert("Please add at least one item to return.");
      return;
    }
    const resolvedBankId = selectedBankId || (bankAccounts.length > 0 ? bankAccounts[0].id : null);
    if (bankPaidNum > 0 && !resolvedBankId) {
      alert("Please select a bank account for bank transfer refund.");
      return;
    }

    const returnAmount = r2(cartItems.reduce((sum, ci) => sum + ci.total, 0));
    const appliedCash = r2(cashPaidNum);
    const appliedBank = r2(bankPaidNum);
    const totalRefunded = r2(appliedCash + appliedBank);
    const storeCredit = r2(returnAmount - totalRefunded);

    const effMethod = appliedCash > 0 && appliedBank > 0
      ? "split"
      : appliedBank > 0 && appliedCash === 0 && storeCredit === 0
      ? "bank"
      : appliedCash > 0 && appliedBank === 0 && storeCredit === 0
      ? "cash"
      : "credit";

    const returnData: any = {
      totalAmount: returnAmount,
      cashPaid: appliedCash,
      bankPaid: appliedBank,
      refundMethod: effMethod,
      bankAccountId: appliedBank > 0 ? resolvedBankId : null,
      notes: returnNotes.trim() || "Sale Return",
      date: saleDate,
      items: cartItems.map(ci => ({
        itemId: ci.itemId,
        quantity: ci.quantity,
        rate: ci.rate,
        total: ci.total,
      }))
    };
    if (selectedPartyType === "customer") {
      returnData.customerId = selectedPartyId;
    } else if (selectedPartyType === "vendor") {
      returnData.vendorId = selectedPartyId;
    }
    if (isEditReturnMode) {
      updateSaleReturnMutation.mutate(returnData);
    } else {
      createSaleReturnMutation.mutate(returnData);
    }
  };

  if ((isEditMode && isLoadingEditSale) || (isEditReturnMode && isLoadingEditReturn)) {
    return <div className="p-6 text-muted-foreground">{isEditReturnMode ? "Loading sale return..." : "Loading sale bill..."}</div>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3 lg:overflow-hidden lg:p-4">
      <div className="relative z-30 flex shrink-0 flex-wrap items-center justify-start gap-3">
        <div className="flex items-center gap-3">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Sales</div>
            <h1 className="text-lg font-bold leading-tight">{isEditReturnMode ? `Edit Sale Return #${editReturnId}` : isEditMode ? `Edit Sale #${editSaleId}` : "Sale Entry"}</h1>
          </div>
          {(isEditMode || isEditReturnMode) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/sale-history")}
              data-testid="button-cancel-edit-sale"
            >
              Cancel Edit
            </Button>
          )}
          {!isEditMode && !isEditReturnMode && <Button
            variant={isReturnMode ? "destructive" : "outline"}
            size="sm"
            onClick={() => {
              setIsReturnMode(!isReturnMode);
              setCartItems([]);
              setSelectedPartyId(null);
              setSelectedPartyType(null);
            }}
            data-testid="button-return-mode"
          >
            <RotateCcw className="h-4 w-4 mr-2" />
            {isReturnMode ? "Return Mode ON" : "Sale Return"}
          </Button>}
          {!isEditMode && !isEditReturnMode && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowHeldBills(true)}
              data-testid="button-retrieve-held-bills"
            >
              <FolderOpen className="mr-2 h-4 w-4" />
              Retrieve{heldSales.length ? ` (${heldSales.length})` : ""}
            </Button>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Label htmlFor="sale-date" className="text-xs font-medium text-muted-foreground">Date</Label>
            <Input
              id="sale-date"
              type="date"
              value={saleDate}
              onChange={(e) => setSaleDate(e.target.value || getDateInputValue())}
              required
              className="h-9 w-[9.5rem] text-sm"
              data-testid="input-sale-date"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              disabled={isRefreshing}
              onClick={async () => {
                setIsRefreshing(true);
                try {
                  // Invalidate and refetch all core queries for Sale Entry
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: [api.items.list.path] }),
                    queryClient.invalidateQueries({ queryKey: [api.customers.list.path] }),
                    queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] }),
                    queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] }),
                    queryClient.invalidateQueries({ queryKey: ["/api/held-sales"] }),
                    queryClient.invalidateQueries({ queryKey: ["/api/settings/company"] }),
                    queryClient.refetchQueries(),
                  ]);
                  // Reset form fields to clean state
                  clearActiveSale();
                } finally {
                  setIsRefreshing(false);
                }
              }}
              data-testid="button-refresh-sale-entry"
            >
              <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>
        
        <Card className={`w-full overflow-visible ${isReturnMode ? "border-red-500 border-2" : ""}`}>
          <CardContent className="p-2.5">
            <div className="relative grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(190px,1.35fr)_repeat(4,minmax(0,1fr))] lg:items-center">
              <div ref={partyContainerRef} className="relative min-w-0">
                <Label className="mb-1 block text-[11px] font-medium text-muted-foreground">Search Party</Label>
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search by name or phone..."
                  value={selectedParty ? selectedParty.name : (customPartyName || partySearchTerm)}
                  onChange={(e) => {
                    const term = e.target.value;
                    setPartySearchTerm(term);
                    setSelectedPartyId(null);
                    setSelectedPartyType(null);
                    setCustomPartyName("");
                    setShowPartyDropdown(true);
                    const hasCustMatch = customers.some(c => c.name.toLowerCase().includes(term.toLowerCase()) || (c.phone && c.phone.includes(term)));
                    const hasVendMatch = vendors.some(v => v.name.toLowerCase().includes(term.toLowerCase()) || (v.contact && v.contact.includes(term)));
                    setActivePartyIndex(hasCustMatch || hasVendMatch ? 1 : 0);
                  }}
                  onFocus={() => setShowPartyDropdown(true)}
                  onKeyDown={(e) => {
                    const allOptions = [
                      { type: "walkin" as const, id: 0 },
                      ...filteredCustomers.map(c => ({ type: "customer" as const, id: c.id })),
                      ...filteredVendors.map(v => ({ type: "vendor" as const, id: v.id })),
                    ];
                    const total = allOptions.length;
                    if (!showPartyDropdown || total === 0) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setActivePartyIndex(i => (i + 1) % total);
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setActivePartyIndex(i => (i - 1 + total) % total);
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      const opt = allOptions[activePartyIndex];
                      if (opt) {
                        if (opt.type === "walkin") {
                          setSelectedPartyId(null);
                          setSelectedPartyType(null);
                          const trimmed = partySearchTerm.trim();
                          if (trimmed && trimmed.toLowerCase() !== "walk-in" && trimmed.toLowerCase() !== "walkin") {
                            setCustomPartyName(trimmed);
                          } else {
                            setCustomPartyName("");
                          }
                        } else {
                          setSelectedPartyId(opt.id);
                          setSelectedPartyType(opt.type);
                          setCustomPartyName("");
                        }
                        setShowPartyDropdown(false);
                        setPartySearchTerm("");
                        setActivePartyIndex(0);
                        setTimeout(() => { itemSearchRef.current?.focus(); }, 0);
                      }
                    } else if (e.key === "Escape") {
                      setShowPartyDropdown(false);
                    }
                  }}
                  className="w-full pl-9"
                  data-testid="input-search-party"
                />
                {(selectedParty || customPartyName) && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6"
                    onClick={() => {
                      setSelectedPartyId(null);
                      setSelectedPartyType(null);
                      setCustomPartyName("");
                      setPartySearchTerm("");
                    }}
                    data-testid="button-clear-party"
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                )}
                {showPartyDropdown && !selectedParty && partySearchTerm && (filteredCustomers.length > 0 || filteredVendors.length > 0) && (
                  <div ref={partyDropdownRef} className="absolute left-0 top-full z-[60] mt-1 w-full min-w-[min(100%,28rem)] overflow-y-auto rounded-md border bg-popover shadow-lg max-h-60">
                  <div
                    data-index={0}
                    className={`p-3 cursor-pointer border-b ${activePartyIndex === 0 ? "bg-accent" : "hover:bg-accent/50"}`}
                    onClick={() => {
                      setSelectedPartyId(null);
                      setSelectedPartyType(null);
                      const trimmed = partySearchTerm.trim();
                      if (trimmed && trimmed.toLowerCase() !== "walk-in" && trimmed.toLowerCase() !== "walkin") {
                        setCustomPartyName(trimmed);
                      } else {
                        setCustomPartyName("");
                      }
                      setShowPartyDropdown(false);
                      setPartySearchTerm("");
                      setActivePartyIndex(0);
                    }}
                  >
                    <div className="font-medium text-sm text-muted-foreground">Walk-in</div>
                  </div>
                  {filteredCustomers.length > 0 && (
                    <>
                      <div className="px-3 py-1 text-[10px] uppercase font-semibold text-muted-foreground bg-muted/50">Customers</div>
                      <div className="hidden sm:grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(100px,0.8fr)] gap-3 px-3 py-1 text-[10px] uppercase tracking-wide text-muted-foreground border-b bg-muted/20">
                        <span>Name</span>
                        <span>Address</span>
                        <span>Phone</span>
                      </div>
                    </>
                  )}
                  {filteredCustomers.map((cust, idx) => (
                    <div
                      key={`cust-${cust.id}`}
                      data-index={idx + 1}
                      className={`px-3 py-2 cursor-pointer border-b last:border-0 ${activePartyIndex === idx + 1 ? "bg-accent" : "hover:bg-accent/50"}`}
                      onClick={() => {
                        setSelectedPartyId(cust.id);
                        setSelectedPartyType("customer");
                        setCustomPartyName("");
                        setShowPartyDropdown(false);
                        setPartySearchTerm("");
                        setActivePartyIndex(0);
                        setTimeout(() => { itemSearchRef.current?.focus(); }, 0);
                      }}
                      data-testid={`option-customer-${cust.id}`}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(100px,0.8fr)] gap-1 sm:gap-3 sm:items-center text-xs">
                        <div className="min-w-0 font-medium truncate" title={cust.name}>
                          {cust.name}
                          <span className="sm:hidden ml-2 text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">Customer</span>
                        </div>
                        <div className="min-w-0 truncate text-muted-foreground" title={cust.address || "No address"}>
                          <span className="sm:hidden font-medium text-foreground">Address: </span>{cust.address || "—"}
                        </div>
                        <div className="min-w-0 truncate text-muted-foreground" title={cust.phone || "No phone"}>
                          <span className="sm:hidden font-medium text-foreground">Phone: </span>{cust.phone || "—"}
                        </div>
                      </div>
                    </div>
                  ))}
                  {filteredVendors.length > 0 && (
                    <>
                      <div className="px-3 py-1 text-[10px] uppercase font-semibold text-muted-foreground bg-muted/50">Vendors</div>
                      <div className="hidden sm:grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(100px,0.8fr)] gap-3 px-3 py-1 text-[10px] uppercase tracking-wide text-muted-foreground border-b bg-muted/20">
                        <span>Name</span>
                        <span>Address</span>
                        <span>Phone</span>
                      </div>
                    </>
                  )}
                  {filteredVendors.map((v, vidx) => (
                    <div
                      key={`vend-${v.id}`}
                      data-index={filteredCustomers.length + 1 + vidx}
                      className={`px-3 py-2 cursor-pointer border-b last:border-0 ${activePartyIndex === filteredCustomers.length + 1 + vidx ? "bg-accent" : "hover:bg-accent/50"}`}
                      onClick={() => {
                        setSelectedPartyId(v.id);
                        setSelectedPartyType("vendor");
                        setCustomPartyName("");
                        setShowPartyDropdown(false);
                        setPartySearchTerm("");
                        setActivePartyIndex(0);
                        setTimeout(() => { itemSearchRef.current?.focus(); }, 0);
                      }}
                      data-testid={`option-vendor-${v.id}`}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(100px,0.8fr)] gap-1 sm:gap-3 sm:items-center text-xs">
                        <div className="min-w-0 font-medium truncate" title={v.name}>
                          {v.name}
                          <span className="sm:hidden ml-2 text-[10px] px-1.5 py-0.5 rounded bg-orange-100 text-orange-700">Vendor</span>
                        </div>
                        <div className="min-w-0 truncate text-muted-foreground" title={v.address || "No address"}>
                          <span className="sm:hidden font-medium text-foreground">Address: </span>{v.address || "—"}
                        </div>
                        <div className="min-w-0 truncate text-muted-foreground" title={v.contact || "No phone"}>
                          <span className="sm:hidden font-medium text-foreground">Phone: </span>{v.contact || "—"}
                        </div>
                      </div>
                    </div>
                  ))}
                  </div>
                )}
              </div>
              <div className="flex min-w-0 items-center gap-2 rounded bg-muted/50 p-2 text-sm" data-testid="display-party-name">
                <User className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="text-[10px] text-muted-foreground">Customer Name</div>
                  <div className="truncate font-medium">{selectedParty?.name || customPartyName || "Walk-in"}</div>
                </div>
              </div>
              <div className="flex min-w-0 items-center gap-2 rounded bg-muted/50 p-2 text-sm" data-testid="display-party-address">
                <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="text-[10px] text-muted-foreground">Address</div>
                  <div className="truncate font-medium">{selectedParty?.address || ""}</div>
                </div>
              </div>
              <div className="flex min-w-0 items-center gap-2 rounded bg-muted/50 p-2 text-sm" data-testid="display-party-contact">
                <Phone className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="text-[10px] text-muted-foreground">Phone Number</div>
                  <div className="truncate font-medium">{(selectedParty as any)?.phone || (selectedParty as any)?.contact || ""}</div>
                </div>
              </div>
              <div className="flex min-w-0 items-center gap-2 rounded bg-muted/50 p-2 text-sm" data-testid="display-party-type">
                <User className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
                  <div className="min-w-0">
                  <div className="text-[10px] text-muted-foreground">Customer Type</div>
                  <div className="truncate font-medium">{selectedPartyType === "customer" ? "Customer" : selectedPartyType === "vendor" ? "Vendor" : "Walk-in"}</div>
                  </div>
                  <div className="min-w-0 border-l pl-2" data-testid="display-party-last-visit">
                    <div className="text-[10px] text-muted-foreground">Last Visit</div>
                    <div className="truncate font-medium">
                      {selectedParty
                        ? formatLastVisit((selectedParty as any)?.lastVisit || (selectedParty as any)?.last_visit) || "Never"
                        : ""}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-4">
        <div className="flex flex-col gap-3 lg:min-h-0 lg:gap-4">
          <Card className={`order-1 shrink-0 ${isReturnMode ? "border-red-500 border-2" : ""}`}>
            <CardHeader className="p-4 pb-3">
              <CardTitle className="text-base">{isReturnMode ? "Search & Return Items" : "Search & Add Items"}</CardTitle>
              {selectedItem && (() => {
                const rawStock = Number(selectedItem.stock ?? 0);
                const uip = selectedItem.unitsInPrimary || 1;
                const primaryQtyStock = uip > 1 ? Math.floor(rawStock / uip) : null;
                const secondaryQtyStock = uip > 1 ? r2(rawStock % uip) : rawStock;
                const inStock = rawStock > 0;
                const saleRate = getEffectiveRate(selectedItem, selectedPartyId);
                const prevRate = lastSalePrices[selectedItem.id];
                return (
                  <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 rounded-md text-sm font-medium ${inStock ? "bg-green-50 text-green-900 border border-green-300" : "bg-red-50 text-red-800 border border-red-200"}`}>
                    <span className="truncate max-w-[200px] font-bold text-foreground">{selectedItem.name}</span>
                    <span className="text-muted-foreground">|</span>
                    <span>Stock:</span>
                    {primaryQtyStock !== null ? (
                      <span className="font-bold">
                        {primaryQtyStock} <span className="font-normal">{selectedItem.primaryUnit}</span>
                        {secondaryQtyStock > 0 && <> : {secondaryQtyStock} <span className="font-normal">{selectedItem.secondaryUnit}</span></>}
                        {primaryQtyStock === 0 && secondaryQtyStock <= 0 && <> : 0 <span className="font-normal">{selectedItem.secondaryUnit}</span></>}
                      </span>
                    ) : (
                      <span className="font-bold">{secondaryQtyStock} <span className="font-normal">{selectedItem.secondaryUnit}</span></span>
                    )}
                    <span className="text-muted-foreground">|</span>
                    <span>Sale Price:</span>
                    <span className="font-bold text-foreground">
                      Rs. {(customItemRate !== null && customItemRate !== undefined ? customItemRate : saleRate).toFixed(2)}
                    </span>
                    {prevRate !== null && prevRate !== undefined ? (
                      <>
                        <span className="text-muted-foreground">|</span>
                        <span>{isReturnMode ? "Prev Rate (Customer Paid):" : "Previous Rate:"}</span>
                        <span className="font-bold text-blue-700">Rs. {Number(prevRate).toFixed(2)}</span>
                        {customItemRate === prevRate || (isReturnMode && customItemRate === null) ? (
                          <span className={`text-[11px] font-bold px-2 py-0.5 rounded border ${isReturnMode ? "bg-amber-100 text-amber-900 border-amber-300" : "bg-blue-100 text-blue-700 border-blue-300"}`}>
                            ✓ {isReturnMode ? "Return Rate Applied (Prev Rate)" : `Using Prev Rate (Rs. ${Number(prevRate).toFixed(2)})`}
                          </span>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-xs font-semibold text-blue-800 bg-blue-100 hover:bg-blue-200 border border-blue-300 rounded cursor-pointer"
                            onClick={() => {
                              setCustomItemRate(prevRate);
                              setRateInput(String(prevRate));
                              updateCartRate(selectedItem.id, prevRate);
                            }}
                            title="Click to apply previous rate for this item"
                          >
                            Use Previous Rate
                          </Button>
                        )}
                        {isReturnMode && (customItemRate === prevRate || customItemRate === null) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted border rounded cursor-pointer"
                            onClick={() => {
                              setCustomItemRate(saleRate);
                              setRateInput(String(saleRate));
                              updateCartRate(selectedItem.id, saleRate);
                            }}
                            title="Switch to Real Price instead of Previous Rate"
                          >
                            Use Real Price
                          </Button>
                        )}
                      </>
                    ) : isReturnMode && selectedPartyType === "customer" && (
                      <>
                        <span className="text-muted-foreground">|</span>
                        <span className="text-xs text-muted-foreground">(No previous rate for this customer - using Real Price)</span>
                      </>
                    )}
                  </div>
                );
              })()}
              <div className="flex flex-col gap-2.5 mt-1">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Input
                      ref={itemSearchRef}
                      placeholder="Search by name or scan barcode..."
                      value={searchTerm}
                      onChange={(e) => {
                        setSearchTerm(e.target.value);
                        if (selectedItem) {
                          setSelectedItem(null);
                          setCustomItemRate(null);
                          setRateInput("");
                        }
                        setActiveItemIndex(0);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const exact = items.find((item: any) => item.barcode && item.barcode === searchTerm.trim());
                          if (exact) { selectItem(exact); return; }
                          if (filteredItems.length === 1) { selectItem(filteredItems[0]); return; }
                          if (filteredItems.length > 0 && activeItemIndex >= 0 && activeItemIndex < filteredItems.length) {
                            selectItem(filteredItems[activeItemIndex]);
                            return;
                          }
                          if (selectedItem) {
                            e.preventDefault();
                            primaryQtyRef.current?.focus();
                            primaryQtyRef.current?.select();
                          }
                        }
                        if (!searchTerm || filteredItems.length === 0) return;
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setActiveItemIndex(i => (i + 1) % filteredItems.length);
                        } else if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setActiveItemIndex(i => (i - 1 + filteredItems.length) % filteredItems.length);
                        } else if (e.key === "Escape") {
                          setSearchTerm("");
                          setActiveItemIndex(0);
                        }
                      }}
                      data-testid="input-search-items"
                    />
                    {searchTerm && !selectedItem && filteredItems.length > 0 && (
                      <div ref={itemDropdownRef} className="absolute z-50 w-full top-full mt-1 bg-popover border rounded-md shadow-lg max-h-60 overflow-y-auto">
                        {filteredItems.map((item, idx) => {
                          const lastPrice = lastSalePrices[item.id];
                          return (
                            <div key={item.id} data-index={idx} className={`p-3 cursor-pointer flex justify-between items-center border-b last:border-0 ${activeItemIndex === idx ? "bg-accent" : "hover:bg-accent/50"}`} onClick={() => selectItem(item)}>
                              <div>
                                <div className="font-medium text-sm">{item.name}</div>
                                {((item as any).nameUrdu || (item as any).name_urdu) && (
                                  <div className="text-xs font-urdu text-primary font-semibold" dir="rtl">
                                    {(item as any).nameUrdu || (item as any).name_urdu}
                                  </div>
                                )}
                                <div className="text-xs text-muted-foreground">Units: {item.primaryUnit}/{item.secondaryUnit} (1:{item.unitsInPrimary})</div>
                                {showBuyPrice && (
                                  <div className="text-xs font-medium text-orange-600 mt-0.5">Buy Price: Rs. {Number(item.costPrice).toFixed(2)}</div>
                                )}
                              </div>
                              <div className="text-right">
                                <div className="text-sm font-bold">Rs. {getEffectiveRate(item, selectedPartyId).toFixed(2)}</div>
                                <div className="text-[10px] text-muted-foreground">Sale Price</div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant={showBuyPrice ? "default" : "outline"}
                    className="h-9 shrink-0 px-3 font-mono text-xs"
                    title="Show or hide buy price"
                    onClick={() => setShowBuyPrice((visible) => !visible)}
                    data-testid="button-toggle-buy-price"
                  >
                    B.P
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    title="Scan barcode with camera"
                    onClick={() => setShowCameraScanner(true)}
                  >
                    <ScanLine className="h-4 w-4" />
                  </Button>
                </div>
                
                <div className="grid grid-cols-2 gap-3 items-end sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <Label className="text-xs mb-1 block truncate">Qty ({selectedItem?.primaryUnit || 'Primary'})</Label>
                    <Input
                      ref={primaryQtyRef}
                      type="number"
                      step="0.01"
                      value={primaryQty}
                      onChange={(e) => setPrimaryQty(e.target.value)}
                      placeholder="Primary"
                      className="h-9 w-full"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          secondaryQtyRef.current?.focus();
                          secondaryQtyRef.current?.select();
                        }
                      }}
                      data-testid="input-primary-qty"
                    />
                  </div>
                  <div className="min-w-0">
                    <Label className="text-xs mb-1 block truncate">Qty ({selectedItem?.secondaryUnit || 'Secondary'})</Label>
                    <Input
                      ref={secondaryQtyRef}
                      type="number"
                      min="0"
                      step="0.01"
                      value={secondaryQty}
                      onChange={(e) => setSecondaryQty(e.target.value)}
                      placeholder="Secondary"
                      className="h-9 w-full"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          rateInputRef.current?.focus();
                          rateInputRef.current?.select();
                        }
                      }}
                      data-testid="input-secondary-qty"
                    />
                  </div>
                  <div className="min-w-0">
                    <Label className="text-xs mb-1 block truncate">Rate (Rs.)</Label>
                    <Input
                      ref={rateInputRef}
                      type="number"
                      min="0"
                      step="0.01"
                      value={rateInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRateInput(val);
                        if (val.trim() === "") {
                          setCustomItemRate(0);
                        } else {
                          const parsed = parseFloat(val);
                          if (!isNaN(parsed)) {
                            setCustomItemRate(parsed);
                          }
                        }
                      }}
                      placeholder="Rate"
                      className="h-9 w-full"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addToCartBtnRef.current?.focus();
                        }
                      }}
                      data-testid="input-item-rate"
                    />
                  </div>
                  <Button
                    ref={addToCartBtnRef}
                    onClick={addToCart}
                    disabled={!selectedItem}
                    className="h-9 shrink-0"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && selectedItem) {
                        e.preventDefault();
                        addToCart();
                      }
                    }}
                    data-testid="button-add-to-cart"
                  >
                    Add to Cart
                  </Button>
                </div>
              </div>
            </CardHeader>
          </Card>

          <Card className={`order-2 flex flex-col overflow-hidden lg:min-h-0 lg:flex-1 ${isReturnMode ? "border-red-500 border-2" : ""}`}>
            <CardHeader className="p-4 pb-3 shrink-0">
              <CardTitle className="text-base">{isReturnMode ? "Return Cart" : "Cart Details"}</CardTitle>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col p-4 pt-0">
              <div ref={cartScrollRef} className="min-h-0 flex-1 overflow-auto overscroll-contain">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="text-center py-2 pr-3 whitespace-nowrap">Quantity</th>
                      <th className="text-left py-2">Item Name</th>
                      <th className="text-center py-2">Packing</th>
                      <th className="text-center py-2">Quantity</th>
                      <th className="text-right py-2">Rate</th>
                      <th className="text-right py-2">Total</th>
                      <th className="text-right py-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {cartItems.map(item => {
                      const isReturn = item.quantity < 0;
                      const p = item.quantity > 0 ? Math.floor(item.quantity / item.unitsInPrimary) : 0;
                      const s = item.quantity > 0 ? item.quantity % item.unitsInPrimary : 0;
                      return (
                        <tr key={item.itemId} className={`border-b ${isReturn ? "bg-red-50 text-red-700" : "hover:bg-muted/50"}`}>
                          <td className="py-2 pr-3 text-center font-medium tabular-nums whitespace-nowrap">
                            {item.quantity}
                          </td>
                          <td className="py-2">
                            <div className="font-medium">{item.itemName}</div>
                            {item.itemNameUrdu && (
                              <div className="text-xs font-urdu text-primary font-semibold" dir="rtl">
                                {item.itemNameUrdu}
                              </div>
                            )}
                          </td>
                          <td className="py-2 text-center text-xs text-muted-foreground">
                            {item.primaryUnit} ({item.unitsInPrimary} {item.secondaryUnit})
                          </td>
                          <td className="py-2">
                            <div className="flex flex-col items-center">
                              <div className="flex items-center gap-1">
                                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => updateCartQuantity(item.itemId, -1)}>
                                  <Minus className="h-3 w-3" />
                                </Button>
                                <Input
                                  type="number"
                                  step="0.01"
                                  value={item.quantity}
                                  onChange={(e) => {
                                    const v = parseFloat(e.target.value);
                                    if (!isNaN(v)) setCartQuantityDirect(item.itemId, v);
                                  }}
                                  className={`h-7 w-16 text-center font-medium text-sm ${isReturn ? "border-red-400 bg-red-50 text-red-700" : ""}`}
                                />
                                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => updateCartQuantity(item.itemId, 1)}>
                                  <Plus className="h-3 w-3" />
                                </Button>
                              </div>
                              {p > 0 || s > 0 ? (
                                <div className="text-[10px] text-muted-foreground">
                                  {p} {item.primaryUnit} {s > 0 ? `+ ${parseFloat(s.toFixed(2))} ${item.secondaryUnit}` : ""}
                                </div>
                              ) : isReturn ? (
                                <div className="text-[10px] text-red-500 font-medium">Return</div>
                              ) : null}
                            </div>
                          </td>
                          <td className="py-2 text-right">
                            <div className="flex flex-col items-end gap-0.5">
                              <Input
                                type="number"
                                value={item.rate}
                                onChange={(e) => updateCartRate(item.itemId, parseFloat(e.target.value) || 0)}
                                className={`h-8 w-20 text-right inline-block ${item.rate < item.costPrice ? "border-red-500 bg-red-50 text-red-700 focus-visible:ring-red-500" : ""}`}
                              />
                              {item.rate < item.costPrice && (
                                <span className="text-[10px] text-red-600 font-medium">
                                  Buy: Rs.{item.costPrice.toFixed(2)}
                                </span>
                              )}
                              {isReturnMode && item.lastSalePrice !== undefined && item.lastSalePrice !== null && (
                                <span className="text-[10px] text-blue-700 font-medium" title="Original purchase rate for this customer">
                                  Prev: Rs.{Number(item.lastSalePrice).toFixed(2)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className={`py-2 text-right font-bold ${isReturn ? "text-red-700" : ""}`}>Rs. {item.total.toFixed(2)}</td>
                          <td className="py-2 text-right">
                            <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => removeFromCart(item.itemId)}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                    {cartItems.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-muted-foreground">Cart is empty</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm shrink-0" data-testid="cart-totals-sale">
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">Total Items:</span>
                  <span className="font-bold">{cartItems.length}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">Total Quantity:</span>
                  <span className="font-bold">{totalCartQuantity}</span>
                  <span className="text-xs text-muted-foreground">secondary units</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 lg:min-h-0">
          <Card className={`flex flex-col overflow-hidden lg:h-full lg:min-h-0 ${isReturnMode ? "border-red-500 border-2" : ""}`}>
            <CardHeader className="shrink-0 p-4 pb-3">
              <CardTitle className="text-base">{isReturnMode ? "Return Summary" : "Bill Summary"}</CardTitle>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 pt-0">
              {/* Scrollable Summary Fields */}
              <div className="min-h-0 flex-1 overflow-y-auto space-y-2.5 pr-1.5 pb-2">
                {/* Previous Balance */}
                <div className="bg-muted/50 p-2.5 rounded-md" data-testid="section-previous-balance">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-muted-foreground">Previous Balance:</span>
                    <span className={`font-medium ${prevBalance < 0 ? "text-green-600" : prevBalance > 0 ? "text-destructive" : "text-muted-foreground"}`}>
                      {prevBalance < 0 ? `(Rs. ${Math.abs(prevBalance).toFixed(2)}) Credit` : `Rs. ${prevBalance.toFixed(2)}`}
                    </span>
                  </div>
                </div>

                {/* Current Bill / Return Total */}
                <div className="bg-muted/50 p-2.5 rounded-md" data-testid="section-current-bill">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-muted-foreground">{isReturnMode ? "Return Total:" : "Current Bill:"}</span>
                    <span className={`font-medium ${isReturnMode ? "text-red-600 font-bold" : ""}`}>Rs. {totalAmount.toFixed(2)}</span>
                  </div>
                </div>

                {/* Discount */}
                {!isReturnMode && (
                  <div className="bg-muted/50 p-2.5 rounded-md space-y-1.5" data-testid="section-sale-discount">
                    <div className="flex justify-between items-center text-sm">
                      <Label htmlFor="sale-discount" className="text-xs text-muted-foreground font-medium cursor-pointer">
                        Discount (Rs):
                      </Label>
                      <Input
                        id="sale-discount"
                        data-testid="input-sale-discount"
                        type="number"
                        min="0"
                        step="any"
                        value={discount}
                        onChange={(e) => setDiscount(e.target.value)}
                        className="w-28 h-8 text-right font-medium text-sm"
                        placeholder="0"
                      />
                    </div>
                    {discountNum > 0 && (
                      <div className="flex justify-between items-center text-xs text-muted-foreground pt-1 border-t border-border/40">
                        <span>Net Bill:</span>
                        <span className="font-semibold text-foreground">Rs. {netBill.toFixed(2)}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Grand Total */}
                <div className={`p-2.5 rounded-md border ${isReturnMode ? "bg-red-50 border-red-200 text-red-700" : "bg-primary/10 border-primary/20 text-primary"}`} data-testid="section-grand-total">
                  <div className="flex justify-between items-center text-lg font-bold">
                    <span>{isReturnMode ? "Total Return:" : "Grand Total:"}</span>
                    <span>Rs. {grandTotal.toFixed(2)}</span>
                  </div>
                </div>
                
                {/* Payment Fields: Cash and Bank Transfer at the same time */}
                <div className="bg-muted/50 p-2.5 rounded-md space-y-2.5 border" data-testid="section-split-payment">
                  <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground border-b pb-1">
                    <span>{isReturnMode ? "Refund Split (Cash & Bank)" : "Payment Split (Cash & Bank)"}</span>
                    <span className="text-[11px] font-normal">{isReturnMode ? "Total Refunded:" : "Total Paid:"} Rs. {totalPaid.toFixed(2)}</span>
                  </div>

                  {/* Cash Payment Field */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <Label htmlFor="cash-paid" className="text-xs font-medium text-foreground">{isReturnMode ? "Cash Refund" : "Cash Paid"}</Label>
                      <span className="text-[11px] text-muted-foreground">Rs. {cashPaidNum.toFixed(2)}</span>
                    </div>
                    <Input
                      id="cash-paid"
                      type="number"
                      step="any"
                      min="0"
                      value={cashPaid}
                      onChange={(e) => setCashPaid(e.target.value)}
                      className="h-8 text-base font-bold text-green-600"
                      placeholder="0"
                      data-testid="input-cash-paid"
                    />
                  </div>

                  {/* Bank Payment Field */}
                  <div className="space-y-1 pt-1 border-t border-border/40">
                    <div className="flex justify-between items-center">
                      <Label htmlFor="bank-paid" className="text-xs font-medium text-foreground">{isReturnMode ? "Bank Refund" : "Bank Paid"}</Label>
                      <span className="text-[11px] text-muted-foreground">Rs. {bankPaidNum.toFixed(2)}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <Select
                        value={selectedBankId?.toString() || ""}
                        onValueChange={(v) => setSelectedBankId(v ? parseInt(v) : null)}
                      >
                        <SelectTrigger data-testid="select-bank-account" className="h-8 text-xs">
                          <SelectValue placeholder={bankAccounts.length === 0 ? "No banks" : "Select bank"} />
                        </SelectTrigger>
                        <SelectContent>
                          {bankAccounts.map(bank => (
                            <SelectItem key={bank.id} value={bank.id.toString()}>
                              {bank.bankName} - {bank.accountNumber}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        id="bank-paid"
                        type="number"
                        step="any"
                        min="0"
                        value={bankPaid}
                        onChange={(e) => {
                          setBankPaid(e.target.value);
                          if (!selectedBankId && bankAccounts.length > 0) {
                            setSelectedBankId(bankAccounts[0].id);
                          }
                        }}
                        placeholder="Bank amount"
                        className="h-8 text-base font-bold text-blue-600"
                        disabled={bankAccounts.length === 0}
                        data-testid="input-bank-paid"
                      />
                    </div>
                  </div>
                </div>

                {/* Final Remaining / Customer Credit */}
                <div className={`p-2.5 rounded-md border ${
                  isReturnMode
                    ? (returnStoreCredit > 0 ? 'bg-amber-500/10 border-amber-500/20' : 'bg-green-500/10 border-green-500/20')
                    : (remaining > 0 ? 'bg-destructive/10 border-destructive/20' : 'bg-green-500/10 border-green-500/20')
                }`} data-testid={hasCustomerCredit ? "section-customer-credit" : "section-final-remaining"}>
                  <div className="flex justify-between items-center text-lg font-bold">
                    <span>{isReturnMode ? (returnStoreCredit > 0 ? (selectedPartyType === "vendor" ? "Vendor Credit:" : "Customer Credit:") : "Refund Settled:") : (hasCustomerCredit ? "Customer Credit:" : "Final Remaining:")}</span>
                    <span className={isReturnMode ? (returnStoreCredit > 0 ? "text-amber-600" : "text-green-600") : (remaining > 0 ? "text-destructive" : "text-green-600")}>
                      Rs. {isReturnMode ? returnStoreCredit.toFixed(2) : remaining.toFixed(2)}
                    </span>
                  </div>
                  {isReturnMode && returnStoreCredit > 0 && (
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      {selectedParty ? `Will be credited to ${selectedParty.name}'s balance` : "Will be recorded as store credit"}
                    </div>
                  )}
                </div>

                {isReturnMode && (
                  <div className="space-y-1">
                    <Label htmlFor="return-notes" className="text-xs text-muted-foreground">Return Notes (optional)</Label>
                    <Input
                      id="return-notes"
                      value={returnNotes}
                      onChange={(e) => setReturnNotes(e.target.value)}
                      placeholder="e.g. Defective item, customer return"
                      className="h-8 text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Pinned Bottom Action Buttons */}
              <div className={`mt-auto shrink-0 border-t pt-2.5 grid gap-2 ${isEditMode || isEditReturnMode ? "grid-cols-1" : "grid-cols-2"}`}>
                {!isEditMode && !isEditReturnMode && (
                  <Button
                    className="h-11"
                    variant="outline"
                    onClick={holdCurrentSale}
                    disabled={cartItems.length === 0 || holdSaleMutation.isPending}
                    data-testid="button-hold-sale"
                  >
                    <Archive className="mr-2 h-4 w-4" />
                    {holdSaleMutation.isPending ? "Holding..." : "Hold"}
                  </Button>
                )}
                <Button
                  className="h-11"
                  variant={isReturnMode ? "destructive" : "default"}
                  onClick={() => {
                    if (isReturnMode) {
                      handleSaleReturn();
                    } else {
                      handleSale();
                    }
                  }}
                  disabled={cartItems.length === 0 || createSaleMutation.isPending || updateSaleMutation.isPending || createSaleReturnMutation.isPending || updateSaleReturnMutation.isPending}
                  data-testid="button-checkout"
                >
                  {isReturnMode ? (
                    <><RotateCcw className="mr-2 h-4 w-4" /> {(createSaleReturnMutation.isPending || updateSaleReturnMutation.isPending) ? "Processing Return..." : (isEditReturnMode ? "Update Sale Return" : "Record Return")}</>
                  ) : (
                      isEditMode ? "Review & Update Sale" : "Save & Print"
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={showHeldBills} onOpenChange={setShowHeldBills}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-hidden sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Retrieve Held Bills</DialogTitle>
          </DialogHeader>
          <div className="max-h-[60dvh] space-y-2 overflow-y-auto pr-1">
            {heldSales.length === 0 ? (
              <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                No bills are currently on hold.
              </div>
            ) : heldSales.map((heldSale) => {
              const party = heldSale.customer || heldSale.vendor;
              const itemCount = (() => {
                try {
                  const parsed = JSON.parse(heldSale.cartData);
                  return Array.isArray(parsed) ? parsed.length : 0;
                } catch {
                  return 0;
                }
              })();
              return (
                <div key={heldSale.id} className="rounded-md border bg-muted/20 p-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{party?.name || "Walk-in Customer"}</span>
                        {heldSale.isReturnMode && <span className="rounded bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold text-destructive">RETURN</span>}
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {itemCount} item{itemCount === 1 ? "" : "s"} · Rs. {Number(heldSale.totalAmount || 0).toFixed(2)} · Held {new Date(heldSale.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button size="sm" onClick={() => retrieveHeldSale(heldSale)} data-testid={`button-retrieve-held-${heldSale.id}`}>
                        <FolderOpen className="mr-1.5 h-3.5 w-3.5" /> Retrieve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive hover:text-destructive"
                        onClick={() => {
                          if (window.confirm("Remove this held bill? This cannot be undone.")) deleteHeldSaleMutation.mutate(heldSale.id);
                        }}
                        disabled={deleteHeldSaleMutation.isPending}
                        data-testid={`button-delete-held-${heldSale.id}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      <CameraScanner
        open={showCameraScanner}
        onClose={() => setShowCameraScanner(false)}
        onDetected={(barcode) => {
          const exact = items.find((item: any) => item.barcode && item.barcode === barcode.trim());
          if (exact) {
            selectItem(exact);
          } else {
            setSearchTerm(barcode);
          }
        }}
      />
      <ReceiptPreview
        data={previewReceipt}
        onClose={() => {
          setPreviewReceipt(null);
          if (navigateToHistoryAfterReceiptRef.current) {
            navigateToHistoryAfterReceiptRef.current = false;
            navigate("/sale-history");
          }
        }}
      />
    </div>
  );
}

