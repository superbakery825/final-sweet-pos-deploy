import { useState, useRef, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { format, startOfMonth } from "date-fns";
import { ClipboardList, Search, Package, Printer, Share2, Eye, RefreshCw, Save, Trash2, Edit, CheckCircle, Building2, MapPin, Phone, Hash } from "lucide-react";
import { toast } from "@/hooks/use-toast";

interface OrderSheetRow {
  sr: number;
  itemId: number;
  itemName: string;
  itemNameUrdu?: string;
  manufacturerName: string;
  categoryName: string;
  soldQuantity: number;
  currentStock: number;
  primaryUnit: string;
  secondaryUnit: string;
  unitsInPrimary: number;
}

interface SavedOrderSheetItem {
  id?: number;
  itemId: number;
  itemName: string;
  itemNameUrdu?: string;
  manufacturerName?: string;
  categoryName?: string;
  requiredQty: number;
  primaryUnit: string;
}

interface SavedOrderSheet {
  id: number;
  orderNumber: string;
  order_number: string;
  startDate?: string;
  start_date?: string;
  endDate?: string;
  end_date?: string;
  notes?: string;
  totalItems: number;
  total_items: number;
  totalQuantity: number;
  total_quantity: number;
  createdAt: string;
  created_at: string;
  items: SavedOrderSheetItem[];
}

function formatUnits(qty: number, unitsInPrimary: number, primaryUnit: string, secondaryUnit: string): string {
  const uip = unitsInPrimary || 1;
  const primary = Math.floor(qty / uip);
  const secondary = qty % uip;
  if (primary === 0 && secondary === 0) return "0";
  const parts: string[] = [];
  if (primary !== 0) parts.push(`${primary} ${primaryUnit || ""}`.trim());
  if (secondary !== 0 || primary === 0) parts.push(`${secondary} ${secondaryUnit || ""}`.trim());
  return parts.join(" ") || "0";
}

export default function OrderSheetPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<string>("generator");
  const [startDate, setStartDate] = useState(format(startOfMonth(new Date()), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [itemSearch, setItemSearch] = useState("");
  const [manufacturerSearch, setManufacturerSearch] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [requiredMap, setRequiredMap] = useState<Record<number, number>>({});
  const [editingSavedOrderId, setEditingSavedOrderId] = useState<number | null>(null);
  const [orderNotes, setOrderNotes] = useState("");
  const [pdfOpen, setPdfOpen] = useState(false);
  const [previewTitle, setPreviewTitle] = useState("Order Preview");
  const [previewReceiptNo, setPreviewReceiptNo] = useState("");
  const [previewNotes, setPreviewNotes] = useState("");
  const [previewItems, setPreviewItems] = useState<Array<{ sr: number; itemId: number; itemName: string; requiredQty: number; primaryUnit: string }>>([]);
  const printFrameRef = useRef<HTMLIFrameElement>(null);

  const { data: companySettings } = useQuery<any>({
    queryKey: ["/api/settings/company"],
  });

  const companyName = companySettings?.companyName || companySettings?.company_name || "";
  const companyAddress = companySettings?.address || "";
  const companyPhone = [
    companySettings?.phone1 || companySettings?.phone_1,
    companySettings?.phone2 || companySettings?.phone_2,
  ]
    .filter(Boolean)
    .join(" / ");

  const queryParams = `?startDate=${startDate}&endDate=${endDate}`;

  const { data: orderData = [], isLoading, refetch: refetchOrderData } = useQuery<OrderSheetRow[]>({
    queryKey: ["/api/order-sheet", startDate, endDate],
    queryFn: () => fetch("/api/order-sheet" + queryParams).then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });

  const { data: savedOrders = [], isLoading: isLoadingSavedOrders, refetch: refetchSavedOrders } = useQuery<SavedOrderSheet[]>({
    queryKey: ["/api/order-sheets"],
    queryFn: () => fetch("/api/order-sheets").then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });

  const currentReceiptNo = useMemo(() => {
    if (editingSavedOrderId) {
      const found = savedOrders.find((o) => o.id === editingSavedOrderId);
      return found?.orderNumber || found?.order_number || `ORD-${String(editingSavedOrderId).padStart(4, "0")}`;
    }
    return "Draft";
  }, [editingSavedOrderId, savedOrders]);

  const handleRefresh = async () => {
    setRequiredMap({});
    setEditingSavedOrderId(null);
    setOrderNotes("");
    setItemSearch("");
    setManufacturerSearch("");
    setCategorySearch("");
    await Promise.all([refetchOrderData(), refetchSavedOrders()]);
    toast({ title: "Order Sheet Refreshed", description: "Quantities cleared and latest data reloaded." });
  };

  const filteredData = orderData.filter((row) => {
    const matchItem = !itemSearch ||
      row.itemName.toLowerCase().includes(itemSearch.toLowerCase()) ||
      Boolean((row as any).itemNameUrdu && (row as any).itemNameUrdu.toLowerCase().includes(itemSearch.toLowerCase())) ||
      Boolean((row as any).name_urdu && (row as any).name_urdu.toLowerCase().includes(itemSearch.toLowerCase()));
    const matchManu = !manufacturerSearch || row.manufacturerName.toLowerCase().includes(manufacturerSearch.toLowerCase());
    const matchCat = !categorySearch || row.categoryName.toLowerCase().includes(categorySearch.toLowerCase());
    return matchItem && matchManu && matchCat;
  });

  const currentOrderedItems = useMemo(() => {
    return orderData
      .filter((row) => (requiredMap[row.itemId] || 0) > 0)
      .map((row, idx) => ({
        sr: idx + 1,
        itemId: row.itemId,
        itemName: row.itemName,
        itemNameUrdu: row.itemNameUrdu || (row as any).name_urdu,
        manufacturerName: row.manufacturerName,
        categoryName: row.categoryName,
        requiredQty: requiredMap[row.itemId] || 0,
        primaryUnit: row.primaryUnit || "unit",
      }));
  }, [orderData, requiredMap]);

  const handleRequiredChange = (itemId: number, value: string) => {
    const num = parseInt(value) || 0;
    setRequiredMap((prev) => ({ ...prev, [itemId]: Math.max(0, num) }));
  };

  const saveOrderMutation = useMutation({
    mutationFn: async () => {
      const itemsPayload = currentOrderedItems.map((it) => ({
        itemId: it.itemId,
        itemName: it.itemName,
        itemNameUrdu: it.itemNameUrdu,
        manufacturerName: it.manufacturerName,
        categoryName: it.categoryName,
        requiredQty: it.requiredQty,
        primaryUnit: it.primaryUnit,
      }));

      if (itemsPayload.length === 0) {
        throw new Error("No items selected. Please enter required quantity for at least one item.");
      }

      const payload = {
        startDate,
        endDate,
        notes: orderNotes,
        items: itemsPayload,
      };

      const url = editingSavedOrderId ? `/api/order-sheets/${editingSavedOrderId}` : "/api/order-sheets";
      const method = editingSavedOrderId ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to save order sheet");
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/order-sheets"] });
      toast({
        title: editingSavedOrderId ? "Order Updated" : "Order Saved",
        description: `Order sheet #${data.orderNumber || data.id} saved successfully!`,
      });
      setEditingSavedOrderId(null);
    },
    onError: (err: any) => {
      toast({ title: "Save Failed", description: err.message, variant: "destructive" });
    },
  });

  const deleteOrderMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/order-sheets/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to delete order sheet");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/order-sheets"] });
      toast({ title: "Order Deleted", description: "Saved order sheet deleted successfully." });
    },
    onError: (err: any) => {
      toast({ title: "Delete Failed", description: err.message, variant: "destructive" });
    },
  });

  const handleEditSavedOrder = (order: SavedOrderSheet) => {
    const newMap: Record<number, number> = {};
    for (const it of order.items || []) {
      const iid = Number(it.itemId || (it as any).item_id);
      if (iid > 0) {
        newMap[iid] = Number(it.requiredQty || (it as any).required_qty || 0);
      }
    }
    setRequiredMap(newMap);
    setEditingSavedOrderId(order.id);
    setOrderNotes(order.notes || "");
    if (order.startDate || order.start_date) setStartDate(String(order.startDate || order.start_date).slice(0, 10));
    if (order.endDate || order.end_date) setEndDate(String(order.endDate || order.end_date).slice(0, 10));
    setActiveTab("generator");
    toast({
      title: "Editing Saved Order",
      description: `Loaded ${order.items?.length || 0} items from ${order.orderNumber || `Order #${order.id}`}. Make changes and click "Update Saved Order".`,
    });
  };

  const handleViewCurrentOrder = () => {
    setPreviewTitle(editingSavedOrderId ? `Order Sheet (${currentReceiptNo})` : "Order Sheet");
    setPreviewReceiptNo(currentReceiptNo);
    setPreviewNotes(orderNotes.trim());
    setPreviewItems(currentOrderedItems);
    setPdfOpen(true);
  };

  const handleViewSavedOrder = (order: SavedOrderSheet) => {
    const receiptNo = order.orderNumber || order.order_number || `ORD-${String(order.id).padStart(4, "0")}`;
    setPreviewTitle(`Order Sheet - ${receiptNo}`);
    setPreviewReceiptNo(receiptNo);
    setPreviewNotes((order.notes || "").trim());
    const items = (order.items || []).map((it, idx) => ({
      sr: idx + 1,
      itemId: it.itemId || (it as any).item_id,
      itemName: it.itemName || (it as any).item_name,
      requiredQty: Number(it.requiredQty || (it as any).required_qty || 0),
      primaryUnit: it.primaryUnit || (it as any).primary_unit || "unit",
    }));
    setPreviewItems(items);
    setPdfOpen(true);
  };

  const handlePrint = () => {
    const frame = printFrameRef.current;
    if (frame && frame.contentWindow) {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    }
  };

  const handleWhatsApp = () => {
    if (previewItems.length === 0) return;
    const headerParts: string[] = [];
    if (companyName) headerParts.push(`*${companyName}*`);
    if (companyAddress) headerParts.push(companyAddress);
    if (companyPhone) headerParts.push(`Phone: ${companyPhone}`);
    headerParts.push(`*${previewTitle}*`);
    if (previewReceiptNo) headerParts.push(`Receipt No: ${previewReceiptNo}`);
    headerParts.push(`Date: ${format(new Date(), "dd/MM/yyyy")}`);
    const lines = previewItems.map(
      (it) => `${it.sr}. ${it.itemName} = ${it.requiredQty} ${it.primaryUnit}`
    );
    const notesBlock = previewNotes ? `\n\n*Notes:* ${previewNotes}` : "";
    const text = `${headerParts.join("\n")}\n\n${lines.join("\n")}${notesBlock}`;
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank");
  };

  // Build PDF HTML for iframe
  const pdfHtml = useMemo(() => {
    const esc = (s: string) =>
      String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const rows = previewItems.map((it) => `
      <tr>
        <td style="text-align:center;padding:6px;border:1px solid #ddd;">${it.sr}</td>
        <td style="padding:6px;border:1px solid #ddd;font-weight:500;">${esc(it.itemName)}</td>
        <td style="text-align:center;padding:6px;border:1px solid #ddd;font-weight:bold;color:#1e40af;">
          ${it.requiredQty} ${esc(it.primaryUnit)}
        </td>
      </tr>
    `).join("");

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${esc(previewTitle)}</title>
  <style>
    body { font-family: sans-serif; margin: 20px; color: #111; }
    .header { text-align: center; border-bottom: 2px solid #333; padding-bottom: 12px; margin-bottom: 16px; }
    .header .company-name { margin: 0 0 4px; font-size: 22px; font-weight: bold; }
    .header .company-meta { margin: 2px 0; font-size: 12px; color: #444; }
    .header h2 { margin: 8px 0 4px; font-size: 16px; font-weight: bold; }
    .header p { margin: 2px 0; font-size: 12px; color: #555; }
    .receipt-no { font-weight: bold; color: #111; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { background: #f3f4f6; padding: 8px; border: 1px solid #ddd; text-align: left; font-size: 12px; }
    .footer { text-align: center; margin-top: 24px; font-size: 11px; color: #888; border-top: 1px solid #eee; padding-top: 8px; }
    .notes-box { margin-top: 14px; padding: 10px 12px; border: 1px solid #ddd; background: #f9fafb; border-radius: 4px; font-size: 12px; color: #222; }
    .notes-box strong { display: block; margin-bottom: 4px; color: #111; }
    @media print {
      body { margin: 0; }
      @page { size: A4 portrait; margin: 15mm; }
    }
  </style>
</head>
<body>
  <div class="header">
    ${companyName ? `<div class="company-name">${esc(companyName)}</div>` : ""}
    ${companyAddress ? `<div class="company-meta">${esc(companyAddress)}</div>` : ""}
    ${companyPhone ? `<div class="company-meta">Phone: ${esc(companyPhone)}</div>` : ""}
    <h2>${esc(previewTitle)}</h2>
    ${previewReceiptNo ? `<p class="receipt-no">Receipt No: ${esc(previewReceiptNo)}</p>` : ""}
    <p>Period: ${esc(startDate)} to ${esc(endDate)} | Generated: ${format(new Date(), "dd/MM/yyyy hh:mm a")}</p>
    <p>Total Items: ${previewItems.length}</p>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:60px;text-align:center;">Sr#</th>
        <th>Item Name</th>
        <th style="width:160px;text-align:center;">Required Qty</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>
  ${previewNotes ? `<div class="notes-box"><strong>Notes:</strong>${esc(previewNotes).replace(/\n/g, "<br>")}</div>` : ""}
  <div class="footer">
    <p>Software by Noraiz 0304-7991150</p>
  </div>
</body>
</html>`;
  }, [previewItems, previewTitle, previewReceiptNo, previewNotes, companyName, companyAddress, companyPhone, startDate, endDate]);

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-center gap-3">
          <ClipboardList className="h-8 w-8 text-primary" />
          <div>
            <h1 className="text-3xl font-bold">Order Sheet</h1>
            <p className="text-xs text-muted-foreground">Manage and save separate vendor order sheets, view previews, and print / WhatsApp orders.</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            onClick={handleRefresh}
            className="gap-2"
            title="Reset table quantities and reload data"
            data-testid="button-refresh-order-sheet"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>

          <Button
            onClick={handleViewCurrentOrder}
            disabled={currentOrderedItems.length === 0}
            variant="outline"
            className="gap-2"
            data-testid="button-view-order"
          >
            <Eye className="h-4 w-4" />
            View Current Order ({currentOrderedItems.length})
          </Button>

          <Button
            onClick={() => saveOrderMutation.mutate()}
            disabled={currentOrderedItems.length === 0 || saveOrderMutation.isPending}
            className="gap-2 bg-primary hover:bg-primary/90"
            data-testid="button-save-order"
          >
            <Save className="h-4 w-4" />
            {saveOrderMutation.isPending
              ? "Saving..."
              : editingSavedOrderId
              ? `Update Saved Order (#${editingSavedOrderId})`
              : "Save Order Sheet"}
          </Button>
        </div>
      </div>

      {/* Company Info & Receipt No. Banner */}
      <Card className="bg-muted/30">
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="space-y-1">
            {companyName && (
              <div className="flex items-center gap-2 font-semibold text-base">
                <Building2 className="h-4 w-4 text-primary shrink-0" />
                <span>{companyName}</span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {companyAddress && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  {companyAddress}
                </span>
              )}
              {companyPhone && (
                <span className="flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5 shrink-0" />
                  {companyPhone}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 text-sm font-medium bg-background border rounded-md px-3 py-1.5 self-start md:self-center">
            <Hash className="h-4 w-4 text-primary shrink-0" />
            <span className="text-muted-foreground">Receipt No:</span>
            <span className="font-mono font-semibold text-primary" data-testid="order-sheet-receipt-no">
              {currentReceiptNo}
            </span>
          </div>
        </CardContent>
      </Card>

      {editingSavedOrderId && (
        <div className="bg-amber-50 border border-amber-300 rounded-md p-3 flex items-center justify-between">
          <div className="text-xs text-amber-800">
            <strong>Editing Saved Order #{editingSavedOrderId}.</strong> Update quantities or add new items, then click <strong>"Update Saved Order"</strong> to save changes.
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="text-xs text-amber-900 underline"
            onClick={() => {
              setEditingSavedOrderId(null);
              setRequiredMap({});
            }}
          >
            Cancel Editing
          </Button>
        </div>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="generator" className="gap-2">
            <ClipboardList className="h-4 w-4" />
            Order Generator ({currentOrderedItems.length} selected)
          </TabsTrigger>
          <TabsTrigger value="saved" className="gap-2">
            <Package className="h-4 w-4" />
            Saved Orders ({savedOrders.length})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Generator */}
        <TabsContent value="generator" className="space-y-6 mt-4">
          {/* Filters */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium">Filters & Notes</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-4 items-end">
                <div className="grid gap-1">
                  <Label className="text-xs">From Date</Label>
                  <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-40" />
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs">To Date</Label>
                  <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-40" />
                </div>
                <div className="grid gap-1 flex-1 min-w-[200px]">
                  <Label className="text-xs">Order Notes (Optional)</Label>
                  <Input
                    placeholder="e.g. Weekly vendor order, Urgent items..."
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs mb-1 block">Item Name</Label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input placeholder="Search item name..." value={itemSearch} onChange={(e) => setItemSearch(e.target.value)} className="pl-9" />
                  </div>
                </div>
                <div>
                  <Label className="text-xs mb-1 block">Manufacturer</Label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input placeholder="Search manufacturer..." value={manufacturerSearch} onChange={(e) => setManufacturerSearch(e.target.value)} className="pl-9" />
                  </div>
                </div>
                <div>
                  <Label className="text-xs mb-1 block">Category</Label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input placeholder="Search category..." value={categorySearch} onChange={(e) => setCategorySearch(e.target.value)} className="pl-9" />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4 flex items-center gap-4">
                <div className="p-3 rounded-full bg-primary/10"><Package className="h-5 w-5 text-primary" /></div>
                <div>
                  <div className="text-sm text-muted-foreground">Total Items</div>
                  <div className="text-2xl font-bold">{filteredData.length}</div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 flex items-center gap-4">
                <div className="p-3 rounded-full bg-green-100"><Package className="h-5 w-5 text-green-600" /></div>
                <div>
                  <div className="text-sm text-muted-foreground">Total Sold (Qty)</div>
                  <div className="text-2xl font-bold text-green-600">
                    {filteredData.reduce((sum, r) => sum + r.soldQuantity, 0).toLocaleString()}
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 flex items-center gap-4">
                <div className="p-3 rounded-full bg-orange-100"><Package className="h-5 w-5 text-orange-600" /></div>
                <div>
                  <div className="text-sm text-muted-foreground">Items With Sales</div>
                  <div className="text-2xl font-bold text-orange-600">
                    {filteredData.filter((r) => r.soldQuantity > 0).length}
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 flex items-center gap-4">
                <div className="p-3 rounded-full bg-blue-100"><CheckCircle className="h-5 w-5 text-blue-600" /></div>
                <div>
                  <div className="text-sm text-muted-foreground">Ordered Items</div>
                  <div className="text-2xl font-bold text-blue-600">
                    {currentOrderedItems.length}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Table */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-medium">Order Sheet Items</CardTitle>
              <span className="text-xs text-muted-foreground">Enter required quantities below</span>
            </CardHeader>
            <CardContent>
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12 text-center">Sr#</TableHead>
                      <TableHead>Item Name</TableHead>
                      <TableHead>Manufacturer</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-center">Sold Qty</TableHead>
                      <TableHead className="text-center">Current Stock</TableHead>
                      <TableHead className="text-right w-40">Required Qty</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                          Loading order sheet...
                        </TableCell>
                      </TableRow>
                    ) : filteredData.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                          No items found.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredData.map((row, idx) => (
                        <TableRow key={row.itemId} className={requiredMap[row.itemId] > 0 ? "bg-blue-50/50" : undefined}>
                          <TableCell className="text-center font-mono text-xs">{idx + 1}</TableCell>
                          <TableCell className="font-medium">
                            <div>{row.itemName}</div>
                            {((row as any).itemNameUrdu || (row as any).name_urdu) && (
                              <div className="text-xs font-urdu text-primary font-semibold" dir="rtl">
                                {(row as any).itemNameUrdu || (row as any).name_urdu}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-muted-foreground text-xs">{row.manufacturerName || "—"}</TableCell>
                          <TableCell className="text-muted-foreground text-xs">{row.categoryName || "—"}</TableCell>
                          <TableCell className="text-center font-mono text-xs">
                            {formatUnits(row.soldQuantity, row.unitsInPrimary, row.primaryUnit, row.secondaryUnit)}
                          </TableCell>
                          <TableCell className="text-center font-mono text-xs">
                            <span className={row.currentStock <= 0 ? "text-red-500 font-semibold" : ""}>
                              {formatUnits(row.currentStock, row.unitsInPrimary, row.primaryUnit, row.secondaryUnit)}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Input
                                type="number"
                                min={0}
                                value={requiredMap[row.itemId] || ""}
                                onChange={(e) => handleRequiredChange(row.itemId, e.target.value)}
                                className="w-20 text-right inline-block h-8 font-semibold"
                                placeholder="0"
                                data-testid={`input-required-${row.itemId}`}
                              />
                              <span className="text-xs text-muted-foreground">{row.primaryUnit || "units"}</span>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Saved Orders */}
        <TabsContent value="saved" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">Saved Order Sheets</CardTitle>
                <p className="text-xs text-muted-foreground mt-1">Orders saved separately in database. You can preview, edit, or delete them.</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => refetchSavedOrders()} className="gap-2">
                <RefreshCw className="h-4 w-4" /> Refresh List
              </Button>
            </CardHeader>
            <CardContent>
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-16">Sr#</TableHead>
                      <TableHead>Order Number</TableHead>
                      <TableHead>Created At</TableHead>
                      <TableHead>Date Range</TableHead>
                      <TableHead>Notes</TableHead>
                      <TableHead className="text-center">Items Count</TableHead>
                      <TableHead className="text-center">Total Quantity</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoadingSavedOrders ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">Loading saved orders...</TableCell>
                      </TableRow>
                    ) : savedOrders.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">No saved order sheets found. Create one from the "Order Generator" tab!</TableCell>
                      </TableRow>
                    ) : (
                      savedOrders.map((order, idx) => (
                        <TableRow key={order.id}>
                          <TableCell className="font-mono text-xs">{idx + 1}</TableCell>
                          <TableCell className="font-semibold text-primary">{order.orderNumber || `ORD-${order.id}`}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {order.createdAt ? format(new Date(order.createdAt), "dd/MM/yyyy hh:mm a") : "—"}
                          </TableCell>
                          <TableCell className="text-xs">
                            {order.startDate ? `${order.startDate.slice(0, 10)} to ${(order.endDate || "").slice(0, 10)}` : "—"}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate" title={order.notes}>
                            {order.notes || "—"}
                          </TableCell>
                          <TableCell className="text-center font-mono font-medium">{order.totalItems || order.items?.length || 0}</TableCell>
                          <TableCell className="text-center font-mono font-medium">{order.totalQuantity || 0}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 gap-1"
                                onClick={() => handleViewSavedOrder(order)}
                                title="View preview and print / whatsapp"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                View
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 gap-1"
                                onClick={() => handleEditSavedOrder(order)}
                                title="Edit items and quantities"
                              >
                                <Edit className="h-3.5 w-3.5" />
                                Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 w-8 text-destructive p-0"
                                onClick={() => {
                                  if (confirm(`Are you sure you want to delete order sheet ${order.orderNumber || `#${order.id}`}?`)) {
                                    deleteOrderMutation.mutate(order.id);
                                  }
                                }}
                                title="Delete saved order"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* PDF Preview Dialog - Note: DialogContent has its own close cross button, so no duplicate X is rendered */}
      <Dialog open={pdfOpen} onOpenChange={setPdfOpen}>
        <DialogContent className="max-w-3xl w-full p-0 overflow-hidden">
          <DialogHeader className="p-4 border-b">
            <DialogTitle>{previewTitle}</DialogTitle>
          </DialogHeader>
          <div className="p-4 space-y-4">
            {previewItems.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">No items with required quantity. Please enter quantities in the table.</div>
            ) : (
              <>
                <iframe
                  ref={printFrameRef}
                  srcDoc={pdfHtml}
                  className="w-full h-[420px] border rounded"
                  title="Order Sheet Preview"
                />
                <div className="flex gap-3 justify-center">
                  <Button onClick={handlePrint} className="gap-2 bg-blue-600 hover:bg-blue-700" data-testid="button-print">
                    <Printer className="h-4 w-4" />
                    Print
                  </Button>
                  <Button onClick={handleWhatsApp} className="gap-2 bg-green-600 hover:bg-green-700" data-testid="button-whatsapp">
                    <Share2 className="h-4 w-4" />
                    WhatsApp
                  </Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
