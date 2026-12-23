import { useState, useEffect } from "react";
import { useQuery, useMutation, keepPreviousData } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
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
import { format } from "date-fns";
import { Wallet, Building2, ArrowRightLeft, FileText, Plus, Minus, Pencil, Trash2, BookOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { type BankAccount } from "@shared/schema";
import { api } from "@shared/routes";

export default function BankAccountsPage() {
  const [startDate, setStartDate] = useState(format(new Date(), 'yyyy-MM-01'));
  const [endDate, setEndDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [selectedAccount, setSelectedAccount] = useState<string>("cash");
  const [statementPage, setStatementPage] = useState(1);
  const statementPageSize = 50;
  const { toast } = useToast();

  useEffect(() => {
    setStatementPage(1);
  }, [selectedAccount, startDate, endDate]);

  const [fromType, setFromType] = useState<string>("cash");
  const [fromBankId, setFromBankId] = useState<string>("");
  const [toType, setToType] = useState<string>("bank");
  const [toBankId, setToBankId] = useState<string>("");
  const [transferAmount, setTransferAmount] = useState("");
  const [transferNotes, setTransferNotes] = useState("");
  
  const [showBankDialog, setShowBankDialog] = useState(false);
  const [editingBank, setEditingBank] = useState<BankAccount | null>(null);
  const [bankToDelete, setBankToDelete] = useState<BankAccount | null>(null);
  const [bankForm, setBankForm] = useState({ bankName: "", accountNumber: "", balance: "" });

  const [journalDialog, setJournalDialog] = useState(false);
  const [journalForm, setJournalForm] = useState({
    accountType: "cash",
    bankAccountId: "",
    entryType: "debit",
    amount: "",
    date: format(new Date(), "yyyy-MM-dd"),
    description: "",
    reference: "",
  });

  const journalMutation = useMutation({
    mutationFn: async (payload: any) => {
      const res = await fetch("/api/finance/journal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || json.message || "Failed to save journal entry");
      return json;
    },
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/finance/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/statement"] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      setJournalDialog(false);
      setJournalForm({
        accountType: "cash",
        bankAccountId: "",
        entryType: "debit",
        amount: "",
        date: format(new Date(), "yyyy-MM-dd"),
        description: "",
        reference: "",
      });
      toast({ title: "Journal entry saved", description: res.message });
    },
    onError: (e: Error) => {
      toast({ title: "Failed to record journal entry", description: e.message, variant: "destructive" });
    }
  });

  const handleFinanceJournalSubmit = () => {
    const amt = parseFloat(journalForm.amount);
    if (!amt || amt <= 0) {
      toast({ title: "Please enter a valid amount greater than 0", variant: "destructive" });
      return;
    }
    if (journalForm.accountType === "bank" && !journalForm.bankAccountId) {
      toast({ title: "Please select a bank account", variant: "destructive" });
      return;
    }
    if (!journalForm.description.trim()) {
      toast({ title: "Please enter a description or reason", variant: "destructive" });
      return;
    }

    journalMutation.mutate({
      accountType: journalForm.accountType,
      bankAccountId: journalForm.accountType === "bank" ? parseInt(journalForm.bankAccountId) : null,
      entryType: journalForm.entryType,
      amount: amt,
      date: journalForm.date,
      description: journalForm.description.trim(),
      reference: journalForm.reference.trim(),
    });
  };

  const { data: financeOverview, isLoading: isLoadingOverview } = useQuery<{
    cashBalance: number;
    bankAccounts: BankAccount[];
    totalBalance: number;
  }>({
    queryKey: ["/api/finance/overview"],
    queryFn: () => fetch("/api/finance/overview").then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });

  const statementOffset = (statementPage - 1) * statementPageSize;
  const statementQueryParams = `?bankAccountId=${selectedAccount}&startDate=${startDate}&endDate=${endDate}&limit=${statementPageSize}&offset=${statementOffset}`;
  const { data: statementResponse, isLoading: isLoadingStatement, isFetching: isFetchingStatement } = useQuery<{
    items: any[];
    total: number;
    accountBalance: number;
    accountName: string;
    accountNumber: string | null;
    periodCredit: number;
    periodDebit: number;
  }>({
    queryKey: ["/api/finance/statement", selectedAccount, startDate, endDate, statementPage, statementPageSize],
    placeholderData: keepPreviousData,
    queryFn: () =>
      fetch(`/api/finance/statement${statementQueryParams}`).then(async (r) => {
        if (!r.ok) return { items: [], total: 0, accountBalance: 0, accountName: "", accountNumber: null, periodCredit: 0, periodDebit: 0 };
        const res = await r.json();
        if (Array.isArray(res)) {
          return { items: res, total: res.length, accountBalance: 0, accountName: "", accountNumber: null, periodCredit: 0, periodDebit: 0 };
        }
        return {
          items: res?.items || [],
          total: res?.total || 0,
          accountBalance: Number(res?.accountBalance ?? res?.account_balance ?? 0),
          accountName: res?.accountName || res?.account_name || "",
          accountNumber: res?.accountNumber || res?.account_number || null,
          periodCredit: Number(res?.periodCredit ?? 0),
          periodDebit: Number(res?.periodDebit ?? 0),
        };
      }),
  });

  const statement = statementResponse?.items || [];
  const statementTotal = statementResponse?.total || 0;
  const statementTotalPages = Math.max(1, Math.ceil(statementTotal / statementPageSize));
  const statementStartIndex = statementTotal === 0 ? 0 : (statementPage - 1) * statementPageSize + 1;
  const statementEndIndex = Math.min(statementPage * statementPageSize, statementTotal);

  const { data: recentTransfers = [], isLoading: isLoadingTransfers } = useQuery<any[]>({
    queryKey: ["/api/finance/transfers"],
    queryFn: () => fetch("/api/finance/transfers").then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });

  const transferMutation = useMutation({
    mutationFn: async (data: any) => {
      return apiRequest("POST", "/api/finance/transfers", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/finance/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/statement"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/transfers"] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/cash-balance"] });
      setTransferAmount("");
      setTransferNotes("");
      toast({ title: "Transfer completed successfully" });
    },
    onError: () => {
      toast({ title: "Transfer failed", variant: "destructive" });
    }
  });
  
  const createBankMutation = useMutation({
    mutationFn: async (data: any) => apiRequest("POST", api.bankAccounts.create.path, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/finance/overview"] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      setShowBankDialog(false);
      setBankForm({ bankName: "", accountNumber: "", balance: "" });
      toast({ title: "Bank account added" });
    }
  });
  
  const updateBankMutation = useMutation({
    mutationFn: async (data: { id: number; updates: any }) => 
      apiRequest("PUT", `${api.bankAccounts.list.path}/${data.id}`, data.updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/finance/overview"] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      setShowBankDialog(false);
      setEditingBank(null);
      setBankForm({ bankName: "", accountNumber: "", balance: "" });
      toast({ title: "Bank account updated" });
    }
  });
  
  const deleteBankMutation = useMutation({
    mutationFn: async (id: number) => 
      apiRequest("DELETE", `${api.bankAccounts.list.path}/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/finance/overview"] });
      queryClient.invalidateQueries({ queryKey: [api.bankAccounts.list.path] });
      setBankToDelete(null);
      toast({ title: "Bank account deleted" });
    },
    onError: () => {
      toast({ title: "Bank account could not be deleted", variant: "destructive" });
    }
  });
  
  const openEditBank = (bank: BankAccount) => {
    setEditingBank(bank);
    setBankForm({
      bankName: bank.bankName,
      accountNumber: bank.accountNumber,
      balance: bank.balance?.toString() || "0"
    });
    setShowBankDialog(true);
  };
  
  const handleBankSubmit = () => {
    if (!bankForm.bankName) {
      toast({ title: "Please enter bank name", variant: "destructive" });
      return;
    }
    
    if (editingBank) {
      updateBankMutation.mutate({
        id: editingBank.id,
        updates: {
          bankName: bankForm.bankName,
          accountNumber: bankForm.accountNumber,
          balance: bankForm.balance || "0"
        }
      });
    } else {
      createBankMutation.mutate({
        bankName: bankForm.bankName,
        accountNumber: bankForm.accountNumber,
        balance: bankForm.balance || "0"
      });
    }
  };

  const handleTransfer = () => {
    const amount = parseFloat(transferAmount);
    if (!amount || amount <= 0) {
      toast({ title: "Please enter a valid amount", variant: "destructive" });
      return;
    }

    if (fromType === toType && fromBankId === toBankId) {
      toast({ title: "Source and destination cannot be the same", variant: "destructive" });
      return;
    }

    if (fromType === 'bank' && !fromBankId) {
      toast({ title: "Please select a source bank account", variant: "destructive" });
      return;
    }

    if (toType === 'bank' && !toBankId) {
      toast({ title: "Please select a destination bank account", variant: "destructive" });
      return;
    }

    transferMutation.mutate({
      fromType,
      fromBankId: fromType === 'bank' ? parseInt(fromBankId) : undefined,
      toType,
      toBankId: toType === 'bank' ? parseInt(toBankId) : undefined,
      amount,
      notes: transferNotes || undefined
    });
  };

  const cashBalance = financeOverview?.cashBalance || 0;
  const bankAccounts = financeOverview?.bankAccounts || [];
  const totalBankBalance = bankAccounts.reduce((sum, b) => sum + Number(b.balance || 0), 0);
  const totalBalance = financeOverview?.totalBalance || 0;

  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center">
        <div className="flex items-center gap-3">
          <Building2 className="h-8 w-8 text-primary" />
          <h1 className="text-3xl font-bold">Bank Accounts</h1>
        </div>
        <Button variant="outline" onClick={() => setJournalDialog(true)} data-testid="button-finance-journal">
          <BookOpen className="h-4 w-4 mr-2" />
          Journal Entry
        </Button>
      </div>

      <Tabs defaultValue="overview" className="w-full">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="accounts">Manage Accounts</TabsTrigger>
          <TabsTrigger value="transfer">Money Transfer</TabsTrigger>
          <TabsTrigger value="statement">Bank Statement</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-4">
                  <div className="p-3 bg-green-500/10 rounded-full">
                    <Wallet className="h-6 w-6 text-green-600" />
                  </div>
                  <div>
                    <div className="text-sm text-muted-foreground">Total Cash</div>
                    <div className="text-2xl font-bold text-green-600">Rs. {cashBalance.toFixed(2)}</div>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-4">
                  <div className="p-3 bg-blue-500/10 rounded-full">
                    <Building2 className="h-6 w-6 text-blue-600" />
                  </div>
                  <div>
                    <div className="text-sm text-muted-foreground">Total in Banks</div>
                    <div className="text-2xl font-bold text-blue-600">Rs. {totalBankBalance.toFixed(2)}</div>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-4">
                  <div className="p-3 bg-purple-500/10 rounded-full">
                    <ArrowRightLeft className="h-6 w-6 text-purple-600" />
                  </div>
                  <div>
                    <div className="text-sm text-muted-foreground">Total Balance</div>
                    <div className="text-2xl font-bold text-purple-600">Rs. {totalBalance.toFixed(2)}</div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Bank Account Balances</CardTitle>
            </CardHeader>
            <CardContent>
              {isLoadingOverview ? (
                <div className="text-center py-8">Loading...</div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Account</TableHead>
                      <TableHead>Account Number</TableHead>
                      <TableHead className="text-right">Balance</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow data-testid="row-cash-account">
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          <Wallet className="h-4 w-4 text-green-600" />
                          Cash on Hand
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">-</TableCell>
                      <TableCell className="text-right font-medium text-green-600">Rs. {cashBalance.toFixed(2)}</TableCell>
                    </TableRow>
                    {bankAccounts.map((account) => (
                      <TableRow key={account.id} data-testid={`row-bank-${account.id}`}>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2">
                            <Building2 className="h-4 w-4 text-blue-600" />
                            {account.bankName}
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{account.accountNumber}</TableCell>
                        <TableCell className="text-right font-medium text-blue-600">Rs. {Number(account.balance).toFixed(2)}</TableCell>
                      </TableRow>
                    ))}
                    {bankAccounts.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={3} className="text-center py-4 text-muted-foreground">
                          No bank accounts added yet. Go to "Manage Accounts" tab to add one.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="transfer" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ArrowRightLeft className="h-5 w-5" />
                Money Transfer
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4 p-4 border rounded-lg">
                  <h3 className="font-semibold flex items-center gap-2">
                    <Minus className="h-4 w-4 text-red-500" />
                    From (Source)
                  </h3>
                  <div className="grid gap-2">
                    <Label>Account Type</Label>
                    <Select value={fromType} onValueChange={(v) => { setFromType(v); setFromBankId(""); }}>
                      <SelectTrigger data-testid="select-from-type">
                        <SelectValue placeholder="Select source" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cash">Cash</SelectItem>
                        <SelectItem value="bank">Bank Account</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {fromType === 'bank' && (
                    <div className="grid gap-2">
                      <Label>Bank Account</Label>
                      <Select value={fromBankId} onValueChange={setFromBankId}>
                        <SelectTrigger data-testid="select-from-bank">
                          <SelectValue placeholder="Select bank" />
                        </SelectTrigger>
                        <SelectContent>
                          {bankAccounts.map((account) => (
                            <SelectItem key={account.id} value={account.id.toString()}>
                              {account.bankName} - Rs. {Number(account.balance).toFixed(2)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  {fromType === 'cash' && (
                    <div className="text-sm text-muted-foreground">
                      Available: Rs. {cashBalance.toFixed(2)}
                    </div>
                  )}
                </div>

                <div className="space-y-4 p-4 border rounded-lg">
                  <h3 className="font-semibold flex items-center gap-2">
                    <Plus className="h-4 w-4 text-green-500" />
                    To (Destination)
                  </h3>
                  <div className="grid gap-2">
                    <Label>Account Type</Label>
                    <Select value={toType} onValueChange={(v) => { setToType(v); setToBankId(""); }}>
                      <SelectTrigger data-testid="select-to-type">
                        <SelectValue placeholder="Select destination" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cash">Cash</SelectItem>
                        <SelectItem value="bank">Bank Account</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {toType === 'bank' && (
                    <div className="grid gap-2">
                      <Label>Bank Account</Label>
                      <Select value={toBankId} onValueChange={setToBankId}>
                        <SelectTrigger data-testid="select-to-bank">
                          <SelectValue placeholder="Select bank" />
                        </SelectTrigger>
                        <SelectContent>
                          {bankAccounts.map((account) => (
                            <SelectItem key={account.id} value={account.id.toString()}>
                              {account.bankName} - Rs. {Number(account.balance).toFixed(2)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="amount">Transfer Amount</Label>
                  <Input
                    id="amount"
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={transferAmount}
                    onChange={(e) => setTransferAmount(e.target.value)}
                    data-testid="input-transfer-amount"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="notes">Notes (Optional)</Label>
                  <Textarea
                    id="notes"
                    placeholder="Transfer notes..."
                    value={transferNotes}
                    onChange={(e) => setTransferNotes(e.target.value)}
                    className="h-10"
                    data-testid="input-transfer-notes"
                  />
                </div>
              </div>

              <Button 
                onClick={handleTransfer} 
                disabled={transferMutation.isPending}
                className="w-full"
                data-testid="button-transfer"
              >
                <ArrowRightLeft className="h-4 w-4 mr-2" />
                {transferMutation.isPending ? "Processing..." : "Transfer Money"}
              </Button>
            </CardContent>
          </Card>

          {/* Recent Fund Transfers History */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <ArrowRightLeft className="h-4 w-4 text-primary" />
                Recent Fund Transfers
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Sender Account (From)</TableHead>
                    <TableHead>Receiver Account (To)</TableHead>
                    <TableHead>Notes</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoadingTransfers ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-6 text-muted-foreground">Loading transfers...</TableCell>
                    </TableRow>
                  ) : recentTransfers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-6 text-muted-foreground">No fund transfers recorded yet.</TableCell>
                    </TableRow>
                  ) : (
                    recentTransfers.slice(0, 10).map((t: any) => (
                      <TableRow key={t.id}>
                        <TableCell className="text-xs text-muted-foreground">
                          {t.date ? format(new Date(t.date), "dd/MM/yyyy HH:mm") : "—"}
                        </TableCell>
                        <TableCell className="font-medium text-xs">
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                            <Minus className="h-3 w-3" />
                            {t.fromBankName || (t.fromType === "bank" ? "Bank" : "Cash")}
                          </span>
                        </TableCell>
                        <TableCell className="font-medium text-xs">
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-green-50 text-green-700 border border-green-200">
                            <Plus className="h-3 w-3" />
                            {t.toBankName || (t.toType === "bank" ? "Bank" : "Cash")}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate" title={t.notes}>
                          {t.notes || "—"}
                        </TableCell>
                        <TableCell className="text-right font-bold text-sm text-foreground">
                          Rs. {Number(t.amount || 0).toFixed(2)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="statement" className="space-y-6">
          {/* Summary Metric Cards for Selected Account & Statement Period */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="border-border/80 shadow-xs">
              <CardContent className="pt-5 pb-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      {selectedAccount === "cash" ? "Cash Account Balance" : `${statementResponse?.accountName || "Account"} Balance`}
                    </div>
                    <div className="text-2xl font-bold text-foreground mt-1">
                      Rs. {(statementResponse?.accountBalance ?? (selectedAccount === "cash" ? cashBalance : Number(bankAccounts.find(b => b.id.toString() === selectedAccount)?.balance || 0))).toFixed(2)}
                    </div>
                    {statementResponse?.accountNumber && (
                      <div className="text-[11px] text-muted-foreground mt-0.5 font-mono">
                        A/C: {statementResponse.accountNumber}
                      </div>
                    )}
                  </div>
                  <div className="p-3 bg-primary/10 rounded-xl text-primary">
                    <Wallet className="h-5 w-5" />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 shadow-xs">
              <CardContent className="pt-5 pb-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Total Inflow / Credit</div>
                    <div className="text-2xl font-bold text-emerald-600 mt-1">
                      Rs. {statement.reduce((sum: number, tx: any) => sum + Number(tx.credit || 0), 0).toFixed(2)}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      Deposits & receipts in period
                    </div>
                  </div>
                  <div className="p-3 bg-emerald-500/10 rounded-xl text-emerald-600">
                    <Plus className="h-5 w-5" />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 shadow-xs">
              <CardContent className="pt-5 pb-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Total Outflow / Debit</div>
                    <div className="text-2xl font-bold text-rose-600 mt-1">
                      Rs. {statement.reduce((sum: number, tx: any) => sum + Number(tx.debit || 0), 0).toFixed(2)}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      Withdrawals & payments in period
                    </div>
                  </div>
                  <div className="p-3 bg-rose-500/10 rounded-xl text-rose-600">
                    <Minus className="h-5 w-5" />
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0 pb-4">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="h-5 w-5" />
                  Bank Statement
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-1">
                  Showing transactions from <span className="font-semibold text-foreground">{startDate}</span> to <span className="font-semibold text-foreground">{endDate}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-4 items-end">
                <div className="grid gap-1">
                  <Label>Account</Label>
                  <Select value={selectedAccount} onValueChange={setSelectedAccount}>
                    <SelectTrigger className="w-56" data-testid="select-statement-account">
                      <SelectValue placeholder="Select account" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cash">Cash on Hand (Rs. {cashBalance.toFixed(2)})</SelectItem>
                      {bankAccounts.map((account) => (
                        <SelectItem key={account.id} value={account.id.toString()}>
                          {account.bankName} (Rs. {Number(account.balance).toFixed(2)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1">
                  <Label>Start Date</Label>
                  <Input 
                    type="date" 
                    value={startDate} 
                    onChange={(e) => setStartDate(e.target.value)} 
                    className="w-40"
                    data-testid="input-statement-start"
                  />
                </div>
                <div className="grid gap-1">
                  <Label>End Date</Label>
                  <Input 
                    type="date" 
                    value={endDate} 
                    onChange={(e) => setEndDate(e.target.value)} 
                    className="w-40"
                    data-testid="input-statement-end"
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Debit (Outflow)</TableHead>
                    <TableHead className="text-right">Credit (Inflow)</TableHead>
                    <TableHead className="text-right">Net Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoadingStatement ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8">Loading...</TableCell>
                    </TableRow>
                  ) : statement.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                        No transactions found for the selected period
                      </TableCell>
                    </TableRow>
                  ) : statement.map((tx: any) => {
                    const isOutflow = Number(tx.debit || 0) > 0 || Number(tx.amount || 0) < 0;
                    const signedNet = isOutflow ? -Math.abs(Number(tx.amount || tx.debit || 0)) : Math.abs(Number(tx.amount || tx.credit || 0));
                    return (
                    <TableRow key={tx.id} data-testid={`row-transaction-${tx.id}`}>
                      <TableCell>{format(new Date(tx.date), 'dd/MM/yyyy HH:mm')}</TableCell>
                      <TableCell>
                        <span className={`px-2 py-1 rounded text-xs ${
                          !isOutflow
                            ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                        }`}>
                          {tx.transactionType.replace('_', ' ').toUpperCase()}
                        </span>
                      </TableCell>
                      <TableCell className="font-medium">{tx.description || '-'}</TableCell>
                      <TableCell className="text-right text-red-600 font-mono">
                        {Number(tx.debit || 0) > 0 ? `Rs. ${Number(tx.debit).toFixed(2)}` : '—'}
                      </TableCell>
                      <TableCell className="text-right text-green-600 font-mono">
                        {Number(tx.credit || 0) > 0 ? `Rs. ${Number(tx.credit).toFixed(2)}` : '—'}
                      </TableCell>
                      <TableCell className={`text-right font-medium font-mono ${signedNet >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {signedNet >= 0 ? `+Rs. ${signedNet.toFixed(2)}` : `-Rs. ${Math.abs(signedNet).toFixed(2)}`}
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
                {statement.length > 0 && (
                  <TableFooter className="bg-muted/50 font-bold border-t-2">
                    <TableRow>
                      <TableCell colSpan={3} className="text-left py-3 font-bold text-foreground">
                        Total Period Summary ({statement.length} Transactions)
                      </TableCell>
                      <TableCell className="text-right text-red-600 font-mono">
                        Rs. {statement.reduce((sum: number, tx: any) => sum + Number(tx.debit || 0), 0).toFixed(2)}
                      </TableCell>
                      <TableCell className="text-right text-green-600 font-mono">
                        Rs. {statement.reduce((sum: number, tx: any) => sum + Number(tx.credit || 0), 0).toFixed(2)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-foreground">
                        Rs. {(
                          statementResponse?.accountBalance ??
                          (selectedAccount === "cash" ? cashBalance : Number(bankAccounts.find(b => b.id.toString() === selectedAccount)?.balance || 0))
                        ).toFixed(2)}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t mt-4 text-xs text-muted-foreground">
                <div>
                  Showing <span className="font-medium text-foreground">{statementStartIndex}</span>–
                  <span className="font-medium text-foreground">{statementEndIndex}</span> of{" "}
                  <span className="font-medium text-foreground">{statementTotal}</span> transactions
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs"
                    onClick={() => setStatementPage((p) => Math.max(1, p - 1))}
                    disabled={statementPage <= 1 || isFetchingStatement}
                    data-testid="button-statement-prev"
                  >
                    <ChevronLeft className="h-4 w-4 mr-1" /> Previous
                  </Button>
                  <span className="px-2 font-medium text-foreground">
                    Page {statementPage} of {statementTotalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs"
                    onClick={() => setStatementPage((p) => Math.min(statementTotalPages, p + 1))}
                    disabled={statementPage >= statementTotalPages || isFetchingStatement}
                    data-testid="button-statement-next"
                  >
                    Next <ChevronRight className="h-4 w-4 ml-1" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        
        <TabsContent value="accounts" className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
              <CardTitle className="flex items-center gap-2">
                <Building2 className="h-5 w-5" />
                Manage Bank Accounts
              </CardTitle>
              <Button onClick={() => { setEditingBank(null); setBankForm({ bankName: "", accountNumber: "", balance: "" }); setShowBankDialog(true); }} data-testid="button-add-bank">
                <Plus className="h-4 w-4 mr-2" />
                Add Account
              </Button>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bank Name</TableHead>
                    <TableHead>Account Number</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bankAccounts.map((account) => (
                    <TableRow key={account.id} data-testid={`row-manage-bank-${account.id}`}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          <Building2 className="h-4 w-4 text-blue-600" />
                          {account.bankName}
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{account.accountNumber}</TableCell>
                      <TableCell className="text-right font-medium text-blue-600">Rs. {Number(account.balance).toFixed(2)}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button size="icon" variant="ghost" onClick={() => openEditBank(account)} data-testid={`button-edit-bank-${account.id}`}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button size="icon" variant="ghost" className="text-destructive" onClick={() => setBankToDelete(account)} data-testid={`button-delete-bank-${account.id}`}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {bankAccounts.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                        No bank accounts added yet. Click "Add Account" to create one.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <AlertDialog open={!!bankToDelete} onOpenChange={(open) => !open && setBankToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure because it's can't be undone? The bank account
              {bankToDelete ? ` "${bankToDelete.bankName}"` : ""} will be deleted permanently.
              Its historical transactions will be kept without the account link.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => bankToDelete && deleteBankMutation.mutate(bankToDelete.id)}
            >
              Yes, Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      
      <Dialog open={showBankDialog} onOpenChange={setShowBankDialog}>
        <DialogContent data-testid="dialog-bank-account">
          <DialogHeader>
            <DialogTitle>{editingBank ? "Edit Bank Account" : "Add Bank Account"}</DialogTitle>
            <DialogDescription>
              {editingBank ? "Update the bank account details below." : "Enter the details for the new bank account."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Bank Name</Label>
              <Input 
                value={bankForm.bankName} 
                onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })} 
                placeholder="e.g. Meezan Bank"
                data-testid="input-bank-name" 
              />
            </div>
            <div>
              <Label>Account Number</Label>
              <Input 
                value={bankForm.accountNumber} 
                onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })} 
                placeholder="e.g. 1234567890"
                data-testid="input-account-number" 
              />
            </div>
            <div>
              <Label>Opening Balance</Label>
              <Input 
                type="number" 
                step="0.01" 
                value={bankForm.balance} 
                onChange={(e) => setBankForm({ ...bankForm, balance: e.target.value })} 
                placeholder="0.00"
                data-testid="input-bank-balance" 
              />
            </div>
            <Button 
              className="w-full" 
              onClick={handleBankSubmit} 
              disabled={createBankMutation.isPending || updateBankMutation.isPending}
              data-testid="button-save-bank"
            >
              {editingBank ? "Update Account" : "Add Account"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Cash / Bank Journal Entry Dialog */}
      <Dialog open={journalDialog} onOpenChange={setJournalDialog}>
        <DialogContent className="max-w-md" data-testid="dialog-finance-journal">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-primary" />
              Cash / Bank Journal Entry
            </DialogTitle>
            <DialogDescription>
              Record direct debit or credit adjustments to Cash on Hand or a Bank Account.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Account *</Label>
              <Select
                value={journalForm.accountType === "bank" ? (journalForm.bankAccountId ? `bank-${journalForm.bankAccountId}` : "bank") : "cash"}
                onValueChange={(val) => {
                  if (val === "cash") {
                    setJournalForm(f => ({ ...f, accountType: "cash", bankAccountId: "" }));
                  } else if (val.startsWith("bank-")) {
                    setJournalForm(f => ({ ...f, accountType: "bank", bankAccountId: val.replace("bank-", "") }));
                  } else {
                    setJournalForm(f => ({ ...f, accountType: "bank" }));
                  }
                }}
              >
                <SelectTrigger data-testid="select-finance-journal-account">
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash on Hand (Rs. {cashBalance.toFixed(2)})</SelectItem>
                  {bankAccounts.map((account) => (
                    <SelectItem key={account.id} value={`bank-${account.id}`}>
                      {account.bankName} — Rs. {Number(account.balance).toFixed(2)}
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
                  <SelectTrigger data-testid="select-finance-journal-entry-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="debit">Debit (Increase Balance)</SelectItem>
                    <SelectItem value="credit">Credit (Decrease Balance)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Transaction Date *</Label>
                <Input
                  type="date"
                  value={journalForm.date}
                  onChange={(e) => setJournalForm(f => ({ ...f, date: e.target.value }))}
                  data-testid="input-finance-journal-date"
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
                data-testid="input-finance-journal-amount"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Reference Number (Optional)</Label>
              <Input
                placeholder="e.g. DEP-901 or Txn ID"
                value={journalForm.reference}
                onChange={(e) => setJournalForm(f => ({ ...f, reference: e.target.value }))}
                data-testid="input-finance-journal-reference"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Description / Reason *</Label>
              <Input
                placeholder="Reason for adjustment, fee, capital deposit..."
                value={journalForm.description}
                onChange={(e) => setJournalForm(f => ({ ...f, description: e.target.value }))}
                data-testid="input-finance-journal-description"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3">
              <Button variant="outline" onClick={() => setJournalDialog(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleFinanceJournalSubmit}
                disabled={journalMutation.isPending}
                data-testid="button-save-finance-journal"
              >
                {journalMutation.isPending ? "Saving..." : "Save Journal Entry"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

