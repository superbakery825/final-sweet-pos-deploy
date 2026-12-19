import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { useLocation } from "wouter";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { CalendarDays, CreditCard, FileDown, Pencil, Search, UserRound, WalletCards } from "lucide-react";
import { type BankAccount, type Employee, type Salary } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmployeePaymentSlip } from "@/components/employee-payment-slip";
import { EditEmployeePaymentDialog } from "@/components/edit-employee-payment-dialog";

interface CompanySettings {
  companyName?: string;
  address?: string;
  phone1?: string;
  phone2?: string;
}

interface SalaryHistoryTier {
  id: number;
  employeeId: number;
  salary: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes?: string;
  createdAt?: string;
}

interface PayrollSummary {
  employee: Employee;
  dateRange: {
    startDate: string;
    endDate: string;
    eligibleStart: string | null;
    eligibleEnd: string | null;
  };
  totalEligibleDays: number;
  totalAbsents: number;
  totalPresents: number;
  totalWorkingDays: number;
  monthlySalary: number;
  dailySalary: number;
  earnedSalary: number;
  partialWithdrawals: number;
  priorEarnedSalary: number;
  priorPayments: number;
  priorWorkingDays: number;
  previousBalance: number;
  openingBalance: number;
  openingBalanceType: "payable" | "receivable";
  remainingEarnedSalary: number;
  advanceTaken: number;
  netBalance: number;
  balanceType: "payable" | "receivable";
  payments: Salary[];
  salaryHistory?: SalaryHistoryTier[];
}

const money = (value: number) => `Rs. ${Number(value || 0).toLocaleString(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;

function SummaryCard({ label, value, tone = "default", detail }: {
  label: string;
  value: string;
  tone?: "default" | "green" | "red" | "blue" | "amber";
  detail?: string;
}) {
  const tones = {
    default: "border-border bg-card",
    green: "border-green-200 bg-green-50/60",
    red: "border-red-200 bg-red-50/60",
    blue: "border-blue-200 bg-blue-50/60",
    amber: "border-amber-200 bg-amber-50/60",
  };
  const valueTones = {
    default: "text-foreground",
    green: "text-green-700",
    red: "text-red-700",
    blue: "text-blue-700",
    amber: "text-amber-700",
  };
  return (
    <Card className={tones[tone]}>
      <CardContent className="p-4">
        <div className="text-sm text-muted-foreground">{label}</div>
        <div className={`mt-1 text-2xl font-bold ${valueTones[tone]}`}>{value}</div>
        {detail && <div className="mt-1 text-xs text-muted-foreground">{detail}</div>}
      </CardContent>
    </Card>
  );
}

export default function EmployeeHistory() {
  const [, navigate] = useLocation();
  const today = format(new Date(), "yyyy-MM-dd");
  const monthStart = `${today.slice(0, 7)}-01`;
  const employeeFromUrl = new URLSearchParams(window.location.search).get("employee") || "";
  const [employeeId, setEmployeeId] = useState(employeeFromUrl);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [showEmployeeResults, setShowEmployeeResults] = useState(false);
  const [startDate, setStartDate] = useState(monthStart);
  const [endDate, setEndDate] = useState(today);
  const [selectedPayment, setSelectedPayment] = useState<Salary | null>(null);
  const [editingPayment, setEditingPayment] = useState<Salary | null>(null);

  const { data: employees = [] } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
    queryFn: () => fetch("/api/employees").then(async (response) => { if (!response.ok) return []; return response.json(); }),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const { data: companySettings } = useQuery<CompanySettings>({
    queryKey: ["/api/settings/company"],
  });
  const { data: bankAccounts = [] } = useQuery<BankAccount[]>({
    queryKey: ["/api/bank-accounts"],
    queryFn: () => fetch("/api/bank-accounts").then(async (response) => { if (!response.ok) return []; return response.json(); }),
  });
  const { data: summary, isLoading, error } = useQuery<PayrollSummary>({
    queryKey: ["/api/employees/payroll-summary", employeeId, startDate, endDate],
    queryFn: () => fetch(`/api/employees/${employeeId}/payroll-summary?startDate=${startDate}&endDate=${endDate}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.detail || result.message || "Unable to load employee history");
        return result;
      }),
    enabled: !!employeeId && !!startDate && !!endDate && startDate <= endDate,
    staleTime: 0,
    refetchOnMount: "always",
  });

  const validEmployees = useMemo(() => employees.filter((employee) => (employee.name || "").trim().length > 0), [employees]);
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

  const selectEmployee = (employee: Employee) => {
    setEmployeeId(employee.id.toString());
    setEmployeeSearch(employee.name);
    setShowEmployeeResults(false);
  };

  const downloadHistoryPDF = () => {
    if (!summary) return;

    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const employeeName = summary.employee.name.trim() || "employee";
    const fileName = `${employeeName.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "employee"}-history-${startDate}-to-${endDate}.pdf`;

    doc.setFontSize(18);
    doc.setFont("helvetica", "bold");
    doc.text(companySettings?.companyName || "SUPER BAKERY", 14, 16);
    doc.setFontSize(11);
    doc.setFont("helvetica", "normal");
    doc.text("Employee History Report", 14, 23);
    doc.setDrawColor(210, 210, 210);
    doc.line(14, 27, pageWidth - 14, 27);

    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text(employeeName, 14, 36);
    doc.setFont("helvetica", "normal");
    doc.text(`CNIC: ${summary.employee.cnicNumber || "—"}`, 14, 42);
    doc.text(`Phone: ${summary.employee.phone || "—"}`, 14, 48);
    doc.text(`Period: ${format(new Date(`${startDate}T00:00:00`), "dd MMM yyyy")} - ${format(new Date(`${endDate}T00:00:00`), "dd MMM yyyy")}`, 14, 54);
    if (companySettings?.address) doc.text(companySettings.address, pageWidth - 14, 36, { align: "right" });
    const contact = [companySettings?.phone1, companySettings?.phone2].filter(Boolean).join(" · ");
    if (contact) doc.text(contact, pageWidth - 14, 42, { align: "right" });

    autoTable(doc, {
      startY: 62,
      head: [["Summary", "Value", "Details"]],
      body: [
        ["Working days", String(summary.totalWorkingDays), `${summary.totalPresents} present marks`],
        ["Total absents", String(summary.totalAbsents), `${summary.totalAbsents} absent marks`],
        ["Earned salary", money(summary.earnedSalary), summary.salaryHistory && summary.salaryHistory.length > 1 ? `Rate-adjusted across ${summary.salaryHistory.length} salary tiers (${summary.totalWorkingDays} days)` : `${money(summary.monthlySalary)} monthly salary`],
        ["Partial withdrawals", money(summary.partialWithdrawals), `${(summary.payments || []).length} payment record${(summary.payments || []).length === 1 ? "" : "s"}`],
        ["Remaining earned salary", money(summary.remainingEarnedSalary), "Earned salary minus withdrawals"],
        ["Opening balance", summary.openingBalance >= 0 ? money(summary.openingBalance) : `-${money(Math.abs(summary.openingBalance))}`, `${summary.priorWorkingDays} prior working days`],
        [summary.netBalance >= 0 ? "Net payable" : "Advance / receivable", summary.netBalance >= 0 ? money(summary.netBalance) : `-${money(Math.abs(summary.netBalance))}`, "Current balance"],
      ],
      theme: "grid",
      headStyles: { fillColor: [15, 118, 110] },
      styles: { fontSize: 9, cellPadding: 3 },
      columnStyles: { 0: { cellWidth: 48 }, 1: { cellWidth: 38 }, 2: { cellWidth: "auto" } },
    });

    const summaryEndY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 110;
    autoTable(doc, {
      startY: summaryEndY + 10,
      head: [["Date", "Amount", "Payment method", "Note"]],
      body: (summary.payments || []).length
        ? (summary.payments || []).map((payment) => [
            payment.paymentDate ? format(new Date(payment.paymentDate), "dd MMM yyyy") : "—",
            money(Number(payment.amount)),
            payment.paymentMethod === "bank" ? "Bank" : "Cash",
            payment.notes || "—",
          ])
        : [["—", "—", "—", "No payouts found in this date range"]],
      theme: "striped",
      headStyles: { fillColor: [71, 85, 105] },
      styles: { fontSize: 9, cellPadding: 3 },
      columnStyles: { 0: { cellWidth: 31 }, 1: { cellWidth: 35 }, 2: { cellWidth: 38 }, 3: { cellWidth: "auto" } },
    });

    const pageCount = doc.getNumberOfPages();
    for (let page = 1; page <= pageCount; page += 1) {
      doc.setPage(page);
      doc.setFontSize(8);
      doc.setTextColor(100);
      doc.text(`Generated ${format(new Date(), "dd MMM yyyy")}`, 14, doc.internal.pageSize.getHeight() - 10);
      doc.text(`Page ${page} of ${pageCount}`, pageWidth - 14, doc.internal.pageSize.getHeight() - 10, { align: "right" });
    }

    doc.save(fileName);
  };

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-bold">Employee History Report</h1>
          <p className="text-sm text-muted-foreground">Attendance, earned salary, withdrawals, and current balance</p>
        </div>
        {selectedEmployee && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={downloadHistoryPDF} disabled={!summary} data-testid="button-download-employee-history-pdf">
              <FileDown className="mr-2 h-4 w-4" />
              Download PDF
            </Button>
            <Button onClick={() => navigate(`/employee-payment?employee=${selectedEmployee.id}`)}>
              <CreditCard className="mr-2 h-4 w-4" />
              Pay Employee
            </Button>
          </div>
        )}
      </div>

      <Card className="overflow-visible">
        <CardHeader>
          <CardTitle className="text-lg">Report Filters</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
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
                data-testid="input-history-employee-search"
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
                      <div className="text-xs text-muted-foreground">{employee.phone || "No phone"} · {employee.cnicNumber || "No CNIC"}</div>
                    </button>
                  )) : <div className="p-3 text-sm text-muted-foreground">No employee found</div>}
                </div>
              )}
            </div>
          </div>
          <div className="space-y-2">
            <Label>From Date</Label>
            <Input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} data-testid="input-history-start-date" />
          </div>
          <div className="space-y-2">
            <Label>To Date</Label>
            <Input type="date" value={endDate} min={startDate} onChange={(event) => setEndDate(event.target.value)} data-testid="input-history-end-date" />
          </div>
        </CardContent>
      </Card>

      {!employeeId && (
        <Card className="border-dashed">
          <CardContent className="flex min-h-56 flex-col items-center justify-center text-center">
            <UserRound className="mb-3 h-10 w-10 text-muted-foreground" />
            <h2 className="text-lg font-semibold">Select an employee</h2>
            <p className="max-w-md text-sm text-muted-foreground">Choose an employee above to calculate attendance, earned salary, and payment history for the selected dates.</p>
          </CardContent>
        </Card>
      )}

      {employeeId && isLoading && <Card><CardContent className="p-8 text-center text-muted-foreground">Calculating employee history...</CardContent></Card>}
      {employeeId && error && <Card className="border-red-200"><CardContent className="p-8 text-center text-red-700">{(error as Error).message}</CardContent></Card>}

      {summary && (
        <>
          <EditEmployeePaymentDialog
            open={!!editingPayment}
            onOpenChange={(open) => { if (!open) setEditingPayment(null); }}
            payment={editingPayment}
            employees={employees}
            bankAccounts={bankAccounts}
          />
          <Dialog open={!!selectedPayment} onOpenChange={(open) => { if (!open) setSelectedPayment(null); }}>
            <DialogContent className="max-w-2xl p-4 sm:p-6 receipt-preview-dialog">
              <DialogHeader className="sr-only">
                <DialogTitle>Employee Payment Slip</DialogTitle>
              </DialogHeader>
              {selectedPayment && (
                <EmployeePaymentSlip
                  payment={selectedPayment}
                  employee={summary.employee}
                  company={companySettings}
                  bankAccount={bankAccounts.find((account) => account.id === (selectedPayment.bankAccountId ?? (selectedPayment as any).bank_account_id))}
                  onClose={() => setSelectedPayment(null)}
                />
              )}
            </DialogContent>
          </Dialog>
          <Card className="border-primary/20">
            <CardContent className="grid gap-5 p-5 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <div className="text-2xl font-bold">{companySettings?.companyName || "SUPER BAKERY"}</div>
                <div className="text-sm text-muted-foreground">{companySettings?.address || "Shop address not set"}</div>
                <div className="text-sm text-muted-foreground">{[companySettings?.phone1, companySettings?.phone2].filter(Boolean).join(" · ") || "Contact not set"}</div>
              </div>
              <div className="rounded-lg bg-muted p-4 text-sm lg:min-w-80">
                <div className="font-semibold">{summary.employee.name}</div>
                <div className="text-muted-foreground">CNIC: {summary.employee.cnicNumber || "—"}</div>
                <div className="text-muted-foreground">Phone: {summary.employee.phone || "—"}</div>
                {summary.employee.address && <div className="text-muted-foreground">Address: {summary.employee.address}</div>}
                <div className="mt-2 flex items-center gap-2 font-medium">
                  <CalendarDays className="h-4 w-4" />
                  {format(new Date(`${startDate}T00:00:00`), "dd MMM yyyy")} — {format(new Date(`${endDate}T00:00:00`), "dd MMM yyyy")}
                </div>
                {summary.salaryHistory && summary.salaryHistory.length > 1 && (
                  <div className="mt-3 border-t pt-2">
                    <div className="text-xs font-semibold text-muted-foreground mb-1.5">Salary Tier History:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {summary.salaryHistory.map((tier, idx) => (
                        <span key={tier.id || idx} className="inline-flex items-center rounded-md border bg-background px-2 py-0.5 text-xs font-mono font-medium">
                          {money(tier.salary)}/mo
                          <span className="ml-1 text-[10px] text-muted-foreground">
                            ({tier.effectiveFrom}{tier.effectiveTo ? ` to ${tier.effectiveTo}` : " → present"})
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard label="Working Days (Present Marks)" value={summary.totalWorkingDays.toString()} detail={`${summary.totalPresents} green marks`} tone="blue" />
            <SummaryCard label="Total Absents" value={summary.totalAbsents.toString()} detail={`${summary.totalAbsents} red marks`} tone={summary.totalAbsents ? "red" : "green"} />
            <SummaryCard
              label="Earned Salary"
              value={money(summary.earnedSalary)}
              detail={
                summary.salaryHistory && summary.salaryHistory.length > 1
                  ? `Calculated using active rates on each day (${summary.totalWorkingDays} days)`
                  : `${money(summary.monthlySalary)} / 30 × ${summary.totalWorkingDays} days`
              }
              tone="green"
            />
            <SummaryCard label="Partial Withdrawals" value={money(summary.partialWithdrawals)} detail={`${(summary.payments || []).length} payment record${(summary.payments || []).length === 1 ? "" : "s"}`} tone="amber" />
            <SummaryCard label="Remaining Earned Salary" value={money(summary.remainingEarnedSalary)} detail="Earned salary minus withdrawals" tone={summary.remainingEarnedSalary >= 0 ? "blue" : "red"} />
            <SummaryCard label="Existing Advance" value={money(summary.advanceTaken)} detail="Recorded employee advance" tone="amber" />
            <SummaryCard
              label={summary.openingBalance >= 0 ? "Opening Payable" : "Opening Receivable"}
              value={summary.openingBalance >= 0 ? money(summary.openingBalance) : `-${money(Math.abs(summary.openingBalance))}`}
              detail={`${summary.priorWorkingDays} prior working days · ${money(summary.priorPayments)} paid`}
              tone={summary.openingBalance >= 0 ? "green" : "red"}
            />
            <Card className={`${summary.netBalance >= 0 ? "border-green-300 bg-green-50" : "border-red-300 bg-red-50"}`}>
              <CardContent className="flex h-full items-center justify-between gap-4 p-5">
                <div>
                  <div className="text-sm text-muted-foreground">{summary.netBalance >= 0 ? "Net Payable" : "Advance / Receivable"}</div>
                  <div className={`text-3xl font-bold ${summary.netBalance >= 0 ? "text-green-700" : "text-red-700"}`}>
                    {summary.netBalance >= 0 ? money(summary.netBalance) : `-${money(Math.abs(summary.netBalance))}`}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">Opening balance plus this period's remaining salary</div>
                </div>
                <WalletCards className={`h-10 w-10 ${summary.netBalance >= 0 ? "text-green-600" : "text-red-600"}`} />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle>Transactions Detail</CardTitle></CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Payment Method</TableHead>
                      <TableHead>Additional Note</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(summary.payments || []).length ? (summary.payments || []).map((payment) => (
                      <TableRow key={payment.id}>
                        <TableCell className="whitespace-nowrap">{payment.paymentDate ? format(new Date(payment.paymentDate), "dd MMM yyyy") : "—"}</TableCell>
                        <TableCell className="font-semibold text-amber-700">{money(Number(payment.amount))}</TableCell>
                        <TableCell className="capitalize">{payment.paymentMethod === "bank" ? "Bank" : "Cash"}</TableCell>
                        <TableCell>{payment.notes || "—"}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button size="sm" variant="outline" onClick={() => setEditingPayment(payment)} data-testid={`button-edit-history-payment-${payment.id}`}>
                              <Pencil className="mr-1 h-3.5 w-3.5" />
                              Edit
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => setSelectedPayment(payment)} data-testid={`button-payment-slip-${payment.id}`}>
                              View Slip
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )) : (
                      <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">No payouts found in this date range</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
