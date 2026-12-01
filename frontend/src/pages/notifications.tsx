import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AlertTriangle, BellRing, Check, Clock, Plus, RotateCcw, Trash2, Users, FileText } from "lucide-react";
import { format, isPast, isToday } from "date-fns";
import { useLocation } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Reminder } from "@shared/schema";

const emptyForm = {
  title: "",
  description: "",
  remindAt: "",
  priority: "normal",
};

export default function NotificationsPage() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [showReminderForm, setShowReminderForm] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const { data: reorderAlerts = [], isLoading: loadingReorder } = useQuery<any[]>({
    queryKey: ["/api/notifications/reorder-alerts"],
    queryFn: () => apiRequest("GET", "/api/notifications/reorder-alerts").then((res) => res.json()).catch(() => []),
  });

  const { data: expiryAlerts = [], isLoading: loadingExpiry } = useQuery<any[]>({
    queryKey: ["/api/notifications/expiry-alerts"],
    queryFn: () => apiRequest("GET", "/api/notifications/expiry-alerts").then((res) => res.json()).catch(() => []),
  });

  const { data: customerBalanceReminders = [], isLoading: loadingCustomerReminders } = useQuery<any[]>({
    queryKey: ["/api/notifications/customer-balance-reminders"],
    queryFn: () => apiRequest("GET", "/api/notifications/customer-balance-reminders").then((res) => res.json()).catch(() => []),
  });

  const { data: reminders = [], isLoading: loadingReminders } = useQuery<Reminder[]>({
    queryKey: ["/api/notifications/reminders"],
    queryFn: () => apiRequest("GET", "/api/notifications/reminders").then((res) => res.json()).catch(() => []),
  });

  const refreshReminders = () => queryClient.invalidateQueries({ queryKey: ["/api/notifications/reminders"] });

  const createMutation = useMutation({
    mutationFn: async () => {
      const parsedDate = parseSafeDate(form.remindAt) || new Date();
      return (await apiRequest("POST", "/api/notifications/reminders", {
        title: form.title.trim(),
        description: form.description || null,
        remindAt: parsedDate.toISOString(),
        priority: form.priority,
      })).json();
    },
    onSuccess: () => {
      refreshReminders();
      setForm(emptyForm);
      setShowReminderForm(false);
      toast({ title: "Reminder created", description: "The reminder has been added to notifications." });
    },
    onError: (error: Error) => toast({ title: "Could not create reminder", description: error.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, isCompleted }: { id: number; isCompleted: boolean }) =>
      (await apiRequest("PATCH", `/api/notifications/reminders/${id}`, { isCompleted })).json(),
    onSuccess: refreshReminders,
    onError: (error: Error) => toast({ title: "Could not update reminder", description: error.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => (await apiRequest("DELETE", `/api/notifications/reminders/${id}`)).json(),
    onSuccess: () => {
      refreshReminders();
      toast({ title: "Reminder deleted" });
    },
    onError: (error: Error) => toast({ title: "Could not delete reminder", description: error.message, variant: "destructive" }),
  });

  function parseSafeDate(value: any): Date | null {
    if (!value) return null;
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const [year, month, day] = trimmed.split("-").map(Number);
        const d = new Date(year, month - 1, day);
        return isNaN(d.getTime()) ? null : d;
      }
    }
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }

  const safeReminders = Array.isArray(reminders) ? reminders : [];
  const safeReorderAlerts = Array.isArray(reorderAlerts) ? reorderAlerts : [];
  const safeExpiryAlerts = Array.isArray(expiryAlerts) ? expiryAlerts : [];
  const safeCustomerReminders = Array.isArray(customerBalanceReminders) ? customerBalanceReminders : [];

  const activeReminders = safeReminders.filter((reminder) => !reminder.isCompleted);
  const completedReminders = safeReminders.filter((reminder) => reminder.isCompleted);

  function reminderStatus(reminder: Reminder) {
    if (reminder.isCompleted) return <Badge variant="secondary">Completed</Badge>;
    const date = parseSafeDate(reminder.remindAt);
    if (!date) return <Badge variant="outline">Upcoming</Badge>;
    if (isPast(date)) return <Badge variant="destructive">Due</Badge>;
    if (isToday(date)) return <Badge className="bg-orange-500 text-white">Today</Badge>;
    return <Badge variant="outline">Upcoming</Badge>;
  }

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold">Notifications</h1>
          <p className="text-sm text-muted-foreground">Stock alerts, expiry alerts, and your scheduled reminders.</p>
        </div>
        <Button onClick={() => setShowReminderForm(true)} data-testid="button-add-reminder">
          <Plus className="h-4 w-4" /> Add Reminder
        </Button>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center gap-2">
          <BellRing className="h-5 w-5 text-primary" />
          <CardTitle>Reminders</CardTitle>
          <Badge variant={activeReminders.length ? "destructive" : "secondary"} className="ml-auto">{activeReminders.length}</Badge>
        </CardHeader>
        <CardContent>
          {loadingReminders ? (
            <div className="text-center py-8 text-muted-foreground">Loading reminders...</div>
          ) : safeReminders.length === 0 ? (
            <div className="rounded-lg border border-dashed py-10 text-center">
              <BellRing className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
              <p className="font-medium">No reminders yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Add a reminder for payments, orders, purchases, or any important task.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {[...activeReminders, ...completedReminders].map((reminder) => {
                const reminderDate = parseSafeDate(reminder.remindAt);
                const isOverdue = !reminder.isCompleted && reminderDate && isPast(reminderDate);

                return (
                  <div
                    key={reminder.id}
                    className={`flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center ${reminder.isCompleted ? "bg-muted/40 opacity-70" : isOverdue ? "border-destructive/40 bg-destructive/5" : ""}`}
                    data-testid={`reminder-${reminder.id}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className={`font-semibold ${reminder.isCompleted ? "line-through" : ""}`}>{reminder.title}</p>
                        {reminderStatus(reminder)}
                        {reminder.priority === "high" && <Badge variant="destructive">High Priority</Badge>}
                        {reminder.priority === "urgent" && <Badge variant="destructive">Urgent</Badge>}
                        {reminder.priority === "low" && <Badge variant="outline">Low Priority</Badge>}
                      </div>
                      {reminder.description && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{reminder.description}</p>}
                      <p className="mt-2 text-xs text-muted-foreground">
                        {reminderDate ? format(reminderDate, "dd MMM yyyy, hh:mm a") : "No date set"}
                        {reminder.createdByName ? ` • Added by ${reminder.createdByName}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => updateMutation.mutate({ id: reminder.id, isCompleted: !reminder.isCompleted })}
                        disabled={updateMutation.isPending}
                        data-testid={`button-toggle-reminder-${reminder.id}`}
                      >
                        {reminder.isCompleted ? <><RotateCcw /> Reopen</> : <><Check /> Complete</>}
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="text-destructive"
                            disabled={deleteMutation.isPending}
                            aria-label={`Delete ${reminder.title}`}
                            data-testid={`button-delete-reminder-${reminder.id}`}
                          >
                            <Trash2 />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete this reminder?</AlertDialogTitle>
                            <AlertDialogDescription>
                              “{reminder.title}” will be permanently deleted. This action cannot be undone.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel data-testid="button-cancel-delete-reminder">Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              className="border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              onClick={() => deleteMutation.mutate(reminder.id)}
                              data-testid="button-confirm-delete-reminder"
                            >
                              Delete Reminder
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center gap-2">
          <Users className="h-5 w-5 text-amber-600" />
          <CardTitle>Customer Pending Balance Reminders (7+ Days Overdue)</CardTitle>
          <Badge variant={safeCustomerReminders.length ? "destructive" : "secondary"} className="ml-auto">
            {safeCustomerReminders.length}
          </Badge>
        </CardHeader>
        <CardContent>
          {loadingCustomerReminders ? (
            <div className="text-center py-6 text-muted-foreground">Loading customer reminders...</div>
          ) : safeCustomerReminders.length === 0 ? (
            <div className="rounded-lg border border-dashed py-8 text-center text-muted-foreground">
              No customer balance reminders. All customers with pending balances have visited within the last 7 days.
            </div>
          ) : (
            <div className="space-y-3">
              {safeCustomerReminders.map((reminder) => (
                <div
                  key={reminder.customerId}
                  className="flex flex-col gap-3 rounded-lg border border-amber-200/60 bg-amber-50/40 p-4 dark:border-amber-900/40 dark:bg-amber-950/20 sm:flex-row sm:items-center justify-between"
                  data-testid={`customer-balance-reminder-${reminder.customerId}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-base">{reminder.customerName}</span>
                      <Badge variant="destructive" className="font-mono">
                        Rs. {Number(reminder.pendingBalance).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </Badge>
                      <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
                        {reminder.daysSinceLastVisit} days since last visit
                      </Badge>
                    </div>
                    {reminder.customerPhone && (
                      <p className="mt-1 text-xs text-muted-foreground">Phone: {reminder.customerPhone}</p>
                    )}
                    <p className="mt-1 text-sm text-muted-foreground">
                      Last visit / sale: <span className="font-medium text-foreground">{reminder.lastVisitFormatted || reminder.lastVisit}</span>
                    </p>
                  </div>
                  <div className="shrink-0 flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => setLocation(`/customers?statementCustomerId=${reminder.customerId}`)}
                      data-testid={`button-view-statement-${reminder.customerId}`}
                    >
                      <FileText className="h-4 w-4" />
                      View Statement
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-orange-500" />
            <CardTitle>Reorder Level Alerts</CardTitle>
            <Badge variant={safeReorderAlerts.length ? "destructive" : "secondary"} className="ml-auto">{safeReorderAlerts.length}</Badge>
          </CardHeader>
          <CardContent>
            {loadingReorder ? (
              <div className="text-center py-4 text-muted-foreground">Loading...</div>
            ) : safeReorderAlerts.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">No items below reorder level</div>
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Item Name</TableHead><TableHead className="text-right">Current Stock</TableHead><TableHead className="text-right">Reorder Level</TableHead></TableRow></TableHeader>
                <TableBody>
                  {safeReorderAlerts.map((item: any) => {
                    const stock = item.stock ?? item.quantity ?? 0;
                    const reorderLevel = item.reorder_level ?? item.reorderLevel ?? 0;
                    const unit = item.secondary_unit || item.secondaryUnit || item.primary_unit || "units";
                    return (
                      <TableRow key={item.id}>
                        <TableCell className="font-medium">
                          <div>{item.name || item.itemName}</div>
                          {(item.nameUrdu || item.name_urdu) && (
                            <div className="text-xs font-urdu text-primary font-semibold" dir="rtl">{item.nameUrdu || item.name_urdu}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-right"><Badge variant="destructive">{stock} {unit}</Badge></TableCell>
                        <TableCell className="text-right">{reorderLevel} {unit}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center gap-2">
            <Clock className="h-5 w-5 text-red-500" />
            <CardTitle>Expiring Items (Next 30 Days)</CardTitle>
            <Badge variant={safeExpiryAlerts.length ? "destructive" : "secondary"} className="ml-auto">{safeExpiryAlerts.length}</Badge>
          </CardHeader>
          <CardContent>
            {loadingExpiry ? (
              <div className="text-center py-4 text-muted-foreground">Loading...</div>
            ) : safeExpiryAlerts.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">No items expiring soon</div>
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Item Name</TableHead><TableHead className="text-right">Stock</TableHead><TableHead className="text-right">Expiry Date</TableHead></TableRow></TableHeader>
                <TableBody>
                  {safeExpiryAlerts.map((item: any) => {
                    const expiryDate = parseSafeDate(item.expiry_date || item.expiryDate);
                    const isExpired = expiryDate ? expiryDate < new Date() : Boolean(item.isExpired || item.is_expired);
                    const itemName = item.name || item.itemName || item.item_name || "Unknown Item";
                    const stockVal = item.stock ?? item.quantity ?? 0;
                    const unitVal = item.secondary_unit || item.secondaryUnit || "units";

                    return (
                      <TableRow key={item.id}>
                        <TableCell className="font-medium">
                          <div>{itemName}</div>
                          {(item.nameUrdu || item.name_urdu) && (
                            <div className="text-xs font-urdu text-primary font-semibold" dir="rtl">{item.nameUrdu || item.name_urdu}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">{stockVal} {unitVal}</TableCell>
                        <TableCell className="text-right">
                          <Badge variant={isExpired ? "destructive" : "outline"}>
                            {expiryDate ? format(expiryDate, "dd MMM yyyy") : "N/A"}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={showReminderForm} onOpenChange={setShowReminderForm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Reminder</DialogTitle>
            <DialogDescription>Choose when this reminder should appear across the POS.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!form.title.trim() || !form.remindAt) {
                toast({ title: "Title and date/time are required", variant: "destructive" });
                return;
              }
              createMutation.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="reminder-title">Title</Label>
              <Input id="reminder-title" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} maxLength={160} placeholder="e.g. Call vendor for flour delivery" autoFocus data-testid="input-reminder-title" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reminder-description">Details</Label>
              <Textarea id="reminder-description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} maxLength={1000} placeholder="Optional reminder details..." />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="reminder-at">Date & Time</Label>
                <Input id="reminder-at" type="datetime-local" value={form.remindAt} onChange={(event) => setForm({ ...form, remindAt: event.target.value })} data-testid="input-reminder-at" />
              </div>
              <div className="space-y-2">
                <Label>Priority</Label>
                <Select value={form.priority} onValueChange={(priority) => setForm({ ...form, priority })}>
                  <SelectTrigger data-testid="select-reminder-priority"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="normal">Normal</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowReminderForm(false)}>Cancel</Button>
              <Button type="submit" disabled={createMutation.isPending} data-testid="button-save-reminder">
                {createMutation.isPending ? "Saving..." : "Save Reminder"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}