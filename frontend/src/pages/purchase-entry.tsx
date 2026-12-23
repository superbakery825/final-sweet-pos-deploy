import { useState, useRef, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { format } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, heldPurchaseCartItemSchema } from "@shared/routes";
import { queryClient } from "@/lib/queryClient";
import { ShoppingCart, Plus, Minus, Trash2, FileDown, Printer, Search, Truck, MapPin, Phone, RotateCcw, Archive, FolderOpen, RefreshCw } from "lucide-react";
import { type Customer, type Vendor } from "@shared/schema";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { ReceiptPreview } from "@/components/receipt-preview";
import { transliterateText } from "@/lib/urdu-transliteration";
import { getItemSearchRank } from "@/lib/item-search";
import { type ReceiptData } from "@/lib/receipt-generator";

interface PurchaseItem {
  itemId: number;
  itemName: string;
  itemNameUrdu?: string;
  primaryQty: number;
  secondaryQty: number;
  totalQuantity: number;
  cost: number;
  total: number;
  primaryUnit: string;
  secondaryUnit: string;
  unitsInPrimary: number;
  reorderLevel: string;
  expiryDate: string;
}

interface HeldPurchase {
  id: number;
  vendorId: number | null;
  customerId: number | null;
  bankAccountId: number | null;
  paymentMethod: "cash" | "bank";
  cashPaid: string | number;
  bankPaid: string | number;
  purchaseDate: string;
  purchaseNotes: string | null;
  isReturnMode: boolean;
  returnNotes: string | null;
  cartData: string;
  totalAmount: string | number;
  discount?: string | number;
  createdAt: string;
  vendor?: Vendor | null;
  customer?: Customer | null;
}

interface SmartSearchOption {
  id: number | string;
  label: string;
  subLabel?: string;
  extra?: string;
}

function useSmartSearch<T extends SmartSearchOption>(
  options: T[],
  onSelect: (option: T) => void,
  searchFields: (option: T, term: string) => boolean,
  rankOption?: (option: T, term: string) => number
) {
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const trimmed = term.trim();
    if (!trimmed) return [];
    const matches = options.filter((o) => searchFields(o, trimmed));
    if (!rankOption) return matches;
    return matches
      .map((o) => ({ option: o, rank: rankOption(o, trimmed) }))
      .sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.option.label.localeCompare(b.option.label, undefined, {
          sensitivity: "base",
        });
      })
      .map((entry) => entry.option);
  }, [options, term, searchFields, rankOption]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open || filtered.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % filtered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[activeIndex]) {
        onSelect(filtered[activeIndex]);
        setTerm("");
        setOpen(false);
        setActiveIndex(0);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  useEffect(() => {
    setActiveIndex(0);
  }, [term]);

  useEffect(() => {
    if (open && listRef.current) {
      const activeEl = listRef.current.children[activeIndex] as HTMLElement | undefined;
      if (activeEl) {
        activeEl.scrollIntoView({ block: "nearest" });
      }
    }
  }, [activeIndex, open, filtered.length]);

  return {
    term,
    setTerm,
    open,
    setOpen,
    activeIndex,
    filtered,
    inputRef,
    listRef,
    handleKeyDown,
    reset: () => {
      setTerm("");
      setOpen(false);
      setActiveIndex(0);
    },
  };
}

const extractErrorMessage = (body: any, fallback: string): string => {
  if (!body) return fallback;
  if (typeof body.detail === "string") return body.detail;
  if (Array.isArray(body.detail) && body.detail.length > 0) {
    return body.detail.map((d: any) => d.msg || (typeof d === "string" ? d : JSON.stringify(d))).join(", ");
  }
  if (typeof body.message === "string") return body.message;
  return fallback;
};

export default function PurchaseEntryPage() {
  const [, navigate] = useLocation();
  const searchParams = new URLSearchParams(window.location.search);
  const editPurchaseId = Number(searchParams.get("edit")) || null;
  const editReturnId = Number(searchParams.get("editReturn")) || null;
  const isEditMode = !!editPurchaseId;
  const isEditReturnMode = !!editReturnId;
  const [selectedPartyId, setSelectedPartyId] = useState<string>("");
  const [selectedPartyType, setSelectedPartyType] = useState<"vendor" | "customer" | null>(null);
  const [purchaseCart, setPurchaseCart] = useState<PurchaseItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [primaryQty, setPrimaryQty] = useState("0");
  const [secondaryQty, setSecondaryQty] = useState("1");
  const [costPerUnit, setCostPerUnit] = useState("");
  const [reorderLevel, setReorderLevel] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [showPreviewDialog, setShowPreviewDialog] = useState(false);
  const [cashPaid, setCashPaid] = useState("0");
  const [bankPaid, setBankPaid] = useState("0");
  const [discount, setDiscount] = useState<string>("0");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "bank">("cash");
  const [selectedBankId, setSelectedBankId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [isReturnMode, setIsReturnMode] = useState(false);
  const [returnNotes, setReturnNotes] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [purchaseNotes, setPurchaseNotes] = useState("");
  const [showHeldPurchases, setShowHeldPurchases] = useState(false);
  const [retrievingHeldPurchaseId, setRetrievingHeldPurchaseId] = useState<number | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<ReceiptData | null>(null);
  const navigateToHistoryAfterReceiptRef = useRef(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const primaryQtyRef = useRef<HTMLInputElement>(null);
  const secondaryQtyRef = useRef<HTMLInputElement>(null);
  const costPerUnitRef = useRef<HTMLInputElement>(null);
  const addToCartBtnRef = useRef<HTMLButtonElement>(null);
  const itemSearchRef = useRef<HTMLInputElement>(null);
  const purchaseCartScrollRef = useRef<HTMLDivElement>(null);
  const purchaseReceiptRef = useRef<{ vendor: any; partyType: "vendor" | "customer" | null; items: PurchaseItem[]; total: number; discount?: number; cashPaid: number; bankPaid: number; bankName?: string; date: Date } | null>(null);
  const loadedEditPurchaseId = useRef<number | null>(null);

  const focusItemSearch = () => {
    itemSearchRef.current?.focus();
    itemSearchRef.current?.select();
  };

  useEffect(() => {
    const handleF2 = (event: KeyboardEvent) => {
      if (event.key === "F2") {
        event.preventDefault();
        focusItemSearch();
      }
    };
    window.addEventListener("keydown", handleF2);
    return () => window.removeEventListener("keydown", handleF2);
  }, []);

  const { data: vendors = [] } = useQuery<Vendor[]>({
    queryKey: [api.vendors.list.path],
    queryFn: () => fetch(api.vendors.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: [api.customers.list.path],
    queryFn: () => fetch(api.customers.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const { data: items = [] } = useQuery<any[]>({
    queryKey: [api.items.list.path],
    queryFn: () => fetch(api.items.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });

  const { data: bankAccounts = [] } = useQuery<any[]>({
    queryKey: [api.bankAccounts.list.path],
    queryFn: () => fetch(api.bankAccounts.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });

  useEffect(() => {
    if (!isEditMode && !selectedBankId && bankAccounts.length > 0) {
      setSelectedBankId(bankAccounts[0].id);
    }
  }, [bankAccounts, selectedBankId, isEditMode]);

  const { data: heldPurchases = [], isLoading: isLoadingHeldPurchases, isError: isHeldPurchasesError } = useQuery<HeldPurchase[]>({
    queryKey: [api.heldPurchases.list.path],
    queryFn: async () => {
      const response = await fetch(api.heldPurchases.list.path);
      if (!response.ok) throw new Error("Unable to load held purchases");
      return response.json();
    },
    enabled: !isEditMode,
  });

  const { data: companySettings } = useQuery<any>({
    queryKey: ["/api/settings/company"],
  });

  const { data: editPurchase, isLoading: isLoadingEditPurchase } = useQuery<any>({
    queryKey: ["/api/purchases", editPurchaseId],
    queryFn: () => fetch(`/api/purchases/${editPurchaseId}`).then(async (response) => {
      if (!response.ok) throw new Error("Unable to load purchase");
      return response.json();
    }),
    enabled: isEditMode,
  });

  const { data: editPurchaseReturn, isLoading: isLoadingEditPurchaseReturn } = useQuery<any>({
    queryKey: ["/api/purchase-returns", editReturnId],
    queryFn: () => fetch(`/api/purchase-returns/${editReturnId}`).then(async (response) => {
      if (!response.ok) throw new Error("Unable to load purchase return");
      return response.json();
    }),
    enabled: isEditReturnMode,
  });

  useEffect(() => {
    if (!editPurchase || loadedEditPurchaseId.current === editPurchase.id) return;
    loadedEditPurchaseId.current = editPurchase.id;

    setSelectedPartyId((editPurchase.vendorId || editPurchase.customerId || "").toString());
    setSelectedPartyType(editPurchase.vendorId ? "vendor" : editPurchase.customerId ? "customer" : null);
    setPurchaseDate(format(new Date(editPurchase.date), "yyyy-MM-dd"));
    setPurchaseNotes(editPurchase.notes || "");
    const savedBankPaid = Number(editPurchase.bankPaid || 0);
    setCashPaid(Math.max(0, Number(editPurchase.paidAmount || 0) - savedBankPaid).toString());
    setBankPaid(savedBankPaid.toString());
    setDiscount(String(editPurchase.discount || 0));
    setSelectedBankId(editPurchase.bankAccountId || null);
    setPaymentMethod(savedBankPaid > 0 ? "bank" : "cash");
    setSelectedItem(null);
    setSearchTerm("");
    setPrimaryQty("0");
    setSecondaryQty("1");
    setReorderLevel("");
    setExpiryDate("");
    // Consolidate purchase items defensively by product itemId
    const consolidatedMap = new Map<number, PurchaseItem>();
    for (const purchaseItem of editPurchase.items || []) {
      const rawItemId = purchaseItem.itemId ?? purchaseItem.item_id ?? purchaseItem.item?.id;
      if (!rawItemId) continue;
      const itemId = Number(rawItemId);
      const quantity = Number(purchaseItem.quantity || 0);
      const unitsInPrimary = purchaseItem.item?.unitsInPrimary || 1;
      const cost = Number(purchaseItem.cost || purchaseItem.rate || 0);
      const lineTotal = Number(purchaseItem.total || (cost * quantity));
      const reorderLevel = (purchaseItem.reorderLevel !== undefined ? purchaseItem.reorderLevel : purchaseItem.reorder_level)?.toString() || "";
      const expiryDate = (purchaseItem.expiryDate || purchaseItem.expiry_date) ? String(purchaseItem.expiryDate || purchaseItem.expiry_date).slice(0, 10) : "";

      if (consolidatedMap.has(itemId)) {
        const existing = consolidatedMap.get(itemId)!;
        existing.totalQuantity += quantity;
        existing.primaryQty = Math.floor(existing.totalQuantity / unitsInPrimary);
        existing.secondaryQty = existing.totalQuantity % unitsInPrimary;
        existing.total = Math.round(existing.totalQuantity * existing.cost * 100) / 100;
        if (reorderLevel) existing.reorderLevel = reorderLevel;
        if (expiryDate) existing.expiryDate = expiryDate;
      } else {
        consolidatedMap.set(itemId, {
          itemId,
          itemName: purchaseItem.item?.name || purchaseItem.itemName || purchaseItem.item_name || `Item #${itemId}`,
          itemNameUrdu: purchaseItem.item?.nameUrdu || purchaseItem.item?.name_urdu || purchaseItem.itemNameUrdu || purchaseItem.name_urdu || purchaseItem.nameUrdu,
          primaryQty: Math.floor(quantity / unitsInPrimary),
          secondaryQty: quantity % unitsInPrimary,
          totalQuantity: quantity,
          cost,
          total: lineTotal,
          primaryUnit: purchaseItem.item?.primaryUnit || "unit",
          secondaryUnit: purchaseItem.item?.secondaryUnit || "piece",
          unitsInPrimary,
          reorderLevel,
          expiryDate,
        });
      }
    }
    setPurchaseCart(Array.from(consolidatedMap.values()));
  }, [editPurchase]);

  useEffect(() => {
    if (!editPurchaseReturn || loadedEditPurchaseId.current === editPurchaseReturn.id) return;
    loadedEditPurchaseId.current = editPurchaseReturn.id;
    setIsReturnMode(true);
    setPurchaseDate(editPurchaseReturn.date ? format(new Date(editPurchaseReturn.date), "yyyy-MM-dd") : format(new Date(), "yyyy-MM-dd"));
    setSelectedPartyId((editPurchaseReturn.vendorId || editPurchaseReturn.customerId || "").toString());
    setSelectedPartyType(editPurchaseReturn.vendorId ? "vendor" : editPurchaseReturn.customerId ? "customer" : null);
    setSelectedBankId(editPurchaseReturn.bankAccountId || null);
    setReturnNotes(editPurchaseReturn.notes || "");
    setCashPaid(String(editPurchaseReturn.cashPaid || editPurchaseReturn.cash_paid || 0));
    setBankPaid(String(editPurchaseReturn.bankPaid || editPurchaseReturn.bank_paid || 0));
    setDiscount("0");
    setSelectedItem(null);
    setSearchTerm("");
    setPrimaryQty("0");
    setSecondaryQty("1");

    const consolidatedMap = new Map<number, PurchaseItem>();
    for (const returnItem of editPurchaseReturn.items || []) {
      const rawItemId = returnItem.itemId ?? returnItem.item_id ?? returnItem.item?.id;
      if (!rawItemId) continue;
      const itemId = Number(rawItemId);
      const itm = items.find((i: any) => i.id === itemId);
      const quantity = Number(returnItem.quantity || 0);
      const unitsInPrimary = Number(itm?.unitsInPrimary || itm?.units_in_primary || 1) || 1;
      const cost = Number(returnItem.cost || returnItem.rate || itm?.costPrice || 0);
      const lineTotal = Number(returnItem.total || (cost * quantity));

      if (consolidatedMap.has(itemId)) {
        const existing = consolidatedMap.get(itemId)!;
        existing.totalQuantity += quantity;
        existing.primaryQty = Math.floor(existing.totalQuantity / unitsInPrimary);
        existing.secondaryQty = existing.totalQuantity % unitsInPrimary;
        existing.total = Math.round(existing.totalQuantity * existing.cost * 100) / 100;
      } else {
        consolidatedMap.set(itemId, {
          itemId,
          itemName: returnItem.item?.name || returnItem.itemName || returnItem.item_name || itm?.name || `Item #${itemId}`,
          itemNameUrdu: returnItem.item?.nameUrdu || returnItem.item?.name_urdu || returnItem.itemNameUrdu || itm?.nameUrdu || itm?.name_urdu,
          primaryQty: Math.floor(quantity / unitsInPrimary),
          secondaryQty: quantity % unitsInPrimary,
          totalQuantity: quantity,
          cost,
          total: lineTotal,
          primaryUnit: itm?.primaryUnit || itm?.primary_unit || "unit",
          secondaryUnit: itm?.secondaryUnit || itm?.secondary_unit || "piece",
          unitsInPrimary,
          reorderLevel: "",
          expiryDate: "",
        });
      }
    }
    setPurchaseCart(Array.from(consolidatedMap.values()));
  }, [editPurchaseReturn, items]);

  const selectedParty = selectedPartyType === "vendor"
    ? vendors.find((v) => v.id.toString() === selectedPartyId)
    : selectedPartyType === "customer"
    ? customers.find((c) => c.id.toString() === selectedPartyId)
    : null;
  const selectedPartyPhone = selectedPartyType === "vendor"
    ? (selectedParty as Vendor | undefined)?.contact || ""
    : (selectedParty as Customer | undefined)?.phone || "";

  const partyOptions = [
    ...vendors.map((v) => ({
      id: v.id,
      label: v.name,
      subLabel: v.contact || "No contact",
      extra: `Rs. ${Number(v.pendingBalance).toFixed(2)}`,
      partyType: "vendor" as const,
    })),
    ...customers.map((c) => ({
      id: c.id,
      label: c.name,
      subLabel: c.phone || "No phone",
      extra: `Rs. ${Number(c.pendingBalance).toFixed(2)}`,
      partyType: "customer" as const,
    })),
  ];

  // Smart search for party selection
  const partySearch = useSmartSearch(
    partyOptions,
    (option) => {
      setSelectedPartyId(option.id.toString());
      setSelectedPartyType(option.partyType);
      partySearch.reset();
      // Auto-focus item search after party selection
      setTimeout(() => {
        itemSearchRef.current?.focus();
      }, 0);
    },
    (o, term) =>
      o.label.toLowerCase().includes(term.toLowerCase()) ||
      !!o.subLabel && o.subLabel.toLowerCase().includes(term.toLowerCase())
  );

  // Smart search for items
  const itemSearch = useSmartSearch(
    items.map((item) => ({
      id: item.id,
      label: item.name,
      subLabel: `${item.primaryUnit} (${item.unitsInPrimary} ${item.secondaryUnit})`,
      extra: `Rs. ${item.costPrice}`,
      raw: item,
    })),
    (option) => {
      setSelectedItem(option.raw);
      setSearchTerm(option.label);
      setCostPerUnit(option.raw?.costPrice !== undefined && option.raw?.costPrice !== null ? String(option.raw.costPrice) : "0");
      setReorderLevel(option.raw?.reorderLevel?.toString() || option.raw?.reorder_level?.toString() || "");
      setExpiryDate(option.raw?.expiryDate ? String(option.raw.expiryDate).slice(0, 10) : (option.raw?.expiry_date ? String(option.raw.expiry_date).slice(0, 10) : ""));
      itemSearch.reset();
      // Auto-focus primary qty after item selection
      setTimeout(() => {
        primaryQtyRef.current?.focus();
        primaryQtyRef.current?.select();
      }, 0);
    },
    (o, term) => {
      const t = term.toLowerCase();
      const tUrdu = transliterateText(t);
      const raw = o.raw as any;
      const urduName = String(raw.nameUrdu || raw.name_urdu || "").toLowerCase();
      return (
        o.label.toLowerCase().includes(t) ||
        (urduName && (urduName.includes(t) || (tUrdu && urduName.includes(tUrdu)))) ||
        Boolean(raw.barcode && raw.barcode.toLowerCase().includes(t))
      );
    },
    (o, term) => {
      const t = term.toLowerCase();
      const tUrdu = transliterateText(t).toLowerCase();
      const rank = getItemSearchRank(o.raw as any, t, tUrdu);
      return rank === -1 ? 99 : rank;
    }
  );

  const createPurchaseMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await fetch(api.purchases.create.path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractErrorMessage(body, "Unable to save purchase"));
      return body;
    },
    onSuccess: (savedPurchase: any) => {
      if (purchaseReceiptRef.current) {
        setPreviewReceipt(buildPurchaseReceipt(savedPurchase?.id));
        purchaseReceiptRef.current = null;
      }
      queryClient.invalidateQueries({ queryKey: [api.purchases.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/purchases/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/items/paginated"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/expiry-alerts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/reorder-alerts"] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      setPurchaseCart([]);
      setSelectedPartyId("");
      setSelectedPartyType(null);
      setCashPaid("0");
      setBankPaid("0");
      setDiscount("0");
      setSelectedBankId(bankAccounts.length > 0 ? bankAccounts[0].id : null);
      setPaymentMethod("cash");
      setPurchaseDate(format(new Date(), "yyyy-MM-dd"));
      setPurchaseNotes("");
    },
    onError: (error: Error) => alert(error.message),
  });

  const buildPurchaseReceipt = (savedId?: number): ReceiptData | null => {
    const receipt = purchaseReceiptRef.current;
    if (!receipt) return null;
    const disc = receipt.discount || 0;
    const netPurch = Math.max(0, receipt.total - disc);
    const previousBalance = Number(receipt.vendor?.pendingBalance) || 0;
    const received = receipt.cashPaid + receipt.bankPaid;
    const isVendor = receipt.partyType !== "customer";
    const rawVendorName = receipt.vendor?.name;
    const isWalkIn = !rawVendorName || rawVendorName.toLowerCase() === "walk-in vendor" || rawVendorName.toLowerCase() === "walk-in" || rawVendorName.toLowerCase() === "walk-in customer";
    const displayName = isWalkIn ? "Walk-in" : rawVendorName;
    const hasAccountLedger = Boolean(receipt.vendor && (previousBalance !== 0 || (netPurch - received) !== 0));
    return {
      companyName: companySettings?.companyName || companySettings?.company_name || "SUPER BAKERY",
      address: companySettings?.address,
      phone1: companySettings?.phone1,
      phone2: companySettings?.phone2,
      receiptSettings: companySettings,
      receiptNo: savedId ? String(savedId) : "PURCHASE",
      date: receipt.date,
      customerName: displayName,
      customerPhone: isVendor ? receipt.vendor?.contact : receipt.vendor?.phone,
      partyAddress: receipt.vendor?.address,
      partyLabel: isVendor ? "Vendor" : "Customer",
      hasAccountLedger,
      items: receipt.items.map((item) => ({
        name: item.itemName,
        nameUrdu: item.itemNameUrdu,
        quantity: item.totalQuantity,
        unitsInPrimary: item.unitsInPrimary || 1,
        primaryUnit: item.primaryUnit,
        secondaryUnit: item.secondaryUnit,
        rate: item.cost,
        total: item.total,
      })),
      totalAmount: receipt.total,
      discount: disc,
      netBill: netPurch,
      received,
      balance: netPurch - received,
      previousBalance,
      totalPayable: netPurch + previousBalance - received,
    };
  };

  const updatePurchaseMutation = useMutation({
    mutationFn: (data: any) =>
      fetch(`/api/purchases/${editPurchaseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }).then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(extractErrorMessage(body, "Failed to update purchase"));
        return body;
      }),
    onSuccess: (updatedPurchase: any) => {
      queryClient.invalidateQueries({ queryKey: [api.purchases.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/purchases/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/items/paginated"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/expiry-alerts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/reorder-alerts"] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      if (purchaseReceiptRef.current) {
        const originalId = updatedPurchase?.id ?? (editPurchaseId ? Number(editPurchaseId) : undefined);
        navigateToHistoryAfterReceiptRef.current = true;
        setPreviewReceipt(buildPurchaseReceipt(originalId));
        purchaseReceiptRef.current = null;
      } else {
        navigate("/purchase-history");
      }
    },
    onError: (error: Error) => {
      purchaseReceiptRef.current = null;
      navigateToHistoryAfterReceiptRef.current = false;
      alert(error.message);
    },
  });

  const r2 = (n: number) => Math.round(n * 100) / 100;
  const addToCart = () => {
    if (!selectedItem) return;
    const pQty = parseFloat(primaryQty) || 0;
    const sQty = parseFloat(secondaryQty) || 0;
    const totalSecondaryUnits = r2(pQty * (selectedItem.unitsInPrimary || 1) + sQty);
    if (totalSecondaryUnits <= 0) return;

    const parsedCost = parseFloat(costPerUnit);
    const itemCost = !isNaN(parsedCost) && parsedCost >= 0 ? parsedCost : Number(selectedItem.costPrice) || 0;

    const targetId = Number(selectedItem.id);
    setPurchaseCart((prev) => {
      const existing = prev.find((i) => Number(i.itemId) === targetId);
      if (existing) {
        const newQty = r2(existing.totalQuantity + totalSecondaryUnits);
        return prev.map((i) => (Number(i.itemId) === targetId ? { ...i, totalQuantity: newQty, cost: itemCost, total: r2(newQty * itemCost) } : i));
      }
      return [
        ...prev,
        {
          itemId: targetId,
          itemName: selectedItem.name,
          itemNameUrdu: selectedItem.nameUrdu || selectedItem.name_urdu || undefined,
          primaryQty: pQty,
          secondaryQty: sQty,
          totalQuantity: totalSecondaryUnits,
          cost: itemCost,
          total: r2(itemCost * totalSecondaryUnits),
          primaryUnit: selectedItem.primaryUnit || "unit",
          secondaryUnit: selectedItem.secondaryUnit || "piece",
          unitsInPrimary: selectedItem.unitsInPrimary || 1,
          reorderLevel,
          expiryDate,
        },
      ];
    });

    setSearchTerm("");
    setSelectedItem(null);
    setPrimaryQty("0");
    setSecondaryQty("1");
    setCostPerUnit("");
    setReorderLevel("");
    setExpiryDate("");
    // Auto-focus item search after adding to cart
    setTimeout(() => {
      itemSearchRef.current?.focus();
    }, 0);
  };

  const updateCart = (itemId: number, quantity: number) => {
    const targetId = Number(itemId);
    const qty = r2(quantity);
    setPurchaseCart((prev) => prev.map((i) => (Number(i.itemId) === targetId ? { ...i, totalQuantity: qty, total: r2(qty * i.cost) } : i)));
  };

  const updateCartCost = (itemId: number, cost: number) => {
    const targetId = Number(itemId);
    setPurchaseCart((prev) => prev.map((i) => (Number(i.itemId) === targetId ? { ...i, cost, total: r2(i.totalQuantity * cost) } : i)));
  };

  const updateCartReorder = (itemId: number, reorderLevel: string) => {
    const targetId = Number(itemId);
    setPurchaseCart((prev) => prev.map((i) => (Number(i.itemId) === targetId ? { ...i, reorderLevel } : i)));
  };

  const updateCartExpiry = (itemId: number, expiryDate: string) => {
    const targetId = Number(itemId);
    setPurchaseCart((prev) => prev.map((i) => (Number(i.itemId) === targetId ? { ...i, expiryDate } : i)));
  };

  const removeItem = (itemId: number) => {
    const targetId = Number(itemId);
    setPurchaseCart((prev) => prev.filter((i) => Number(i.itemId) !== targetId));
  };

  const totalAmount = purchaseCart.reduce((sum, item) => sum + item.total, 0);
  const totalCartQuantity = purchaseCart.reduce((sum, item) => sum + item.totalQuantity, 0);

  const clearActivePurchase = () => {
    setPurchaseCart([]);
    setSearchTerm("");
    setSelectedItem(null);
    setPrimaryQty("0");
    setSecondaryQty("1");
    setReorderLevel("");
    setExpiryDate("");
    setSelectedPartyId("");
    setSelectedPartyType(null);
    setCashPaid("0");
    setBankPaid("0");
    setDiscount("0");
    setSelectedBankId(bankAccounts.length > 0 ? bankAccounts[0].id : null);
    setPaymentMethod("cash");
    setPurchaseDate(format(new Date(), "yyyy-MM-dd"));
    setPurchaseNotes("");
    setReturnNotes("");
    setIsReturnMode(false);
    partySearch.reset();
    itemSearch.reset();
  };

  const holdPurchaseMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await fetch(api.heldPurchases.create.path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractErrorMessage(body, "Unable to hold purchase"));
      return body;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.heldPurchases.list.path] });
      clearActivePurchase();
      alert("Purchase held successfully. You can process another purchase now.");
      setTimeout(() => itemSearchRef.current?.focus(), 0);
    },
    onError: (error: Error) => alert(error.message),
  });

  const deleteHeldPurchaseMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await fetch(api.heldPurchases.delete.path.replace(":id", String(id)), { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractErrorMessage(body, "Unable to remove held purchase"));
      return body;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [api.heldPurchases.list.path] }),
    onError: (error: Error) => alert(error.message),
  });

  const holdCurrentPurchase = () => {
    if (isEditMode) return;
    if (!selectedPartyId) {
      alert("Select a vendor or customer before holding a purchase.");
      return;
    }
    if (!purchaseCart.length) {
      alert("Add at least one item before holding a purchase.");
      return;
    }
    const discountNum = Math.max(0, r2(parseFloat(discount) || 0));
    const netPurch = Math.max(0, r2(totalAmount - discountNum));
    const cashPaidNum = parseFloat(cashPaid) || 0;
    const bankPaidNum = parseFloat(bankPaid) || 0;
    if (cashPaidNum < 0 || bankPaidNum < 0 || cashPaidNum + bankPaidNum > netPurch + 0.01) {
      alert("Paid amount cannot exceed the net purchase total.");
      return;
    }
    const resolvedBankId = selectedBankId || (bankAccounts.length > 0 ? bankAccounts[0].id : null);
    if (bankPaidNum > 0 && !resolvedBankId) {
      alert("Please select a bank account for bank payment.");
      return;
    }
    holdPurchaseMutation.mutate({
      vendorId: selectedPartyType === "vendor" && selectedPartyId ? Number(selectedPartyId) : null,
      customerId: selectedPartyType === "customer" && selectedPartyId ? Number(selectedPartyId) : null,
      bankAccountId: bankPaidNum > 0 ? resolvedBankId : null,
      paymentMethod: bankPaidNum > 0 ? "bank" : "cash",
      cashPaid: cashPaidNum,
      bankPaid: bankPaidNum,
      discount: discountNum,
      purchaseDate,
      purchaseNotes: purchaseNotes.trim() || null,
      isReturnMode,
      returnNotes: returnNotes.trim() || null,
      totalAmount: Math.round(totalAmount * 100) / 100,
      cartItems: purchaseCart,
    });
  };

  const retrieveHeldPurchase = async (heldPurchase: HeldPurchase) => {
    setRetrievingHeldPurchaseId(heldPurchase.id);
    try {
      const parsedCart = JSON.parse(heldPurchase.cartData);
      const validatedCart = heldPurchaseCartItemSchema.array().min(1).safeParse(parsedCart);
      if (!validatedCart.success) {
        throw new Error("This held purchase has no valid items.");
      }
      const response = await fetch(api.heldPurchases.delete.path.replace(":id", String(heldPurchase.id)), { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractErrorMessage(body, "Unable to retrieve held purchase"));
      setPurchaseCart(validatedCart.data);
      setSelectedPartyId(String(heldPurchase.vendorId || heldPurchase.customerId || ""));
      setSelectedPartyType(heldPurchase.vendorId ? "vendor" : heldPurchase.customerId ? "customer" : null);
      setSelectedBankId(heldPurchase.bankAccountId || null);
      setCashPaid(String(heldPurchase.cashPaid || 0));
      setBankPaid(String(heldPurchase.bankPaid || 0));
      setDiscount(String(heldPurchase.discount || 0));
      setPurchaseDate(String(heldPurchase.purchaseDate).slice(0, 10));
      setPurchaseNotes(heldPurchase.purchaseNotes || "");
      setIsReturnMode(Boolean(heldPurchase.isReturnMode));
      setReturnNotes(heldPurchase.returnNotes || "");
      setShowHeldPurchases(false);
      queryClient.invalidateQueries({ queryKey: [api.heldPurchases.list.path] });
      setTimeout(() => itemSearchRef.current?.focus(), 0);
    } catch (error: any) {
      alert(error.message || "Unable to retrieve held purchase");
    } finally {
      setRetrievingHeldPurchaseId(null);
    }
  };

  const handlePurchase = () => {
    if (!selectedPartyId || purchaseCart.length === 0) return;
    const cashPaidNum = parseFloat(cashPaid) || 0;
    const bankPaidNum = parseFloat(bankPaid) || 0;
    const totalPaid = cashPaidNum + bankPaidNum;
    const resolvedBankId = selectedBankId || (bankAccounts.length > 0 ? bankAccounts[0].id : null);

    if (bankPaidNum > 0 && !resolvedBankId) {
      alert("Please select or add a bank account for bank payment");
      return;
    }

    const selectedBank = bankAccounts.find((b: any) => b.id === (bankPaidNum > 0 ? resolvedBankId : selectedBankId));

    const discountNum = Math.max(0, r2(parseFloat(discount) || 0));
    const now = new Date();
    const [py, pm, pd] = (purchaseDate || "").split("-").map(Number);
    const receiptDate = py && pm && pd
      ? new Date(py, pm - 1, pd, now.getHours(), now.getMinutes(), now.getSeconds())
      : now;

    purchaseReceiptRef.current = {
      vendor: selectedParty,
      partyType: selectedPartyType,
      items: [...purchaseCart],
      total: totalAmount,
      discount: discountNum,
      cashPaid: cashPaidNum,
      bankPaid: bankPaidNum,
      bankName: selectedBank?.bankName,
      date: receiptDate,
    };
    const purchaseData: any = {
      totalAmount,
      discount: discountNum,
      paidAmount: totalPaid,
      bankPaid: bankPaidNum,
      bankAccountId: bankPaidNum > 0 ? resolvedBankId : null,
      paymentMethod: bankPaidNum > 0 && cashPaidNum > 0 ? "split" : bankPaidNum > 0 ? "bank" : cashPaidNum > 0 ? "cash" : "unpaid",
      items: purchaseCart.map((i) => ({
        itemId: i.itemId,
        quantity: i.totalQuantity,
        cost: i.cost,
        total: i.total,
        reorderLevel: i.reorderLevel ? parseInt(i.reorderLevel) : null,
        expiryDate: i.expiryDate || null,
      })),
    };
    if (selectedPartyType === "vendor" && selectedPartyId) {
      purchaseData.vendorId = parseInt(selectedPartyId);
    } else if (selectedPartyType === "customer" && selectedPartyId) {
      purchaseData.customerId = parseInt(selectedPartyId);
    }
    if (isEditMode) {
      updatePurchaseMutation.mutate({ ...purchaseData, date: purchaseDate, notes: purchaseNotes || null });
    } else {
      createPurchaseMutation.mutate({ ...purchaseData, date: purchaseDate, notes: purchaseNotes.trim() || null });
    }
  };

  const createPurchaseReturnMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await fetch("/api/purchase-returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(extractErrorMessage(body, "Purchase return could not be saved"));
      }
      return body;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.purchases.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/reports/profit-summary"] });
      clearActivePurchase();
      alert("Purchase return recorded successfully!");
    },
    onError: (error: any) => {
      alert(`Error: ${error.message}`);
    },
  });

  const handlePurchaseReturn = () => {
    if (!selectedPartyId || purchaseCart.length === 0) {
      alert("Please select a party and add at least one item to return.");
      return;
    }
    const resolvedBankId = selectedBankId || (bankAccounts.length > 0 ? bankAccounts[0].id : null);
    const bankPaidNum = parseFloat(bankPaid) || 0;
    const cashPaidNum = parseFloat(cashPaid) || 0;

    if (bankPaidNum > 0 && !resolvedBankId) {
      alert("Please select a bank account for bank transfer refund.");
      return;
    }

    const returnAmount = r2(purchaseCart.reduce((sum, item) => sum + item.total, 0));
    const appliedCash = r2(cashPaidNum);
    const appliedBank = r2(bankPaidNum);
    const totalReceived = r2(appliedCash + appliedBank);
    const vendorCredit = r2(returnAmount - totalReceived);

    const effMethod = appliedCash > 0 && appliedBank > 0
      ? "split"
      : appliedBank > 0 && appliedCash === 0 && vendorCredit === 0
      ? "bank"
      : appliedCash > 0 && appliedBank === 0 && vendorCredit === 0
      ? "cash"
      : "credit";

    const returnData: any = {
      totalAmount: returnAmount,
      cashPaid: appliedCash,
      bankPaid: appliedBank,
      refundMethod: effMethod,
      bankAccountId: appliedBank > 0 ? resolvedBankId : null,
      notes: (purchaseNotes || returnNotes || "Purchase Return").trim(),
      date: purchaseDate,
      items: purchaseCart.map((i) => ({
        itemId: i.itemId,
        quantity: i.totalQuantity,
        cost: i.cost,
        total: i.total,
      })),
    };
    if (selectedPartyType === "vendor") {
      returnData.vendorId = parseInt(selectedPartyId);
    } else if (selectedPartyType === "customer") {
      returnData.customerId = parseInt(selectedPartyId);
    }
    if (isEditReturnMode) {
      updatePurchaseReturnMutation.mutate(returnData);
    } else {
      createPurchaseReturnMutation.mutate(returnData);
    }
  };

  const updatePurchaseReturnMutation = useMutation({
    mutationFn: (data: any) =>
      fetch(`/api/purchase-returns/${editReturnId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }).then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(extractErrorMessage(body, "Failed to update purchase return"));
        return body;
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.purchases.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/reports/profit-summary"] });
      alert("Purchase return updated successfully!");
      navigate("/purchase-history");
    },
    onError: (error: Error) => alert(error.message),
  });

  const generatePurchasePDF = (data: { vendor: any; items: PurchaseItem[]; total: number; discount?: number; cashPaid: number; bankPaid: number; bankName?: string }) => {
    try {
      const doc = new jsPDF();
      const pageWidth = doc.internal.pageSize.width;
      doc.setFontSize(20);
      doc.text(companySettings?.companyName || companySettings?.company_name || "SUPER BAKERY", pageWidth / 2, 15, { align: "center" });
      doc.setFontSize(12);
      doc.text("Purchase Receipt", pageWidth / 2, 22, { align: "center" });
      doc.setFontSize(10);
      doc.text(`Vendor: ${data.vendor?.name || "Unknown"}`, 14, 35);
      doc.text(`Date: ${new Date().toLocaleString()}`, 14, 40);
      if (data.vendor?.contact) doc.text(`Contact: ${data.vendor.contact}`, 14, 45);
      if (data.vendor?.distributorName) doc.text(`Distributor: ${data.vendor.distributorName}`, 14, 50);
      if (data.vendor?.address) doc.text(`Address: ${data.vendor.address}`, 14, 55);

      const tableData = data.items.map((item) => {
        const p = Math.floor(item.totalQuantity / item.unitsInPrimary);
        const s = item.totalQuantity % item.unitsInPrimary;
        const qtyStr = `${p} ${item.primaryUnit}${s > 0 ? ` + ${s} ${item.secondaryUnit}` : ""}`;
        return [item.itemName, qtyStr, `Rs. ${item.cost.toFixed(2)}`, `Rs. ${item.total.toFixed(2)}`, item.reorderLevel || "-", item.expiryDate || "-"];
      });

      autoTable(doc, {
        head: [["Item", "Quantity", "Cost/Unit", "Total", "Reorder Lvl", "Expiry"]],
        body: tableData,
        startY: 60,
        theme: "grid",
        headStyles: { fillColor: [220, 53, 69] },
        styles: { fontSize: 8 },
      });

      const finalY = (doc as any).lastAutoTable?.finalY || 60;
      const prevBal = Number(data.vendor?.pendingBalance) || 0;
      const disc = Number(data.discount) || 0;
      const netPurch = Math.max(0, Number(data.total || 0) - disc);
      const totalPaid = (Number(data.cashPaid) || 0) + (Number(data.bankPaid) || 0);
      const currentBal = netPurch - totalPaid;
      const finalRemaining = prevBal + netPurch - totalPaid;
      const totalItemsCount = data.items.length;
      const totalQtySum = data.items.reduce((sum, item) => sum + Number(item.totalQuantity || 0), 0);

      let yPos = finalY + 8;
      autoTable(doc, {
        startY: yPos,
        body: [
          [`Total Items: ${totalItemsCount}`, `Total Bill: ${Number(data.total || 0).toFixed(2)}`],
          [`Total Qty: ${totalQtySum.toFixed(3)}`, `Less: ${disc.toFixed(2)}`],
          [`Previous Balance: ${prevBal.toFixed(2)}`, `Current Bill: ${netPurch.toFixed(2)}`],
          [`Current Balance: ${currentBal.toFixed(2)}`, `Received: ${totalPaid.toFixed(2)}`],
          [`Total Balance: ${finalRemaining.toFixed(2)}`, `Current Balance: ${currentBal.toFixed(2)}`],
        ],
        theme: "plain",
        styles: { font: "times", fontSize: 10, cellPadding: 1.5 },
        columnStyles: {
          0: { halign: "left" },
          1: { halign: "right" },
        },
        margin: { left: 14, right: 14 },
      });
      yPos = ((doc as any).lastAutoTable?.finalY || yPos) + 8;
      doc.setFont("times", "normal");
      doc.setFontSize(8);
      doc.text("Software by NORAIZ ph:0304-7991150", pageWidth / 2, yPos, { align: "center" });

      const blob = doc.output("blob");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `purchase_${data.vendor?.name?.trim() || "vendor"}_${Date.now()}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("PDF Generation Error:", error);
      alert("Failed to generate PDF");
    }
  };

  if ((isEditMode && isLoadingEditPurchase) || (isEditReturnMode && isLoadingEditPurchaseReturn)) {
    return <div className="p-6 text-muted-foreground">{isEditReturnMode ? "Loading purchase return..." : "Loading purchase bill..."}</div>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3 lg:overflow-hidden lg:p-4">
      <div className="relative z-30 flex shrink-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Purchases</div>
              <h1 className="text-lg font-bold leading-tight">{isEditReturnMode ? `Edit Purchase Return #${editReturnId}` : isEditMode ? `Edit Purchase #${editPurchaseId}` : "Purchase Entry"}</h1>
            </div>
            {(isEditMode || isEditReturnMode) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate("/purchase-history")}
                data-testid="button-cancel-edit-purchase"
              >
                Cancel Edit
              </Button>
            )}
            {!isEditMode && !isEditReturnMode && <Button
            variant={isReturnMode ? "destructive" : "outline"}
            size="sm"
            onClick={() => {
              setIsReturnMode(!isReturnMode);
              setPurchaseCart([]);
              setSelectedPartyId("");
              setSelectedPartyType(null);
            }}
            data-testid="button-return-mode-purchase"
          >
            <RotateCcw className="h-4 w-4 mr-2" />
            {isReturnMode ? "Return Mode ON" : "Purchase Return"}
            </Button>}
          <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
            {!isEditMode && !isEditReturnMode && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowHeldPurchases(true)}
                data-testid="button-retrieve-held-purchases"
              >
                <FolderOpen className="mr-2 h-4 w-4" />
                Retrieve{heldPurchases.length ? ` (${heldPurchases.length})` : ""}
              </Button>
            )}
            <Label htmlFor="purchase-date" className="text-xs font-medium text-muted-foreground">Date</Label>
            <Input
              id="purchase-date"
              type="date"
              value={purchaseDate}
              onChange={(event) => setPurchaseDate(event.target.value || format(new Date(), "yyyy-MM-dd"))}
              required
              className="h-9 w-[9.5rem] text-sm"
              data-testid="input-purchase-date"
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
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: [api.items.list.path] }),
                    queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] }),
                    queryClient.invalidateQueries({ queryKey: [api.customers.list.path] }),
                    queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] }),
                    queryClient.invalidateQueries({ queryKey: [api.heldPurchases.list.path] }),
                    queryClient.invalidateQueries({ queryKey: ["/api/settings/company"] }),
                    queryClient.refetchQueries(),
                  ]);
                  clearActivePurchase();
                } finally {
                  setIsRefreshing(false);
                }
              }}
              data-testid="button-refresh-purchase-entry"
            >
              <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>
        <Card className={`w-full overflow-visible ${isReturnMode ? "border-red-500 border-2" : ""}`}>
          <CardContent className="p-2.5">
            <div className="relative grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(190px,1.35fr)_repeat(4,minmax(0,1fr))] lg:items-center">
              <div className="relative min-w-0">
              <Label className="mb-1 block text-[11px] font-medium text-muted-foreground">Search Party</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  ref={partySearch.inputRef}
                  placeholder="Search by name or contact..."
                  value={selectedParty ? selectedParty.name : partySearch.term}
                  onChange={(e) => {
                    if (selectedParty) {
                      setSelectedPartyId("");
                      setSelectedPartyType(null);
                    }
                    partySearch.setTerm(e.target.value);
                    partySearch.setOpen(true);
                  }}
                  onFocus={() => partySearch.setOpen(true)}
                  onKeyDown={partySearch.handleKeyDown}
                   className="w-full pl-9"
                  data-testid="input-search-vendor"
                />
                {selectedParty && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6"
                    onClick={() => {
                      setSelectedPartyId("");
                      setSelectedPartyType(null);
                      partySearch.reset();
                    }}
                    data-testid="button-clear-vendor"
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                )}
              </div>
              {partySearch.open && !selectedParty && partySearch.filtered.length > 0 && (
                <div ref={partySearch.listRef} className="absolute z-50 w-full mt-1 bg-popover border rounded-md shadow-lg max-h-60 overflow-y-auto">
                  {partySearch.filtered.map((v, idx) => (
                    <div
                      key={v.id}
                      data-index={idx}
                      className={`p-3 cursor-pointer border-b last:border-0 flex justify-between items-center ${idx === partySearch.activeIndex ? "bg-accent" : "hover:bg-accent/50"}`}
                      onClick={() => {
                        setSelectedPartyId(v.id.toString());
                        setSelectedPartyType(v.partyType);
                        partySearch.reset();
                        setTimeout(() => itemSearchRef.current?.focus(), 0);
                      }}
                      data-testid={`option-vendor-${v.id}`}
                    >
                      <div className="flex-1">
                        <div className="font-medium text-sm">{v.label}</div>
                        <div className="text-xs text-muted-foreground">{v.subLabel}</div>
                      </div>
                      <div className="text-xs text-muted-foreground">{v.extra}</div>
                      <span className={`ml-2 text-[10px] px-1.5 py-0.5 rounded ${v.partyType === "vendor" ? "bg-blue-100 text-blue-700" : "bg-green-100 text-green-700"}`}>
                        {v.partyType === "vendor" ? "Vendor" : "Customer"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              </div>
              <div className="flex min-w-0 items-center gap-2 rounded bg-muted/50 p-2 text-sm" data-testid="display-purchase-party-name">
                <Truck className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="text-[10px] text-muted-foreground">{selectedPartyType === "vendor" ? "Vendor Name" : selectedPartyType === "customer" ? "Customer Name" : "Party Name"}</div>
                  <div className="truncate font-medium">{selectedParty?.name || ""}</div>
                </div>
              </div>
              <div className="flex min-w-0 items-center gap-2 rounded bg-muted/50 p-2 text-sm" data-testid="display-purchase-party-address">
                <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="text-[10px] text-muted-foreground">Address</div>
                  <div className="truncate font-medium">{selectedParty?.address || ""}</div>
                </div>
              </div>
              <div className="flex min-w-0 items-center gap-2 rounded bg-muted/50 p-2 text-sm" data-testid="display-purchase-party-phone">
                <Phone className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="text-[10px] text-muted-foreground">Phone Number</div>
                  <div className="truncate font-medium">{selectedPartyPhone}</div>
                </div>
              </div>
              <div className="flex min-w-0 items-center gap-2 rounded bg-muted/50 p-2 text-sm" data-testid="display-purchase-party-type">
                <div className="min-w-0">
                  <div className="text-[10px] text-muted-foreground">Type</div>
                  <div className={`truncate font-medium ${selectedPartyType === "vendor" ? "text-blue-600" : selectedPartyType === "customer" ? "text-green-600" : ""}`}>
                    {selectedPartyType === "vendor" ? "Vendor" : selectedPartyType === "customer" ? "Customer" : ""}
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
              <div className="mt-1 flex flex-col gap-2.5">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Input
                      ref={itemSearchRef}
                      placeholder="Search by name or scan barcode..."
                      value={selectedItem ? selectedItem.name : itemSearch.term}
                      onChange={(e) => {
                        if (selectedItem) {
                          setSelectedItem(null);
                          setCostPerUnit("");
                        }
                        setSearchTerm(e.target.value);
                        itemSearch.setTerm(e.target.value);
                        itemSearch.setOpen(true);
                      }}
                      onFocus={() => itemSearch.setOpen(true)}
                      onKeyDown={(e) => {
                        itemSearch.handleKeyDown(e);
                        if (e.key === "Enter" && itemSearch.filtered.length === 0 && selectedItem) {
                          e.preventDefault();
                          addToCartBtnRef.current?.focus();
                        }
                      }}
                      data-testid="input-search-items-purchase"
                    />
                    {selectedItem && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6"
                        onClick={() => {
                          setSelectedItem(null);
                          setCostPerUnit("");
                          setSearchTerm("");
                          itemSearch.reset();
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                    {itemSearch.open && !selectedItem && itemSearch.filtered.length > 0 && (
                      <div ref={itemSearch.listRef} className="absolute z-50 w-full mt-1 bg-popover border rounded-md shadow-lg max-h-60 overflow-y-auto">
                        {itemSearch.filtered.map((item, idx) => (
                          <div
                            key={item.id}
                            data-index={idx}
                            className={`p-3 cursor-pointer flex justify-between items-center border-b last:border-0 ${idx === itemSearch.activeIndex ? "bg-accent" : "hover:bg-accent/50"}`}
                            onClick={() => {
                              setSelectedItem(item.raw);
                              setSearchTerm(item.label);
                              setCostPerUnit(item.raw?.costPrice !== undefined && item.raw?.costPrice !== null ? String(item.raw.costPrice) : "0");
                              setReorderLevel(item.raw?.reorderLevel?.toString() || item.raw?.reorder_level?.toString() || "");
                              setExpiryDate(item.raw?.expiryDate ? String(item.raw.expiryDate).slice(0, 10) : (item.raw?.expiry_date ? String(item.raw.expiry_date).slice(0, 10) : ""));
                              itemSearch.reset();
                              setTimeout(() => {
                                primaryQtyRef.current?.focus();
                                primaryQtyRef.current?.select();
                              }, 0);
                            }}
                            data-testid={`option-item-${item.id}`}
                          >
                            <div>
                              <div className="font-medium text-sm">{item.label}</div>
                              {((item.raw as any).nameUrdu || (item.raw as any).name_urdu) && (
                                <div className="text-xs font-urdu text-primary font-semibold" dir="rtl">
                                  {(item.raw as any).nameUrdu || (item.raw as any).name_urdu}
                                </div>
                              )}
                              <div className="text-xs text-muted-foreground">{item.subLabel}</div>
                            </div>
                            <div className="text-xs text-muted-foreground">{item.extra}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0 px-3 font-mono text-xs"
                    title="Focus item search (F2)"
                    onClick={focusItemSearch}
                    data-testid="button-focus-item-search-purchase"
                  >
                    F2
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-3 items-end sm:grid-cols-3 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
                  <div className="min-w-0">
                    <Label className="text-xs mb-1 block truncate">Qty ({selectedItem?.primaryUnit || "Primary"})</Label>
                    <Input
                      ref={primaryQtyRef}
                      type="number"
                      min="0"
                      value={primaryQty}
                      onChange={(e) => setPrimaryQty(e.target.value)}
                      className="h-9 w-full"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          secondaryQtyRef.current?.focus();
                          secondaryQtyRef.current?.select();
                        }
                      }}
                      data-testid="input-primary-qty-purchase"
                    />
                  </div>
                  <div className="min-w-0">
                    <Label className="text-xs mb-1 block truncate">Qty ({selectedItem?.secondaryUnit || "Secondary"})</Label>
                    <Input
                      ref={secondaryQtyRef}
                      type="number"
                      min="0"
                      value={secondaryQty}
                      onChange={(e) => setSecondaryQty(e.target.value)}
                      className="h-9 w-full"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          costPerUnitRef.current?.focus();
                          costPerUnitRef.current?.select();
                        }
                      }}
                      data-testid="input-secondary-qty-purchase"
                    />
                  </div>
                  <div className="min-w-0">
                    <Label className="text-xs mb-1 block truncate">Cost/Unit</Label>
                    <Input
                      ref={costPerUnitRef}
                      type="number"
                      min="0"
                      step="0.01"
                      value={costPerUnit}
                      onChange={(e) => setCostPerUnit(e.target.value)}
                      placeholder="Cost/Unit"
                      className="h-9 w-full"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addToCartBtnRef.current?.focus();
                        }
                      }}
                      data-testid="input-cost-per-unit-purchase"
                    />
                  </div>
                  <div className="min-w-0">
                    <Label className="text-xs mb-1 block truncate">Reorder Level</Label>
                    <Input type="number" min="0" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} placeholder="Min stock" className="h-9 w-full" />
                  </div>
                  <div className="min-w-0">
                    <Label className="text-xs mb-1 block truncate">Expiry Date</Label>
                    <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className="h-9 w-full" />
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
                    data-testid="button-add-to-cart-purchase"
                  >
                    Add to Cart
                  </Button>
                </div>
              </div>
            </CardHeader>
          </Card>

          <Card className={`order-2 flex flex-col overflow-hidden lg:min-h-0 lg:flex-1 ${isReturnMode ? "border-red-500 border-2" : ""}`}>
            <CardHeader className="shrink-0 p-4 pb-3">
              <CardTitle className="text-base">{isReturnMode ? "Return Cart" : "Cart Details"}</CardTitle>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col p-4 pt-0">
              <div ref={purchaseCartScrollRef} className="min-h-0 flex-1 overflow-auto overscroll-contain">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/50 border-b">
                      <th className="text-center p-3 whitespace-nowrap">Quantity</th>
                      <th className="text-left p-3">Item</th>
                      <th className="text-center p-3">Quantity</th>
                      <th className="text-right p-3">Cost</th>
                      <th className="text-right p-3">Total</th>
                      <th className="text-center p-3">Reorder</th>
                      <th className="text-center p-3">Expiry</th>
                      <th className="p-3"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchaseCart.map((item) => {
                      const p = Math.floor(item.totalQuantity / item.unitsInPrimary);
                      const s = item.totalQuantity % item.unitsInPrimary;
                      return (
                        <tr key={item.itemId} className="border-b last:border-0">
                          <td className="p-3 text-center font-medium tabular-nums whitespace-nowrap">
                            {item.totalQuantity}
                          </td>
                          <td className="p-3 font-medium">{item.itemName}</td>
                          <td className="p-3 text-center">
                            <div className="flex flex-col items-center">
                              <div className="flex items-center gap-1">
                                <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => updateCart(item.itemId, Math.max(0.01, parseFloat((item.totalQuantity - 1).toFixed(2))))}>
                                  <Minus className="h-3 w-3" />
                                </Button>
                                <Input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  value={item.totalQuantity}
                                  onChange={(e) => {
                                    const v = parseFloat(e.target.value);
                                    if (!isNaN(v) && v > 0) updateCart(item.itemId, v);
                                  }}
                                  className="h-7 w-16 text-center font-medium text-sm"
                                />
                                <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => updateCart(item.itemId, item.totalQuantity + 1)}>
                                  <Plus className="h-3 w-3" />
                                </Button>
                              </div>
                              {(p > 0 || s > 0) && (
                                <div className="text-[10px] text-muted-foreground">
                                  {p} {item.primaryUnit} {s > 0 ? `+ ${parseFloat(s.toFixed(2))} ${item.secondaryUnit}` : ""}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="p-3 text-right">
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.cost}
                              onChange={(event) => updateCartCost(item.itemId, Number(event.target.value) || 0)}
                              className="ml-auto h-8 w-24 text-right"
                            />
                          </td>
                          <td className="p-3 text-right font-bold">Rs. {item.total.toFixed(2)}</td>
                          <td className="p-3 text-center">
                            <Input
                              type="number"
                              min="0"
                              value={item.reorderLevel || ""}
                              placeholder="Min"
                              onChange={(e) => updateCartReorder(item.itemId, e.target.value)}
                              className="h-8 w-20 text-center mx-auto text-xs"
                            />
                          </td>
                          <td className="p-3 text-center">
                            <Input
                              type="date"
                              value={item.expiryDate || ""}
                              onChange={(e) => updateCartExpiry(item.itemId, e.target.value)}
                              className="h-8 w-32 text-xs mx-auto"
                            />
                          </td>
                          <td className="p-3 text-right">
                            <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => removeItem(item.itemId)}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                    {purchaseCart.length === 0 && (
                      <tr>
                        <td colSpan={8} className="p-8 text-center text-muted-foreground">No items added yet</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex shrink-0 flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm" data-testid="cart-totals-purchase">
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">Total Items:</span>
                  <span className="font-bold">{purchaseCart.length}</span>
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

        {/* Purchase Summary */}
        <div className="min-w-0 lg:min-h-0">
          <Card className={`flex flex-col overflow-hidden lg:h-full lg:min-h-0 ${isReturnMode ? "border-red-500 border-2" : ""}`}>
            <CardHeader className="shrink-0 p-4 pb-3">
              <CardTitle className="text-base">{isReturnMode ? "Return Summary" : isEditMode ? "Edit Purchase Summary" : "Purchase Summary"}</CardTitle>
            </CardHeader>
              <CardContent className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 pt-0">
                <div className="min-h-0 flex-1 overflow-y-auto space-y-2 pr-1.5 pb-2">
                  {(() => {
                  const editPurchaseRemaining = isEditMode && editPurchase
                    ? (Number(editPurchase.totalAmount || editPurchase.total_amount || 0) - Number(editPurchase.discount || 0)) - Number(editPurchase.paidAmount || editPurchase.paid_amount || 0)
                    : 0;
                  const rawPrevBalance = Number(selectedParty?.pendingBalance ?? (selectedParty as any)?.pending_balance ?? 0);
                  const prevBalance = Math.round((rawPrevBalance - editPurchaseRemaining) * 100) / 100;
                  const discountNum = Math.max(0, r2(parseFloat(discount) || 0));
                  const netTotal = Math.max(0, r2(totalAmount - discountNum));
                  const grandTotal = isReturnMode ? r2(totalAmount) : r2(prevBalance + netTotal);
                  const cashPaidNum = parseFloat(cashPaid) || 0;
                  const bankPaidNum = parseFloat(bankPaid) || 0;
                  const totalPaid = r2(cashPaidNum + bankPaidNum);
                  const remaining = r2(grandTotal - totalPaid);
                  const returnVendorCredit = isReturnMode ? Math.max(0, r2(totalAmount - totalPaid)) : 0;
                  return (
                    <>
                      <div className="bg-muted/50 p-2.5 rounded-md" data-testid="section-purchase-previous-balance">
                        <div className="flex justify-between items-center text-sm">
                          <span className="text-muted-foreground">Previous Balance:</span>
                          <span className={`font-medium ${prevBalance < 0 ? "text-green-600" : prevBalance > 0 ? "text-destructive" : "text-muted-foreground"}`}>
                            {prevBalance < 0 ? `(Rs. ${Math.abs(prevBalance).toFixed(2)}) Credit` : `Rs. ${prevBalance.toFixed(2)}`}
                          </span>
                        </div>
                      </div>
                      <div className="bg-muted/50 p-2.5 rounded-md" data-testid="section-purchase-current-bill">
                        <div className="flex justify-between items-center text-sm">
                          <span className="text-muted-foreground">{isReturnMode ? "Return Total:" : "Current Bill:"}</span>
                          <span className={`font-medium ${isReturnMode ? "text-red-600 font-bold" : "text-primary"}`}>Rs. {totalAmount.toFixed(2)}</span>
                        </div>
                      </div>
                      {!isReturnMode && (
                        <div className="bg-muted/50 p-2.5 rounded-md space-y-1.5" data-testid="section-purchase-discount">
                          <div className="flex justify-between items-center text-sm">
                            <Label htmlFor="purchase-discount" className="text-xs text-muted-foreground font-medium cursor-pointer">
                              Discount (Rs):
                            </Label>
                            <Input
                              id="purchase-discount"
                              data-testid="input-purchase-discount"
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
                              <span className="font-semibold text-foreground">Rs. {netTotal.toFixed(2)}</span>
                            </div>
                          )}
                        </div>
                      )}
                      <div className={`p-2.5 rounded-md border ${isReturnMode ? "bg-red-50 border-red-200 text-red-700" : "bg-primary/10 border-primary/20 text-primary"}`} data-testid="section-purchase-grand-total">
                        <div className="flex justify-between items-center text-lg font-bold">
                          <span>{isReturnMode ? "Total Return:" : "Grand Total:"}</span>
                          <span>Rs. {grandTotal.toFixed(2)}</span>
                        </div>
                      </div>
                      {/* Payment Fields: Cash and Bank Transfer at the same time */}
                      <div className="bg-muted/50 p-2.5 rounded-md space-y-2.5 border" data-testid="section-purchase-split-payment">
                        <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground border-b pb-1">
                          <span>{isReturnMode ? "Refund Received (Cash & Bank)" : "Payment Split (Cash & Bank)"}</span>
                          <span className="text-[11px] font-normal">{isReturnMode ? "Total Received:" : "Total Paid:"} Rs. {totalPaid.toFixed(2)}</span>
                        </div>

                        {/* Cash Payment Field */}
                        <div className="space-y-1">
                          <div className="flex justify-between items-center">
                            <Label htmlFor="purchase-cash-paid" className="text-xs font-medium text-foreground">{isReturnMode ? "Cash Received" : "Cash Paid"}</Label>
                            <span className="text-[11px] text-muted-foreground">Rs. {cashPaidNum.toFixed(2)}</span>
                          </div>
                          <Input
                            id="purchase-cash-paid"
                            type="number"
                            step="any"
                            min="0"
                            value={cashPaid}
                            onChange={(e) => setCashPaid(e.target.value)}
                            placeholder="0"
                            className="h-8 text-base font-bold text-green-600"
                            data-testid="input-vendor-cash-paid"
                          />
                        </div>

                        {/* Bank Payment Field */}
                        <div className="space-y-1 pt-1 border-t border-border/40">
                          <div className="flex justify-between items-center">
                            <Label htmlFor="purchase-bank-paid" className="text-xs font-medium text-foreground">{isReturnMode ? "Bank Transfer Received" : "Bank Paid"}</Label>
                            <span className="text-[11px] text-muted-foreground">Rs. {bankPaidNum.toFixed(2)}</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            <Select
                              value={selectedBankId?.toString() || ""}
                              onValueChange={(v) => setSelectedBankId(v ? parseInt(v) : null)}
                            >
                              <SelectTrigger data-testid="select-vendor-bank" className="h-8 text-xs">
                                <SelectValue placeholder={bankAccounts.length === 0 ? "No banks" : "Select bank..."} />
                              </SelectTrigger>
                              <SelectContent>
                                {bankAccounts.map((bank: any) => (
                                  <SelectItem key={bank.id} value={bank.id.toString()}>
                                    {bank.bankName} (Rs. {Number(bank.balance).toFixed(2)})
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Input
                              id="purchase-bank-paid"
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
                              data-testid="input-vendor-bank-paid"
                            />
                          </div>
                        </div>
                      </div>
                      <div className={`p-2.5 rounded-md border ${
                        isReturnMode
                          ? (returnVendorCredit > 0 ? "bg-amber-500/10 border-amber-500/20" : "bg-green-500/10 border-green-500/20")
                          : (remaining > 0 ? "bg-destructive/10 border-destructive/20" : "bg-green-500/10 border-green-500/20")
                      }`} data-testid="section-purchase-final-remaining">
                        <div className="flex justify-between items-center text-lg font-bold">
                          <span>{isReturnMode ? (returnVendorCredit > 0 ? (selectedPartyType === "customer" ? "Customer Credit:" : "Vendor Credit:") : "Refund Settled:") : "Final Remaining:"}</span>
                          <span className={isReturnMode ? (returnVendorCredit > 0 ? "text-amber-600" : "text-green-600") : (remaining > 0 ? "text-destructive" : "text-green-600")}>
                            Rs. {isReturnMode ? returnVendorCredit.toFixed(2) : remaining.toFixed(2)}
                          </span>
                        </div>
                        {isReturnMode && returnVendorCredit > 0 && (
                          <div className="text-[11px] text-muted-foreground mt-0.5">
                            {selectedParty ? `Will be credited against ${selectedParty.name}'s balance` : "Will be credited against vendor balance"}
                          </div>
                        )}
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">{isReturnMode ? "Return Notes (optional)" : "Notes"}</Label>
                        <Input value={purchaseNotes} onChange={(event) => setPurchaseNotes(event.target.value)} placeholder={isReturnMode ? "Reason for return..." : "Optional purchase notes"} />
                      </div>
                    </>
                  );
                  })()}
                </div>
              <div className={`mt-auto grid shrink-0 gap-2 border-t pt-3 ${isEditMode || isEditReturnMode ? "grid-cols-1" : "grid-cols-2"}`}>
                {!isEditMode && !isEditReturnMode && (
                  <Button
                    className="h-11"
                    variant="outline"
                    onClick={holdCurrentPurchase}
                    disabled={!selectedPartyId || purchaseCart.length === 0 || holdPurchaseMutation.isPending}
                    data-testid="button-hold-purchase"
                  >
                    <Archive className="mr-2 h-4 w-4" />
                    {holdPurchaseMutation.isPending ? "Holding..." : "Hold"}
                  </Button>
                )}
                <Button
                  className="h-11"
                  variant={isReturnMode ? "destructive" : "default"}
                  disabled={!selectedPartyId || purchaseCart.length === 0 || createPurchaseMutation.isPending || updatePurchaseMutation.isPending || createPurchaseReturnMutation.isPending || updatePurchaseReturnMutation.isPending}
                  onClick={() => isReturnMode ? handlePurchaseReturn() : handlePurchase()}
                  data-testid="button-submit-purchase"
                >
                  {isReturnMode ? (
                    <><RotateCcw className="mr-2 h-5 w-5" /> {(createPurchaseReturnMutation.isPending || updatePurchaseReturnMutation.isPending) ? "Processing Return..." : (isEditReturnMode ? "Update Purchase Return" : "Record Return")}</>
                  ) : (
                    <><Printer className="mr-2 h-5 w-5" /> {updatePurchaseMutation.isPending ? "Updating..." : isEditMode ? "Update Purchase" : "Save & Print"}</>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={showHeldPurchases} onOpenChange={setShowHeldPurchases}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-hidden sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Retrieve Held Purchases</DialogTitle>
          </DialogHeader>
          <div className="max-h-[60dvh] space-y-2 overflow-y-auto pr-1">
            {isLoadingHeldPurchases ? (
              <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                Loading held purchases...
              </div>
            ) : isHeldPurchasesError ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
                Held purchases could not be loaded. Close and reopen this dialog to try again.
              </div>
            ) : heldPurchases.length === 0 ? (
              <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                No purchases are currently on hold.
              </div>
            ) : heldPurchases.map((heldPurchase) => {
              const party = heldPurchase.vendor || heldPurchase.customer;
              const itemCount = (() => {
                try {
                  const parsed = JSON.parse(heldPurchase.cartData);
                  return Array.isArray(parsed) ? parsed.length : 0;
                } catch {
                  return 0;
                }
              })();
              return (
                <div key={heldPurchase.id} className="rounded-md border bg-muted/20 p-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{party?.name || "Unknown party"}</span>
                        <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase">
                          {heldPurchase.vendorId ? "Vendor" : "Customer"}
                        </span>
                        {heldPurchase.isReturnMode && (
                          <span className="rounded bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold text-destructive">RETURN</span>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {itemCount} item{itemCount === 1 ? "" : "s"} · Rs. {Number(heldPurchase.totalAmount || 0).toFixed(2)} · Purchase date {String(heldPurchase.purchaseDate).slice(0, 10)}
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        Held {new Date(heldPurchase.createdAt).toLocaleString()}
                        {heldPurchase.purchaseNotes ? ` · ${heldPurchase.purchaseNotes}` : ""}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        onClick={() => retrieveHeldPurchase(heldPurchase)}
                        disabled={retrievingHeldPurchaseId !== null}
                        data-testid={`button-retrieve-held-purchase-${heldPurchase.id}`}
                      >
                        <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
                        {retrievingHeldPurchaseId === heldPurchase.id ? "Retrieving..." : "Retrieve"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive hover:text-destructive"
                        onClick={() => {
                          if (window.confirm("Remove this held purchase? This cannot be undone.")) {
                            deleteHeldPurchaseMutation.mutate(heldPurchase.id);
                          }
                        }}
                        disabled={deleteHeldPurchaseMutation.isPending || retrievingHeldPurchaseId !== null}
                        data-testid={`button-delete-held-purchase-${heldPurchase.id}`}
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

      {/* Preview Dialog */}
      <Dialog open={showPreviewDialog} onOpenChange={setShowPreviewDialog}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Purchase Receipt Preview</DialogTitle>
          </DialogHeader>
          {selectedParty && (
            <div className="space-y-4">
              <div className="text-center border-b pb-4">
                <h2 className="text-xl font-bold">SUPER BAKERY</h2>
                <p className="text-sm text-muted-foreground">Purchase Receipt</p>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div><span className="text-muted-foreground">Party:</span> {selectedParty.name} <span className={`text-[10px] px-1.5 py-0.5 rounded ${selectedPartyType === "vendor" ? "bg-blue-100 text-blue-700" : "bg-green-100 text-green-700"}`}>{selectedPartyType === "vendor" ? "Vendor" : "Customer"}</span></div>
                <div><span className="text-muted-foreground">Date:</span> {new Date(`${purchaseDate}T12:00:00`).toLocaleDateString()}</div>
                {(selectedParty as any).contact && <div><span className="text-muted-foreground">Contact:</span> {(selectedParty as any).contact}</div>}
                {(selectedParty as any).distributorName && <div><span className="text-muted-foreground">Distributor:</span> {(selectedParty as any).distributorName}</div>}
                {(selectedParty as any).address && <div><span className="text-muted-foreground">Address:</span> {(selectedParty as any).address}</div>}
              </div>
              <div className="border rounded-md overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-destructive text-destructive-foreground">
                    <tr>
                      <th className="p-2 text-left">Item</th>
                      <th className="p-2 text-left">Qty</th>
                      <th className="p-2 text-right">Cost</th>
                      <th className="p-2 text-right">Total</th>
                      <th className="p-2 text-center">Reorder</th>
                      <th className="p-2 text-center">Expiry</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchaseCart.map((item, idx) => {
                      const p = Math.floor(item.totalQuantity / item.unitsInPrimary);
                      const s = item.totalQuantity % item.unitsInPrimary;
                      return (
                        <tr key={idx} className="border-t">
                          <td className="p-2">{item.itemName}</td>
                          <td className="p-2">{p} {item.primaryUnit}{s > 0 ? ` + ${s} ${item.secondaryUnit}` : ""}</td>
                          <td className="p-2 text-right">Rs. {item.cost.toFixed(2)}</td>
                          <td className="p-2 text-right">Rs. {item.total.toFixed(2)}</td>
                          <td className="p-2 text-center">{item.reorderLevel || "-"}</td>
                          <td className="p-2 text-center">{item.expiryDate || "-"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {(() => {
                const prevBal = Number(selectedParty.pendingBalance) || 0;
                const discountNum = Math.max(0, r2(parseFloat(discount) || 0));
                const netTotal = Math.max(0, r2(totalAmount - discountNum));
                const cashPaidNum = parseFloat(cashPaid) || 0;
                const bankPaidNum = parseFloat(bankPaid) || 0;
                const totalPaid = r2(cashPaidNum + bankPaidNum);
                const currentBalance = r2(netTotal - totalPaid);
                const finalRemaining = r2(prevBal + netTotal - totalPaid);
                const totalQtySum = purchaseCart.reduce((sum, item) => sum + Number(item.totalQuantity || 0), 0);
                return (
                  <div className="grid grid-cols-2 gap-x-6 gap-y-1 border-t pt-3 text-sm">
                    <div className="space-y-1">
                      <div className="flex justify-between"><span>Total Items:</span><span className="font-mono">{purchaseCart.length}</span></div>
                      <div className="flex justify-between"><span>Total Qty:</span><span className="font-mono">{totalQtySum.toFixed(3)}</span></div>
                      <div className="my-1 border-t" />
                      <div className="flex justify-between font-bold"><span>Previous Balance:</span><span className="font-mono">{prevBal.toFixed(2)}</span></div>
                      <div className="flex justify-between font-bold"><span>Current Balance:</span><span className="font-mono">{currentBalance.toFixed(2)}</span></div>
                      <div className="flex justify-between font-bold text-destructive"><span>Total Balance:</span><span className="font-mono">{finalRemaining.toFixed(2)}</span></div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between"><span>Total Bill:</span><span className="font-mono">{totalAmount.toFixed(2)}</span></div>
                      <div className="flex justify-between"><span>Less:</span><span className="font-mono">{discountNum.toFixed(2)}</span></div>
                      <div className="flex justify-between font-bold"><span>Current Bill:</span><span className="font-mono">{netTotal.toFixed(2)}</span></div>
                      <div className="flex justify-between"><span>Received:</span><span className="font-mono">{totalPaid.toFixed(2)}</span></div>
                      <div className="flex justify-between font-bold"><span>Current Balance:</span><span className="font-mono">{currentBalance.toFixed(2)}</span></div>
                    </div>
                  </div>
                );
              })()}
              <div className="flex gap-2 pt-4 border-t">
                <Button
                  className="flex-1"
                  onClick={() => {
                    setPreviewReceipt(buildPurchaseReceipt());
                    setShowPreviewDialog(false);
                  }}
                >
                  <Printer className="mr-2 h-4 w-4" /> Thermal Receipt (80mm)
                </Button>
                <Button variant="outline" className="flex-1" onClick={() => setShowPreviewDialog(false)}>
                  Close
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <ReceiptPreview
        data={previewReceipt}
        onClose={() => {
          setPreviewReceipt(null);
          if (navigateToHistoryAfterReceiptRef.current) {
            navigateToHistoryAfterReceiptRef.current = false;
            navigate("/purchase-history");
          }
        }}
      />
    </div>
  );
}

