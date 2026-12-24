import { useState, useEffect } from "react";
import { useQuery, useMutation, keepPreviousData } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@shared/routes";
import { queryClient } from "@/lib/queryClient";
import { Plus, Pencil, Trash2, Truck, FileText, Download, Search, BookOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export default function VendorsPage() {
  const { toast } = useToast();
  const [showVendorDialog, setShowVendorDialog] = useState(false);
  const [vendorForm, setVendorForm] = useState({ name: "", contact: "", address: "", distributorName: "", pendingBalance: "0" });
  const [editingVendorId, setEditingVendorId] = useState<number | null>(null);
  const [deletingVendor, setDeletingVendor] = useState<any>(null);

  const [searchQuery, setSearchQuery] = useState("");

  const [statementDialog, setStatementDialog] = useState(false);
  const [selectedVendor, setSelectedVendor] = useState<any>(null);
  const [stmtStart, setStmtStart] = useState(format(new Date(), "yyyy-MM-01"));
  const [stmtEnd, setStmtEnd] = useState(format(new Date(), "yyyy-MM-dd"));

  const [journalDialog, setJournalDialog] = useState(false);
  const [journalForm, setJournalForm] = useState({
    vendorId: "",
    entryType: "debit",
    amount: "",
    date: format(new Date(), "yyyy-MM-dd"),
    description: "",
    reference: "",
    paymentMethod: "none",
    bankAccountId: "",
  });

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(searchQuery);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchQuery(searchQuery), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearchQuery, pageSize]);

  const { data: vendorsPageData, isLoading: isLoadingVendors, isFetching: isFetchingVendors } = useQuery<{
    items: any[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
    summary: { totalRecords: number; totalPendingBalance: number };
  }>({
    queryKey: ["/api/vendors/paginated", debouncedSearchQuery, page, pageSize],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
      if (debouncedSearchQuery.trim()) params.set("search", debouncedSearchQuery.trim());
      const r = await fetch(`/api/vendors/paginated?${params.toString()}`);
      if (!r.ok) {
        return {
          items: [],
          pagination: { page: 1, pageSize, total: 0, totalPages: 1 },
          summary: { totalRecords: 0, totalPendingBalance: 0 },
        };
      }
      return r.json();
    },
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  const vendors = vendorsPageData?.items ?? [];
  const vendorsPagination = vendorsPageData?.pagination ?? { page, pageSize, total: 0, totalPages: 1 };
  const vendorsSummary = vendorsPageData?.summary ?? { totalRecords: 0, totalPendingBalance: 0 };
  const filteredVendors = vendors;

  const { data: bankAccounts = [] } = useQuery<any[]>({
    queryKey: [api.bankAccounts.list.path],
    queryFn: () => fetch(api.bankAccounts.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    enabled: journalDialog,
  });

  const { data: statementData, isLoading: isLoadingStmt } = useQuery<any>({
    queryKey: ["/api/vendors", selectedVendor?.id, "statement", stmtStart, stmtEnd],
    queryFn: () => {
      if (!selectedVendor) return null;
      return fetch(`/api/vendors/${selectedVendor.id}/statement?startDate=${stmtStart}&endDate=${stmtEnd}`).then(async (r) => { if (!r.ok) return []; return r.json(); });
    },
    enabled: !!selectedVendor && statementDialog,
  });

  const journalMutation = useMutation({
    mutationFn: async (payload: any) => {
      const res = await fetch(`/api/vendors/${payload.vendorId}/journal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || json.message || "Failed to save vendor journal entry");
      return json;
    },
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/vendors/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/statement"] });
      setJournalDialog(false);
      setJournalForm({
        vendorId: "",
        entryType: "debit",
        amount: "",
        date: format(new Date(), "yyyy-MM-dd"),
        description: "",
        reference: "",
        paymentMethod: "none",
        bankAccountId: "",
      });
      toast({ title: "Journal entry saved", description: res.message });
    },
    onError: (e: Error) => {
      toast({ title: "Failed to record journal entry", description: e.message, variant: "destructive" });
    }
  });

  const handleOpenJournal = (vendor?: any) => {
    setJournalForm({
      vendorId: vendor?.id ? vendor.id.toString() : "",
      entryType: "debit",
      amount: "",
      date: format(new Date(), "yyyy-MM-dd"),
      description: "",
      reference: "",
      paymentMethod: "none",
      bankAccountId: "",
    });
    setJournalDialog(true);
  };

  const handleJournalSubmit = () => {
    if (!journalForm.vendorId) {
      toast({ title: "Please select a vendor", variant: "destructive" });
      return;
    }
    const amt = parseFloat(journalForm.amount);
    if (!amt || amt <= 0) {
      toast({ title: "Please enter a valid amount greater than 0", variant: "destructive" });
      return;
    }
    if (!journalForm.description.trim()) {
      toast({ title: "Please enter a description or reason", variant: "destructive" });
      return;
    }
    if (journalForm.paymentMethod === "bank" && !journalForm.bankAccountId) {
      toast({ title: "Please select a bank account", variant: "destructive" });
      return;
    }
    journalMutation.mutate({
      vendorId: parseInt(journalForm.vendorId),
      entryType: journalForm.entryType,
      amount: amt,
      date: journalForm.date,
      description: journalForm.description.trim(),
      reference: journalForm.reference.trim(),
      paymentMethod: journalForm.paymentMethod,
      bankAccountId: journalForm.paymentMethod === "bank" ? parseInt(journalForm.bankAccountId) : null,
    });
  };

  const totalVendorBalance = vendorsSummary.totalPendingBalance;

  const generateVendorBalanceSheet = async () => {
    const r = await fetch(api.vendors.list.path);
    const allVendors = r.ok ? await r.json() : vendors;
    const allTotalVendorBalance = allVendors.reduce((sum: number, v: any) => sum + Number(v.pendingBalance ?? v.pending_balance ?? 0), 0);
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const generatedDate = format(new Date(), "dd MMM yyyy");
    const rows = allVendors.map((vendor: any, index: number) => [
      (index + 1).toString(),
      vendor.name || "—",
      vendor.contact || "N/A",
      `Rs. ${Number(vendor.pendingBalance ?? vendor.pending_balance ?? 0).toFixed(2)}`,
    ]);

    doc.setFontSize(20);
    doc.setFont("helvetica", "bold");
    doc.text("Vendor Balance Sheet", 105, 16, { align: "center" });
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(`Generated: ${generatedDate}`, 14, 25);

    autoTable(doc, {
      startY: 31,
      head: [["Sr#", "Vendor Name", "Phone", "Pending Balance"]],
      body: rows,
      theme: "grid",
      headStyles: { fillColor: [234, 88, 12], textColor: 255, fontSize: 10 },
      bodyStyles: { fontSize: 10 },
      columnStyles: {
        0: { cellWidth: 16, halign: "center" },
        3: { halign: "right" },
      },
      foot: [["", "", "Total Pending Balance", `Rs. ${allTotalVendorBalance.toFixed(2)}`]],
      footStyles: { fillColor: [255, 237, 213], textColor: [154, 52, 18], fontStyle: "bold", fontSize: 10 },
    });

    doc.save(`Vendor_Balance_Sheet_${format(new Date(), "yyyy-MM-dd")}.pdf`);
  };

  const generateVendorStatementPdf = () => {
    if (!statementData || !selectedVendor) return;

    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const rows = (statementData.transactions || []).map((tx: any) => [
      format(new Date(tx.date), "dd/MM/yyyy"),
      tx.receiptNumber?.toString() || "",
      tx.type || "",
      tx.description || "",
      tx.billAmount > 0 ? Number(tx.billAmount).toFixed(2) : (Number(tx.debit || 0) > 0 ? Number(tx.debit).toFixed(2) : "—"),
      tx.discount > 0 ? Number(tx.discount).toFixed(2) : "—",
      tx.paidAmount > 0 ? Number(tx.paidAmount).toFixed(2) : (Number(tx.credit || 0) > 0 ? Number(tx.credit).toFixed(2) : "—"),
      Number(tx.balance || 0).toFixed(2),
    ]);

    doc.setFontSize(18);
    doc.setFont("helvetica", "bold");
    doc.text("Vendor Statement", 105, 15, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.text(`Vendor: ${selectedVendor.name}`, 14, 28);
    doc.text(`Contact: ${selectedVendor.contact || "N/A"}`, 14, 34);
    doc.text(`Address: ${selectedVendor.address || "N/A"}`, 14, 40);
    doc.text(
      `Period: ${format(new Date(stmtStart), "dd MMM yyyy")} - ${format(new Date(stmtEnd), "dd MMM yyyy")}`,
      14,
      46,
    );
    doc.text(`Opening Balance: Rs. ${Number(statementData.previousBalance || 0).toFixed(2)}`, 14, 52);

    autoTable(doc, {
      startY: 58,
      head: [["Date", "Receipt No", "Type", "Description", "Bill Amount", "Discount", "Paid Amount", "Balance"]],
      body: rows,
      theme: "grid",
      headStyles: { fillColor: [234, 88, 12], textColor: 255, fontSize: 10 },
      bodyStyles: { fontSize: 9 },
      columnStyles: {
        0: { cellWidth: 20 },
        1: { cellWidth: 18 },
        2: { cellWidth: 22 },
        4: { halign: "right" },
        5: { halign: "right" },
        6: { halign: "right" },
        7: { halign: "right" },
      },
      foot: [["", "", "", "Closing Balance", "", "", "", Number(statementData.closingBalance || 0).toFixed(2)]],
      footStyles: { fillColor: [255, 237, 213], textColor: [154, 52, 18], fontStyle: "bold", fontSize: 10 },
    });

    doc.save(`Statement_${selectedVendor.name.replace(/\s+/g, "_")}_${stmtStart}.pdf`);
  };

  const vendorMutation = useMutation({
    mutationFn: async (data: any) => {
      const url = editingVendorId ? api.vendors.update.path.replace(":id", editingVendorId.toString()) : api.vendors.create.path;
      const r = await fetch(url, {
        method: editingVendorId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const json = await r.json();
      if (!r.ok) throw new Error(json.detail || json.message || "Failed to save vendor");
      return json;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/vendors/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors"] });
      setShowVendorDialog(false);
      setVendorForm({ name: "", contact: "", address: "", distributorName: "", pendingBalance: "0" });
      setEditingVendorId(null);
      toast({ title: editingVendorId ? "Vendor updated successfully" : "Vendor created successfully" });
    },
    onError: (e: Error) => toast({ title: "Could not save vendor", description: e.message, variant: "destructive" }),
  });

  const deleteVendorMutation = useMutation({
    mutationFn: async (id: number) => {
      const r = await fetch(`/api/vendors/${id}`, { method: "DELETE" });
      if (!r.ok) {
        let msg = "Failed to delete vendor";
        try {
          const json = await r.json();
          msg = typeof json.detail === "string"
            ? json.detail
            : json.message || "Failed to delete vendor";
        } catch {}
        throw new Error(msg);
      }
      return await r.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/vendors/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors"] });
      toast({
        title: "Vendor deleted successfully",
        description: deletingVendor
          ? `"${deletingVendor.name}" has been removed from active vendors.`
          : undefined,
      });
      setDeletingVendor(null);
    },
    onError: (e: any) => {
      toast({
        title: "Could not delete vendor",
        description: e?.message || "Failed to delete vendor",
        variant: "destructive",
      });
    },
  });

  const handleEditVendor = (vendor: any) => {
    setEditingVendorId(vendor.id);
    const pending = vendor.pendingBalance ?? vendor.pending_balance ?? 0;
    setVendorForm({
      name: vendor.name || "",
      contact: vendor.contact || "",
      address: vendor.address || "",
      distributorName: vendor.distributorName ?? vendor.distributor_name ?? "",
      pendingBalance: String(pending),
    });
    setShowVendorDialog(true);
  };

  const handleSubmitVendor = () => {
    const pending = parseFloat(vendorForm.pendingBalance) || 0;
    vendorMutation.mutate({
      ...vendorForm,
      distributorName: vendorForm.distributorName,
      distributor_name: vendorForm.distributorName,
      pendingBalance: pending,
      pending_balance: pending,
    });
  };

  const handleCloseDialog = () => {
    setShowVendorDialog(false);
    setEditingVendorId(null);
    setVendorForm({ name: "", contact: "", address: "", distributorName: "", pendingBalance: "0" });
  };

  const openStatement = (vendor: any) => {
    setSelectedVendor(vendor);
    setStatementDialog(true);
  };

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold">Vendors</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Total Vendors: <span className="font-semibold text-foreground">{vendors.length}</span></p>
        </div>
        <div className="flex items-center gap-4">
          <Card className="bg-primary/10 border-primary/20">
            <CardContent className="py-3 px-4 flex items-center gap-3">
              <Truck className="h-5 w-5 text-primary" />
              <div>
                <div className="text-xs text-muted-foreground">Total Vendors</div>
                <div className="text-lg font-bold text-primary">{vendors.length}</div>
              </div>
            </CardContent>
          </Card>
          <Card className="bg-destructive/10 border-destructive/20">
            <CardContent className="py-3 px-4 flex items-center gap-3">
              <Truck className="h-5 w-5 text-destructive" />
              <div>
                <div className="text-xs text-muted-foreground">Total Outstanding</div>
                <div className="text-lg font-bold text-destructive">Rs. {totalVendorBalance.toFixed(2)}</div>
              </div>
            </CardContent>
          </Card>
          <Button variant="outline" onClick={generateVendorBalanceSheet} data-testid="button-vendor-balance-sheet-pdf">
            <Download className="mr-2 h-4 w-4" /> Balance Sheet PDF
          </Button>
          <Button variant="secondary" onClick={() => handleOpenJournal()} data-testid="button-vendor-journal">
            <BookOpen className="mr-2 h-4 w-4" /> Journal Payment
          </Button>
          <Button onClick={() => setShowVendorDialog(true)} data-testid="button-add-vendor">
            Add Vendor
          </Button>
        </div>
      </div>

      {/* Vendors Table */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4">
          <div className="flex items-center gap-2">
            <CardTitle>All Vendors</CardTitle>
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-secondary text-secondary-foreground font-mono">
              {filteredVendors.length}
            </span>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search vendor name or contact..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9"
              data-testid="input-vendor-search"
            />
          </div>
        </CardHeader>
        <CardContent>
          <div className="border rounded-md overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/50 border-b text-muted-foreground text-[10px] uppercase font-bold">
                  <th className="text-center p-3 w-12">Sr#</th>
                  <th className="text-left p-3">Name</th>
                  <th className="text-left p-3">Contact</th>
                  <th className="text-left p-3">Address</th>
                  <th className="text-left p-3">Distributor / Company</th>
                  <th className="text-left p-3">Last Visit</th>
                  <th className="text-right p-3">Pending Balance</th>
                  <th className="text-right p-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredVendors.map((v, idx: number) => (
                  <tr key={v.id} className="border-b last:border-0 hover:bg-muted/40">
                    <td className="p-3 text-center font-mono text-xs text-muted-foreground">{idx + 1}</td>
                    <td className="p-3 font-medium">{v.name}</td>
                    <td className="p-3 text-muted-foreground">{v.contact || "\u2014"}</td>
                    <td className="p-3 text-muted-foreground">{v.address || "\u2014"}</td>
                    <td className="p-3 text-muted-foreground">{v.distributorName || v.distributor_name || "\u2014"}</td>
                    <td className="p-3 text-muted-foreground text-xs">
                      {(v.lastVisit || v.last_visit) ? format(new Date(v.lastVisit || v.last_visit), 'dd MMM yyyy, HH:mm') : "Never"}
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-destructive">Rs. {Number(v.pendingBalance ?? v.pending_balance ?? 0).toFixed(2)}</td>
                    <td className="p-3 text-right">
                      <div className="flex gap-1 justify-end">
                        <Button size="sm" variant="ghost" className="h-8 px-2" onClick={() => handleOpenJournal(v)} title="Journal Payment" data-testid={`button-journal-vendor-${v.id}`}>
                          <BookOpen className="h-3.5 w-3.5 mr-1" /> Journal
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => openStatement(v)} data-testid={`button-statement-vendor-${v.id}`}>
                          <FileText className="h-3.5 w-3.5 mr-1" /> Statement
                        </Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => handleEditVendor(v)} data-testid={`button-edit-vendor-${v.id}`}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setDeletingVendor(v)}
                          title="Delete vendor"
                          data-testid={`button-delete-vendor-${v.id}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredVendors.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-muted-foreground">
                      {searchQuery ? `No vendors found matching "${searchQuery}"` : "No vendors found"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t mt-4 text-xs text-muted-foreground">
              <div className="flex items-center gap-3">
                <span>
                  Showing{" "}
                  <span className="font-medium text-foreground">
                    {vendorsPagination.total === 0 ? 0 : (vendorsPagination.page - 1) * vendorsPagination.pageSize + 1}
                  </span>
                  –
                  <span className="font-medium text-foreground">
                    {Math.min(vendorsPagination.page * vendorsPagination.pageSize, vendorsPagination.total)}
                  </span>{" "}
                  of <span className="font-medium text-foreground">{vendorsPagination.total}</span> vendors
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
                  disabled={vendorsPagination.page <= 1 || isFetchingVendors}
                >
                  <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
                </Button>
                <span className="font-medium text-foreground">
                  Page {vendorsPagination.page} of {vendorsPagination.totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => setPage((p) => Math.min(vendorsPagination.totalPages, p + 1))}
                  disabled={vendorsPagination.page >= vendorsPagination.totalPages || isFetchingVendors}
                >
                  Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Statement Dialog */}
      <Dialog open={statementDialog} onOpenChange={(open) => {
        setStatementDialog(open);
        if (!open) {
          queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
        }
      }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                <FileText className="h-5 w-5" />
                {selectedVendor?.name} Statement
              </span>
              <Button size="sm" variant="outline" onClick={generateVendorStatementPdf} disabled={!statementData || isLoadingStmt} data-testid="button-vendor-statement-pdf">
                <Download className="mr-1 h-4 w-4" /> Download PDF
              </Button>
            </DialogTitle>
          </DialogHeader>
          {selectedVendor && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">From Date</Label>
                  <Input type="date" value={stmtStart} onChange={(e) => setStmtStart(e.target.value)} className="w-40" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">To Date</Label>
                  <Input type="date" value={stmtEnd} onChange={(e) => setStmtEnd(e.target.value)} className="w-40" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Previous Balance</Label>
                  <div className="text-sm font-bold text-orange-600 px-3 py-2 bg-orange-50 rounded-md border">
                    Rs. {Number(statementData?.previousBalance || 0).toFixed(2)}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Closing Balance</Label>
                  <div className="text-sm font-bold text-red-600 px-3 py-2 bg-red-50 rounded-md border">
                    Rs. {Number(statementData?.closingBalance || 0).toFixed(2)}
                  </div>
                </div>
              </div>
              {isLoadingStmt ? (
                <div className="text-center py-8 text-muted-foreground">Loading statement...</div>
              ) : (
                <div className="border rounded-md overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-muted text-muted-foreground text-[10px] uppercase font-bold border-b">
                        <th className="text-left py-2 px-3">Date</th>
                        <th className="text-left py-2 px-3">Receipt No</th>
                        <th className="text-left py-2 px-3">Type</th>
                        <th className="text-left py-2 px-3">Description</th>
                        <th className="text-right py-2 px-3">Bill Amount</th>
                        <th className="text-right py-2 px-3">Discount</th>
                        <th className="text-right py-2 px-3">Paid Amount</th>
                        <th className="text-right py-2 px-3">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statementData?.transactions?.length === 0 && (
                        <tr><td colSpan={8} className="py-6 text-center text-muted-foreground">No transactions for this period</td></tr>
                      )}
                      {statementData?.transactions?.map((tx: any) => (
                        <tr key={tx.id} className={`border-b hover:bg-muted/40 ${tx.isReturn ? "bg-red-50 border-l-4 border-red-300" : ""}`}>
                          <td className="py-2 px-3 text-xs whitespace-nowrap">{format(new Date(tx.date), "dd MMM yyyy")}</td>
                          <td className="py-2 px-3 text-xs font-mono">{tx.receiptNumber}</td>
                          <td className="py-2 px-3 text-xs"><span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${tx.isReturn ? "bg-red-100 text-red-700" : "bg-blue-50 text-blue-700"}`}>{tx.type}</span></td>
                          <td className="py-2 px-3 text-xs text-muted-foreground whitespace-pre-wrap min-w-[300px] leading-relaxed">{tx.description}</td>
                          <td className="py-2 px-3 text-right font-mono text-xs text-red-600">
                            {tx.billAmount > 0 ? `Rs. ${Number(tx.billAmount).toFixed(2)}` : (Number(tx.debit || 0) > 0 ? `Rs. ${Number(tx.debit).toFixed(2)}` : "—")}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs text-amber-700 font-semibold">
                            {tx.discount > 0 ? `Rs. ${Number(tx.discount).toFixed(2)}` : "—"}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs text-green-600">
                            {tx.paidAmount > 0 ? `Rs. ${Number(tx.paidAmount).toFixed(2)}` : (Number(tx.credit || 0) > 0 ? `Rs. ${Number(tx.credit).toFixed(2)}` : "—")}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs font-bold">Rs. {Number(tx.balance || 0).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                    {statementData?.transactions?.length > 0 && (
                      <tfoot>
                        <tr className="bg-muted/30 font-bold text-xs">
                          <td className="py-2 px-3" colSpan={7}>Closing Balance</td>
                          <td className="py-2 px-3 text-right font-mono text-red-700">Rs. {Number(statementData.closingBalance).toFixed(2)}</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t mt-4 text-xs text-muted-foreground">
              <div className="flex items-center gap-3">
                <span>
                  Showing{" "}
                  <span className="font-medium text-foreground">
                    {vendorsPagination.total === 0 ? 0 : (vendorsPagination.page - 1) * vendorsPagination.pageSize + 1}
                  </span>
                  –
                  <span className="font-medium text-foreground">
                    {Math.min(vendorsPagination.page * vendorsPagination.pageSize, vendorsPagination.total)}
                  </span>{" "}
                  of <span className="font-medium text-foreground">{vendorsPagination.total}</span> vendors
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
                  disabled={vendorsPagination.page <= 1 || isFetchingVendors}
                >
                  <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
                </Button>
                <span className="font-medium text-foreground">
                  Page {vendorsPagination.page} of {vendorsPagination.totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => setPage((p) => Math.min(vendorsPagination.totalPages, p + 1))}
                  disabled={vendorsPagination.page >= vendorsPagination.totalPages || isFetchingVendors}
                >
                  Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </div>
            </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add/Edit Vendor Dialog */}
      <Dialog open={showVendorDialog} onOpenChange={setShowVendorDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingVendorId ? "Edit Vendor" : "Add New Vendor"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Vendor Name</Label>
              <Input value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} data-testid="input-vendor-name" />
            </div>
            <div>
              <Label>Contact</Label>
              <Input value={vendorForm.contact} onChange={(e) => setVendorForm({ ...vendorForm, contact: e.target.value })} data-testid="input-vendor-contact" />
            </div>
            <div>
              <Label>Address</Label>
              <Input value={vendorForm.address} onChange={(e) => setVendorForm({ ...vendorForm, address: e.target.value })} data-testid="input-vendor-address" />
            </div>
            <div>
              <Label>Company / Distributor Name</Label>
              <Input value={vendorForm.distributorName} onChange={(e) => setVendorForm({ ...vendorForm, distributorName: e.target.value })} data-testid="input-vendor-distributor" />
            </div>
            <div>
              <Label>Pending Balance</Label>
              <Input type="number" step="0.01" value={vendorForm.pendingBalance} onChange={(e) => setVendorForm({ ...vendorForm, pendingBalance: e.target.value })} data-testid="input-vendor-balance" />
            </div>
            <Button className="w-full" onClick={handleSubmitVendor} data-testid="button-submit-vendor">
              {editingVendorId ? "Update Vendor" : "Create Vendor"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Vendor Journal Payment Dialog */}
      <Dialog open={journalDialog} onOpenChange={setJournalDialog}>
        <DialogContent className="max-w-md" data-testid="dialog-vendor-journal">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-primary" />
              Vendor Journal Payment
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Vendor *</Label>
              <Select
                value={journalForm.vendorId}
                onValueChange={(val) => setJournalForm(f => ({ ...f, vendorId: val }))}
              >
                <SelectTrigger data-testid="select-journal-vendor">
                  <SelectValue placeholder="Select vendor" />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {vendors.map((v: any) => (
                    <SelectItem key={v.id} value={v.id.toString()}>
                      {v.name} {v.contact ? `(${v.contact})` : ""} — Pending: Rs. {Number(v.pendingBalance ?? v.pending_balance ?? 0).toFixed(2)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Entry Type *</Label>
                <Select
                  value={journalForm.entryType}
                  onValueChange={(val) => setJournalForm(f => ({ ...f, entryType: val }))}
                >
                  <SelectTrigger data-testid="select-journal-vendor-entry-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="debit">Debit (Decrease Balance)</SelectItem>
                    <SelectItem value="credit">Credit (Increase Balance)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Transaction Date *</Label>
                <Input
                  type="date"
                  value={journalForm.date}
                  onChange={(e) => setJournalForm(f => ({ ...f, date: e.target.value }))}
                  data-testid="input-journal-vendor-date"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Amount (Rs.) *</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="0.00"
                value={journalForm.amount}
                onChange={(e) => setJournalForm(f => ({ ...f, amount: e.target.value }))}
                data-testid="input-journal-vendor-amount"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Offset Account / Payment Method</Label>
              <Select
                value={journalForm.paymentMethod}
                onValueChange={(val) => setJournalForm(f => ({ ...f, paymentMethod: val, bankAccountId: "" }))}
              >
                <SelectTrigger data-testid="select-journal-vendor-offset">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None (Direct Adjustment)</SelectItem>
                  <SelectItem value="cash">Cash Account</SelectItem>
                  <SelectItem value="bank">Bank Account</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {journalForm.paymentMethod === "bank" && (
              <div className="space-y-1.5">
                <Label>Select Bank Account *</Label>
                <Select
                  value={journalForm.bankAccountId}
                  onValueChange={(val) => setJournalForm(f => ({ ...f, bankAccountId: val }))}
                >
                  <SelectTrigger data-testid="select-journal-vendor-bank">
                    <SelectValue placeholder="Select bank" />
                  </SelectTrigger>
                  <SelectContent>
                    {bankAccounts.map((b: any) => (
                      <SelectItem key={b.id} value={b.id.toString()}>
                        {b.bankName || b.name} ({b.accountNumber || "No account #"}) — Rs. {Number(b.balance || 0).toFixed(2)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Reference / Receipt # (Optional)</Label>
              <Input
                placeholder="e.g. BILL-491 or cheque #"
                value={journalForm.reference}
                onChange={(e) => setJournalForm(f => ({ ...f, reference: e.target.value }))}
                data-testid="input-journal-vendor-reference"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Description / Remarks *</Label>
              <Input
                placeholder="Reason for vendor journal adjustment..."
                value={journalForm.description}
                onChange={(e) => setJournalForm(f => ({ ...f, description: e.target.value }))}
                data-testid="input-journal-vendor-description"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3">
              <Button variant="outline" onClick={() => setJournalDialog(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleJournalSubmit}
                disabled={journalMutation.isPending}
                data-testid="button-save-vendor-journal"
              >
                {journalMutation.isPending ? "Saving..." : "Save Journal Entry"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deletingVendor)}
        onOpenChange={(open) => {
          if (!open && !deleteVendorMutation.isPending) {
            setDeletingVendor(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Vendor</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Are you sure you want to delete this vendor? They will be removed from active
                  vendors, while all historical purchases and statements will be preserved.
                </p>
                {deletingVendor && (
                  <div className="rounded-md border bg-muted/40 p-3 text-foreground space-y-1">
                    <div>
                      <span className="font-medium">Vendor Name: </span>
                      <span className="font-semibold">{deletingVendor.name}</span>
                    </div>
                    <div>
                      <span className="font-medium">Pending Balance: </span>
                      <span className="font-mono font-semibold text-destructive">
                        Rs. {Number(deletingVendor.pendingBalance ?? deletingVendor.pending_balance ?? 0).toFixed(2)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteVendorMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteVendorMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                if (deletingVendor && !deleteVendorMutation.isPending) {
                  deleteVendorMutation.mutate(deletingVendor.id);
                }
              }}
              data-testid="button-confirm-delete-vendor"
            >
              {deleteVendorMutation.isPending ? "Deleting..." : "Confirm Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

