import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@shared/routes";
import { queryClient } from "@/lib/queryClient";
import { ArrowDownLeft, ArrowUpRight, Search, Wallet } from "lucide-react";
import { type Customer, type Vendor } from "@shared/schema";

export default function FinancePage() {
  const today = new Date();
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
  const todayString = today.toISOString().slice(0, 10);
  const [receiveCustomerId, setReceiveCustomerId] = useState("");
  const [receiveSearch, setReceiveSearch] = useState("");
  const [showReceiveResults, setShowReceiveResults] = useState(false);
  const [receiveAmount, setReceiveAmount] = useState("");
  const [receivePaymentMethod, setReceivePaymentMethod] = useState("cash");

  const [paymentVendorId, setPaymentVendorId] = useState("");
  const [paymentSearch, setPaymentSearch] = useState("");
  const [showPaymentResults, setShowPaymentResults] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentPaymentMethod, setPaymentPaymentMethod] = useState("cash");
  const [receivedStartDate, setReceivedStartDate] = useState(monthStart);
  const [receivedEndDate, setReceivedEndDate] = useState(todayString);
  const [receivedName, setReceivedName] = useState("");
  const [showReceivedNameResults, setShowReceivedNameResults] = useState(false);
  const [paymentStartDate, setPaymentStartDate] = useState(monthStart);
  const [paymentEndDate, setPaymentEndDate] = useState(todayString);
  const [paymentName, setPaymentName] = useState("");
  const [showPaymentNameResults, setShowPaymentNameResults] = useState(false);

  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: [api.customers.list.path],
    queryFn: () => fetch(api.customers.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });
  const { data: vendors = [] } = useQuery<Vendor[]>({
    queryKey: [api.vendors.list.path],
    queryFn: () => fetch(api.vendors.list.path).then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });
  const { data: receivedHistoryResponse = [] } = useQuery<any[]>({
    queryKey: ["/api/finance/payment-history", "received", receivedStartDate, receivedEndDate, receivedName],
    queryFn: () => fetch(`/api/finance/payment-history?type=received&startDate=${receivedStartDate}&endDate=${receivedEndDate}&name=${encodeURIComponent(receivedName)}`).then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });
  const { data: paymentHistoryResponse = [] } = useQuery<any[]>({
    queryKey: ["/api/finance/payment-history", "payment", paymentStartDate, paymentEndDate, paymentName],
    queryFn: () => fetch(`/api/finance/payment-history?type=payment&startDate=${paymentStartDate}&endDate=${paymentEndDate}&name=${encodeURIComponent(paymentName)}`).then(async (r) => { if (!r.ok) return []; return r.json(); }),
  });
  const receivedHistory = Array.isArray(receivedHistoryResponse) ? receivedHistoryResponse : [];
  const paymentHistory = Array.isArray(paymentHistoryResponse) ? paymentHistoryResponse : [];

  const receiveMutation = useMutation({
    mutationFn: (data: any) => fetch("/api/finance/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityType: "customer", entityId: data.id, amount: Number(data.amount), paymentMethod: data.paymentMethod }),
    }).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.customers.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/payment-history"] });
      alert("Payment Received!");
      setReceiveAmount("");
    },
  });

  const paymentMutation = useMutation({
    mutationFn: (data: any) => fetch("/api/finance/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityType: "vendor", entityId: data.id, amount: Number(data.amount), paymentMethod: data.paymentMethod }),
    }).then(async (r) => { if (!r.ok) return []; return r.json(); }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.vendors.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/payment-history"] });
      alert("Payment Made!");
      setPaymentAmount("");
    },
  });

  const selectedCustomer = customers.find(c => c.id.toString() === receiveCustomerId);
  const selectedVendor = vendors.find(v => v.id.toString() === paymentVendorId);

  const filteredCustomers = customers.filter(customer =>
    customer.name.toLowerCase().includes(receiveSearch.toLowerCase()) ||
    (customer.phone || "").toLowerCase().includes(receiveSearch.toLowerCase())
  );
  const filteredVendors = vendors.filter(vendor =>
    vendor.name.toLowerCase().includes(paymentSearch.toLowerCase()) ||
    (vendor.contact || "").toLowerCase().includes(paymentSearch.toLowerCase())
  );
  const filteredReceivedNames = customers.filter(customer =>
    customer.name.toLowerCase().includes(receivedName.toLowerCase()) ||
    (customer.phone || "").toLowerCase().includes(receivedName.toLowerCase())
  );
  const filteredPaymentNames = vendors.filter(vendor =>
    vendor.name.toLowerCase().includes(paymentName.toLowerCase()) ||
    (vendor.contact || "").toLowerCase().includes(paymentName.toLowerCase())
  );

  const handleReceive = () => {
    if (!selectedCustomer || !receiveAmount) return;
    receiveMutation.mutate({ id: selectedCustomer.id, amount: receiveAmount, paymentMethod: receivePaymentMethod });
  };

  const handlePayment = () => {
    if (!selectedVendor || !paymentAmount) return;
    paymentMutation.mutate({ id: selectedVendor.id, amount: paymentAmount, paymentMethod: paymentPaymentMethod });
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4 sm:p-6 space-y-6">
      <h1 className="text-3xl font-bold">Finance Management</h1>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        <Card className="border-green-200">
          <CardHeader className="bg-green-50/70 border-b border-green-100">
            <CardTitle className="flex items-center gap-2 text-green-700">
              <ArrowDownLeft className="h-6 w-6" />
              Receive Slab (Customers)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-6">
            <div className="space-y-2">
              <Label>Search Customer</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={receiveSearch}
                  placeholder="Search customer by name or phone..."
                  className="pl-9"
                  onFocus={() => setShowReceiveResults(true)}
                  onChange={(e) => {
                    setReceiveSearch(e.target.value);
                    setReceiveCustomerId("");
                    setShowReceiveResults(true);
                  }}
                   onBlur={() => setTimeout(() => setShowReceiveResults(false), 300)}
                  data-testid="input-search-receive-customer"
                />
                 {showReceiveResults && (
                   <div className="absolute left-0 right-0 top-full z-[100] mt-1 max-h-60 overflow-y-auto rounded-md border bg-background shadow-xl">
                     {filteredCustomers.length > 0 ? filteredCustomers.map(customer => (
                      <button
                        type="button"
                        key={customer.id}
                        className="w-full border-b p-3 text-left last:border-0 hover:bg-accent"
                         onPointerDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setReceiveCustomerId(customer.id.toString());
                          setReceiveSearch(customer.name);
                          setShowReceiveResults(false);
                        }}
                      >
                        <div className="font-medium">{customer.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {customer.phone || "No phone"} · Balance: Rs. {Number(customer.pendingBalance).toFixed(2)}
                        </div>
                      </button>
                     )) : (
                       <div className="p-3 text-sm text-muted-foreground">No customers found</div>
                     )}
                  </div>
                )}
              </div>
            </div>

            {selectedCustomer && (
              <div className="rounded-md border border-green-200 bg-green-50/50 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{selectedCustomer.name}</span>
                  <span className="text-sm text-muted-foreground">
                    Balance: Rs. {Number(selectedCustomer.pendingBalance).toFixed(2)}
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label>Payment Method</Label>
              <Select value={receivePaymentMethod} onValueChange={setReceivePaymentMethod}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="bank">Bank Transfer</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Amount to Receive</Label>
              <Input type="number" min="0" value={receiveAmount} onChange={(e) => setReceiveAmount(e.target.value)} placeholder="0.00" />
            </div>

            {selectedCustomer && (
              <div className="rounded-md bg-muted/50 p-3 text-sm">
                <div className="flex justify-between">
                  <span>Remaining Balance</span>
                  <span className="font-bold text-primary">
                    Rs. {Math.max(0, Number(selectedCustomer.pendingBalance) - (Number(receiveAmount) || 0)).toFixed(2)}
                  </span>
                </div>
              </div>
            )}

            <Button
              className="w-full h-12 text-lg bg-green-600 hover:bg-green-700"
              onClick={handleReceive}
              disabled={!selectedCustomer || !receiveAmount || receiveMutation.isPending}
              data-testid="button-confirm-receive"
            >
              Confirm Receipt
            </Button>
          </CardContent>
        </Card>

        <Card className="border-blue-200">
          <CardHeader className="bg-blue-50/70 border-b border-blue-100">
            <CardTitle className="flex items-center gap-2 text-blue-700">
              <ArrowUpRight className="h-6 w-6" />
              Pay Slab (Vendors)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-6">
            <div className="space-y-2">
              <Label>Search Vendor</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={paymentSearch}
                  placeholder="Search vendor by name or contact..."
                  className="pl-9"
                  onFocus={() => setShowPaymentResults(true)}
                  onChange={(e) => {
                    setPaymentSearch(e.target.value);
                    setPaymentVendorId("");
                    setShowPaymentResults(true);
                  }}
                   onBlur={() => setTimeout(() => setShowPaymentResults(false), 300)}
                  data-testid="input-search-pay-vendor"
                />
                 {showPaymentResults && (
                   <div className="absolute left-0 right-0 top-full z-[100] mt-1 max-h-60 overflow-y-auto rounded-md border bg-background shadow-xl">
                     {filteredVendors.length > 0 ? filteredVendors.map(vendor => (
                      <button
                        type="button"
                        key={vendor.id}
                        className="w-full border-b p-3 text-left last:border-0 hover:bg-accent"
                         onPointerDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setPaymentVendorId(vendor.id.toString());
                          setPaymentSearch(vendor.name);
                          setShowPaymentResults(false);
                        }}
                      >
                        <div className="font-medium">{vendor.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {vendor.contact || "No contact"} · Balance: Rs. {Number(vendor.pendingBalance).toFixed(2)}
                        </div>
                      </button>
                     )) : (
                       <div className="p-3 text-sm text-muted-foreground">No vendors found</div>
                     )}
                  </div>
                )}
              </div>
            </div>

            {selectedVendor && (
              <div className="rounded-md border border-blue-200 bg-blue-50/50 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{selectedVendor.name}</span>
                  <span className="text-sm text-muted-foreground">
                    Balance: Rs. {Number(selectedVendor.pendingBalance).toFixed(2)}
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label>Payment Method</Label>
              <Select value={paymentPaymentMethod} onValueChange={setPaymentPaymentMethod}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="bank">Bank Transfer</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Amount to Pay</Label>
              <Input type="number" min="0" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} placeholder="0.00" />
            </div>

            {selectedVendor && (
              <div className="rounded-md bg-muted/50 p-3 text-sm">
                <div className="flex justify-between">
                  <span>Remaining Balance</span>
                  <span className="font-bold text-primary">
                    Rs. {Math.max(0, Number(selectedVendor.pendingBalance) - (Number(paymentAmount) || 0)).toFixed(2)}
                  </span>
                </div>
              </div>
            )}

            <Button
              className="w-full h-12 text-lg bg-blue-600 hover:bg-blue-700"
              onClick={handlePayment}
              disabled={!selectedVendor || !paymentAmount || paymentMutation.isPending}
              data-testid="button-confirm-payment"
            >
              Confirm Payment
            </Button>
          </CardContent>
        </Card>
      </div>

      {(selectedCustomer || selectedVendor) && (
        <Card className="bg-primary/5 border-primary/20">
          <CardHeader><CardTitle>Account Summary</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {selectedCustomer && (
              <div className="rounded-md bg-background p-4">
                <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><Wallet className="h-4 w-4" /> Customer Receive</p>
                <div className="flex justify-between text-sm"><span>Name:</span><span className="font-medium">{selectedCustomer.name}</span></div>
                <div className="flex justify-between text-sm"><span>Method:</span><span className="font-medium uppercase">{receivePaymentMethod}</span></div>
                <div className="flex justify-between text-sm"><span>Received:</span><span className="font-medium">Rs. {Number(receiveAmount || 0).toFixed(2)}</span></div>
              </div>
            )}
            {selectedVendor && (
              <div className="rounded-md bg-background p-4">
                <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><Wallet className="h-4 w-4" /> Vendor Payment</p>
                <div className="flex justify-between text-sm"><span>Name:</span><span className="font-medium">{selectedVendor.name}</span></div>
                <div className="flex justify-between text-sm"><span>Method:</span><span className="font-medium uppercase">{paymentPaymentMethod}</span></div>
                <div className="flex justify-between text-sm"><span>Paid:</span><span className="font-medium">Rs. {Number(paymentAmount || 0).toFixed(2)}</span></div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-green-700">Received History</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="relative md:col-span-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={receivedName}
                  onChange={(e) => setReceivedName(e.target.value)}
                  onFocus={() => setShowReceivedNameResults(true)}
                  onBlur={() => setTimeout(() => setShowReceivedNameResults(false), 300)}
                  placeholder="Search customer name..."
                  className="pl-9"
                  data-testid="input-filter-received-name"
                />
                {showReceivedNameResults && (
                  <div className="absolute left-0 right-0 top-full z-[100] mt-1 max-h-60 overflow-y-auto rounded-md border bg-background shadow-xl">
                    {filteredReceivedNames.length > 0 ? filteredReceivedNames.map(customer => (
                      <button
                        type="button"
                        key={customer.id}
                        className="w-full border-b p-3 text-left last:border-0 hover:bg-accent"
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setReceivedName(customer.name);
                          setShowReceivedNameResults(false);
                        }}
                      >
                        <div className="font-medium">{customer.name}</div>
                        <div className="text-xs text-muted-foreground">{customer.phone || "No phone"}</div>
                      </button>
                    )) : (
                      <div className="p-3 text-sm text-muted-foreground">No customers found</div>
                    )}
                  </div>
                )}
              </div>
              <Input type="date" value={receivedStartDate} onChange={(e) => setReceivedStartDate(e.target.value)} aria-label="Received history start date" />
              <Input type="date" value={receivedEndDate} onChange={(e) => setReceivedEndDate(e.target.value)} aria-label="Received history end date" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-left"><th className="p-2">Date</th><th className="p-2">Customer</th><th className="p-2">Method</th><th className="p-2 text-right">Amount</th></tr></thead>
                <tbody>
                  {receivedHistory.length === 0 ? (
                    <tr><td colSpan={4} className="p-4 text-center text-muted-foreground">No received payments found</td></tr>
                  ) : receivedHistory.map((entry: any) => (
                    <tr key={entry.id} className="border-b last:border-0">
                      <td className="p-2 whitespace-nowrap">{new Date(entry.isoDate || entry.date).toLocaleDateString()}</td>
                      <td className="p-2">{entry.name || entry.entityName || "Unknown customer"}</td>
                      <td className="p-2 capitalize">{entry.accountType === "bank" ? "Bank" : "Cash"}</td>
                      <td className="p-2 text-right font-medium text-green-600">Rs. {Number(entry.amount).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-blue-700">Payment History</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="relative md:col-span-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={paymentName}
                  onChange={(e) => setPaymentName(e.target.value)}
                  onFocus={() => setShowPaymentNameResults(true)}
                  onBlur={() => setTimeout(() => setShowPaymentNameResults(false), 300)}
                  placeholder="Search vendor name..."
                  className="pl-9"
                  data-testid="input-filter-payment-name"
                />
                {showPaymentNameResults && (
                  <div className="absolute left-0 right-0 top-full z-[100] mt-1 max-h-60 overflow-y-auto rounded-md border bg-background shadow-xl">
                    {filteredPaymentNames.length > 0 ? filteredPaymentNames.map(vendor => (
                      <button
                        type="button"
                        key={vendor.id}
                        className="w-full border-b p-3 text-left last:border-0 hover:bg-accent"
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setPaymentName(vendor.name);
                          setShowPaymentNameResults(false);
                        }}
                      >
                        <div className="font-medium">{vendor.name}</div>
                        <div className="text-xs text-muted-foreground">{vendor.contact || "No contact"}</div>
                      </button>
                    )) : (
                      <div className="p-3 text-sm text-muted-foreground">No vendors found</div>
                    )}
                  </div>
                )}
              </div>
              <Input type="date" value={paymentStartDate} onChange={(e) => setPaymentStartDate(e.target.value)} aria-label="Payment history start date" />
              <Input type="date" value={paymentEndDate} onChange={(e) => setPaymentEndDate(e.target.value)} aria-label="Payment history end date" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-left"><th className="p-2">Date</th><th className="p-2">Vendor</th><th className="p-2">Method</th><th className="p-2 text-right">Amount</th></tr></thead>
                <tbody>
                  {paymentHistory.length === 0 ? (
                    <tr><td colSpan={4} className="p-4 text-center text-muted-foreground">No vendor payments found</td></tr>
                  ) : paymentHistory.map((entry: any) => (
                    <tr key={entry.id} className="border-b last:border-0">
                      <td className="p-2 whitespace-nowrap">{new Date(entry.isoDate || entry.date).toLocaleDateString()}</td>
                      <td className="p-2">{entry.name || entry.entityName || "Unknown vendor"}</td>
                      <td className="p-2 capitalize">{entry.accountType === "bank" ? "Bank" : "Cash"}</td>
                      <td className="p-2 text-right font-medium text-blue-600">Rs. {Number(entry.amount).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
