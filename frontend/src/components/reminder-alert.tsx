import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlarmClock, BellRing, CheckCircle2 } from "lucide-react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import type { Reminder } from "@shared/schema";

const snoozeOptions = [
  { value: "5", label: "5 minutes" },
  { value: "10", label: "10 minutes" },
  { value: "15", label: "15 minutes" },
  { value: "30", label: "30 minutes" },
  { value: "60", label: "1 hour" },
];

export function ReminderAlert() {
  const { user, hasPermission } = useAuth();
  const { toast } = useToast();
  const [snoozeMinutes, setSnoozeMinutes] = useState("10");
  const [now, setNow] = useState(Date.now());
  const canViewReminders = Boolean(user && hasPermission("notifications"));

  const { data: reminders = [] } = useQuery<Reminder[]>({
    queryKey: ["/api/notifications/reminders"],
    enabled: canViewReminders,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });

  const dueReminder = useMemo(() => {
    return reminders.find((reminder) => !reminder.isCompleted && new Date(reminder.remindAt).getTime() <= now);
  }, [reminders, now]);

  useEffect(() => {
    if (!canViewReminders) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [canViewReminders]);

  useEffect(() => {
    if (!dueReminder) return;
    document.title = `Reminder: ${dueReminder.title}`;
    return () => {
      document.title = "Super Bakery & Confectionery Store";
    };
  }, [dueReminder]);

  const actionMutation = useMutation({
    mutationFn: async (action: { id: number; type: "complete" | "snooze"; minutes?: number }) => {
      const updates = action.type === "complete"
        ? { isCompleted: true }
        : { remindAt: new Date(Date.now() + (action.minutes || 10) * 60_000).toISOString() };
      return (await apiRequest("PATCH", `/api/notifications/reminders/${action.id}`, updates)).json();
    },
    onSuccess: (_data, action) => {
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/reminders"] });
      if (action.type === "complete") {
        toast({ title: "Reminder completed", description: "The task has been marked as complete." });
      } else {
        toast({ title: "Reminder snoozed", description: `It will appear again in ${action.minutes} minutes.` });
      }
    },
    onError: (error: Error) => {
      toast({ title: "Reminder action failed", description: error.message, variant: "destructive" });
    },
  });

  if (!dueReminder) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="due-reminder-title"
      aria-describedby="due-reminder-description"
      data-testid="due-reminder-alert"
    >
      <div className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-orange-200 bg-background shadow-2xl">
        <div className="bg-gradient-to-r from-orange-500 to-amber-500 px-5 py-4 text-white sm:px-7">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/20">
              <BellRing className="h-6 w-6 animate-pulse" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/80">Reminder Time</p>
              <p className="text-lg font-bold">Your reminder is due</p>
            </div>
            {dueReminder.priority === "high" && <Badge className="ml-auto border-white/30 bg-white/20 text-white">High Priority</Badge>}
          </div>
        </div>

        <div className="space-y-5 p-5 sm:p-7">
          <div>
            <h2 id="due-reminder-title" className="text-2xl font-bold tracking-tight">{dueReminder.title}</h2>
            {dueReminder.description && (
              <p id="due-reminder-description" className="mt-2 whitespace-pre-wrap text-muted-foreground">{dueReminder.description}</p>
            )}
            <div className="mt-4 flex items-center gap-2 text-sm font-medium text-orange-700">
              <AlarmClock className="h-4 w-4" />
              Scheduled for {dueReminder.remindAt && !isNaN(new Date(dueReminder.remindAt).getTime()) ? format(new Date(dueReminder.remindAt), "dd MMM yyyy, hh:mm a") : "Scheduled"}
            </div>
          </div>

          <div className="rounded-xl border bg-muted/40 p-4">
            <p className="mb-3 text-sm font-medium">Need more time? Snooze this reminder:</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select value={snoozeMinutes} onValueChange={setSnoozeMinutes}>
                <SelectTrigger className="sm:w-44" data-testid="select-snooze-duration">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {snoozeOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                className="flex-1"
                disabled={actionMutation.isPending}
                onClick={() => actionMutation.mutate({ id: dueReminder.id, type: "snooze", minutes: Number(snoozeMinutes) })}
                data-testid="button-snooze-reminder"
              >
                <AlarmClock /> Snooze
              </Button>
            </div>
          </div>

          <Button
            size="lg"
            className="w-full bg-green-600 text-white hover:bg-green-700"
            disabled={actionMutation.isPending}
            onClick={() => actionMutation.mutate({ id: dueReminder.id, type: "complete" })}
            data-testid="button-complete-due-reminder"
          >
            <CheckCircle2 />
            {actionMutation.isPending ? "Please wait..." : "Mark Reminder Complete"}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            Complete the task now, or snooze it to receive this notification again.
          </p>
        </div>
      </div>
    </div>
  );
}
