import { useState, useEffect, useRef, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { Plus, Minus, Package, Pencil, Scan, Save, Search, Trash2, X } from "lucide-react";
import { type Item, type PriceGroup, type Category, type Manufacturer } from "@shared/schema";
import { UrduInput } from "@/components/urdu-input";
import { transliterateText } from "@/lib/urdu-transliteration";
import { useToast } from "@/hooks/use-toast";

function ComboInput({ label, value, onChange, options, placeholder }: { label: string; value: string; onChange: (v: string) => void; options: string[]; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [activeIndex, setActiveIndex] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setQuery(value); }, [value]);

  useEffect(() => {
    const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const filtered = options.filter(o => o.toLowerCase().includes(query.toLowerCase()));

  useEffect(() => {
    if (activeIndex >= 0 && dropdownRef.current) {
      const activeEl = dropdownRef.current.children[activeIndex] as HTMLElement;
      if (activeEl) {
        activeEl.scrollIntoView({ block: "nearest" });
      }
    }
  }, [activeIndex]);

  const selectItem = (opt: string) => {
    onChange(opt);
    setQuery(opt);
    setOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(true);
        setActiveIndex(0);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      if (filtered.length > 0) {
        setActiveIndex(prev => (prev < filtered.length - 1 ? prev + 1 : 0));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      if (filtered.length > 0) {
        setActiveIndex(prev => (prev > 0 ? prev - 1 : filtered.length - 1));
      }
    } else if (e.key === "Enter") {
      if (activeIndex >= 0 && activeIndex < filtered.length) {
        e.preventDefault();
        e.stopPropagation();
        selectItem(filtered[activeIndex]);
      }
    } else if (e.key === "Tab") {
      if (activeIndex >= 0 && activeIndex < filtered.length) {
        selectItem(filtered[activeIndex]);
      } else {
        setOpen(false);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  return (
    <div ref={ref} className="relative">
      <Label>{label}</Label>
      <Input
        value={query}
        placeholder={placeholder}
        onChange={(e) => { 
          setQuery(e.target.value); 
          onChange(e.target.value); 
          setOpen(true); 
          setActiveIndex(-1);
        }}
        onFocus={() => {
          setOpen(true);
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
        autoComplete="off"
      />
      {open && filtered.length > 0 && (
        <div ref={dropdownRef} className="absolute z-50 mt-1 w-full bg-popover border rounded-md shadow-md max-h-48 overflow-y-auto">
          {filtered.map((opt, idx) => (
            <div
              key={opt}
              className={`px-3 py-2 text-sm cursor-pointer ${
                idx === activeIndex
                  ? "bg-accent text-accent-foreground font-medium"
                  : "hover:bg-accent hover:text-accent-foreground"
              }`}
              onMouseDown={(e) => { 
                e.preventDefault(); 
                selectItem(opt); 
              }}
              onMouseEnter={() => setActiveIndex(idx)}
            >
              {opt}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ItemsPage() {
  const { toast } = useToast();
  const [showDialog, setShowDialog] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deletingItem, setDeletingItem] = useState<any | null>(null);
  const [errors, setErrors] = useState<{ name?: string; barcode?: string }>({});
  const [stockChanges, setStockChanges] = useState<Record<number, number>>({});
  const [itemSearch, setItemSearch] = useState("");
  const [manufacturerSearch, setManufacturerSearch] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [formData, setFormData] = useState({
    name: "",
    nameUrdu: "",
    barcode: "",
    categoryName: "",
    manufacturerName: "",
    costPrice: "0",
    salePrice1: "0",
    salePrice2: "0",
    salePrice3: "0",
    salePrice4: "0",
    stock: "0",
    primaryUnit: "carton",
    secondaryUnit: "piece",
    primaryPurchaseRate: "0",
    unitsInPrimary: "1",
    reorderLevel: "0",
    expiryDate: ""
  });

  const { data: items = [], isLoading } = useQuery<Item[]>({ queryKey: [api.items.list.path], queryFn: () => fetch(api.items.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }) });
  const { data: priceGroups = [] } = useQuery<PriceGroup[]>({ queryKey: [api.priceGroups.list.path], queryFn: () => fetch(api.priceGroups.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }) });
  const { data: categories = [] } = useQuery<Category[]>({ queryKey: [api.categories.list.path], queryFn: () => fetch(api.categories.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }) });
  const { data: manufacturers = [] } = useQuery<Manufacturer[]>({ queryKey: [api.manufacturers.list.path], queryFn: () => fetch(api.manufacturers.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }) });

  const categoryOptions = Array.from(new Set([
    ...categories.map(c => c.name),
    ...items.map((i: any) => i.categoryName).filter(Boolean)
  ]));
  const manufacturerOptions = Array.from(new Set([
    ...manufacturers.map(m => m.name),
    ...items.map((i: any) => i.manufacturerName).filter(Boolean)
  ]));

  const secondaryRate = (parseFloat(formData.primaryPurchaseRate) || 0) / (parseInt(formData.unitsInPrimary) || 1);

  useEffect(() => {
    setFormData(prev => ({ ...prev, costPrice: secondaryRate.toFixed(2) }));
  }, [formData.primaryPurchaseRate, formData.unitsInPrimary]);

  const validate = () => {
    const newErrors: { name?: string; barcode?: string } = {};

    if (!formData.name.trim()) {
      newErrors.name = "Item name is required.";
    }

    if (formData.barcode.trim()) {
      const barcodeTaken = items.some(
        (i: any) =>
          i.barcode &&
          i.barcode.trim().toLowerCase() === formData.barcode.trim().toLowerCase() &&
          Number(i.id) !== Number(editingId)
      );
      if (barcodeTaken) {
        newErrors.barcode = "This barcode is already used by another item.";
      }
    }

    // Name uniqueness check:
    // When editing an existing item, keeping its current name must NEVER trigger a collision.
    // If adding a new item or renaming an existing item, check if another active item has this name.
    if (formData.name.trim()) {
      const currentItem = editingId ? items.find((i: any) => Number(i.id) === Number(editingId)) : null;
      const isNameUnchanged = currentItem && currentItem.name.trim().toLowerCase() === formData.name.trim().toLowerCase();

      if (!isNameUnchanged) {
        const nameTaken = items.some(
          (i: any) =>
            i.name.trim().toLowerCase() === formData.name.trim().toLowerCase() &&
            Number(i.id) !== Number(editingId)
        );
        if (nameTaken) {
          newErrors.name = "An item with this name already exists.";
        }
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const mutation = useMutation({
    mutationFn: async (data: any) => {
      const url = editingId ? api.items.update.path.replace(":id", editingId.toString()) : api.items.create.path;
      const r = await fetch(url, { method: editingId ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      const json = await r.json();
      if (!r.ok) {
        let msg = "Failed to save item";
        if (json.detail) {
          if (typeof json.detail === "string") {
            msg = json.detail;
          } else if (Array.isArray(json.detail)) {
            msg = json.detail.map((d: any) => `${d.loc ? d.loc.slice(1).join('.') + ': ' : ''}${d.msg}`).join(", ");
          }
        } else if (json.message) {
          msg = json.message;
        }
        throw new Error(msg);
      }
      return json;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      toast({ title: editingId ? "Item updated successfully" : "Item created successfully" });
      handleClose();
    },
    onError: (e: Error) => toast({ title: "Could not save item", description: e.message, variant: "destructive" }),
  });

  const updateStockMutation = useMutation({
    mutationFn: ({ id, stock }: { id: number, stock: number }) => fetch(api.items.update.path.replace(":id", id.toString()), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stock }) }).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const r = await fetch(`/api/items/${id}`, { method: "DELETE" });
      let json: any = {};
      try {
        json = await r.json();
      } catch {
        // ignore non-JSON body
      }
      if (!r.ok) {
        const msg =
          typeof json.detail === "string"
            ? json.detail
            : json.message || "Failed to delete item";
        throw new Error(msg);
      }
      return json;
    },
    onSuccess: (_data, deletedId) => {
      queryClient.invalidateQueries({ queryKey: [api.items.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/low-stock"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/expiring"] });
      queryClient.invalidateQueries({ queryKey: ["/api/order-sheet"] });
      setStockChanges(prev => {
        if (!(deletedId in prev)) return prev;
        const copy = { ...prev };
        delete copy[deletedId];
        return copy;
      });
      toast({
        title: "Item deleted successfully",
        description: deletingItem ? `"${deletingItem.name}" has been removed from active inventory.` : undefined,
      });
      setDeletingItem(null);
    },
    onError: (e: Error) => {
      toast({
        title: "Could not delete item",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const handleStockChange = (id: number, delta: number) => {
    setStockChanges(prev => ({ ...prev, [id]: (prev[id] || 0) + delta }));
  };

  const handleUpdateStock = (item: Item) => {
    const change = stockChanges[item.id] || 0;
    if (change === 0) return;
    const newStock = Number(item.stock) + change;
    updateStockMutation.mutate(
      { id: item.id, stock: newStock },
      {
        onSuccess: () => {
          setStockChanges(prev => { const copy = { ...prev }; delete copy[item.id]; return copy; });
          toast({ title: "Your progress saved" });
        }
      }
    );
  };

  const handleEdit = (item: any) => {
    setEditingId(item.id);
    setErrors({});
    setFormData({
      name: item.name || "",
      nameUrdu: item.nameUrdu || item.name_urdu || "",
      barcode: item.barcode || "",
      categoryName: item.categoryName || item.category_name || "",
      manufacturerName: item.manufacturerName || item.manufacturer_name || "",
      costPrice: (item.costPrice ?? item.cost_price ?? "0").toString(),
      salePrice1: (item.salePrice1 ?? item.sale_price_1 ?? "0").toString(),
      salePrice2: (item.salePrice2 ?? item.sale_price_2 ?? "0").toString(),
      salePrice3: (item.salePrice3 ?? item.sale_price_3 ?? "0").toString(),
      salePrice4: (item.salePrice4 ?? item.sale_price_4 ?? "0").toString(),
      stock: (item.stock ?? "0").toString(),
      primaryUnit: item.primaryUnit || item.primary_unit || "carton",
      secondaryUnit: item.secondaryUnit || item.secondary_unit || "piece",
      primaryPurchaseRate: (item.primaryPurchaseRate ?? item.primary_purchase_rate ?? "0").toString(),
      unitsInPrimary: (item.unitsInPrimary ?? item.units_in_primary ?? "1").toString(),
      reorderLevel: (item.reorderLevel ?? item.reorder_level ?? "0").toString(),
      expiryDate: item.expiryDate || item.expiry_date || ""
    });
    setShowDialog(true);
  };

  const handleClose = () => {
    setShowDialog(false);
    setEditingId(null);
    setErrors({});
    setFormData({ name: "", nameUrdu: "", barcode: "", categoryName: "", manufacturerName: "", costPrice: "0", salePrice1: "0", salePrice2: "0", salePrice3: "0", salePrice4: "0", stock: "0", primaryUnit: "carton", secondaryUnit: "piece", primaryPurchaseRate: "0", unitsInPrimary: "1", reorderLevel: "0", expiryDate: "" });
  };

  const handleSubmit = () => {
    if (!validate()) return;
    const prices = [];
    if (formData.salePrice1 && priceGroups[0]) {
      const p = parseFloat(formData.salePrice1);
      prices.push({ priceGroupId: priceGroups[0].id, price_group_id: priceGroups[0].id, price: p });
    }
    if (formData.salePrice2 && priceGroups[1]) {
      const p = parseFloat(formData.salePrice2);
      prices.push({ priceGroupId: priceGroups[1].id, price_group_id: priceGroups[1].id, price: p });
    }
    if (formData.salePrice3 && priceGroups[2]) {
      const p = parseFloat(formData.salePrice3);
      prices.push({ priceGroupId: priceGroups[2].id, price_group_id: priceGroups[2].id, price: p });
    }
    if (formData.salePrice4 && priceGroups[3]) {
      const p = parseFloat(formData.salePrice4);
      prices.push({ priceGroupId: priceGroups[3].id, price_group_id: priceGroups[3].id, price: p });
    }
    mutation.mutate({
      name: formData.name.trim(),
      nameUrdu: formData.nameUrdu.trim() || null,
      name_urdu: formData.nameUrdu.trim() || null,
      barcode: formData.barcode.trim() || null,
      categoryName: formData.categoryName.trim() || null,
      category_name: formData.categoryName.trim() || null,
      manufacturerName: formData.manufacturerName.trim() || null,
      manufacturer_name: formData.manufacturerName.trim() || null,
      costPrice: formData.costPrice || "0",
      cost_price: formData.costPrice || "0",
      salePrice1: formData.salePrice1 || "0",
      sale_price_1: formData.salePrice1 || "0",
      salePrice2: formData.salePrice2 || "0",
      sale_price_2: formData.salePrice2 || "0",
      salePrice3: formData.salePrice3 || "0",
      sale_price_3: formData.salePrice3 || "0",
      salePrice4: formData.salePrice4 || "0",
      sale_price_4: formData.salePrice4 || "0",
      stock: Math.round((parseFloat(formData.stock) || 0) * 100) / 100,
      primaryUnit: formData.primaryUnit.trim() || "carton",
      primary_unit: formData.primaryUnit.trim() || "carton",
      secondaryUnit: formData.secondaryUnit.trim() || "piece",
      secondary_unit: formData.secondaryUnit.trim() || "piece",
      primaryPurchaseRate: formData.primaryPurchaseRate || "0",
      primary_purchase_rate: formData.primaryPurchaseRate || "0",
      unitsInPrimary: parseInt(formData.unitsInPrimary) || 1,
      units_in_primary: parseInt(formData.unitsInPrimary) || 1,
      reorderLevel: parseInt(formData.reorderLevel) || 0,
      reorder_level: parseInt(formData.reorderLevel) || 0,
      expiryDate: formData.expiryDate.trim() || null,
      expiry_date: formData.expiryDate.trim() || null,
      prices: prices.length > 0 ? prices : undefined
    });
  };

  const filteredItems = useMemo(() => {
    const itemQuery = itemSearch.trim().toLowerCase();
    const manufacturerQuery = manufacturerSearch.trim().toLowerCase();
    const categoryQuery = categorySearch.trim().toLowerCase();

    return items.filter((item: any) => {
      const itemName = String(item.name || "").toLowerCase();
      const itemNameUrdu = String(item.nameUrdu || item.name_urdu || "").toLowerCase();
      const itemBarcode = String(item.barcode || "").toLowerCase();
      const manufacturer = String(item.manufacturerName || item.manufacturer_name || item.manufacturer?.name || "").toLowerCase();
      const category = String(item.categoryName || item.category_name || item.category?.name || "").toLowerCase();

      const sUrdu = transliterateText(itemQuery);
      const matchesItemQuery = !itemQuery ||
        itemName.includes(itemQuery) ||
        itemNameUrdu.includes(itemQuery) ||
        (sUrdu && itemNameUrdu.includes(sUrdu)) ||
        itemBarcode.includes(itemQuery);

      return (
        matchesItemQuery &&
        (!manufacturerQuery || manufacturer.includes(manufacturerQuery)) &&
        (!categoryQuery || category.includes(categoryQuery))
      );
    });
  }, [items, itemSearch, manufacturerSearch, categorySearch]);

  const totalStockCost = filteredItems.reduce((sum, item: any) => {
    const displayStock = Number(item.stock) + (stockChanges[item.id] || 0);
    const cost = Number(item.costPrice ?? item.cost_price ?? 0);
    return sum + (cost * displayStock);
  }, 0);
  const totalItems = filteredItems.reduce((sum, item) => {
    return sum + Number(item.stock) + (stockChanges[item.id] || 0);
  }, 0);
  const clearSearches = () => {
    setItemSearch("");
    setManufacturerSearch("");
    setCategorySearch("");
  };

  if (isLoading) return <div className="p-6 text-center">Loading items...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-3xl font-bold">Items & Inventory</h1>
        <Button onClick={() => setShowDialog(true)} data-testid="button-add-item"><Plus className="mr-2 h-4 w-4" /> Add Item</Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Search className="h-4 w-4 text-primary" />
              Search Inventory
            </CardTitle>
            {(itemSearch || manufacturerSearch || categorySearch) && (
              <Button variant="ghost" size="sm" onClick={clearSearches} className="h-8 text-xs">
                <X className="mr-1 h-3.5 w-3.5" /> Clear
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="item-search">Search by Item Name (English / اردو) & Barcode</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="item-search"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder="Type English or Urdu name, barcode..."
                  className="pl-9"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manufacturer-search">Search by Manufacturer</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="manufacturer-search"
                  value={manufacturerSearch}
                  onChange={(e) => setManufacturerSearch(e.target.value)}
                  placeholder="Type manufacturer..."
                  className="pl-9"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="category-search">Search by Category</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="category-search"
                  value={categorySearch}
                  onChange={(e) => setCategorySearch(e.target.value)}
                  placeholder="Type category..."
                  className="pl-9"
                />
              </div>
            </div>
          </div>
          {(itemSearch || manufacturerSearch || categorySearch) && (
            <p className="mt-3 text-xs text-muted-foreground">
              Showing {filteredItems.length} of {items.length} items matching your search.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="bg-primary/5 border-primary/20">
          <CardHeader className="pb-2 flex flex-row items-center justify-between"><CardTitle className="text-sm font-medium">Inventory Value</CardTitle><Package className="h-4 w-4 text-primary" /></CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">Rs. {totalStockCost.toFixed(2)}</div>
            <p className="text-xs text-muted-foreground">Total cost value of stock</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">Total Items</CardTitle></CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{filteredItems.length}</div>
            <p className="text-xs text-muted-foreground">{filteredItems.length === items.length ? "Unique products" : "Matching products"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">Total Quantity</CardTitle></CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalItems}</div>
            <p className="text-xs text-muted-foreground">Units in stock</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Inventory List</CardTitle>
          {(itemSearch || manufacturerSearch || categorySearch) && (
            <p className="text-xs text-muted-foreground">
              Filtered stock for the selected search
            </p>
          )}
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-muted-foreground text-[10px] font-bold uppercase">
                  <th className="text-left py-3 w-10">Sr#</th>
                  <th className="text-left py-3">Item</th>
                  <th className="text-left py-3">Barcode</th>
                  <th className="text-left py-3">Category</th>
                  <th className="text-left py-3">Manufacturer</th>
                  <th className="text-center py-3">Stock Control (Pack / Piece)</th>
                  <th className="text-right py-3">Cost</th>
                  <th className="text-right py-3">Primary Purchase Price</th>
                  <th className="text-right py-3">Stock Value</th>
                  <th className="text-center py-3">Reorder</th>
                  <th className="text-center py-3">Total Stock (Pack / Piece)</th>
                  <th className="text-right py-3"></th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-10 text-center text-muted-foreground">
                      No items found for the selected search.
                    </td>
                  </tr>
                ) : filteredItems.map((item: any, idx: number) => {
                  const stockChange = stockChanges[item.id] || 0;
                  const displayStock = Number(item.stock) + stockChange;
                  const itemCost = Number(item.costPrice ?? item.cost_price ?? 0);
                  const primaryPurchasePrice = Number(item.primaryPurchaseRate ?? item.primary_purchase_rate ?? 0);
                  const stockValue = itemCost * displayStock;
                  const hasPendingChange = stockChange !== 0;
                  const primaryLabel = ((item.primaryUnit ?? item.primary_unit) && (item.primaryUnit ?? item.primary_unit).trim()) || "Pack";
                  const secondaryLabel = ((item.secondaryUnit ?? item.secondary_unit) && (item.secondaryUnit ?? item.secondary_unit).trim()) || "Piece";
                  const unitsInPrimary = Number(item.unitsInPrimary ?? item.units_in_primary ?? 1);
                  const uip = unitsInPrimary > 0 ? unitsInPrimary : 1;
                  const isNegative = displayStock < 0;
                  const absStock = Math.abs(displayStock);

                  let packQty = 0;
                  let pieceQty = 0;

                  if (uip > 1) {
                    packQty = Math.floor(absStock / uip);
                    pieceQty = Math.round((absStock % uip) * 100) / 100;
                  } else if (primaryLabel.toLowerCase() === secondaryLabel.toLowerCase()) {
                    packQty = 0;
                    pieceQty = absStock;
                  } else {
                    packQty = Math.floor(absStock);
                    pieceQty = Math.round((absStock - packQty) * 100) / 100;
                  }

                  if (isNegative) {
                    if (packQty > 0) packQty = -packQty;
                    if (pieceQty > 0) pieceQty = -pieceQty;
                  }

                  return (
                    <tr key={item.id} className={`border-b hover:bg-muted/50 ${hasPendingChange ? "bg-yellow-50/50 dark:bg-yellow-950/20" : ""}`}>
                      <td className="py-3 text-muted-foreground text-xs">{idx + 1}</td>
                      <td className="py-3">
                        <div className="font-medium text-foreground">{item.name}</div>
                        {(item.nameUrdu || item.name_urdu) && (
                          <div className="text-xs font-urdu text-primary font-semibold" dir="rtl">
                            {item.nameUrdu || item.name_urdu}
                          </div>
                        )}
                      </td>
                      <td className="py-3 text-xs font-mono text-muted-foreground">{item.barcode || "—"}</td>
                      <td className="py-3 text-xs">{item.categoryName || item.category_name || item.category?.name || "—"}</td>
                      <td className="py-3 text-xs">{item.manufacturerName || item.manufacturer_name || item.manufacturer?.name || "—"}</td>
                      <td className="py-2 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 p-1 rounded-md bg-muted/40 border border-border/60">
                          {/* Bulk / Primary Unit Control */}
                          <div className="flex items-center gap-0.5 bg-background rounded px-1.5 py-0.5 border shadow-sm" title={`Bulk Packaging: 1 ${primaryLabel} = ${unitsInPrimary} ${secondaryLabel}`}>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6 text-muted-foreground hover:text-foreground hover:bg-muted"
                              onClick={() => handleStockChange(item.id, -unitsInPrimary)}
                              title={`Deduct 1 ${primaryLabel} (-${unitsInPrimary} ${secondaryLabel})`}
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                            <span className="text-[10px] uppercase font-bold text-primary px-1.5 min-w-12 text-center select-none" title={`1 ${primaryLabel} = ${unitsInPrimary} ${secondaryLabel}`}>
                              {primaryLabel}
                            </span>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6 text-muted-foreground hover:text-foreground hover:bg-muted"
                              onClick={() => handleStockChange(item.id, unitsInPrimary)}
                              title={`Add 1 ${primaryLabel} (+${unitsInPrimary} ${secondaryLabel})`}
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>

                          <span className="text-muted-foreground/40 text-xs font-bold">|</span>

                          {/* Loose / Secondary Unit Control */}
                          <div className="flex items-center gap-0.5 bg-background rounded px-1.5 py-0.5 border shadow-sm" title={`Loose Piece: 1 ${secondaryLabel}`}>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6 text-muted-foreground hover:text-foreground hover:bg-muted"
                              onClick={() => handleStockChange(item.id, -1)}
                              title={`Deduct 1 ${secondaryLabel} (-1)`}
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                            <span className="text-[10px] uppercase font-bold text-muted-foreground px-1.5 min-w-12 text-center select-none" title={`Single ${secondaryLabel}`}>
                              {secondaryLabel}
                            </span>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6 text-muted-foreground hover:text-foreground hover:bg-muted"
                              onClick={() => handleStockChange(item.id, 1)}
                              title={`Add 1 ${secondaryLabel} (+1)`}
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 text-right font-mono">Rs. {itemCost.toFixed(2)}</td>
                      <td className="py-3 text-right font-mono text-muted-foreground">
                        Rs. {primaryPurchasePrice.toFixed(2)}
                        {primaryLabel && (
                          <span className="text-[10px] text-muted-foreground/70 ml-1 font-sans">
                            /{primaryLabel}
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right font-mono font-semibold text-primary">Rs. {stockValue.toFixed(2)}</td>
                      <td className="py-3 text-center text-xs">{item.reorderLevel ?? item.reorder_level ?? 0}</td>
                      <td className="py-2 text-center whitespace-nowrap">
                        <div className="inline-flex flex-col items-center gap-0.5">
                          <div className="inline-flex items-center gap-1.5 p-1 rounded-md bg-muted/40 border border-border/60">
                            {/* Pack Quantity */}
                            <div
                              className="flex items-center gap-1 bg-background rounded px-2 py-0.5 border shadow-sm min-w-14 justify-center"
                              title={`Pack Stock: ${packQty} ${primaryLabel} (1 ${primaryLabel} = ${unitsInPrimary} ${secondaryLabel})`}
                            >
                              <span className={`text-xs font-bold font-mono ${hasPendingChange ? "text-orange-600" : "text-primary"}`}>
                                {packQty}
                              </span>
                              <span className="text-[9px] uppercase font-bold text-muted-foreground">
                                {primaryLabel}
                              </span>
                            </div>

                            <span className="text-muted-foreground/40 text-xs font-bold">|</span>

                            {/* Piece Quantity */}
                            <div
                              className="flex items-center gap-1 bg-background rounded px-2 py-0.5 border shadow-sm min-w-14 justify-center"
                              title={`Loose Piece Stock: ${pieceQty} ${secondaryLabel}`}
                            >
                              <span className={`text-xs font-bold font-mono ${hasPendingChange ? "text-orange-600" : "text-foreground"}`}>
                                {pieceQty}
                              </span>
                              <span className="text-[9px] uppercase font-bold text-muted-foreground">
                                {secondaryLabel}
                              </span>
                            </div>
                          </div>

                          <div className="text-[10px] text-muted-foreground font-mono">
                            <span>Total: {displayStock} {secondaryLabel}</span>
                            {hasPendingChange && (
                              <span className="text-orange-500 font-semibold ml-1">
                                ({stockChange > 0 ? "+" : ""}{stockChange})
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex gap-1 justify-end">
                          {hasPendingChange && (
                            <Button
                              size="sm"
                              variant="default"
                              className="h-7 text-[10px] px-2"
                              onClick={() => handleUpdateStock(item)}
                              disabled={updateStockMutation.isPending}
                              data-testid={`button-update-stock-${item.id}`}
                            >
                              <Save className="h-3 w-3 mr-1" /> Update
                            </Button>
                          )}
                          <Button size="icon" variant="ghost" onClick={() => handleEdit(item)} data-testid={`button-edit-item-${item.id}`}><Pencil className="h-4 w-4" /></Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => setDeletingItem(item)}
                            title="Delete item"
                            data-testid={`button-delete-item-${item.id}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit Item" : "Add New Item"}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4">
            {/* Left Column (Basic Details & Pricing) */}
            <div className="space-y-4">
              {/* Basic Information */}
              <div>
                <Label>Item Name (English) *</Label>
                <Input
                  value={formData.name}
                  placeholder="e.g. Bread, Cake, Milk..."
                  onChange={(e) => { setFormData({...formData, name: e.target.value}); setErrors(prev => ({ ...prev, name: undefined })); }}
                  className={errors.name ? "border-red-500" : ""}
                />
                {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name}</p>}
              </div>

              <div>
                <Label className="flex items-center justify-between">
                  <span>Item Name (Urdu) / نام (اردو)</span>
                  <span className="text-[10px] text-muted-foreground">اختیاری (Auto Transliteration Active)</span>
                </Label>
                <UrduInput
                  value={formData.nameUrdu}
                  placeholder="مثال: ڈبل روٹی، کیک، دودھ..."
                  onChange={(e) => setFormData({...formData, nameUrdu: e.target.value})}
                  onChangeValue={(val) => setFormData(prev => ({ ...prev, nameUrdu: val }))}
                />
              </div>

              <div>
                <Label className="flex items-center gap-2"><Scan className="h-3.5 w-3.5" /> Barcode</Label>
                <div className="relative">
                  <Input
                    value={formData.barcode}
                    placeholder="Scan or type barcode..."
                    onChange={(e) => { setFormData({...formData, barcode: e.target.value}); setErrors(prev => ({ ...prev, barcode: undefined })); }}
                    className={`pr-9 font-mono ${errors.barcode ? "border-red-500" : ""}`}
                    onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                  />
                  <Scan className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                </div>
                {errors.barcode && <p className="text-xs text-red-600 mt-1">{errors.barcode}</p>}
                <p className="text-[10px] text-muted-foreground mt-0.5">Click the field then scan with your barcode scanner</p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <ComboInput label="Category" value={formData.categoryName} onChange={(v) => setFormData({...formData, categoryName: v})} options={categoryOptions} placeholder="Select or type new" />
                <ComboInput label="Manufacturer" value={formData.manufacturerName} onChange={(v) => setFormData({...formData, manufacturerName: v})} options={manufacturerOptions} placeholder="Select or type new" />
              </div>

              {/* Selling Prices: Sale Price 1, 2, 3 & 4 (side-by-side grid) */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label>Sale Price 1</Label>
                  <Input type="number" step="0.01" value={formData.salePrice1} onChange={(e) => setFormData({...formData, salePrice1: e.target.value})} />
                </div>
                <div>
                  <Label>Sale Price 2</Label>
                  <Input type="number" step="0.01" value={formData.salePrice2} onChange={(e) => setFormData({...formData, salePrice2: e.target.value})} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label>Sale Price 3</Label>
                  <Input type="number" step="0.01" value={formData.salePrice3} onChange={(e) => setFormData({...formData, salePrice3: e.target.value})} />
                </div>
                <div>
                  <Label>Sale Price 4</Label>
                  <Input type="number" step="0.01" value={formData.salePrice4} onChange={(e) => setFormData({...formData, salePrice4: e.target.value})} />
                </div>
              </div>

              {/* Stock */}
              <div>
                <Label>Initial Stock (Secondary Units)</Label>
                <Input type="number" step="0.01" min="0" value={formData.stock} onChange={(e) => setFormData({...formData, stock: e.target.value})} />
              </div>
            </div>

            {/* Right Column (Units, Conversion & Alerts) */}
            <div className="space-y-4">
              {/* Units: Primary Unit & Secondary Unit (side-by-side) */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label>Primary Unit</Label>
                  <Select value={formData.primaryUnit} onValueChange={(v) => setFormData({...formData, primaryUnit: v})}>
                    <SelectTrigger><SelectValue placeholder="Select primary unit" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pack">Pack</SelectItem>
                      <SelectItem value="carton">Carton</SelectItem>
                      <SelectItem value="box">Box</SelectItem>
                      <SelectItem value="bundle">Bundle</SelectItem>
                      <SelectItem value="piece">Piece</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Secondary Unit</Label>
                  <Select value={formData.secondaryUnit} onValueChange={(v) => setFormData({...formData, secondaryUnit: v})}>
                    <SelectTrigger><SelectValue placeholder="Select secondary unit" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="piece">Piece</SelectItem>
                      <SelectItem value="pack">Pack</SelectItem>
                      <SelectItem value="box">Box</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Purchase & Conversion (moved from left to right) */}
              <div className="p-3 bg-primary/5 rounded-md space-y-3">
                <p className="text-xs font-bold uppercase text-primary">Purchase & Conversion</p>
                <div>
                  <Label className="text-xs">Primary Purchase Rate ({formData.primaryUnit})</Label>
                  <Input type="number" step="0.01" value={formData.primaryPurchaseRate} onChange={(e) => setFormData({...formData, primaryPurchaseRate: e.target.value})} />
                </div>
                <div>
                  <Label className="text-xs">Secondary Units per Primary</Label>
                  <Input type="number" value={formData.unitsInPrimary} onChange={(e) => setFormData({...formData, unitsInPrimary: e.target.value})} />
                </div>
                <div>
                  <Label className="text-xs">Calculated Secondary Rate ({formData.secondaryUnit})</Label>
                  <Input value={secondaryRate.toFixed(2)} disabled className="bg-muted" />
                </div>
              </div>

              {/* Alerts */}
              <div className="p-3 bg-orange-500/10 rounded-md space-y-3">
                <p className="text-xs font-bold uppercase text-orange-600">Alerts</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">Reorder Level</Label>
                    <Input type="number" value={formData.reorderLevel} onChange={(e) => setFormData({...formData, reorderLevel: e.target.value})} />
                  </div>
                  <div>
                    <Label className="text-xs">Expiry Date</Label>
                    <Input type="date" value={formData.expiryDate} onChange={(e) => setFormData({...formData, expiryDate: e.target.value})} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom (Action Area) */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t mt-4">
            <Button variant="outline" onClick={handleClose}>
              Cancel
            </Button>
            <Button onClick={handleSubmit} disabled={mutation.isPending} className="min-w-36">
              {mutation.isPending ? "Saving..." : editingId ? "Update Item" : "Create Item"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deletingItem)}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) {
            setDeletingItem(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Item</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Are you sure you want to delete this item? It will be removed from active inventory, sales, and purchases, while all historical records will be preserved.
                </p>
                {deletingItem && (
                  <div className="rounded-md border bg-muted/40 p-3 text-foreground space-y-1">
                    <div>
                      <span className="font-medium">Item Name: </span>
                      <span className="font-semibold">{deletingItem.name}</span>
                    </div>
                    <div>
                      <span className="font-medium">Current Stock: </span>
                      <span className="font-mono font-semibold">
                        {Number(deletingItem.stock ?? 0)}{" "}
                        {((deletingItem.secondaryUnit ?? deletingItem.secondary_unit) &&
                          (deletingItem.secondaryUnit ?? deletingItem.secondary_unit).trim()) ||
                          "Piece"}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                if (deletingItem && !deleteMutation.isPending) {
                  deleteMutation.mutate(deletingItem.id);
                }
              }}
              data-testid="button-confirm-delete-item"
            >
              {deleteMutation.isPending ? "Deleting..." : "Confirm Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

