import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { api } from "@shared/routes";
import { queryClient } from "@/lib/queryClient";
import { Plus, Trash2, Pencil, Receipt, TrendingDown, Calendar, Filter, Search } from "lucide-react";
import { type Expense, type BankAccount } from "@shared/schema";
import { format, startOfMonth, endOfMonth } from "date-fns";

const EXPENSE_CATEGORIES = [
  "Rent", "Electricity", "Water", "Gas", "Salaries",
  "Transport", "Maintenance", "Supplies", "Marketing",
  "Taxes", "Insurance", "Equipment", "Miscellaneous"
];

const CATEGORY_COLORS: Record<string, string> = {
  Rent: "bg-red-100 text-red-700",
  Electricity: "bg-yellow-100 text-yellow-700",
  Water: "bg-blue-100 text-blue-700",
  Gas: "bg-orange-100 text-orange-700",
  Salaries: "bg-purple-100 text-purple-700",
  Transport: "bg-green-100 text-green-700",
  Maintenance: "bg-gray-100 text-gray-700",
  Supplies: "bg-teal-100 text-teal-700",
  Marketing: "bg-pink-100 text-pink-700",
  Taxes: "bg-red-100 text-red-800",
  Insurance: "bg-indigo-100 text-indigo-700",
  Equipment: "bg-cyan-100 text-cyan-700",
  Miscellaneous: "bg-stone-100 text-stone-700",
};

const today = new Date();
const defaultStart = format(startOfMonth(today), "yyyy-MM-dd");
const defaultEnd = format(endOfMonth(today), "yyyy-MM-dd");

const emptyForm = {
  date: format(today, "yyyy-MM-dd"),
  category: "",
  description: "",
  amount: "",
  paymentMethod: "cash",
  bankAccountId: "",
  notes: "",
};

export default function ExpensesPage() {
  const [showDialog, setShowDialog] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState({ ...emptyForm });
  const [filterStart, setFilterStart] = useState(defaultStart);
  const [filterEnd, setFilterEnd] = useState(defaultEnd);
  const [filterCategory, setFilterCategory] = useState("all");

  const { data: expenses = [], isLoading } = useQuery<Expense[]>({
    queryKey: [api.expenses.list.path, filterStart, filterEnd, filterCategory],
    queryFn: () => {
      const params = new URLSearchParams({ startDate: filterStart, endDate: filterEnd });
      if (filterCategory !== "all") params.set("category", filterCategory);
      return fetch(`${api.expenses.list.path}?${params}`).then(async (r) => { if (!r.ok) return []; return r.json(); });
    },
  });

  const { data: bankAccounts = [] } = useQuery<BankAccount[]>({
    queryKey: [api.bankAccounts.list.path],
    queryFn: () => fetch(api.bankAccounts.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });

  const expenseCategoryOptions = Array.from(new Set([
    ...EXPENSE_CATEGORIES,
    ...expenses.map((expense) => expense.category),
  ])).sort();

  const createMutation = useMutation({
    mutationFn: (data: any) => fetch(api.expenses.create.path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: [api.expenses.list.path] }); handleClose(); },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) => fetch(api.expenses.update.path.replace(":id", id.toString()), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: [api.expenses.list.path] }); handleClose(); },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => fetch(api.expenses.delete.path.replace(":id", id.toString()), { method: "DELETE" }).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [api.expenses.list.path] }),
  });

  const handleEdit = (exp: Expense) => {
    setEditingId(exp.id);
    setFormData({
      date: exp.date as string,
      category: exp.category,
      description: exp.description || "",
      amount: exp.amount,
      paymentMethod: exp.paymentMethod,
      bankAccountId: exp.bankAccountId?.toString() || "",
      notes: exp.notes || "",
    });
    setShowDialog(true);
  };

  const handleClose = () => {
    setShowDialog(false);
    setEditingId(null);
    setFormData({ ...emptyForm });
  };

  const handleSubmit = () => {
    if (!formData.category || !formData.amount || !formData.date) return;
    const payload = {
      date: formData.date,
      category: formData.category,
      description: formData.description || null,
      amount: formData.amount,
      paymentMethod: formData.paymentMethod,
      bankAccountId: formData.bankAccountId ? parseInt(formData.bankAccountId) : null,
      notes: formData.notes || null,
    };
    if (editingId) {
      updateMutation.mutate({ id: editingId, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  // Totals
  const totalAmount = expenses.reduce((s, e) => s + Number(e.amount), 0);
  const byCategory = expenses.reduce((acc, e) => {
    acc[e.category] = (acc[e.category] || 0) + Number(e.amount);
    return acc;
  }, {} as Record<string, number>);
  const topCategory = Object.entries(byCategory).sort((a, b) => b[1] - a[1])[0];
  const cashTotal = expenses.filter(e => e.paymentMethod === "cash").reduce((s, e) => s + Number(e.amount), 0);
  const bankTotal = expenses.filter(e => e.paymentMethod === "bank").reduce((s, e) => s + Number(e.amount), 0);

  if (isLoading) return <div className="p-6 text-center">Loading expenses...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-3xl font-bold flex items-center gap-3"><Receipt className="h-7 w-7" /> Expense Slab</h1>
        <Button onClick={() => setShowDialog(true)}><Plus className="mr-2 h-4 w-4" /> Add Expense</Button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="bg-red-50 border-red-200">
          <CardHeader className="pb-1 pt-4 px-4"><CardTitle className="text-xs text-red-600 font-semibold uppercase">Total Expenses</CardTitle></CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-2xl font-bold text-red-700">Rs. {totalAmount.toFixed(2)}</div>
            <p className="text-xs text-red-500 mt-0.5">{expenses.length} entries</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1 pt-4 px-4"><CardTitle className="text-xs text-muted-foreground font-semibold uppercase">Cash Paid</CardTitle></CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-2xl font-bold">Rs. {cashTotal.toFixed(2)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1 pt-4 px-4"><CardTitle className="text-xs text-muted-foreground font-semibold uppercase">Bank Paid</CardTitle></CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-2xl font-bold">Rs. {bankTotal.toFixed(2)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1 pt-4 px-4"><CardTitle className="text-xs text-muted-foreground font-semibold uppercase">Top Category</CardTitle></CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-lg font-bold">{topCategory ? topCategory[0] : "—"}</div>
            {topCategory && <p className="text-xs text-muted-foreground">Rs. {topCategory[1].toFixed(2)}</p>}
          </CardContent>
        </Card>
      </div>

      {/* Category Breakdown */}
      {Object.keys(byCategory).length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Breakdown by Category</CardTitle></CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {Object.entries(byCategory).sort((a, b) => b[1] - a[1]).map(([cat, amt]) => (
                <div key={cat} className="flex items-center gap-2 bg-muted/50 rounded-lg px-3 py-2">
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${CATEGORY_COLORS[cat] || "bg-gray-100 text-gray-700"}`}>{cat}</span>
                  <span className="text-sm font-bold">Rs. {amt.toFixed(2)}</span>
                  <span className="text-xs text-muted-foreground">({totalAmount > 0 ? ((amt / totalAmount) * 100).toFixed(0) : 0}%)</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Filters */}
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
            <CardTitle className="flex items-center gap-2"><Filter className="h-4 w-4" /> Expense Records</CardTitle>
            <div className="flex flex-wrap gap-2 items-center">
              <div className="flex items-center gap-1 text-xs text-muted-foreground"><Calendar className="h-3 w-3" /></div>
              <Input type="date" value={filterStart} onChange={e => setFilterStart(e.target.value)} className="h-8 w-36 text-xs" />
              <span className="text-xs text-muted-foreground">to</span>
              <Input type="date" value={filterEnd} onChange={e => setFilterEnd(e.target.value)} className="h-8 w-36 text-xs" />
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={filterCategory === "all" ? "" : filterCategory}
                  onChange={e => setFilterCategory(e.target.value || "all")}
                  placeholder="Search category..."
                  aria-label="Search expense category"
                  className="h-8 w-40 pl-7 text-xs"
                  data-testid="input-filter-expense-category"
                />
              </div>
              <Button
                type="button"
                variant={filterCategory === "all" ? "default" : "outline"}
                className="h-8 text-xs"
                onClick={() => setFilterCategory("all")}
                data-testid="button-all-expense-categories"
              >
                All Categories
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-muted-foreground text-[10px] font-bold uppercase">
                  <th className="text-left py-3 w-8">#</th>
                  <th className="text-left py-3">Date</th>
                  <th className="text-left py-3">Category</th>
                  <th className="text-left py-3">Description</th>
                  <th className="text-left py-3">Bank Account</th>
                  <th className="text-center py-3">Payment</th>
                  <th className="text-right py-3">Amount</th>
                  <th className="text-right py-3"></th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((exp, idx) => {
                  const bankAcc = bankAccounts.find(b => b.id === exp.bankAccountId);
                  return (
                    <tr key={exp.id} className="border-b hover:bg-muted/40">
                      <td className="py-3 text-muted-foreground text-xs">{idx + 1}</td>
                      <td className="py-3 text-xs">{exp.date as string}</td>
                      <td className="py-3">
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${CATEGORY_COLORS[exp.category] || "bg-gray-100 text-gray-700"}`}>
                          {exp.category}
                        </span>
                      </td>
                      <td className="py-3 text-xs text-muted-foreground max-w-[200px] truncate">{exp.description || "—"}</td>
                      <td className="py-3 text-xs">{bankAcc ? `${bankAcc.bankName} (${bankAcc.accountNumber})` : exp.paymentMethod === "bank" ? "Bank (unknown)" : "—"}</td>
                      <td className="py-3 text-center">
                        <Badge variant={exp.paymentMethod === "cash" ? "secondary" : "outline"} className="text-[10px]">
                          {exp.paymentMethod === "cash" ? "Cash" : "Bank"}
                        </Badge>
                      </td>
                      <td className="py-3 text-right font-bold font-mono text-red-600">Rs. {Number(exp.amount).toFixed(2)}</td>
                      <td className="py-3 text-right">
                        <div className="flex gap-1 justify-end">
                          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => handleEdit(exp)}><Pencil className="h-3 w-3" /></Button>
                          <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => { if (confirm("Delete this expense?")) deleteMutation.mutate(exp.id); }}><Trash2 className="h-3 w-3" /></Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {expenses.length === 0 && (
                  <tr><td colSpan={7} className="py-10 text-center text-muted-foreground">No expenses found for this period</td></tr>
                )}
              </tbody>
              {expenses.length > 0 && (
                <tfoot>
                  <tr className="border-t bg-muted/30">
                    <td colSpan={6} className="py-3 px-1 font-bold text-xs uppercase text-muted-foreground">Total</td>
                    <td className="py-3 text-right font-bold text-red-700 font-mono">Rs. {totalAmount.toFixed(2)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Add / Edit Dialog */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editingId ? "Edit Expense" : "Add New Expense"}</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Date</Label>
                <Input type="date" value={formData.date} onChange={e => setFormData({ ...formData, date: e.target.value })} />
              </div>
              <div>
                <Label>Amount (Rs.)</Label>
                <Input type="number" step="0.01" placeholder="0.00" value={formData.amount} onChange={e => setFormData({ ...formData, amount: e.target.value })} />
              </div>
            </div>

            <div>
              <Label>Category</Label>
              <Input
                list="expense-category-options"
                value={formData.category}
                onChange={e => setFormData({ ...formData, category: e.target.value })}
                placeholder="Search or type a category"
                data-testid="input-expense-category"
              />
              <datalist id="expense-category-options">
                {expenseCategoryOptions.map((category) => (
                  <option key={category} value={category} />
                ))}
              </datalist>
            </div>

            <div>
              <Label>Description</Label>
              <Input placeholder="Brief description (optional)" value={formData.description} onChange={e => setFormData({ ...formData, description: e.target.value })} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Payment Method</Label>
                <Select value={formData.paymentMethod} onValueChange={v => setFormData({ ...formData, paymentMethod: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="bank">Bank Transfer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {formData.paymentMethod === "bank" && (
                <div>
                  <Label>Bank Account</Label>
                  <Select value={formData.bankAccountId} onValueChange={v => setFormData({ ...formData, bankAccountId: v })}>
                    <SelectTrigger><SelectValue placeholder="Select bank" /></SelectTrigger>
                    <SelectContent>
                      {bankAccounts.map(b => <SelectItem key={b.id} value={b.id.toString()}>{b.bankName}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            <div>
              <Label>Notes</Label>
              <Input placeholder="Additional notes (optional)" value={formData.notes} onChange={e => setFormData({ ...formData, notes: e.target.value })} />
            </div>

            <Button
              className="w-full"
              onClick={handleSubmit}
              disabled={!formData.category || !formData.amount || !formData.date || createMutation.isPending || updateMutation.isPending}
            >
              {(createMutation.isPending || updateMutation.isPending) ? "Saving..." : editingId ? "Update Expense" : "Add Expense"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

