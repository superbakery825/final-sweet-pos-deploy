import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Building2,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  Landmark,
  Printer,
  RefreshCw,
  WalletCards,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type CashbookReport } from "@shared/routes";
import { apiRequest } from "@/lib/queryClient";

type MoneySplit = CashbookReport["dailyOutflows"]["expenses"];

const money = (value: number | null | undefined) =>
  `Rs. ${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const amount = (value: number | null | undefined) => Number(value || 0);
const localDate = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

function Metric({ label, value, note, tone = "neutral", icon: Icon }: {
  label: string; value: number; note: string; tone?: "neutral" | "cash" | "bank" | "warning"; icon: typeof WalletCards;
}) {
  const colors = {
    neutral: "border-slate-200 bg-white",
    cash: "border-amber-200 bg-amber-50/60",
    bank: "border-sky-200 bg-sky-50/60",
    warning: "border-rose-200 bg-rose-50/60",
  };
  const iconColors = { neutral: "text-slate-500", cash: "text-amber-700", bank: "text-sky-700", warning: "text-rose-700" };
  return (
    <Card className={`transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${colors[tone]}`}>
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.13em] text-muted-foreground">{label}</p>
          <p className={`mt-2 truncate text-xl font-bold tracking-tight ${tone === "warning" ? "text-rose-700" : "text-slate-900"}`}>{money(value)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{note}</p>
        </div>
        <Icon className={`mt-1 h-5 w-5 shrink-0 ${iconColors[tone]}`} />
      </CardContent>
    </Card>
  );
}

function SplitLine({ label, split, emphasize = false }: { label: string; split: MoneySplit; emphasize?: boolean }) {
  return (
    <div className={`grid grid-cols-[minmax(150px,1fr)_80px_80px_80px] items-center gap-2 border-b border-slate-100 py-3 last:border-0 ${emphasize ? "font-semibold" : ""}`}>
      <span className="text-sm text-slate-700">{label}</span>
      <span className="w-20 whitespace-nowrap text-right text-xs tabular-nums sm:text-sm">{money(split.cash)}</span>
      <span className="w-20 whitespace-nowrap text-right text-xs tabular-nums sm:text-sm">{money(split.bank)}</span>
      <span className="w-20 whitespace-nowrap text-right text-xs tabular-nums sm:text-sm">{money(split.total)}</span>
    </div>
  );
}

function SectionTitle({ eyebrow, title, icon: Icon }: { eyebrow: string; title: string; icon: typeof WalletCards }) {
  return (
    <CardHeader className="border-b border-slate-100 pb-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
        <Icon className="h-4 w-4 text-teal-700" /> {eyebrow}
      </div>
      <CardTitle className="mt-1 text-lg text-slate-900">{title}</CardTitle>
    </CardHeader>
  );
}

export default function Cashbook() {
  const [date, setDate] = useState(localDate);
  const query = useQuery<CashbookReport>({
    queryKey: [api.reports.cashbook.path, date],
    queryFn: async () => {
      const response = await apiRequest("GET", `${api.reports.cashbook.path}?date=${encodeURIComponent(date)}`);
      const data = await response.json();
      return api.reports.cashbook.responses[200].parse(data);
    },
    enabled: Boolean(date),
  });
  const report = query.data;
  const displayDate = useMemo(() => {
    try { return format(parseISO(report?.selectedDate || date), "EEEE, dd MMMM yyyy"); } catch { return date; }
  }, [date, report?.selectedDate]);
  const collections = report?.collections ?? {
    cashSales: 0, bankSales: 0, cashCustomerReceipts: 0, bankCustomerReceipts: 0,
    cashTotal: 0, bankTotal: 0, total: 0,
  };
  const outflows = report?.dailyOutflows ?? {
    expenses: { total: 0, cash: 0, bank: 0 },
    vendorPayments: { total: 0, cash: 0, bank: 0 },
    employeePayments: { total: 0, cash: 0, bank: 0 },
  };
  const hasBank = Boolean(report && (
    report.bankAccounts.length > 0
    || report.unassignedBankBalance !== 0
    || report.unassignedBankCollections !== 0
  ));
  const hasUnassignedBankActivity = Boolean(report && (
    report.unassignedBankBalance !== 0 || report.unassignedBankCollections !== 0
  ));
  const cashPosition = amount(report?.netCashInHand);
  const isNegative = cashPosition < 0;

  return (
    <div className="min-h-full bg-[#f5f7f5] p-4 text-slate-900 sm:p-6 lg:p-8">
      <style>{`
        @media print {
          body { background: white !important; }
          .cashbook-shell { padding: 0 !important; background: white !important; }
          .cashbook-no-print { display: none !important; }
          .cashbook-card { box-shadow: none !important; break-inside: avoid; }
          .cashbook-grid { display: grid !important; }
        }
      `}</style>
      <div className="cashbook-shell mx-auto max-w-[1480px] space-y-5">
        <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-700">Daily close desk</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-950">Cashbook</h1>
            <p className="mt-1 max-w-xl text-sm text-slate-600">Make today’s money add up — cash on hand, bank funds, and every source in one view.</p>
          </div>
          <div className="cashbook-no-print flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="grid gap-1.5">
              <Label htmlFor="cashbook-date" className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Business date</Label>
              <div className="relative">
                <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-teal-700" />
                <Input id="cashbook-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} className="w-44 pl-9" />
              </div>
            </div>
            <Button variant="outline" size="icon" title="Refresh cashbook" onClick={() => query.refetch()} disabled={query.isFetching}><RefreshCw className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} /></Button>
            <Button variant="outline" className="gap-2" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</Button>
          </div>
        </header>

        <div className="flex items-center justify-between">
          <div><p className="text-sm font-semibold text-slate-800">{displayDate}</p><p className="text-xs text-slate-500">Reconciliation snapshot</p></div>
          {report && <div className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${isNegative ? "border-rose-200 bg-rose-50 text-rose-700" : "border-teal-200 bg-teal-50 text-teal-800"}`}>
            {isNegative ? <AlertCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />} {isNegative ? "Cash shortfall to review" : "Cash position accounted for"}
          </div>}
        </div>

        {query.isLoading ? (
          <div className="space-y-5" aria-label="Loading cashbook">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((item) => <div key={item} className="h-28 animate-pulse rounded-xl bg-slate-200/70" />)}</div>
            <div className="grid gap-5 lg:grid-cols-2"><div className="h-80 animate-pulse rounded-xl bg-slate-200/70" /><div className="h-80 animate-pulse rounded-xl bg-slate-200/70" /></div>
          </div>
        ) : query.isError ? (
          <Card className="cashbook-card border-rose-200 bg-rose-50/60"><CardContent className="flex flex-col items-center justify-center gap-3 p-12 text-center"><AlertCircle className="h-9 w-9 text-rose-600" /><h2 className="font-semibold text-rose-900">Cashbook unavailable</h2><p className="max-w-md text-sm text-rose-800">We could not retrieve the figures for {displayDate}. Check the connection and try again.</p><Button variant="outline" onClick={() => query.refetch()} className="border-rose-300 bg-white">Try again</Button></CardContent></Card>
        ) : !report ? (
          <Card className="cashbook-card border-dashed"><CardContent className="flex flex-col items-center justify-center gap-3 p-14 text-center"><WalletCards className="h-9 w-9 text-slate-400" /><h2 className="font-semibold">No cashbook for this date</h2><p className="max-w-md text-sm text-muted-foreground">There is no reconciliation snapshot to show yet. Try another business date.</p></CardContent></Card>
        ) : (
          <>
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Metric label="Cash in hand" value={report.netCashInHand} note="Cash collected less cash paid out" tone={isNegative ? "warning" : "cash"} icon={Banknote} />
              <Metric label="Bank movement" value={report.totalBankBalance} note={hasBank ? `${report.bankAccounts.length} account${report.bankAccounts.length === 1 ? "" : "s"}${hasUnassignedBankActivity ? " + unassigned" : ""}` : "No bank activity recorded"} tone="bank" icon={Landmark} />
              <Metric label="Combined position" value={report.combinedFunds} note="Cash and bank movement" icon={CircleDollarSign} />
              <Metric label="Today’s collections" value={report.collections.total} note={`${money(report.collections.cashTotal)} cash · ${money(report.collections.bankTotal)} bank`} icon={ArrowDownRight} />
            </section>

            <div className="cashbook-grid grid gap-5 2xl:grid-cols-2">
              <Card className="cashbook-card overflow-hidden border-slate-200 shadow-sm">
                <SectionTitle eyebrow="Money in" title="Collections by source" icon={ArrowDownRight} />
                <CardContent className="p-4">
                  <div className="overflow-x-auto">
                    <div className="min-w-[430px]">
                      <div className="mb-1 grid grid-cols-[minmax(150px,1fr)_80px_80px_80px] gap-2 border-b border-slate-200 pb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500"><span>Source</span><span className="w-20 text-right">Cash</span><span className="w-20 text-right">Bank</span><span className="w-20 text-right">Total</span></div>
                      <SplitLine label="Sales" split={{ total: collections.cashSales + collections.bankSales, cash: collections.cashSales, bank: collections.bankSales }} />
                      <SplitLine label="Customer receipts" split={{ total: collections.cashCustomerReceipts + collections.bankCustomerReceipts, cash: collections.cashCustomerReceipts, bank: collections.bankCustomerReceipts }} />
                      <SplitLine label="Total collections" emphasize split={{ total: collections.total, cash: collections.cashTotal, bank: collections.bankTotal }} />
                    </div>
                  </div>
                  <div className="mt-4 grid gap-2 border-t border-slate-200 pt-4 sm:grid-cols-2"><div className="rounded-lg bg-amber-50 p-3"><p className="text-xs font-semibold text-amber-800">Physical cash collected</p><p className="mt-1 text-lg font-bold text-amber-900">{money(collections.cashTotal)}</p></div><div className="rounded-lg bg-sky-50 p-3"><p className="text-xs font-semibold text-sky-800">Bank collected</p><p className="mt-1 text-lg font-bold text-sky-900">{money(collections.bankTotal)}</p></div></div>
                </CardContent>
              </Card>

              <Card className="cashbook-card overflow-hidden border-slate-200 shadow-sm">
                <SectionTitle eyebrow="Money out" title="Today’s outflows" icon={ArrowUpRight} />
                <CardContent className="p-4">
                  <div className="overflow-x-auto">
                    <div className="min-w-[430px]">
                      <div className="mb-1 grid grid-cols-[minmax(150px,1fr)_80px_80px_80px] gap-2 border-b border-slate-200 pb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500"><span>Source</span><span className="w-20 text-right">Cash</span><span className="w-20 text-right">Bank</span><span className="w-20 text-right">Total</span></div>
                      <SplitLine label="Expenses" split={outflows.expenses} />
                      <SplitLine label="Purchases & vendor payments" split={outflows.vendorPayments} />
                      <SplitLine label="Employee payments" split={outflows.employeePayments} />
                      <SplitLine label="Total outflows" emphasize split={{
                        total: report.dailyOutflowTotal,
                        cash: outflows.expenses.cash + outflows.vendorPayments.cash + outflows.employeePayments.cash,
                        bank: outflows.expenses.bank + outflows.vendorPayments.bank + outflows.employeePayments.bank,
                      }} />
                    </div>
                  </div>
                  <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="text-xs font-semibold text-slate-500">Cash leaving the till</p><p className="mt-1 text-lg font-bold text-slate-900">{money(report.dailyCashOutflow)}</p></div>
                </CardContent>
              </Card>
            </div>

            <div className="cashbook-grid grid gap-5 lg:grid-cols-2">
              <Card className="cashbook-card border-slate-200 shadow-sm">
                <SectionTitle eyebrow="Reconciliation" title="Closing cash" icon={WalletCards} />
                <CardContent className="space-y-3 p-5">
                   <div className="flex justify-between text-sm"><span className="text-slate-600">Opening cash balance</span><span className="font-medium tabular-nums text-slate-700">{money(report.openingBalance.cash)}{!report.openingBalance.hasSnapshot ? " (no saved snapshot)" : ""}</span></div>
                  <div className="flex justify-between text-sm"><span className="text-slate-600">Cash sales</span><span className="font-medium tabular-nums text-teal-700">+ {money(report.openingCash.sales)}</span></div>
                  <div className="flex justify-between text-sm"><span className="text-slate-600">Cash customer receipts</span><span className="font-medium tabular-nums text-teal-700">+ {money(report.openingCash.customerReceipts)}</span></div>
                  <div className="flex justify-between text-sm"><span className="text-slate-600">Cash paid out today</span><span className="font-medium tabular-nums text-rose-700">− {money(report.dailyCashOutflow)}</span></div>
                  <div className={`mt-3 flex items-end justify-between border-t-2 pt-4 ${isNegative ? "border-rose-200" : "border-teal-200"}`}><span className="font-semibold">Expected cash in hand</span><span className={`text-2xl font-bold tabular-nums ${isNegative ? "text-rose-700" : "text-teal-800"}`}>{money(report.netCashInHand)}</span></div>
                </CardContent>
              </Card>
              <Card className="cashbook-card border-slate-200 shadow-sm">
                <SectionTitle eyebrow="Bank view" title="Accounts and collections" icon={Building2} />
                <CardContent className="p-0">
                  {!hasBank ? <div className="flex flex-col items-center justify-center gap-2 p-10 text-center"><Landmark className="h-8 w-8 text-slate-300" /><p className="font-medium text-slate-700">No bank activity recorded</p><p className="text-xs text-muted-foreground">Bank collections and movement will appear here when an account is used.</p></div> : <div className="divide-y divide-slate-100">{report.bankAccounts.map((account) => {
                    const collected = report.bankCollections.find((row) => row.id === account.id)?.amount ?? 0;
                    return <div key={account.id} className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-sky-50/50"><div><p className="text-sm font-semibold">{account.name}</p><p className="text-xs text-muted-foreground">{account.accountNumber || "Account number not provided"} · Collected {money(collected)}</p></div><div className="text-right"><p className="font-semibold tabular-nums text-sky-800">{money(account.balance)}</p><p className="text-[11px] text-muted-foreground">Net day movement</p></div></div>;
                  })}{hasUnassignedBankActivity && <div className="flex items-center justify-between gap-3 bg-amber-50/60 px-5 py-3"><div><p className="text-sm font-semibold text-amber-900">Unassigned bank activity</p><p className="text-xs text-amber-800">No bank account selected · Collected {money(report.unassignedBankCollections)}</p></div><div className="text-right"><p className="font-semibold tabular-nums text-amber-900">{money(report.unassignedBankBalance)}</p><p className="text-[11px] text-amber-800">Net day movement</p></div></div>}</div>}
                </CardContent>
              </Card>
            </div>

            <Card className="cashbook-card border-slate-200 bg-slate-900 text-slate-100 shadow-sm">
              <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-300">End of day signal</p><p className="mt-1 text-lg font-semibold">Funds across the business</p><p className="mt-1 text-sm text-slate-400">Daily net position across cash and bank.</p></div><p className="text-3xl font-bold tracking-tight text-white tabular-nums">{money(report.combinedFunds)}</p></CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}