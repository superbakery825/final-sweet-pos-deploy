import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { useLocation } from "wouter";
import { ArrowLeft, Banknote, Search, UserRound } from "lucide-react";
import { type BankAccount, type CompanySettings, type Employee, type Salary } from "@shared/schema";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmployeePaymentSlip } from "@/components/employee-payment-slip";

interface PayrollSummary {
  totalWorkingDays: number;
  totalAbsents: number;
  earnedSalary: number;
  partialWithdrawals: number;
  advanceTaken: number;
  openingBalance: number;
  priorPayments: number;
  priorWorkingDays: number;
  netBalance: number;
}

const money = (value: number) => `Rs. ${Number(value || 0).toLocaleString(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;

export default function EmployeePayment() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const today = format(new Date(), "yyyy-MM-dd");
  const monthStart = `${today.slice(0, 7)}-01`;
  const employeeFromUrl = new URLSearchParams(window.location.search).get("employee") || "";
  const [employeeId, setEmployeeId] = useState(employeeFromUrl);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [showEmployeeResults, setShowEmployeeResults] = useState(false);
  const [amount, setAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(today);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "bank">("cash");
  const [bankAccountId, setBankAccountId] = useState("");
  const [notes, setNotes] = useState("");
  const [completedPaymentReceipt, setCompletedPaymentReceipt] = useState<{
    payment: Salary;
    employee: Employee;
  } | null>(null);

  const { data: employees = [] } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
    queryFn: () => fetch("/api/employees").then(async (response) => { if (!response.ok) return []; return response.json(); }),
  });
  const { data: bankAccounts = [] } = useQuery<BankAccount[]>({
    queryKey: ["/api/bank-accounts"],
    queryFn: () => fetch("/api/bank-accounts").then(async (response) => { if (!response.ok) return []; return response.json(); }),
  });
  const { data: companySettings } = useQuery<CompanySettings>({
    queryKey: ["/api/settings/company"],
  });
  const { data: summary, isLoading } = useQuery<PayrollSummary>({
    queryKey: ["/api/employees/payroll-summary", employeeId, monthStart, today],
    queryFn: () => fetch(`/api/employees/${employeeId}/payroll-summary?startDate=${monthStart}&endDate=${today}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "Unable to calculate employee balance");
        return result;
      }),
    enabled: !!employeeId,
    staleTime: 0,
    refetchOnMount: "always",
  });

  const validEmployees = useMemo(() => employees.filter((employee) => employee.name.trim().length > 0), [employees]);
  const selectedEmployee = validEmployees.find((employee) => employee.id.toString() === employeeId);
  useEffect(() => {
    if (selectedEmployee && !employeeSearch) setEmployeeSearch(selectedEmployee.name);
  }, [selectedEmployee, employeeSearch]);
  const filteredEmployees = useMemo(() => {
    const search = employeeSearch.trim().toLowerCase();
    if (!search) return validEmployees;
    return validEmployees.filter((employee) =>
      employee.name.toLowerCase().includes(search)
      || (employee.phone || "").toLowerCase().includes(search)
      || (employee.cnicNumber || "").toLowerCase().includes(search)
    );
  }, [validEmployees, employeeSearch]);

  const projectedBalance = (summary?.netBalance || 0) - (Number(amount) || 0);
  const paymentMutation = useMutation({
    mutationFn: () => fetch(`/api/employees/${employeeId}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: Number(amount),
        paymentDate,
        paymentMethod,
        bankAccountId: paymentMethod === "bank" ? Number(bankAccountId) : null,
        notes: notes.trim() || null,
      }),
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to record payment");
      return result;
    }),
    onSuccess: (payment: Salary) => {
      const paidEmployee = selectedEmployee;
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees/payroll-summary"] });
      queryClient.invalidateQueries({ queryKey: ["/api/salaries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/bank-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/statement"] });
      if (paidEmployee) {
        setCompletedPaymentReceipt({ payment, employee: paidEmployee });
      }
      setEmployeeId("");
      setEmployeeSearch("");
      setShowEmployeeResults(false);
      setAmount("");
      setPaymentDate(today);
      setPaymentMethod("cash");
      setBankAccountId("");
      setNotes("");
      toast({ title: "Employee payment recorded", description: "Balance and employee history have been updated." });
    },
    onError: (error: Error) => toast({ title: "Payment failed", description: error.message, variant: "destructive" }),
  });

  const canSubmit = !!selectedEmployee
    && Number(amount) > 0
    && !!paymentDate
    && (paymentMethod !== "bank" || !!bankAccountId)
    && !paymentMutation.isPending;

  const selectEmployee = (employee: Employee) => {
    setEmployeeId(employee.id.toString());
    setEmployeeSearch(employee.name);
    setShowEmployeeResults(false);
    setAmount("");
  };

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-bold">Employee Payment</h1>
          <p className="text-sm text-muted-foreground">Real-time current-cycle balance and payout entry</p>
        </div>
        <Button variant="outline" onClick={() => navigate(`/employee-history${employeeId ? `?employee=${employeeId}` : ""}`)}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          Employee History
        </Button>
      </div>

      <Dialog open={!!completedPaymentReceipt} onOpenChange={(open) => { if (!open) setCompletedPaymentReceipt(null); }}>
        <DialogContent className="max-w-2xl p-4 sm:p-6 receipt-preview-dialog">
          <DialogHeader className="sr-only">
            <DialogTitle>Employee Payment Slip</DialogTitle>
          </DialogHeader>
          {completedPaymentReceipt && (
            <EmployeePaymentSlip
              payment={completedPaymentReceipt.payment}
              employee={completedPaymentReceipt.employee}
              company={companySettings}
              bankAccount={bankAccounts.find(
                (account) => account.id === (completedPaymentReceipt.payment.bankAccountId ?? (completedPaymentReceipt.payment as any).bank_account_id)
              )}
              onClose={() => setCompletedPaymentReceipt(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(340px,0.65fr)]">
        <Card className="overflow-visible">
          <CardHeader><CardTitle>Payment Details</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2">
              <Label>Search Employee</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={employeeSearch}
                  placeholder="Name, phone, or CNIC..."
                  className="pl-9"
                  onFocus={() => setShowEmployeeResults(true)}
                  onBlur={() => setTimeout(() => setShowEmployeeResults(false), 200)}
                  onChange={(event) => {
                    setEmployeeSearch(event.target.value);
                    if (selectedEmployee && event.target.value !== selectedEmployee.name) setEmployeeId("");
                    setShowEmployeeResults(true);
                  }}
                  data-testid="input-payment-employee-search"
                />
                {showEmployeeResults && (
                  <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-auto rounded-md border bg-background shadow-lg">
                    {filteredEmployees.length ? filteredEmployees.map((employee) => (
                      <button
                        key={employee.id}
                        type="button"
                        className="w-full border-b p-3 text-left last:border-0 hover:bg-accent"
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => selectEmployee(employee)}
                      >
                        <div className="font-medium">{employee.name}</div>
                        <div className="text-xs text-muted-foreground">{employee.phone || "No phone"} · Salary {money(Number(employee.salary))}</div>
                      </button>
                    )) : <div className="p-3 text-sm text-muted-foreground">No employee found</div>}
                  </div>
                )}
              </div>
            </div>

            {selectedEmployee && (
              <div className="rounded-lg border bg-muted/40 p-4">
                <div className="font-semibold">{selectedEmployee.name}</div>
                <div className="mt-1 grid gap-1 text-sm text-muted-foreground sm:grid-cols-2">
                  <span>CNIC: {selectedEmployee.cnicNumber || "—"}</span>
                  <span>Phone: {selectedEmployee.phone || "—"}</span>
                  <span>Monthly Salary: {money(Number(selectedEmployee.salary))}</span>
                  <span>Advance: {money(Number(selectedEmployee.previousBalance))}</span>
                  {selectedEmployee.address && <span className="sm:col-span-2">Address: {selectedEmployee.address}</span>}
                </div>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Payment Date</Label>
                <Input type="date" value={paymentDate} max={today} onChange={(event) => setPaymentDate(event.target.value)} data-testid="input-employee-payment-date" />
              </div>
              <div className="space-y-2">
                <Label>Payment Method</Label>
                <Select value={paymentMethod} onValueChange={(value: "cash" | "bank") => {
                  setPaymentMethod(value);
                  if (value !== "bank") setBankAccountId("");
                }}>
                  <SelectTrigger data-testid="select-employee-payment-method"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="bank">Bank Transfer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {paymentMethod === "bank" && (
              <div className="space-y-2">
                <Label>Bank Account</Label>
                <Select value={bankAccountId} onValueChange={setBankAccountId}>
                  <SelectTrigger data-testid="select-employee-bank-account"><SelectValue placeholder="Select bank account" /></SelectTrigger>
                  <SelectContent>
                    {bankAccounts.map((account) => (
                      <SelectItem key={account.id} value={account.id.toString()}>
                        {account.bankName} · {account.accountNumber} · {money(Number(account.balance))}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!bankAccounts.length && <p className="text-xs text-red-600">No bank account is configured. Add one from Bank Accounts first.</p>}
              </div>
            )}

            <div className="space-y-2">
              <Label>Amount</Label>
              <Input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" data-testid="input-employee-payment-amount" />
            </div>
            <div className="space-y-2">
              <Label>Additional Note</Label>
              <Input value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} placeholder="Optional payout note..." data-testid="input-employee-payment-note" />
            </div>

            <Button className="h-12 w-full text-base" disabled={!canSubmit} onClick={() => paymentMutation.mutate()} data-testid="button-save-employee-payment">
              <Banknote className="mr-2 h-5 w-5" />
              {paymentMutation.isPending ? "Saving Payment..." : "Save Employee Payment"}
            </Button>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader><CardTitle>Current Cycle Balance</CardTitle></CardHeader>
          <CardContent>
            {!selectedEmployee ? (
              <div className="flex min-h-64 flex-col items-center justify-center text-center">
                <UserRound className="mb-3 h-10 w-10 text-muted-foreground" />
                <p className="font-medium">Select an employee</p>
                <p className="text-sm text-muted-foreground">Balance will calculate from {format(new Date(`${monthStart}T00:00:00`), "dd MMM")} through today.</p>
              </div>
            ) : isLoading || !summary ? (
              <div className="min-h-64 p-8 text-center text-muted-foreground">Calculating real-time balance...</div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg bg-muted/50 p-4 text-sm">
                  <div className="mb-3 font-medium">{format(new Date(`${monthStart}T00:00:00`), "dd MMM yyyy")} — {format(new Date(`${today}T00:00:00`), "dd MMM yyyy")}</div>
                  <div className="space-y-2">
                    <div className="flex justify-between"><span>Working Days (Present Marks)</span><span className="font-medium">{summary.totalWorkingDays}</span></div>
                    <div className="flex justify-between"><span>Absents</span><span className="font-medium text-red-600">{summary.totalAbsents}</span></div>
                    <div className="flex justify-between">
                      <span>{summary.openingBalance >= 0 ? "Opening Payable" : "Opening Receivable"}</span>
                      <span className={`font-medium ${summary.openingBalance >= 0 ? "text-green-700" : "text-red-700"}`}>
                        {summary.openingBalance >= 0 ? money(summary.openingBalance) : `-${money(Math.abs(summary.openingBalance))}`}
                      </span>
                    </div>
                    <div className="flex justify-between"><span>Earned Salary</span><span className="font-medium text-green-700">{money(summary.earnedSalary)}</span></div>
                    <div className="flex justify-between"><span>Already Paid</span><span className="font-medium text-amber-700">- {money(summary.partialWithdrawals)}</span></div>
                    <div className="flex justify-between"><span>Recorded Advance</span><span className="font-medium text-amber-700">{money(summary.advanceTaken)}</span></div>
                  </div>
                </div>

                <div className={`rounded-lg border p-5 text-center ${summary.netBalance >= 0 ? "border-green-300 bg-green-50" : "border-red-300 bg-red-50"}`}>
                  <div className="text-sm text-muted-foreground">{summary.netBalance >= 0 ? "Payable" : "Advance / Receivable"}</div>
                  <div className={`mt-1 text-3xl font-bold ${summary.netBalance >= 0 ? "text-green-700" : "text-red-700"}`}>
                    {summary.netBalance >= 0 ? money(summary.netBalance) : `-${money(Math.abs(summary.netBalance))}`}
                  </div>
                </div>

                {Number(amount) > 0 && (
                  <div className={`rounded-lg border p-4 ${projectedBalance >= 0 ? "border-blue-200 bg-blue-50" : "border-red-200 bg-red-50"}`}>
                    <div className="text-sm text-muted-foreground">Balance After This Payment</div>
                    <div className={`text-xl font-bold ${projectedBalance >= 0 ? "text-blue-700" : "text-red-700"}`}>
                      {projectedBalance >= 0 ? `Payable: ${money(projectedBalance)}` : `Advance / Receivable: -${money(Math.abs(projectedBalance))}`}
                    </div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
