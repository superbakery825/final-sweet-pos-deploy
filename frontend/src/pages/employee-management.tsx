import { useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Employee, Attendance, Salary, InsertEmployee, type BankAccount } from "@shared/schema";
import { EditEmployeePaymentDialog } from "@/components/edit-employee-payment-dialog";
import { useLocation } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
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
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertEmployeeSchema } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UserPlus, Save, Banknote, Pencil, History, Search, X, Trash2 } from "lucide-react";
import { format, parseISO, startOfMonth, endOfMonth, eachDayOfInterval } from "date-fns";

type AttendanceDraft = Record<number, Record<string, "present" | "absent" | "half_day">>;

function safeFormatDate(val: any, fmt: string, fallback: string = ""): string {
  if (!val) return fallback;
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) return fallback;
    return format(d, fmt);
  } catch {
    return fallback;
  }
}

export default function EmployeeManagement() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), "yyyy-MM"));
  const [employeeFilter, setEmployeeFilter] = useState("");
  const [draft, setDraft] = useState<AttendanceDraft>({});
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [deletingEmployee, setDeletingEmployee] = useState<Employee | null>(null);
  const [originalSalary, setOriginalSalary] = useState("");
  const [salaryEffectiveDate, setSalaryEffectiveDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [salaryEffectiveDateTouched, setSalaryEffectiveDateTouched] = useState(false);
  const [salaryStartDate, setSalaryStartDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [salaryEndDate, setSalaryEndDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [salaryNameFilter, setSalaryNameFilter] = useState("");
  const [salaryEditOpen, setSalaryEditOpen] = useState(false);
  const [selectedSalary, setSelectedSalary] = useState<Salary | null>(null);
  const [salaryToDelete, setSalaryToDelete] = useState<any | null>(null);
  const [addDialogOpen, setAddDialogOpen] = useState(false);

  const [employeeSearchTerm, setEmployeeSearchTerm] = useState("");

  const { data: employees } = useQuery<Employee[]>({ queryKey: ["/api/employees"] });
  const { data: attendance } = useQuery<Attendance[]>({ queryKey: ["/api/attendance"] });
  const { data: salaries } = useQuery<Salary[]>({ queryKey: ["/api/salaries"] });
  const { data: bankAccounts = [] } = useQuery<BankAccount[]>({
    queryKey: ["/api/bank-accounts"],
    queryFn: () => fetch("/api/bank-accounts").then(async (response) => { if (!response.ok) return []; return response.json(); }),
  });

  const addEmployeeMutation = useMutation({
    mutationFn: async (data: InsertEmployee) => {
      const payload = {
        ...data,
        name: (data.name || "").trim(),
        cnic_number: data.cnicNumber || null,
        previousBalance: String(data.previousBalance ?? "").trim() || "0",
        salary: String(data.salary ?? "").trim() || "0",
        joiningDate: data.joiningDate && String(data.joiningDate).trim() ? String(data.joiningDate).trim() : null,
        relievingDate: data.relievingDate && String(data.relievingDate).trim() ? String(data.relievingDate).trim() : null,
      };
      const r = await apiRequest("POST", "/api/employees", payload);
      return r.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees/payroll-summary"] });
      employeeForm.reset({
        name: "",
        designation: "",
        phone: "",
        cnicNumber: "",
        address: "",
        previousBalance: "0",
        salary: "0",
        status: "active",
        joiningDate: format(new Date(), "yyyy-MM-dd"),
      });
      setAddDialogOpen(false);
      toast({ title: "Employee added successfully" });
    },
    onError: (e: Error) => toast({ title: "Could not add employee", description: e.message, variant: "destructive" }),
  });

  const updateEmployeeMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: Partial<InsertEmployee> }) => {
      const payload = {
        ...data,
        ...(data.name !== undefined ? { name: String(data.name).trim() } : {}),
        ...(data.previousBalance !== undefined ? { previousBalance: String(data.previousBalance ?? "").trim() || "0" } : {}),
        ...(data.salary !== undefined ? { salary: String(data.salary ?? "").trim() || "0" } : {}),
        ...(data.joiningDate !== undefined ? { joiningDate: data.joiningDate && String(data.joiningDate).trim() ? String(data.joiningDate).trim() : null } : {}),
        ...(data.relievingDate !== undefined ? { relievingDate: data.relievingDate && String(data.relievingDate).trim() ? String(data.relievingDate).trim() : null } : {}),
      };
      const r = await apiRequest("PUT", `/api/employees/${id}`, payload);
      return r.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees/payroll-summary"] });
      toast({ title: "Employee updated" });
    },
    onError: (e: Error) => toast({ title: "Could not update employee", description: e.message, variant: "destructive" }),
  });

  const deleteEmployeeMutation = useMutation({
    mutationFn: async (id: number) => {
      const r = await fetch(`/api/employees/${id}`, { method: "DELETE" });
      if (!r.ok) {
        let msg = "Failed to delete employee";
        try {
          const json = await r.json();
          msg = typeof json.detail === "string"
            ? json.detail
            : json.message || "Failed to delete employee";
        } catch {}
        throw new Error(msg);
      }
      return await r.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees/payroll-summary"] });
      toast({
        title: "Employee deleted successfully",
        description: deletingEmployee
          ? `"${deletingEmployee.name}" has been removed from active employees.`
          : undefined,
      });
      setDeletingEmployee(null);
    },
    onError: (e: any) => {
      toast({
        title: "Could not delete employee",
        description: e?.message || "Failed to delete employee",
        variant: "destructive",
      });
    },
  });

  const deleteSalaryMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("DELETE", `/api/salaries/${id}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/salaries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/bank-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/finance/statement"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees/payroll-summary"] });
      setSalaryToDelete(null);
      toast({ title: "Salary payment deleted", description: "The payment was removed and the account balance was restored." });
    },
    onError: (error: Error) => toast({ title: "Unable to delete salary payment", description: error.message, variant: "destructive" }),
  });

  const saveAttendanceMutation = useMutation({
    mutationFn: async (records: any[]) => {
      const res = await apiRequest("POST", "/api/attendance", records);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees/payroll-summary"] });
      setDraft({});
      toast({ title: "Attendance progress saved" });
    },
    onError: (error: Error) => {
      toast({ title: "Unable to save attendance", description: error.message, variant: "destructive" });
    },
  });

  const employeeForm = useForm<InsertEmployee>({
    resolver: zodResolver(insertEmployeeSchema),
    defaultValues: { name: "", designation: "", phone: "", cnicNumber: "", address: "", previousBalance: "0", salary: "0", status: "active", joiningDate: format(new Date(), "yyyy-MM-dd") },
  });

  const openPayDialog = (emp: Employee) => {
    navigate(`/employee-payment?employee=${emp.id}`);
  };

  const openEditDialog = (emp: Employee) => {
    setSelectedEmployee(emp);
    setOriginalSalary(String(emp.salary ?? "0"));
    const existingEffDate = safeFormatDate(
      (emp as any).salaryEffectiveDate || (emp as any).salary_effective_date || emp.joiningDate || (emp as any).joining_date,
      "yyyy-MM-dd",
      format(new Date(), "yyyy-MM-dd")
    );
    setSalaryEffectiveDate(existingEffDate);
    setSalaryEffectiveDateTouched(false);
    setEditDialogOpen(true);
  };

  const todayStr = format(new Date(), "yyyy-MM-dd");
  const currentMonthStr = format(new Date(), "yyyy-MM");

  const days = useMemo(() => {
    const start = startOfMonth(parseISO(`${selectedMonth}-01`));
    return eachDayOfInterval({ start, end: endOfMonth(start) });
  }, [selectedMonth]);

  const selectedMonthEnd = useMemo(() => {
    return format(endOfMonth(parseISO(`${selectedMonth}-01`)), "yyyy-MM-dd");
  }, [selectedMonth]);

  const monthAttendance = useMemo(() => {
    const map = new Map<string, Attendance>();
    for (const record of ((attendance as any[]) || [])) {
      const date = safeFormatDate(record.date, "yyyy-MM-dd");
      const empId = record.employeeId ?? record.employee_id;
      if (date && date.startsWith(selectedMonth)) map.set(`${empId}-${date}`, record);
    }
    return map;
  }, [attendance, selectedMonth]);

  const validEmployees = useMemo(() => {
    return (employees || []).filter((e) => e.name && e.name.trim().length > 0);
  }, [employees]);

  const searchedEmployees = useMemo(() => {
    const rawTerm = employeeSearchTerm.trim().toLowerCase();
    if (!rawTerm) return validEmployees;

    const cleanTerm = rawTerm.replace(/[\s\-]/g, "");

    return validEmployees.filter((emp) => {
      // 1. Name match (case-insensitive, partial/full)
      const name = (emp.name || "").toLowerCase();
      if (name.includes(rawTerm)) return true;

      // 2. CNIC match (with or without hyphens)
      const cnic = ((emp as any).cnicNumber || (emp as any).cnic_number || "").toLowerCase();
      const cleanCnic = cnic.replace(/[\s\-]/g, "");
      if (cnic.includes(rawTerm) || (cleanTerm && cleanCnic.includes(cleanTerm))) return true;

      // 3. Phone match (with or without spaces/hyphens)
      const phone = (emp.phone || "").toLowerCase();
      const cleanPhone = phone.replace(/[\s\-]/g, "");
      if (phone.includes(rawTerm) || (cleanTerm && cleanPhone.includes(cleanTerm))) return true;

      return false;
    });
  }, [validEmployees, employeeSearchTerm]);

  const filteredEmployees = useMemo(() => {
    return validEmployees.filter((employee) => employee.name.toLowerCase().includes(employeeFilter.toLowerCase()));
  }, [validEmployees, employeeFilter]);

  const activeEmployees = useMemo(() => {
    return filteredEmployees.filter((e) => {
      if ((e.status || "active") !== "active") return false;
      const rawJoining = (e as any).joiningDate || (e as any).joining_date;
      const joiningDateStr = safeFormatDate(rawJoining, "yyyy-MM-dd");
      if (joiningDateStr && joiningDateStr > selectedMonthEnd) return false;
      return true;
    });
  }, [filteredEmployees, selectedMonthEnd]);

  const filteredSalaries = useMemo(() => {
    const nameSearch = salaryNameFilter.trim().toLowerCase();
    return ((salaries as any[]) || []).filter((salary: any) => {
      const empId = salary.employeeId ?? salary.employee_id;
      const employeeName = employees?.find((employee) => employee.id === empId)?.name || "";
      const rawDate = salary.paymentDate || salary.payment_date;
      const paymentDate = safeFormatDate(rawDate, "yyyy-MM-dd");
      const status = salary.status || "paid";
      return paymentDate
        && paymentDate >= salaryStartDate
        && paymentDate <= salaryEndDate
        && status === "paid"
        && (!nameSearch || employeeName.toLowerCase().includes(nameSearch));
    });
  }, [employees, salaries, salaryEndDate, salaryNameFilter, salaryStartDate]);

  const openSalaryEdit = (salary: Salary) => {
    setSelectedSalary(salary);
    setSalaryEditOpen(true);
  };

  const toggleStatus = (employeeId: number, day: string, joiningDateStr?: string) => {
    if (day > todayStr) return;
    if (joiningDateStr && day < joiningDateStr) return;

    const currentStatus = draft[employeeId]?.[day] ?? monthAttendance.get(`${employeeId}-${day}`)?.status ?? "";
    const nextStatus: "present" | "absent" | "half_day" =
      currentStatus === "present"
        ? "absent"
        : currentStatus === "absent"
          ? "half_day"
          : "present";

    // Update local draft without auto-saving to backend
    setDraft((current) => {
      const employeeDraft = current[employeeId] || {};
      return { ...current, [employeeId]: { ...employeeDraft, [day]: nextStatus } };
    });
  };

  const getStatus = (employeeId: number, day: string) => draft[employeeId]?.[day] ?? monthAttendance.get(`${employeeId}-${day}`)?.status ?? "";

  const saveProgress = async () => {
    // 1. Gather all modified draft entries
    const records: { employeeId: number; employee_id: number; date: string; status: string; checkIn: string | null; checkOut: string | null }[] = [];
    for (const employee of activeEmployees) {
      for (const day of days) {
        const date = format(day, "yyyy-MM-dd");
        if (draft[employee.id] && draft[employee.id][date] !== undefined) {
          const status = draft[employee.id][date];
          records.push({
            employeeId: employee.id,
            employee_id: employee.id,
            date,
            status,
            checkIn: status === "present" ? format(new Date(), "HH:mm") : null,
            checkOut: null,
          });
        }
      }
    }

    if (records.length === 0) {
      toast({ title: "No changes to save", description: "All attendance records are up to date." });
      return;
    }

    saveAttendanceMutation.mutate(records);
  };

  return (
    <div className="p-8 space-y-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold">Employee Management</h1>
          <p className="text-sm text-muted-foreground">Attendance sheet and employee records</p>
        </div>
        <Dialog open={addDialogOpen} onOpenChange={(open) => {
          setAddDialogOpen(open);
          if (!open) {
            employeeForm.reset({
              name: "",
              designation: "",
              phone: "",
              cnicNumber: "",
              address: "",
              previousBalance: "0",
              salary: "0",
              status: "active",
              joiningDate: format(new Date(), "yyyy-MM-dd"),
            });
          }
        }}>
          <DialogTrigger asChild>
            <Button data-testid="button-add-employee">
              <UserPlus className="mr-2 h-4 w-4" />
              Add Employee
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Add New Employee</DialogTitle></DialogHeader>
            <Form {...employeeForm}>
              <form onSubmit={employeeForm.handleSubmit((data) => addEmployeeMutation.mutate({ ...data, cnic_number: data.cnicNumber } as any))} className="space-y-4">
                <FormField control={employeeForm.control} name="name" render={({ field }) => (<FormItem><FormLabel>Name</FormLabel><FormControl><Input {...field} data-testid="input-employee-name" /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={employeeForm.control} name="designation" render={({ field }) => (<FormItem><FormLabel>Designation</FormLabel><FormControl><Input value={field.value ?? ""} onChange={field.onChange} onBlur={field.onBlur} name={field.name} ref={field.ref} data-testid="input-employee-designation" /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={employeeForm.control} name="phone" render={({ field }) => (<FormItem><FormLabel>Phone Number</FormLabel><FormControl><Input value={field.value ?? ""} onChange={field.onChange} onBlur={field.onBlur} name={field.name} ref={field.ref} data-testid="input-employee-phone" /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={employeeForm.control} name="cnicNumber" render={({ field }) => (<FormItem><FormLabel>CNIC Number</FormLabel><FormControl><Input value={field.value ?? ""} onChange={field.onChange} onBlur={field.onBlur} name={field.name} ref={field.ref} placeholder="12345-1234567-1" data-testid="input-employee-cnic" /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={employeeForm.control} name="address" render={({ field }) => (<FormItem><FormLabel>Address</FormLabel><FormControl><Input value={field.value ?? ""} onChange={field.onChange} onBlur={field.onBlur} name={field.name} ref={field.ref} placeholder="Street, area, city" data-testid="input-employee-address" /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={employeeForm.control} name="previousBalance" render={({ field }) => (<FormItem><FormLabel>Previous Balance</FormLabel><FormControl><Input type="number" value={field.value ?? "0"} onChange={field.onChange} onBlur={field.onBlur} name={field.name} ref={field.ref} data-testid="input-employee-prev-balance" /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={employeeForm.control} name="salary" render={({ field }) => (<FormItem><FormLabel>Monthly Salary</FormLabel><FormControl><Input type="number" {...field} data-testid="input-employee-salary" /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={employeeForm.control} name="joiningDate" render={({ field }) => (<FormItem><FormLabel>Joining Date</FormLabel><FormControl><Input type="date" value={field.value ?? ""} onChange={field.onChange} onBlur={field.onBlur} name={field.name} ref={field.ref} data-testid="input-employee-joining-date" /></FormControl><FormMessage /></FormItem>)} />
                <Button type="submit" className="w-full" disabled={addEmployeeMutation.isPending} data-testid="button-submit-employee">Save Employee</Button>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Edit Employee Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Employee — {selectedEmployee?.name}</DialogTitle>
          </DialogHeader>
          {selectedEmployee && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1"><Label>Name</Label><Input value={selectedEmployee.name} onChange={(e) => setSelectedEmployee({ ...selectedEmployee, name: e.target.value })} /></div>
                <div className="space-y-1"><Label>Designation</Label><Input value={selectedEmployee.designation || ""} onChange={(e) => setSelectedEmployee({ ...selectedEmployee, designation: e.target.value })} /></div>
                <div className="space-y-1"><Label>Phone</Label><Input value={selectedEmployee.phone || ""} onChange={(e) => setSelectedEmployee({ ...selectedEmployee, phone: e.target.value })} /></div>
                <div className="space-y-1"><Label>CNIC</Label><Input value={selectedEmployee.cnicNumber || (selectedEmployee as any).cnic_number || ""} onChange={(e) => setSelectedEmployee({ ...selectedEmployee, cnicNumber: e.target.value, cnic_number: e.target.value } as any)} placeholder="12345-1234567-1" /></div>
                <div className="col-span-2 space-y-1"><Label>Address</Label><Input value={selectedEmployee.address || ""} onChange={(e) => setSelectedEmployee({ ...selectedEmployee, address: e.target.value })} placeholder="Street, area, city" /></div>
                <div className="space-y-1"><Label>Monthly Salary</Label><Input type="number" value={selectedEmployee.salary} onChange={(e) => setSelectedEmployee({ ...selectedEmployee, salary: e.target.value })} /></div>
                <div className="space-y-1"><Label>Salary Effective Date</Label><Input type="date" value={salaryEffectiveDate} onChange={(e) => { setSalaryEffectiveDate(e.target.value); setSalaryEffectiveDateTouched(true); }} /></div>
                <div className="space-y-1"><Label>Previous Balance</Label><Input type="number" value={selectedEmployee.previousBalance ?? (selectedEmployee as any).previous_balance ?? "0"} onChange={(e) => setSelectedEmployee({ ...selectedEmployee, previousBalance: e.target.value })} /></div>
                <div className="space-y-1"><Label>Joining Date</Label><Input type="date" value={safeFormatDate(selectedEmployee.joiningDate || (selectedEmployee as any).joining_date, "yyyy-MM-dd")} onChange={(e) => setSelectedEmployee({ ...selectedEmployee, joiningDate: e.target.value })} /></div>
                <div className="col-span-2 space-y-1"><Label>Relieving Date</Label><Input type="date" value={safeFormatDate(selectedEmployee.relievingDate || (selectedEmployee as any).relieving_date, "yyyy-MM-dd")} onChange={(e) => setSelectedEmployee({ ...selectedEmployee, relievingDate: e.target.value || null })} /></div>
              </div>
              <div className="space-y-2">
                <Label>Status</Label>
                <div className="flex gap-2">
                  <Button
                    variant={selectedEmployee.status === "active" ? "default" : "outline"}
                    className="flex-1"
                    onClick={() => setSelectedEmployee({ ...selectedEmployee, status: "active" })}
                  >Active</Button>
                  <Button
                    variant={selectedEmployee.status === "inactive" ? "default" : "outline"}
                    className="flex-1"
                    onClick={() => setSelectedEmployee({ ...selectedEmployee, status: "inactive" })}
                  >Inactive</Button>
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <Button variant="outline" className="flex-1" onClick={() => setEditDialogOpen(false)}>Cancel</Button>
                <Button
                  className="flex-1"
                  disabled={updateEmployeeMutation.isPending}
                  onClick={() => {
                    const salaryChanged = Math.abs(Number(selectedEmployee.salary || 0) - Number(originalSalary || 0)) > 0.001;
                    updateEmployeeMutation.mutate({
                      id: selectedEmployee.id,
                      data: {
                        name: selectedEmployee.name,
                        designation: selectedEmployee.designation,
                        phone: selectedEmployee.phone,
                        cnicNumber: selectedEmployee.cnicNumber || (selectedEmployee as any).cnic_number,
                        cnic_number: selectedEmployee.cnicNumber || (selectedEmployee as any).cnic_number,
                        address: selectedEmployee.address,
                        salary: selectedEmployee.salary,
                        ...(salaryChanged || salaryEffectiveDateTouched ? { effectiveDate: salaryEffectiveDate } : {}),
                        previousBalance: selectedEmployee.previousBalance,
                        status: selectedEmployee.status,
                        joiningDate: selectedEmployee.joiningDate,
                        relievingDate: selectedEmployee.relievingDate,
                      } as any
                    }, { onSuccess: () => setEditDialogOpen(false) });
                  }}
                >
                  <Save className="mr-2 h-4 w-4" />
                  Save Changes
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <EditEmployeePaymentDialog
        open={salaryEditOpen}
        onOpenChange={(open) => {
          setSalaryEditOpen(open);
          if (!open) setSelectedSalary(null);
        }}
        payment={selectedSalary}
        employees={employees || []}
        bankAccounts={bankAccounts}
      />

      <Tabs defaultValue="attendance">
        <TabsList>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="employees">Employees</TabsTrigger>
          <TabsTrigger value="salaries">Salary History</TabsTrigger>
        </TabsList>

        <TabsContent value="attendance">
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <CardTitle>Attendance Sheet</CardTitle>
                  <div className="text-sm text-muted-foreground">Today: {format(new Date(), "EEEE, MMMM d, yyyy")}</div>
                </div>
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Select month</label>
                    <Input type="month" value={selectedMonth} max={currentMonthStr} onChange={(e) => setSelectedMonth(e.target.value)} data-testid="input-attendance-month" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Employee name</label>
                    <Input value={employeeFilter} onChange={(e) => setEmployeeFilter(e.target.value)} placeholder="Search employee" data-testid="input-employee-filter" />
                  </div>
                  <Button
                    onClick={saveProgress}
                    disabled={saveAttendanceMutation.isPending}
                    data-testid="button-save-progress"
                  >
                    <Save className="mr-2 h-4 w-4" />
                    {saveAttendanceMutation.isPending ? "Saving..." : "Save Progress"}
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-auto border rounded-md">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">Sr#</TableHead>
                      <TableHead className="sticky left-0 bg-background min-w-56">Employee</TableHead>
                      {days.map((day) => (
                        <TableHead key={day.toISOString()} className="min-w-24 text-center">
                          <div>{format(day, "d")}</div>
                          <div className="text-xs text-muted-foreground">{format(day, "EEE")}</div>
                        </TableHead>
                      ))}
                      <TableHead className="min-w-24 text-center">Present</TableHead>
                      <TableHead className="min-w-24 text-center">Half Day</TableHead>
                      <TableHead className="min-w-24 text-center">Absent</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeEmployees.map((employee, idx) => {
                      const rawJoining = (employee as any).joiningDate || (employee as any).joining_date;
                      const joiningDateStr = safeFormatDate(rawJoining, "yyyy-MM-dd");
                      const counts = days.reduce((acc, day) => {
                        const status = getStatus(employee.id, format(day, "yyyy-MM-dd"));
                        if (status === "present") acc.present += 1;
                        if (status === "half_day") acc.halfDay += 1;
                        if (status === "absent") acc.absent += 1;
                        return acc;
                      }, { present: 0, halfDay: 0, absent: 0 });
                      return (
                        <TableRow key={employee.id} data-testid={`row-attendance-${employee.id}`}>
                          <TableCell className="text-muted-foreground text-xs">{idx + 1}</TableCell>
                          <TableCell className="sticky left-0 bg-background font-medium">{employee.name}</TableCell>
                          {days.map((day) => {
                            const date = format(day, "yyyy-MM-dd");
                            const status = getStatus(employee.id, date);
                            const isFuture = date > todayStr;
                            const isBeforeJoining = Boolean(joiningDateStr && date < joiningDateStr);
                            const isDisabled = isFuture || isBeforeJoining;
                            const label =
                              status === "present"
                                ? "Present"
                                : status === "absent"
                                  ? "Absent"
                                  : status === "half_day"
                                    ? "Half Day"
                                    : "—";
                            const colorClass =
                              status === "present"
                                ? "bg-green-100 text-green-800 border-green-300"
                                : status === "absent"
                                  ? "bg-red-100 text-red-800 border-red-300"
                                  : status === "half_day"
                                    ? "bg-amber-100 text-amber-800 border-amber-300"
                                    : "bg-muted text-muted-foreground border-border";
                            return (
                              <TableCell key={date} className="text-center">
                                <button
                                  type="button"
                                  disabled={isDisabled}
                                  onClick={() => toggleStatus(employee.id, date, joiningDateStr)}
                                  className={`w-full rounded-md border px-2 py-2 text-xs font-medium transition ${colorClass} ${isDisabled ? "opacity-40 cursor-not-allowed" : "hover:opacity-90"}`}
                                  title={isFuture ? "Cannot mark attendance for future dates" : isBeforeJoining ? "Before employee joining date" : "Click to cycle: Present → Absent → Half Day"}
                                  data-testid={`button-attendance-${employee.id}-${date}`}
                                >
                                  {label}
                                </button>
                              </TableCell>
                            );
                          })}
                          <TableCell className="text-center font-medium">{counts.present}</TableCell>
                          <TableCell className="text-center font-medium text-amber-700">{counts.halfDay}</TableCell>
                          <TableCell className="text-center font-medium">{counts.absent}</TableCell>
                        </TableRow>
                      );
                    })}
                    {activeEmployees.length === 0 && (
                      <TableRow><TableCell colSpan={days.length + 5} className="text-center py-8 text-muted-foreground">No active employees found</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="employees" className="space-y-4">
          {(() => {
            const allActive = (employees ?? []).filter((e: any) => e.status === "active");
            const totalActiveSalaries = allActive.reduce(
              (sum: number, e: any) => sum + Number(e.effectiveMonthlySalary ?? e.effective_monthly_salary ?? e.salary ?? 0),
              0
            );
            const totalActivePayable = allActive.reduce(
              (sum: number, e: any) => sum + Number(e.totalPayable ?? e.total_payable ?? 0),
              0
            );
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Card className="bg-primary/5 border-primary/20" data-testid="card-total-active-salaries">
                  <CardHeader className="py-3 pb-1">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Total Salaries (Active Employees)
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pb-3">
                    <div className="text-xl font-bold font-mono">
                      Rs. {totalActiveSalaries.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </CardContent>
                </Card>
                <Card data-testid="card-total-active-payable">
                  <CardHeader className="py-3 pb-1">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Total Payable (Active Employees)
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pb-3">
                    <div className={`text-xl font-bold font-mono ${totalActivePayable < 0 ? "text-amber-600" : "text-primary"}`}>
                      Rs. {totalActivePayable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </CardContent>
                </Card>
              </div>
            );
          })()}

          <Card>
            <CardHeader>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Employee List</CardTitle>
                  <div className="text-sm text-muted-foreground mt-0.5">Manage employee details, salaries, and contacts</div>
                </div>
                <div className="relative w-full sm:w-80">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                  <Input
                    type="text"
                    value={employeeSearchTerm}
                    onChange={(e) => setEmployeeSearchTerm(e.target.value)}
                    placeholder="Search by Name, CNIC, Phone..."
                    className="pl-9 pr-9 h-9"
                    data-testid="input-search-employees"
                  />
                  {employeeSearchTerm && (
                    <button
                      type="button"
                      onClick={() => setEmployeeSearchTerm("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded-full transition-colors"
                      data-testid="button-clear-employee-search"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">Sr#</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Designation</TableHead>
                    <TableHead>CNIC</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Address</TableHead>
                    <TableHead>Monthly Salary</TableHead>
                    <TableHead className="text-right">Total Payable</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {searchedEmployees?.map((emp, idx) => (
                    <TableRow key={emp.id} data-testid={`row-employee-${emp.id}`}>
                      <TableCell className="text-muted-foreground text-xs">{idx + 1}</TableCell>
                      <TableCell className="font-medium">{emp.name}</TableCell>
                      <TableCell>{emp.designation ?? "—"}</TableCell>
                      <TableCell className="font-mono text-xs">{(emp as any).cnicNumber || (emp as any).cnic_number || "—"}</TableCell>
                      <TableCell className="font-mono text-xs">{emp.phone ?? "—"}</TableCell>
                      <TableCell className="max-w-48 truncate">{emp.address ?? "—"}</TableCell>
                      <TableCell className="font-mono">{Number(emp.salary).toLocaleString()}</TableCell>
                      <TableCell
                        className={`text-right font-mono font-semibold ${
                          Number((emp as any).totalPayable ?? (emp as any).total_payable ?? 0) < 0
                            ? "text-amber-600"
                            : "text-foreground"
                        }`}
                        data-testid={`cell-total-payable-${emp.id}`}
                      >
                        Rs. {Number((emp as any).totalPayable ?? (emp as any).total_payable ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </TableCell>
                      <TableCell>
                        <span className={`px-2 py-1 rounded-full text-xs ${emp.status === "active" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>{emp.status}</span>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex gap-1 justify-end">
                          <Button size="sm" variant="ghost" onClick={() => openEditDialog(emp)} data-testid={`button-edit-emp-${emp.id}`}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => setDeletingEmployee(emp)}
                            title="Delete employee"
                            data-testid={`button-delete-emp-${emp.id}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => openPayDialog(emp)} data-testid={`button-pay-${emp.id}`}>
                            <Banknote className="h-4 w-4 mr-1" />
                            Pay
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => navigate(`/employee-history?employee=${emp.id}`)} data-testid={`button-history-${emp.id}`}>
                            <History className="h-4 w-4 mr-1" />
                            History
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {searchedEmployees?.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">
                        {employeeSearchTerm ? `No employees found matching "${employeeSearchTerm}"` : "No employees found"}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="salaries">
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <CardTitle>Paid Salary History</CardTitle>
                  <div className="text-sm text-muted-foreground">Today’s paid history is shown by default.</div>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="space-y-1">
                    <Label htmlFor="salary-start-date">From Date</Label>
                    <Input id="salary-start-date" type="date" value={salaryStartDate} max={salaryEndDate} onChange={(event) => setSalaryStartDate(event.target.value)} data-testid="input-salary-start-date" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="salary-end-date">To Date</Label>
                    <Input id="salary-end-date" type="date" value={salaryEndDate} min={salaryStartDate} max={format(new Date(), "yyyy-MM-dd")} onChange={(event) => setSalaryEndDate(event.target.value)} data-testid="input-salary-end-date" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="salary-name-filter">Employee Name</Label>
                    <Input id="salary-name-filter" value={salaryNameFilter} onChange={(event) => setSalaryNameFilter(event.target.value)} placeholder="Search name" data-testid="input-salary-name-filter" />
                  </div>
                  <Button variant="outline" onClick={() => {
                    const todayDate = format(new Date(), "yyyy-MM-dd");
                    setSalaryStartDate(todayDate);
                    setSalaryEndDate(todayDate);
                    setSalaryNameFilter("");
                  }}>Today</Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Month</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredSalaries.map((s: any) => {
                      const empId = s.employeeId ?? s.employee_id;
                      const empName = employees?.find((e: any) => e.id === empId)?.name || "Unknown employee";
                      const formattedDate = safeFormatDate(s.paymentDate || s.payment_date, "PP", "—");
                      const method = s.paymentMethod || s.payment_method || "cash";
                      return (
                        <TableRow key={s.id} data-testid={`row-salary-${s.id}`}>
                          <TableCell>{empName}</TableCell>
                          <TableCell>{s.month}</TableCell>
                          <TableCell className="font-semibold">{Number(s.amount).toLocaleString()}</TableCell>
                          <TableCell className="capitalize">{method}</TableCell>
                          <TableCell className="whitespace-nowrap">{formattedDate}</TableCell>
                          <TableCell><span className="rounded-full bg-green-100 px-2 py-1 text-xs text-green-800">Paid</span></TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button size="sm" variant="outline" onClick={() => openSalaryEdit(s)} data-testid={`button-edit-salary-${s.id}`}>
                              <Pencil className="mr-1 h-4 w-4" />
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-destructive hover:bg-destructive hover:text-destructive-foreground"
                              onClick={() => setSalaryToDelete({ ...s, empName })}
                              data-testid={`button-delete-salary-${s.id}`}
                            >
                              <Trash2 className="mr-1 h-4 w-4" />
                              Delete
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                    {filteredSalaries.length === 0 && (
                      <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">No paid salary history found for the selected filters.</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <AlertDialog
        open={Boolean(deletingEmployee)}
        onOpenChange={(open) => {
          if (!open && !deleteEmployeeMutation.isPending) {
            setDeletingEmployee(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Employee</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Are you sure you want to delete this employee? They will be removed from active
                  employees, while all historical attendance and salary records will be preserved.
                </p>
                {deletingEmployee && (
                  <div className="rounded-md border bg-muted/40 p-3 text-foreground space-y-1">
                    <div>
                      <span className="font-medium">Employee Name: </span>
                      <span className="font-semibold">{deletingEmployee.name}</span>
                    </div>
                    <div>
                      <span className="font-medium">Designation: </span>
                      <span className="font-semibold">{deletingEmployee.designation || "—"}</span>
                    </div>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteEmployeeMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteEmployeeMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                if (deletingEmployee && !deleteEmployeeMutation.isPending) {
                  deleteEmployeeMutation.mutate(deletingEmployee.id);
                }
              }}
              data-testid="button-confirm-delete-employee"
            >
              {deleteEmployeeMutation.isPending ? "Deleting..." : "Confirm Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!salaryToDelete} onOpenChange={(open) => { if (!open) setSalaryToDelete(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Salary Payment</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Are you sure you want to delete the salary payment of{" "}
              <span className="font-semibold text-foreground">
                Rs. {Number(salaryToDelete?.amount || 0).toLocaleString()}
              </span>{" "}
              for <span className="font-semibold text-foreground">{salaryToDelete?.empName}</span>?
              This will restore the corresponding cash or bank account balance.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setSalaryToDelete(null)} disabled={deleteSalaryMutation.isPending}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => salaryToDelete && deleteSalaryMutation.mutate(salaryToDelete.id)}
                disabled={deleteSalaryMutation.isPending}
                data-testid="button-confirm-delete-salary"
              >
                {deleteSalaryMutation.isPending ? "Deleting..." : "Delete Payment"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
