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
import { Badge } from "@/components/ui/badge";
import { api } from "@shared/routes";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Pencil, Trash2, Users, FileText, Download, Search, BookOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export default function CustomersPage() {
  const { toast } = useToast();
  const [showDialog, setShowDialog] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState<any>(null);
  const [formData, setFormData] = useState({ name: "", phone: "", address: "", type: "customer", pendingBalance: "0", priceGroupId: "" });

  const [searchQuery, setSearchQuery] = useState("");

  const [statementDialog, setStatementDialog] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [stmtStart, setStmtStart] = useState(format(new Date(), "yyyy-MM-01"));
  const [stmtEnd, setStmtEnd] = useState(format(new Date(), "yyyy-MM-dd"));

  const [journalDialog, setJournalDialog] = useState(false);
  const [journalForm, setJournalForm] = useState({
    customerId: "",
    entryType: "credit",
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

  const { data: customersPageData, isLoading: isLoadingCustomers, isFetching: isFetchingCustomers } = useQuery<{
    items: any[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
    summary: { totalRecords: number; totalPendingBalance: number };
  }>({
    queryKey: ["/api/customers/paginated", debouncedSearchQuery, page, pageSize],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
      if (debouncedSearchQuery.trim()) params.set("search", debouncedSearchQuery.trim());
      const r = await fetch(`/api/customers/paginated?${params.toString()}`);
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

  const customers = customersPageData?.items ?? [];
  const customersPagination = customersPageData?.pagination ?? { page, pageSize, total: 0, totalPages: 1 };
  const customersSummary = customersPageData?.summary ?? { totalRecords: 0, totalPendingBalance: 0 };
  const filteredCustomers = customers;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const stmtCustomerId = params.get("statementCustomerId");
    if (stmtCustomerId && customers.length > 0) {
      const targetCustomer = customers.find((c: any) => c.id === Number(stmtCustomerId));
      if (targetCustomer) {
        setSelectedCustomer(targetCustomer);
        setStatementDialog(true);
      }
    }
  }, [customers]);

  const { data: bankAccounts = [] } = useQuery<any[]>({
    queryKey: [api.bankAccounts.list.path],
    queryFn: () => fetch(api.bankAccounts.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    enabled: journalDialog,
  });

  const { data: statementData, isLoading: isLoadingStmt } = useQuery<any>({
    queryKey: ["/api/customers", selectedCustomer?.id, "statement", stmtStart, stmtEnd],
    queryFn: () => {
      if (!selectedCustomer) return null;
      return fetch(`/api/customers/${selectedCustomer.id}/statement?startDate=${stmtStart}&endDate=${stmtEnd}`).then(async (r) => { if (!r.ok) return []; return r.json(); });
    },
    enabled: !!selectedCustomer && statementDialog,
  });

  const journalMutation = useMutation({
    mutationFn: async (payload: any) => {
      const res = await fetch(`/api/customers/${payload.customerId}/journal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || json.message || "Failed to save journal entry");
      return json;
    },
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/customers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/statement"] });
      setJournalDialog(false);
      setJournalForm({
        customerId: "",
        entryType: "credit",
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

  const handleOpenJournal = (customer?: any) => {
    setJournalForm({
      customerId: customer?.id ? customer.id.toString() : "",
      entryType: "credit",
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
    if (!journalForm.customerId) {
      toast({ title: "Please select a customer", variant: "destructive" });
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
      customerId: parseInt(journalForm.customerId),
      entryType: journalForm.entryType,
      amount: amt,
      date: journalForm.date,
      description: journalForm.description.trim(),
      reference: journalForm.reference.trim(),
      paymentMethod: journalForm.paymentMethod,
      bankAccountId: journalForm.paymentMethod === "bank" ? parseInt(journalForm.bankAccountId) : null,
    });
  };

  const totalPendingBalance = customersSummary.totalPendingBalance;

  const generateCustomerCreditSheet = async () => {
    const r = await fetch(api.customers.list.path);
    const allCustomers = r.ok ? await r.json() : customers;
    const allTotalPending = allCustomers.reduce((sum: number, c: any) => sum + Number(c.pendingBalance ?? c.pending_balance ?? 0), 0);
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const generatedDate = format(new Date(), "dd MMM yyyy");
    const rows = allCustomers.map((customer: any, index: number) => [
      (index + 1).toString(),
      customer.name || "—",
      customer.phone || "N/A",
      `Rs. ${Number(customer.pendingBalance ?? customer.pending_balance ?? 0).toFixed(2)}`,
    ]);

    doc.setFontSize(20);
    doc.setFont("helvetica", "bold");
    doc.text("Customer Credit Sheet", 105, 16, { align: "center" });
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(`Generated: ${generatedDate}`, 14, 25);

    autoTable(doc, {
      startY: 31,
      head: [["Sr#", "Customer Name", "Phone", "Pending Balance"]],
      body: rows,
      theme: "grid",
      headStyles: { fillColor: [59, 130, 246], textColor: 255, fontSize: 10 },
      bodyStyles: { fontSize: 10 },
      columnStyles: {
        0: { cellWidth: 16, halign: "center" },
        3: { halign: "right" },
      },
      foot: [["", "", "Total Pending Balance", `Rs. ${allTotalPending.toFixed(2)}`]],
      footStyles: { fillColor: [230, 240, 255], textColor: [30, 64, 175], fontStyle: "bold", fontSize: 10 },
    });

    doc.save(`Customer_Credit_Sheet_${format(new Date(), "yyyy-MM-dd")}.pdf`);
  };

  const mutation = useMutation({
    mutationFn: async (data: any) => {
      const url = editingId ? api.customers.update.path.replace(":id", editingId.toString()) : api.customers.create.path;
      const method = editingId ? "PUT" : "POST";
      const r = await apiRequest(method, url, data);
      return await r.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/customers"] });
      handleClose();
      toast({ title: editingId ? "Customer updated successfully" : "Customer created successfully" });
    },
    onError: (e: any) => {
      const msg = e?.message || "Could not save customer";
      toast({ title: "Could not save customer", description: msg, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const r = await fetch(`/api/customers/${id}`, { method: "DELETE" });
      if (!r.ok) {
        let msg = "Failed to delete customer";
        try {
          const json = await r.json();
          msg = typeof json.detail === "string"
            ? json.detail
            : json.message || "Failed to delete customer";
        } catch {}
        throw new Error(msg);
      }
      return await r.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers/paginated"] });
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/customers"] });
      toast({
        title: "Customer deleted successfully",
        description: deletingCustomer
          ? `"${deletingCustomer.name}" has been removed from active customers.`
          : undefined,
      });
      setDeletingCustomer(null);
    },
    onError: (e: any) => {
      toast({
        title: "Could not delete customer",
        description: e?.message || "Failed to delete customer",
        variant: "destructive",
      });
    },
  });

  const handleEdit = (customer: any) => {
    setEditingId(customer.id);
    const pending = customer.pendingBalance ?? customer.pending_balance ?? 0;
    const priceGroup = customer.priceGroupId ?? customer.price_group_id ?? "";
    setFormData({
      name: customer.name || "",
      phone: customer.phone || "",
      address: customer.address || "",
      type: customer.type || "customer",
      pendingBalance: String(pending),
      priceGroupId: priceGroup ? String(priceGroup) : "",
    });
    setShowDialog(true);
  };

  const openStatement = (customer: any) => {
    setSelectedCustomer(customer);
    setStatementDialog(true);
  };

  const handleClose = () => {
    setShowDialog(false);
    setEditingId(null);
    setFormData({ name: "", phone: "", address: "", type: "customer", pendingBalance: "0", priceGroupId: "" });
  };

  const handleSubmit = () => {
    if (!formData.name || !formData.name.trim()) {
      toast({ title: "Name is required", description: "Please enter a customer name", variant: "destructive" });
      return;
    }
    const pending = parseFloat(formData.pendingBalance) || 0;
    const priceGroup = formData.priceGroupId ? parseInt(formData.priceGroupId) : null;
    const payload: any = {
      name: formData.name.trim(),
      phone: formData.phone || "",
      address: formData.address || "",
      type: formData.type || "customer",
      pending_balance: pending,
      pendingBalance: pending,
      price_group_id: priceGroup,
      priceGroupId: priceGroup,
    };
    mutation.mutate(payload);
  };

  const generatePdf = () => {
    if (!statementData || !selectedCustomer) return;
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const customer = statementData.customer;
    const rows = statementData.transactions.map((tx: any) => [
      format(new Date(tx.date), "dd/MM/yyyy"),
      tx.receiptNumber?.toString() || "",
      tx.type,
      tx.description,
      tx.billAmount > 0 ? tx.billAmount.toFixed(2) : (tx.debit > 0 ? tx.debit.toFixed(2) : "—"),
      tx.discount > 0 ? tx.discount.toFixed(2) : "—",
      tx.paidAmount > 0 ? tx.paidAmount.toFixed(2) : (tx.credit > 0 ? tx.credit.toFixed(2) : "—"),
      tx.balance.toFixed(2),
    ]);

    doc.setFontSize(18);
    doc.text("Customer Statement", 105, 15, { align: "center" });
    doc.setFontSize(11);
    doc.text(`Customer: ${customer.name}`, 14, 28);
    doc.text(`Phone: ${customer.phone || "N/A"}`, 14, 34);
    doc.text(`Address: ${customer.address || "N/A"}`, 14, 40);
    doc.text(`Period: ${format(new Date(stmtStart), "dd MMM yyyy")} - ${format(new Date(stmtEnd), "dd MMM yyyy")}`, 14, 46);
    doc.text(`Opening Balance: Rs. ${Number(statementData.openingBalance).toFixed(2)}`, 14, 52);

    autoTable(doc, {
      startY: 58,
      head: [["Date", "Receipt No", "Type", "Description", "Bill Amount", "Discount", "Paid Amount", "Balance"]],
      body: rows,
      theme: "grid",
      headStyles: { fillColor: [59, 130, 246], textColor: 255, fontSize: 10 },
      bodyStyles: { fontSize: 9 },
      columnStyles: { 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" } },
      foot: [["", "", "", "Closing Balance", "", "", "", `Rs. ${Number(statementData.closingBalance).toFixed(2)}`]],
      footStyles: { fillColor: [240, 240, 240], textColor: [17, 24, 39], fontStyle: "bold", fontSize: 10 },
    });

    doc.save(`Statement_${customer.name.replace(/\s+/g, "_")}_${stmtStart}.pdf`);
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold">Customers</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Total Customers: <span className="font-semibold text-foreground">{customers.length}</span></p>
        </div>
        <div className="flex items-center gap-4">
          <Card className="bg-primary/10 border-primary/20">
            <CardContent className="py-3 px-4 flex items-center gap-3">
              <Users className="h-5 w-5 text-primary" />
              <div>
                <div className="text-xs text-muted-foreground">Total Customers</div>
                <div className="text-lg font-bold text-primary">{customers.length}</div>
              </div>
            </CardContent>
          </Card>
          <Card className="bg-destructive/10 border-destructive/20">
            <CardContent className="py-3 px-4 flex items-center gap-3">
              <Users className="h-5 w-5 text-destructive" />
              <div>
                <div className="text-xs text-muted-foreground">Total Outstanding</div>
                <div className="text-lg font-bold text-destructive">Rs. {totalPendingBalance.toFixed(2)}</div>
              </div>
            </CardContent>
          </Card>
          <Button variant="outline" onClick={generateCustomerCreditSheet} data-testid="button-customer-credit-sheet-pdf">
            <Download className="mr-2 h-4 w-4" /> Credit Sheet PDF
          </Button>
          <Button variant="secondary" onClick={() => handleOpenJournal()} data-testid="button-customer-journal">
            <BookOpen className="mr-2 h-4 w-4" /> Journal Payment
          </Button>
          <Button onClick={() => setShowDialog(true)} data-testid="button-add-customer">
            Add Customer
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4">
          <div className="flex items-center gap-2">
            <CardTitle>All Customers</CardTitle>
            <Badge variant="secondary" className="font-mono text-xs">{filteredCustomers.length}</Badge>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search name or phone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9"
              data-testid="input-customer-search"
            />
          </div>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="text-center py-2 w-12">Sr#</th>
                <th className="text-left py-2">Name</th>
                <th className="text-left py-2">Phone</th>
                <th className="text-left py-2">Type</th>
                <th className="text-left py-2">Address</th>
                <th className="text-left py-2">Price Group</th>
                <th className="text-left py-2">Last Visit</th>
                <th className="text-right py-2">Pending Balance</th>
                <th className="text-right py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredCustomers.map((cust: any, idx: number) => (
                <tr key={cust.id} className="border-b hover:bg-muted" data-testid={`row-customer-${cust.id}`}>
                  <td className="py-2 text-center font-mono text-xs text-muted-foreground">{idx + 1}</td>
                  <td className="py-2 font-medium">{cust.name}</td>
                  <td className="py-2">{cust.phone || ""}</td>
                  <td className="py-2">
                    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${cust.type === "vendor" ? "bg-orange-100 text-orange-700" : "bg-blue-100 text-blue-700"}`}>
                      {cust.type === "vendor" ? "Vendor" : "Customer"}
                    </span>
                  </td>
                  <td className="py-2 text-muted-foreground text-xs">{cust.address ?? ""}</td>
                  <td className="py-2">{
                    (cust.priceGroupId ?? cust.price_group_id) === 1 ? "Sale Price 1" :
                    (cust.priceGroupId ?? cust.price_group_id) === 2 ? "Sale Price 2" :
                    (cust.priceGroupId ?? cust.price_group_id) === 3 ? "Sale Price 3" :
                    (cust.priceGroupId ?? cust.price_group_id) === 4 ? "Sale Price 4" : "—"
                  }</td>
                  <td className="py-2 text-muted-foreground text-xs">
                    {(cust.lastVisit || cust.last_visit) ? format(new Date(cust.lastVisit || cust.last_visit), 'dd MMM yyyy, HH:mm') : "Never"}
                  </td>
                  <td className="py-2 text-right text-destructive font-bold">Rs. {Number(cust.pendingBalance ?? cust.pending_balance ?? 0).toFixed(2)}</td>
                  <td className="py-2 text-right">
                    <div className="flex gap-1 justify-end">
                      <Button size="sm" variant="ghost" className="h-8 px-2" onClick={() => handleOpenJournal(cust)} title="Journal Payment" data-testid={`button-journal-${cust.id}`}>
                        <BookOpen className="h-3.5 w-3.5 mr-1" /> Journal
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openStatement(cust)} data-testid={`button-statement-${cust.id}`}>
                        <FileText className="h-3.5 w-3.5 mr-1" /> Statement
                      </Button>
                      <Button size="icon" variant="ghost" onClick={() => handleEdit(cust)} data-testid={`button-edit-customer-${cust.id}`}>
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive hover:text-destructive hover:bg-destructive/10"
                        onClick={() => setDeletingCustomer(cust)}
                        title="Delete customer"
                        data-testid={`button-delete-customer-${cust.id}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredCustomers.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-muted-foreground">
                    {searchQuery ? `No customers found matching "${searchQuery}"` : "No customers found"}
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
                  {customersPagination.total === 0 ? 0 : (customersPagination.page - 1) * customersPagination.pageSize + 1}
                </span>
                –
                <span className="font-medium text-foreground">
                  {Math.min(customersPagination.page * customersPagination.pageSize, customersPagination.total)}
                </span>{" "}
                of <span className="font-medium text-foreground">{customersPagination.total}</span> customers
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
                disabled={customersPagination.page <= 1 || isFetchingCustomers}
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
              </Button>
              <span className="font-medium text-foreground">
                Page {customersPagination.page} of {customersPagination.totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => setPage((p) => Math.min(customersPagination.totalPages, p + 1))}
                disabled={customersPagination.page >= customersPagination.totalPages || isFetchingCustomers}
              >
                Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Statement Dialog */}
      <Dialog open={statementDialog} onOpenChange={(open) => {
        setStatementDialog(open);
        if (!open) {
          queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
        }
      }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto w-full max-w-[95vw]">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between">
              <span>Customer Statement</span>
              <Button size="sm" variant="outline" onClick={generatePdf} disabled={!statementData}>
                <Download className="h-4 w-4 mr-1" /> Download PDF
              </Button>
            </DialogTitle>
          </DialogHeader>
          {selectedCustomer && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 pb-2 border-b">
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-lg">
                  {selectedCustomer.name.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="font-bold text-lg">{selectedCustomer.name}</div>
                  <div className="text-sm text-muted-foreground">{selectedCustomer.phone || "No phone"} &bull; {selectedCustomer.address || "No address"}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-3 items-end">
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
                  <div className={`rounded-md border px-3 py-2 text-sm font-bold ${
                    Number(statementData?.closingBalance || 0) < 0
                      ? "border-green-200 bg-green-50 text-green-700"
                      : "border-red-200 bg-red-50 text-red-600"
                  }`}>
                    Rs. {Number(statementData?.closingBalance || 0).toFixed(2)}
                    {Number(statementData?.closingBalance || 0) < 0 && (
                      <span className="ml-1 text-[10px] font-medium">(Customer Credit)</span>
                    )}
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
                          <td className="py-2 px-3 text-xs">
                            <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              tx.isReturn ? "bg-red-100 text-red-700" : "bg-blue-50 text-blue-700"
                            }`}>
                              {tx.type}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-xs text-muted-foreground whitespace-pre-wrap min-w-[300px] leading-relaxed">
                            {tx.description}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs text-red-600">
                            {tx.billAmount > 0 ? `Rs. ${tx.billAmount.toFixed(2)}` : (tx.debit > 0 ? `Rs. ${tx.debit.toFixed(2)}` : "—")}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs text-amber-700 font-semibold">
                            {tx.discount > 0 ? `Rs. ${tx.discount.toFixed(2)}` : "—"}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs text-green-600">
                            {tx.paidAmount > 0 ? `Rs. ${tx.paidAmount.toFixed(2)}` : (tx.credit > 0 ? `Rs. ${tx.credit.toFixed(2)}` : "—")}
                          </td>
                           <td className={`py-2 px-3 text-right font-mono text-xs font-bold ${tx.balance < 0 ? "text-green-700" : tx.balance > 0 ? "text-red-700" : ""}`}>
                             Rs. {tx.balance.toFixed(2)}
                             {tx.balance < 0 && <span className="block text-[10px] font-sans font-medium">Customer Credit</span>}
                           </td>
                        </tr>
                      ))}
                    </tbody>
                    {statementData?.transactions?.length > 0 && (
                      <tfoot>
                        <tr className="bg-muted/30 font-bold text-xs">
                          <td className="py-2 px-3" colSpan={7}>Closing Balance</td>
                           <td className={`py-2 px-3 text-right font-mono ${Number(statementData.closingBalance) < 0 ? "text-green-700" : "text-red-700"}`}>
                             Rs. {Number(statementData.closingBalance).toFixed(2)}
                             {Number(statementData.closingBalance) < 0 && <span className="block text-[10px] font-sans font-medium">Customer Credit</span>}
                           </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t mt-4 text-xs text-muted-foreground">
            <div className="flex items-center gap-3">
              <span>
                Showing{" "}
                <span className="font-medium text-foreground">
                  {customersPagination.total === 0 ? 0 : (customersPagination.page - 1) * customersPagination.pageSize + 1}
                </span>
                –
                <span className="font-medium text-foreground">
                  {Math.min(customersPagination.page * customersPagination.pageSize, customersPagination.total)}
                </span>{" "}
                of <span className="font-medium text-foreground">{customersPagination.total}</span> customers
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
                disabled={customersPagination.page <= 1 || isFetchingCustomers}
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
              </Button>
              <span className="font-medium text-foreground">
                Page {customersPagination.page} of {customersPagination.totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => setPage((p) => Math.min(customersPagination.totalPages, p + 1))}
                disabled={customersPagination.page >= customersPagination.totalPages || isFetchingCustomers}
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

      {/* Add/Edit Customer Dialog */}
      <Dialog open={showDialog} onOpenChange={(open) => { if (!open) handleClose(); else setShowDialog(true); }}>
        <DialogContent data-testid="dialog-customer">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit Customer" : "Add Customer"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Name</Label>
              <Input value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} data-testid="input-customer-name" />
            </div>
            <div>
              <Label>Phone</Label>
              <Input value={formData.phone} onChange={(e) => setFormData({...formData, phone: e.target.value})} data-testid="input-customer-phone" />
            </div>
            <div>
              <Label>Address</Label>
              <Input value={formData.address} onChange={(e) => setFormData({...formData, address: e.target.value})} data-testid="input-customer-address" />
            </div>
            <div>
              <Label>Pending Balance</Label>
              <Input type="number" step="0.01" value={formData.pendingBalance} onChange={(e) => setFormData({...formData, pendingBalance: e.target.value})} data-testid="input-customer-balance" />
            </div>
            <div>
              <Label>Price Group</Label>
              <Select value={formData.priceGroupId || "none"} onValueChange={(v) => setFormData({...formData, priceGroupId: v === "none" ? "" : v})}>
                <SelectTrigger>
                  <SelectValue placeholder="Select Price Group" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Standard / None</SelectItem>
                  <SelectItem value="1">Sale Price 1</SelectItem>
                  <SelectItem value="2">Sale Price 2</SelectItem>
                  <SelectItem value="3">Sale Price 3</SelectItem>
                  <SelectItem value="4">Sale Price 4</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button className="w-full" onClick={handleSubmit} disabled={mutation.isPending} data-testid="button-save-customer">
              {mutation.isPending ? "Saving..." : editingId ? "Update Customer" : "Create"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Journal Payment Dialog */}
      <Dialog open={journalDialog} onOpenChange={setJournalDialog}>
        <DialogContent className="max-w-md" data-testid="dialog-customer-journal">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-primary" />
              Customer Journal Payment
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Customer *</Label>
              <Select
                value={journalForm.customerId}
                onValueChange={(val) => setJournalForm(f => ({ ...f, customerId: val }))}
              >
                <SelectTrigger data-testid="select-journal-customer">
                  <SelectValue placeholder="Select customer" />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {customers.map((c: any) => (
                    <SelectItem key={c.id} value={c.id.toString()}>
                      {c.name} {c.phone ? `(${c.phone})` : ""} — Pending: Rs. {Number(c.pendingBalance ?? c.pending_balance ?? 0).toFixed(2)}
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
                  <SelectTrigger data-testid="select-journal-entry-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="credit">Credit (Decrease Balance)</SelectItem>
                    <SelectItem value="debit">Debit (Increase Balance)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Transaction Date *</Label>
                <Input
                  type="date"
                  value={journalForm.date}
                  onChange={(e) => setJournalForm(f => ({ ...f, date: e.target.value }))}
                  data-testid="input-journal-date"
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
                data-testid="input-journal-amount"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Offset Account / Payment Method</Label>
              <Select
                value={journalForm.paymentMethod}
                onValueChange={(val) => setJournalForm(f => ({ ...f, paymentMethod: val, bankAccountId: "" }))}
              >
                <SelectTrigger data-testid="select-journal-offset">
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
                  <SelectTrigger data-testid="select-journal-bank">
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
                placeholder="e.g. REC-1029 or cheque #"
                value={journalForm.reference}
                onChange={(e) => setJournalForm(f => ({ ...f, reference: e.target.value }))}
                data-testid="input-journal-reference"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Description / Remarks *</Label>
              <Input
                placeholder="Reason for journal adjustment..."
                value={journalForm.description}
                onChange={(e) => setJournalForm(f => ({ ...f, description: e.target.value }))}
                data-testid="input-journal-description"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3">
              <Button variant="outline" onClick={() => setJournalDialog(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleJournalSubmit}
                disabled={journalMutation.isPending}
                data-testid="button-save-customer-journal"
              >
                {journalMutation.isPending ? "Saving..." : "Save Journal Entry"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deletingCustomer)}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) {
            setDeletingCustomer(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Customer</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Are you sure you want to delete this customer? They will be removed from active
                  customers, while all historical sales and statements will be preserved.
                </p>
                {deletingCustomer && (
                  <div className="rounded-md border bg-muted/40 p-3 text-foreground space-y-1">
                    <div>
                      <span className="font-medium">Customer Name: </span>
                      <span className="font-semibold">{deletingCustomer.name}</span>
                    </div>
                    <div>
                      <span className="font-medium">Pending Balance: </span>
                      <span className="font-mono font-semibold text-destructive">
                        Rs. {Number(deletingCustomer.pendingBalance ?? deletingCustomer.pending_balance ?? 0).toFixed(2)}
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
                if (deletingCustomer && !deleteMutation.isPending) {
                  deleteMutation.mutate(deletingCustomer.id);
                }
              }}
              data-testid="button-confirm-delete-customer"
            >
              {deleteMutation.isPending ? "Deleting..." : "Confirm Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

