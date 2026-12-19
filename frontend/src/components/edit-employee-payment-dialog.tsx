import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { format } from "date-fns";
import { Save } from "lucide-react";
import { type BankAccount, type Employee, type Salary } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const money = (value: number) => `Rs. ${Number(value || 0).toLocaleString(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;

function toDateInputValue(raw: unknown, fallback: string): string {
  if (!raw) return fallback;
  try {
    const d = new Date(raw as string | number | Date);
    if (Number.isNaN(d.getTime())) return fallback;
    return format(d, "yyyy-MM-dd");
  } catch {
    return fallback;
  }
}

interface EditEmployeePaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payment: Salary | null;
  employees: Employee[];
  bankAccounts: BankAccount[];
  onSaved?: (updated: Salary) => void;
}

export function EditEmployeePaymentDialog({
  open,
  onOpenChange,
  payment,
  employees,
  bankAccounts,
  onSaved,
}: EditEmployeePaymentDialogProps) {
  const { toast } = useToast();
  const today = format(new Date(), "yyyy-MM-dd");

  const [employeeId, setEmployeeId] = useState("");
  const [paymentDate, setPaymentDate] = useState(today);
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "bank">("cash");
  const [bankAccountId, setBankAccountId] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!payment || !open) return;
    const raw = payment as any;
    const empId = raw.employeeId ?? raw.employee_id ?? "";
    const method = ((raw.paymentMethod || raw.payment_method || "cash") as string).toLowerCase() === "bank" ? "bank" : "cash";
    const bankId = raw.bankAccountId ?? raw.bank_account_id ?? "";

    setEmployeeId(empId ? String(empId) : "");
    setPaymentDate(toDateInputValue(raw.paymentDate || raw.payment_date, today));
    setAmount(String(Number(raw.amount || 0)));
    setPaymentMethod(method);
    setBankAccountId(method === "bank" && bankId ? String(bankId) : "");
    setNotes(raw.notes || "");
  }, [payment, open, today]);

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!payment) throw new Error("No payment selected");
      const payload = {
        employeeId: Number(employeeId),
        paymentDate,
        amount: Number(amount),
        paymentMethod,
        bankAccountId: paymentMethod === "bank" ? Number(bankAccountId) : null,
        notes: notes.trim() || null,
      };
      const res = await apiRequest("PUT", `/api/salaries/${payment.id}`, payload);
      return res.json();
    },
    onSuccess: (updated: Salary) => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/salaries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/bank-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/statement"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees/payroll-summary"] });
      onOpenChange(false);
      onSaved?.(updated);
      toast({
        title: "Employee payment updated",
        description: "Payment record, balances, and employee history have been updated.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Unable to update payment",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const validEmployees = employees.filter((e) => (e.name || "").trim().length > 0);
  const canSave =
    !!payment &&
    !!employeeId &&
    !!paymentDate &&
    Number(amount) > 0 &&
    (paymentMethod !== "bank" || !!bankAccountId) &&
    !updateMutation.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Employee Payment {payment ? `(PAY-${payment.id})` : ""}</DialogTitle>
        </DialogHeader>
        {payment && (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-salary-employee">Employee</Label>
              <Select value={employeeId} onValueChange={setEmployeeId}>
                <SelectTrigger id="edit-salary-employee" data-testid="select-edit-salary-employee">
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {validEmployees.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id.toString()}>
                      {emp.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-salary-date">Payment Date</Label>
                <Input
                  id="edit-salary-date"
                  type="date"
                  value={paymentDate}
                  max={today}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  data-testid="input-edit-salary-date"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-salary-amount">Paid Amount</Label>
                <Input
                  id="edit-salary-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  data-testid="input-edit-paid-amount"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-salary-method">Payment Method</Label>
                <Select
                  value={paymentMethod}
                  onValueChange={(value: "cash" | "bank") => {
                    setPaymentMethod(value);
                    if (value !== "bank") setBankAccountId("");
                  }}
                >
                  <SelectTrigger id="edit-salary-method" data-testid="select-edit-salary-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="bank">Bank Transfer</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {paymentMethod === "bank" && (
                <div className="space-y-2">
                  <Label htmlFor="edit-salary-bank">Bank Account</Label>
                  <Select value={bankAccountId} onValueChange={setBankAccountId}>
                    <SelectTrigger id="edit-salary-bank" data-testid="select-edit-salary-bank">
                      <SelectValue placeholder="Select bank account" />
                    </SelectTrigger>
                    <SelectContent>
                      {bankAccounts.map((account) => (
                        <SelectItem key={account.id} value={account.id.toString()}>
                          {account.bankName} · {account.accountNumber} · {money(Number(account.balance))}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {paymentMethod === "bank" && !bankAccounts.length && (
              <p className="text-xs text-red-600">No bank account is configured. Add one from Bank Accounts first.</p>
            )}

            <div className="space-y-2">
              <Label htmlFor="edit-salary-notes">Payment Notes / Description</Label>
              <Input
                id="edit-salary-notes"
                value={notes}
                maxLength={500}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional payout note..."
                data-testid="input-edit-salary-notes"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => onOpenChange(false)}
                disabled={updateMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                className="flex-1"
                disabled={!canSave}
                onClick={() => updateMutation.mutate()}
                data-testid="button-save-paid-amount"
              >
                <Save className="mr-2 h-4 w-4" />
                {updateMutation.isPending ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
