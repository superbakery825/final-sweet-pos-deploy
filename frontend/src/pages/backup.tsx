import React, { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  Download,
  Database,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  FileCode,
  ShieldCheck,
  RefreshCw,
  FolderArchive,
  CheckSquare,
  Square,
  Sparkles,
  Layers,
  ArrowRight,
  Loader2,
  UploadCloud,
  FileUp,
  FileArchive,
  History,
  AlertTriangle,
  RotateCcw,
  Check,
  X,
  Search,
  KeyRound,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  Info,
} from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";

interface BackupEntityInfo {
  key: string;
  label: string;
  description: string;
}

interface BackupInfoResponse {
  availableEntities: BackupEntityInfo[];
  counts: Record<string, number>;
  totalRecords: number;
  serverTime: string;
  databaseEngine?: string;
  appVersion?: string;
  schemaVersion?: string;
  totalTables?: number;
  maintenanceMode?: {
    isActive: boolean;
    operationId: string | null;
  };
}

interface ValidationResult {
  isValid: boolean;
  canRestore: boolean;
  validationToken: string;
  filename: string;
  fileSize: number;
  fileHash: string;
  backupType: string;
  backupFormat: string;
  createdAt: string | null;
  totalTables: number;
  totalRecords: number;
  tableCounts: Record<string, number>;
  missingTables: string[];
  warnings: string[];
  errors: string[];
  restorationImpact: string;
}

interface BackupHistoryItem {
  id: number;
  backupId: string;
  filename: string;
  backupType: string;
  fileSize: number;
  totalTables: number;
  totalRecords: number;
  status: string;
  hasLocalFile: boolean;
  createdBy: string;
  createdAt: string;
}

interface RestorationHistoryItem {
  id: number;
  restorationId: string;
  filename: string;
  backupType: string;
  backupCreatedAt: string | null;
  safetyBackupRef: string | null;
  restoredTables: number;
  restoredRecords: number;
  durationSeconds: number;
  status: string;
  verificationSummary: string | null;
  failureReason: string | null;
  initiatedBy: string;
  createdAt: string;
}

const DEFAULT_ENTITIES: BackupEntityInfo[] = [
  { key: "sales", label: "Sales & Invoices", description: "Sales tickets, line items, returns & held carts" },
  { key: "purchases", label: "Purchases & Inward Goods", description: "Vendor purchase bills, line items & purchase returns" },
  { key: "order_sheets", label: "Order Sheets & Quotations", description: "Customer order sheets, booking items & pending production slips" },
  { key: "inventory", label: "Items & Product Catalog", description: "Master products, categories, manufacturers & barcodes" },
  { key: "customers", label: "Customers Directory", description: "Customer profiles, contacts, pending receivables & ledger info" },
  { key: "vendors", label: "Vendors & Suppliers", description: "Vendor profiles, distributor details & pending payables" },
  { key: "expenses", label: "Expense Records", description: "Operational overhead, utilities, category breakdowns & payment modes" },
  { key: "finance", label: "Banking & Cashbook", description: "Bank accounts, funds transfers, journal entries & day closings" },
  { key: "employees", label: "Staff & Payroll", description: "Employee directory, salary disbursements, attendance logs & ledger" },
  { key: "users_roles", label: "Users & Access Control", description: "Operator user accounts, roles, security permissions & audit logs" },
  { key: "settings", label: "Settings & Reminders", description: "Company configuration, thermal printer layout, reminders & phone book" },
];

const RESTORATION_STAGES = [
  "Uploading backup archive",
  "Validating archive & schema",
  "Checking administrator permissions",
  "Enabling maintenance mode",
  "Quiescing active transactions",
  "Creating verified safety backup",
  "Preparing table dependency graph",
  "Restoring database tables atomically",
  "Synchronizing database sequences",
  "Invalidating user authentication sessions",
  "Verifying financial records & integrity",
  "Completing restoration",
];

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
}

function toInputDateTimeString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const yyyy = date.getFullYear();
  const MM = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return `${yyyy}-${MM}-${dd}T${hh}:${mm}`;
}

function getDownloadTimestampString(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const yyyy = d.getFullYear();
  const MM = pad(d.getMonth() + 1);
  const dd = pad(d.getDate());
  const HH = pad(d.getHours());
  const mm = pad(d.getMinutes());
  const ss = pad(d.getSeconds());
  return `${yyyy}-${MM}-${dd}_${HH}-${mm}-${ss}`;
}

export default function BackupPage() {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Active Tab
  const [activeTab, setActiveTab] = useState<string>("create");

  // System Stats Query
  const {
    data: backupInfo,
    isLoading: isLoadingInfo,
    refetch: refetchInfo,
  } = useQuery<BackupInfoResponse>({
    queryKey: ["/api/backup/info"],
    queryFn: async () => {
      const res = await fetch("/api/backup/info", { credentials: "include" });
      if (!res.ok) throw new Error("Could not retrieve backup system info.");
      return res.json();
    },
    staleTime: 30_000,
  });

  const availableEntities = backupInfo?.availableEntities || DEFAULT_ENTITIES;
  const entityCounts = backupInfo?.counts || {};
  const totalDbRecords = backupInfo?.totalRecords ?? 0;

  // Selected Entities State for Custom Backup
  const [selectedEntities, setSelectedEntities] = useState<string[]>([
    "sales", "purchases", "order_sheets", "inventory", "customers", "vendors",
    "expenses", "finance", "employees", "users_roles", "settings",
  ]);

  // Date Range State
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>(() => toInputDateTimeString(new Date()));

  // Downloading State
  const [isFullDownloading, setIsFullDownloading] = useState(false);
  const [isCustomDownloading, setIsCustomDownloading] = useState(false);

  // Live timer for system clock
  const [liveTimestamp, setLiveTimestamp] = useState<Date>(new Date());
  useEffect(() => {
    const timer = setInterval(() => setLiveTimestamp(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // ---------------------------------------------------------------------------
  // RESTORATION STATE
  // ---------------------------------------------------------------------------
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);

  // Confirmation Modal State
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [hasAcknowledged, setHasAcknowledged] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  // Restoration Progress Modal
  const [showProgressModal, setShowProgressModal] = useState(false);
  const [activeStageIndex, setActiveStageIndex] = useState(1);
  const [progressMessage, setProgressMessage] = useState("");
  const [restoreSuccessData, setRestoreSuccessData] = useState<any | null>(null);
  const [restoreErrorMsg, setRestoreErrorMsg] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // BACKUP & RESTORATION HISTORY QUERIES
  // ---------------------------------------------------------------------------
  const [backupSearch, setBackupSearch] = useState("");
  const [backupPage, setBackupPage] = useState(1);

  const { data: backupHistoryData, refetch: refetchBackupHistory } = useQuery<{
    items: BackupHistoryItem[];
    total: number;
    page: number;
    limit: number;
  }>({
    queryKey: ["/api/backup/history", backupSearch, backupPage],
    queryFn: async () => {
      const url = new URL("/api/backup/history", window.location.origin);
      if (backupSearch) url.searchParams.set("search", backupSearch);
      url.searchParams.set("page", String(backupPage));
      url.searchParams.set("limit", "8");
      const res = await fetch(url.toString(), { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load backup history.");
      return res.json();
    },
    staleTime: 20_000,
  });

  const [restoreSearch, setRestoreSearch] = useState("");
  const [restoreHistPage, setRestoreHistPage] = useState(1);
  const [viewVerificationItem, setViewVerificationItem] = useState<RestorationHistoryItem | null>(null);

  const { data: restoreHistoryData, refetch: refetchRestoreHistory } = useQuery<{
    items: RestorationHistoryItem[];
    total: number;
    page: number;
    limit: number;
  }>({
    queryKey: ["/api/backup/restore/history", restoreSearch, restoreHistPage],
    queryFn: async () => {
      const url = new URL("/api/backup/restore/history", window.location.origin);
      if (restoreSearch) url.searchParams.set("search", restoreSearch);
      url.searchParams.set("page", String(restoreHistPage));
      url.searchParams.set("limit", "8");
      const res = await fetch(url.toString(), { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load restoration history.");
      return res.json();
    },
    staleTime: 20_000,
  });

  // Preset Date Filter
  const applyPreset = (preset: "today" | "week" | "month" | "all") => {
    const now = new Date();
    setEndDate(toInputDateTimeString(now));
    if (preset === "all") {
      setStartDate("");
      return;
    }
    const start = new Date();
    if (preset === "today") start.setHours(0, 0, 0, 0);
    else if (preset === "week") {
      start.setDate(now.getDate() - 7);
      start.setHours(0, 0, 0, 0);
    } else if (preset === "month") {
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
    }
    setStartDate(toInputDateTimeString(start));
  };

  const toggleEntity = (key: string) => {
    setSelectedEntities((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleSelectAll = () => {
    if (selectedEntities.length === availableEntities.length) {
      setSelectedEntities([]);
    } else {
      setSelectedEntities(availableEntities.map((e) => e.key));
    }
  };

  const triggerBrowserDownload = (blob: Blob, filename: string) => {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  };

  // ---------------------------------------------------------------------------
  // Action A: Download Full Backup
  // ---------------------------------------------------------------------------
  const handleDownloadFullBackup = async () => {
    setIsFullDownloading(true);
    const defaultFilename = `backup_full_${getDownloadTimestampString()}.zip`;

    try {
      const response = await fetch("/api/backup/full", {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || "Failed to generate complete backup archive.");
      }

      let filename = defaultFilename;
      const contentDisposition = response.headers.get("Content-Disposition");
      if (contentDisposition) {
        const match = contentDisposition.match(/filename=["']?([^"';]+)["']?/);
        if (match && match[1]) filename = match[1];
      }

      const blob = await response.blob();
      triggerBrowserDownload(blob, filename);

      toast({
        title: "Full Backup Downloaded",
        description: `Archive "${filename}" successfully generated and saved to your device.`,
      });
      refetchBackupHistory();
    } catch (err: any) {
      toast({
        title: "Backup Failed",
        description: err.message || "Failed to generate archive. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsFullDownloading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Action B: Download Custom Filtered Backup
  // ---------------------------------------------------------------------------
  const handleDownloadCustomBackup = async () => {
    if (selectedEntities.length === 0) return;
    setIsCustomDownloading(true);
    const defaultFilename = `backup_custom_${getDownloadTimestampString()}.zip`;

    try {
      const response = await fetch("/api/backup/custom", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entities: selectedEntities,
          startDate: startDate || null,
          endDate: endDate || null,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || "Failed to generate custom backup archive.");
      }

      let filename = defaultFilename;
      const contentDisposition = response.headers.get("Content-Disposition");
      if (contentDisposition) {
        const match = contentDisposition.match(/filename=["']?([^"';]+)["']?/);
        if (match && match[1]) filename = match[1];
      }

      const blob = await response.blob();
      triggerBrowserDownload(blob, filename);

      toast({
        title: "Custom Backup Downloaded",
        description: `Archive "${filename}" successfully generated with ${selectedEntities.length} selected module(s).`,
      });
      refetchBackupHistory();
    } catch (err: any) {
      toast({
        title: "Custom Backup Failed",
        description: err.message || "Failed to generate custom archive. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsCustomDownloading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // RESTORE WORKFLOW: FILE SELECTION & DRAG-AND-DROP
  // ---------------------------------------------------------------------------
  const handleFileSelect = (file: File) => {
    if (!file.name.toLowerCase().endsWith(".zip")) {
      toast({
        title: "Invalid File Type",
        description: "Please select a valid .zip backup archive.",
        variant: "destructive",
      });
      return;
    }
    setRestoreFile(file);
    setValidationResult(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  // ---------------------------------------------------------------------------
  // RESTORE WORKFLOW: VALIDATE BACKUP
  // ---------------------------------------------------------------------------
  const handleValidateBackup = async () => {
    if (!restoreFile) return;
    setIsValidating(true);
    setValidationResult(null);

    try {
      const formData = new FormData();
      formData.append("file", restoreFile);

      const response = await fetch("/api/backup/validate", {
        method: "POST",
        credentials: "include",
        body: formData,
      });

      const data: ValidationResult = await response.json();
      if (!response.ok) {
        throw new Error((data as any).detail || "Failed to validate backup file.");
      }

      setValidationResult(data);
      if (data.isValid && data.canRestore) {
        toast({
          title: "Backup Verified Successfully",
          description: `Archive contains ${data.totalRecords.toLocaleString()} records across ${data.totalTables} tables. Ready for restoration.`,
        });
      } else {
        toast({
          title: "Backup Incompatible",
          description: data.errors[0] || data.warnings[0] || "Backup cannot be used for full replacement.",
          variant: "destructive",
        });
      }
    } catch (err: any) {
      toast({
        title: "Validation Error",
        description: err.message || "Could not validate backup file.",
        variant: "destructive",
      });
    } finally {
      setIsValidating(false);
    }
  };

  // ---------------------------------------------------------------------------
  // RESTORE WORKFLOW: EXECUTE RESTORATION
  // ---------------------------------------------------------------------------
  const handleStartRestoration = async () => {
    if (!validationResult || !validationResult.validationToken) return;
    if (!hasAcknowledged || confirmPhrase.trim() !== "RESTORE DATABASE" || !adminPassword) {
      toast({
        title: "Confirmation Incomplete",
        description: "Please enter your password, check the acknowledgement, and type RESTORE DATABASE.",
        variant: "destructive",
      });
      return;
    }

    setShowConfirmModal(false);
    setShowProgressModal(true);
    setIsRestoring(true);
    setRestoreSuccessData(null);
    setRestoreErrorMsg(null);
    setActiveStageIndex(3);
    setProgressMessage("Initiating database restoration subsystem...");

    // Simulated / active progress poll
    let progressTimer: any = null;

    try {
      // Simulate real step updates while backend executes atomic transaction
      let currentStage = 4;
      progressTimer = setInterval(() => {
        if (currentStage < 11) {
          currentStage += 1;
          setActiveStageIndex(currentStage);
          setProgressMessage(RESTORATION_STAGES[currentStage - 1]);
        }
      }, 1500);

      const response = await fetch("/api/backup/restore", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          validationToken: validationResult.validationToken,
          adminPassword: adminPassword,
          confirmationPhrase: confirmPhrase,
        }),
      });

      clearInterval(progressTimer);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Database restoration failed.");
      }

      setActiveStageIndex(12);
      setProgressMessage("Restoration completed successfully!");
      setRestoreSuccessData(data);
      refetchRestoreHistory();
      refetchBackupHistory();
      refetchInfo();

      toast({
        title: "Restoration Completed",
        description: "Database restored successfully. Please re-login to start fresh.",
      });
    } catch (err: any) {
      clearInterval(progressTimer);
      setRestoreErrorMsg(err.message || "An unexpected error occurred during database restoration.");
      toast({
        title: "Restoration Failed",
        description: err.message || "Database restoration was rolled back safely.",
        variant: "destructive",
      });
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4 sm:p-6 lg:p-8 bg-background">
      <div className="space-y-6 max-w-7xl mx-auto w-full">
        {/* =====================================================================
            1. PAGE HEADER & BREADCRUMB
            ===================================================================== */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border/80 pb-5">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary shadow-xs">
                <Database className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                  Backup & Restore
                </h1>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  Export system archives or execute verified database restorations with automated safety backups.
                </p>
              </div>
            </div>
          </div>

          {/* Live Timestamp & System Probes */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-2xs">
              <Clock className="h-3.5 w-3.5 text-primary" />
              <span className="font-mono font-medium text-foreground">
                {liveTimestamp.toLocaleDateString("en-GB", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}{" "}
                {liveTimestamp.toLocaleTimeString("en-GB", { hour12: true })}
              </span>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                refetchInfo();
                refetchBackupHistory();
                refetchRestoreHistory();
              }}
              className="h-8 gap-1.5 text-xs"
              title="Refresh database records count"
            >
              <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
          </div>
        </div>

        {/* =====================================================================
            2. MAIN NAVIGATION TABS
            ===================================================================== */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4 max-w-2xl bg-muted/60 p-1">
            <TabsTrigger value="create" className="gap-2 text-xs font-semibold data-[state=active]:bg-card">
              <Archive className="h-3.5 w-3.5" />
              Create Backup
            </TabsTrigger>
            <TabsTrigger value="restore" className="gap-2 text-xs font-semibold data-[state=active]:bg-card">
              <RotateCcw className="h-3.5 w-3.5 text-primary" />
              Restore Database
            </TabsTrigger>
            <TabsTrigger value="backup_history" className="gap-2 text-xs font-semibold data-[state=active]:bg-card">
              <History className="h-3.5 w-3.5" />
              Backup History
            </TabsTrigger>
            <TabsTrigger value="restore_history" className="gap-2 text-xs font-semibold data-[state=active]:bg-card">
              <ShieldAlert className="h-3.5 w-3.5" />
              Restore History
            </TabsTrigger>
          </TabsList>

          {/* ===================================================================
              TAB 1: CREATE BACKUP (SECTION A)
              =================================================================== */}
          <TabsContent value="create" className="space-y-6 m-0">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Card 1: Full System Backup */}
              <Card className="lg:col-span-5 border-border/80 shadow-card flex flex-col justify-between overflow-hidden">
                <div className="h-2 w-full bg-gradient-to-r from-primary via-indigo-500 to-emerald-500" />
                <CardHeader className="pb-4">
                  <div className="flex items-center justify-between">
                    <Badge variant="outline" className="gap-1 border-primary/30 bg-primary/5 text-primary font-semibold text-[11px]">
                      <Sparkles className="h-3 w-3" /> Recommended
                    </Badge>
                    <Badge variant="secondary" className="font-mono text-[11px]">
                      {isLoadingInfo ? "Loading..." : `${totalDbRecords.toLocaleString()} Total Records`}
                    </Badge>
                  </div>

                  <CardTitle className="text-lg font-bold mt-2 flex items-center gap-2">
                    <FolderArchive className="h-5 w-5 text-primary" />
                    Download Full Backup
                  </CardTitle>
                  <CardDescription className="text-xs leading-relaxed">
                    Generates a complete, verifiable snapshot archive containing all {backupInfo?.totalTables ?? 38} database tables in CSV, JSON, and manifest format.
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5 space-y-2.5 text-xs">
                    <div className="font-semibold text-foreground flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      Archive Highlights:
                    </div>
                    <ul className="grid grid-cols-2 gap-2 text-muted-foreground">
                      <li className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-primary" /> Sales & Invoices</li>
                      <li className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-primary" /> Purchases & Stock</li>
                      <li className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-primary" /> Items & Pricing Tiers</li>
                      <li className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-primary" /> Customer Accounts</li>
                      <li className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-primary" /> Vendor Payables</li>
                      <li className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-primary" /> Bank & Cashbook</li>
                      <li className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-primary" /> Staff & Payroll</li>
                      <li className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-primary" /> System Settings</li>
                    </ul>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-lg border border-border/60 bg-card p-2">
                      <div className="text-[10px] text-muted-foreground">Engine</div>
                      <div className="font-semibold text-foreground">PostgreSQL</div>
                    </div>
                    <div className="rounded-lg border border-border/60 bg-card p-2">
                      <div className="text-[10px] text-muted-foreground">Schema</div>
                      <div className="font-semibold text-foreground">v2026.11</div>
                    </div>
                    <div className="rounded-lg border border-border/60 bg-card p-2">
                      <div className="text-[10px] text-muted-foreground">Format</div>
                      <div className="font-semibold text-foreground">ZIP Archive</div>
                    </div>
                  </div>
                </CardContent>

                <CardFooter className="pt-2 border-t border-border/60 bg-muted/20">
                  <Button
                    className="w-full h-11 text-sm font-semibold gap-2 shadow-sm"
                    onClick={handleDownloadFullBackup}
                    disabled={isFullDownloading}
                  >
                    {isFullDownloading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Packaging Full Archive...
                      </>
                    ) : (
                      <>
                        <Download className="h-4 w-4" />
                        Download Full Backup (.zip)
                      </>
                    )}
                  </Button>
                </CardFooter>
              </Card>

              {/* Card 2: Custom Backup Selection */}
              <Card className="lg:col-span-7 border-border/80 shadow-card">
                <CardHeader className="pb-4 border-b border-border/70">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-lg font-bold flex items-center gap-2">
                      <Layers className="h-5 w-5 text-primary" />
                      Download Custom Backup
                    </CardTitle>
                    <Badge variant="outline" className="text-xs">
                      {selectedEntities.length} of {availableEntities.length} Selected
                    </Badge>
                  </div>
                  <CardDescription className="text-xs leading-relaxed">
                    Filter export records by specific modules and apply optional date/time range bounds.
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-6 pt-5">
                  {/* Date Filter */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Date & Time Filter
                      </Label>
                      <div className="flex items-center gap-1 text-xs">
                        <button type="button" onClick={() => applyPreset("today")} className="px-2 py-0.5 rounded text-[11px] font-medium text-muted-foreground hover:bg-muted">Today</button>
                        <button type="button" onClick={() => applyPreset("week")} className="px-2 py-0.5 rounded text-[11px] font-medium text-muted-foreground hover:bg-muted">7 Days</button>
                        <button type="button" onClick={() => applyPreset("month")} className="px-2 py-0.5 rounded text-[11px] font-medium text-muted-foreground hover:bg-muted">Month</button>
                        <button type="button" onClick={() => applyPreset("all")} className="px-2 py-0.5 rounded text-[11px] font-semibold text-primary hover:bg-primary/10">All Time</button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs text-muted-foreground flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5" /> Start Date & Time
                        </Label>
                        <Input
                          type="datetime-local"
                          value={startDate}
                          onChange={(e) => setStartDate(e.target.value)}
                          className="h-9 text-xs"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs text-muted-foreground flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5" /> End Date & Time
                        </Label>
                        <Input
                          type="datetime-local"
                          value={endDate}
                          onChange={(e) => setEndDate(e.target.value)}
                          className="h-9 text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Modules Checkboxes */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Included Data Modules
                      </Label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={toggleSelectAll}
                        className="h-6 text-xs text-primary gap-1 px-1.5"
                      >
                        {selectedEntities.length === availableEntities.length ? (
                          <><Square className="h-3.5 w-3.5" /> Deselect All</>
                        ) : (
                          <><CheckSquare className="h-3.5 w-3.5" /> Select All</>
                        )}
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {availableEntities.map((entity) => {
                        const isChecked = selectedEntities.includes(entity.key);
                        const count = entityCounts[entity.key];
                        return (
                          <div
                            key={entity.key}
                            onClick={() => toggleEntity(entity.key)}
                            className={`flex items-start gap-3 p-2.5 rounded-lg border cursor-pointer select-none transition-colors ${
                              isChecked
                                ? "border-primary/50 bg-primary/5 text-foreground shadow-2xs"
                                : "border-border/60 bg-card hover:bg-muted/40 text-muted-foreground"
                            }`}
                          >
                            <Checkbox checked={isChecked} onCheckedChange={() => toggleEntity(entity.key)} className="mt-0.5" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <span className={`text-xs font-semibold ${isChecked ? "text-foreground" : "text-foreground/80"}`}>
                                  {entity.label}
                                </span>
                                {count !== undefined && (
                                  <span className="font-mono text-[10px] text-muted-foreground">
                                    {count.toLocaleString()}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5">
                                {entity.description}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </CardContent>

                <CardFooter className="pt-4 border-t border-border/70 flex flex-col sm:flex-row items-center justify-between gap-3 bg-muted/20">
                  <span className="text-xs text-muted-foreground">
                    Custom backups are intended for granular exports and cannot perform full database replacement.
                  </span>
                  <Button
                    className="w-full sm:w-auto h-10 text-xs font-semibold gap-2 shadow-sm"
                    onClick={handleDownloadCustomBackup}
                    disabled={isCustomDownloading || selectedEntities.length === 0}
                  >
                    {isCustomDownloading ? (
                      <><Loader2 className="h-4 w-4 animate-spin" /> Packaging Custom...</>
                    ) : (
                      <><Archive className="h-4 w-4" /> Download Custom Backup (.zip)</>
                    )}
                  </Button>
                </CardFooter>
              </Card>
            </div>
          </TabsContent>

          {/* ===================================================================
              TAB 2: RESTORE DATABASE (SECTION B)
              =================================================================== */}
          <TabsContent value="restore" className="space-y-6 m-0">
            <Card className="border-border/80 shadow-card overflow-hidden">
              <div className="h-2 w-full bg-gradient-to-r from-amber-500 via-primary to-indigo-600" />
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <RotateCcw className="h-5 w-5 text-primary" />
                    <CardTitle className="text-lg font-bold">Restore Database Archive</CardTitle>
                  </div>
                  <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-600 text-xs gap-1">
                    <AlertTriangle className="h-3.5 w-3.5" /> High Sensitivity
                  </Badge>
                </div>
                <CardDescription className="text-xs leading-relaxed">
                  Upload a previously generated full backup ZIP archive to replace existing POS database records.
                  An automated safety backup will be created and verified before any data is modified.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-6">
                {/* Upload Area / Dropzone */}
                <div
                  onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={handleDrop}
                  className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors flex flex-col items-center justify-center gap-3 cursor-pointer ${
                    isDragOver
                      ? "border-primary bg-primary/5"
                      : "border-border/80 hover:border-primary/50 bg-muted/20"
                  }`}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".zip"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        handleFileSelect(e.target.files[0]);
                      }
                    }}
                  />

                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                    <UploadCloud className="h-7 w-7" />
                  </div>

                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      Drag & drop your backup archive here, or <span className="text-primary underline">browse</span>
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Only valid .zip archives generated by Super Bakery POS are supported (Max 100 MB).
                    </p>
                  </div>
                </div>

                {/* Selected File Details */}
                {restoreFile && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-border/80 bg-card shadow-2xs">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600">
                        <FileArchive className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-foreground truncate">{restoreFile.name}</div>
                        <div className="text-xs text-muted-foreground">Size: {formatBytes(restoreFile.size)}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setRestoreFile(null);
                          setValidationResult(null);
                        }}
                        disabled={isValidating || isRestoring}
                        className="h-9 text-xs text-destructive hover:bg-destructive/10"
                      >
                        <X className="h-3.5 w-3.5 mr-1" /> Remove
                      </Button>

                      <Button
                        size="sm"
                        onClick={handleValidateBackup}
                        disabled={isValidating || isRestoring}
                        className="h-9 text-xs font-semibold gap-1.5"
                      >
                        {isValidating ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Validating Archive...
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Validate Backup
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Validation Preview Card */}
                {validationResult && (
                  <div className={`rounded-xl border p-5 space-y-4 ${
                    validationResult.isValid && validationResult.canRestore
                      ? "border-emerald-500/40 bg-emerald-500/5"
                      : "border-destructive/40 bg-destructive/5"
                  }`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        {validationResult.isValid && validationResult.canRestore ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className="h-5 w-5 text-destructive shrink-0" />
                        )}
                        <div>
                          <h4 className="text-sm font-bold text-foreground">
                            {validationResult.isValid && validationResult.canRestore
                              ? "Backup Validated & Compatible"
                              : "Backup Validation Issues Detected"}
                          </h4>
                          <p className="text-xs text-muted-foreground">
                            Format: {validationResult.backupFormat} • Type: {validationResult.backupType.toUpperCase()}
                          </p>
                        </div>
                      </div>

                      <Badge variant={validationResult.isValid && validationResult.canRestore ? "default" : "destructive"}>
                        {validationResult.isValid && validationResult.canRestore ? "PASS" : "INCOMPATIBLE"}
                      </Badge>
                    </div>

                    {/* Metadata Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="rounded-lg border border-border/60 bg-card p-2.5">
                        <div className="text-muted-foreground text-[10px]">Total Tables</div>
                        <div className="font-bold text-foreground mt-0.5">{validationResult.totalTables} Tables</div>
                      </div>
                      <div className="rounded-lg border border-border/60 bg-card p-2.5">
                        <div className="text-muted-foreground text-[10px]">Total Records</div>
                        <div className="font-bold text-foreground mt-0.5">{validationResult.totalRecords.toLocaleString()} Records</div>
                      </div>
                      <div className="rounded-lg border border-border/60 bg-card p-2.5">
                        <div className="text-muted-foreground text-[10px]">Created Date</div>
                        <div className="font-bold text-foreground mt-0.5 truncate">{validationResult.createdAt ? new Date(validationResult.createdAt).toLocaleDateString() : "Legacy"}</div>
                      </div>
                      <div className="rounded-lg border border-border/60 bg-card p-2.5">
                        <div className="text-muted-foreground text-[10px]">SHA-256 Checksum</div>
                        <div className="font-mono text-foreground mt-0.5 truncate text-[10px]" title={validationResult.fileHash}>
                          {validationResult.fileHash.slice(0, 16)}...
                        </div>
                      </div>
                    </div>

                    {/* Warnings & Errors */}
                    {validationResult.errors.length > 0 && (
                      <div className="rounded-lg bg-destructive/10 border border-destructive/30 p-3 text-xs text-destructive space-y-1">
                        <div className="font-bold">Errors:</div>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {validationResult.errors.map((e, idx) => (
                            <li key={idx}>{e}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {validationResult.warnings.length > 0 && (
                      <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-700 dark:text-amber-400 space-y-1">
                        <div className="font-bold">Notice:</div>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {validationResult.warnings.map((w, idx) => (
                            <li key={idx}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Impact Statement */}
                    <div className="text-xs text-muted-foreground bg-card/60 border border-border/60 rounded-lg p-3">
                      <strong>Restoration Impact:</strong> {validationResult.restorationImpact}
                    </div>

                    {/* Proceed Button */}
                    {validationResult.isValid && validationResult.canRestore && (
                      <div className="pt-2 flex justify-end">
                        <Button
                          className="bg-destructive hover:bg-destructive/90 text-white font-bold text-xs h-10 px-5 gap-2"
                          onClick={() => {
                            setAdminPassword("");
                            setConfirmPhrase("");
                            setHasAcknowledged(false);
                            setShowConfirmModal(true);
                          }}
                        >
                          <AlertTriangle className="h-4 w-4" />
                          Proceed to Restore Database
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* ===================================================================
              TAB 3: BACKUP HISTORY (SECTION C)
              =================================================================== */}
          <TabsContent value="backup_history" className="space-y-4 m-0">
            <Card className="border-border/80 shadow-card">
              <CardHeader className="pb-3 border-b border-border/70">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <CardTitle className="text-base font-bold flex items-center gap-2">
                      <History className="h-4 w-4 text-primary" />
                      Backup History & Archive Register
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Permanent audit record of generated full, custom, and automated safety backups.
                    </CardDescription>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <div className="relative flex-1 sm:w-64">
                      <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                      <Input
                        placeholder="Search backup ID or filename..."
                        value={backupSearch}
                        onChange={(e) => {
                          setBackupSearch(e.target.value);
                          setBackupPage(1);
                        }}
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-muted/50 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border/60">
                      <tr>
                        <th className="px-4 py-3">Backup ID</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Filename</th>
                        <th className="px-4 py-3">Size</th>
                        <th className="px-4 py-3">Records</th>
                        <th className="px-4 py-3">Created By</th>
                        <th className="px-4 py-3">Timestamp</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {backupHistoryData?.items && backupHistoryData.items.length > 0 ? (
                        backupHistoryData.items.map((item) => (
                          <tr key={item.backupId || item.id} className="hover:bg-muted/30 transition-colors">
                            <td className="px-4 py-2.5 font-mono font-medium text-foreground">{item.backupId}</td>
                            <td className="px-4 py-2.5">
                              <Badge variant={item.backupType === "safety" ? "outline" : item.backupType === "full" ? "default" : "secondary"} className="text-[10px]">
                                {item.backupType.toUpperCase()}
                              </Badge>
                            </td>
                            <td className="px-4 py-2.5 text-muted-foreground font-mono truncate max-w-xs">{item.filename}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{formatBytes(item.fileSize)}</td>
                            <td className="px-4 py-2.5 font-mono text-muted-foreground">{item.totalRecords.toLocaleString()}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{item.createdBy || "admin"}</td>
                            <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">
                              {new Date(item.createdAt).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {item.hasLocalFile ? (
                                <a
                                  href={`/api/backup/download/${item.backupId}`}
                                  download={item.filename}
                                  className="inline-flex items-center gap-1 text-primary hover:underline font-semibold"
                                >
                                  <Download className="h-3 w-3" /> Download
                                </a>
                              ) : (
                                <span className="text-muted-foreground/60 text-[10px]">Downloaded</span>
                              )}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                            No backup history records found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {backupHistoryData && backupHistoryData.total > backupHistoryData.limit && (
                  <div className="flex items-center justify-between p-3 border-t border-border/60 text-xs text-muted-foreground">
                    <div>
                      Page {backupPage} of {Math.ceil(backupHistoryData.total / backupHistoryData.limit)} ({backupHistoryData.total} items)
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setBackupPage((p) => Math.max(p - 1, 1))}
                        disabled={backupPage <= 1}
                        className="h-7 w-7 p-0"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setBackupPage((p) => p + 1)}
                        disabled={backupPage >= Math.ceil(backupHistoryData.total / backupHistoryData.limit)}
                        className="h-7 w-7 p-0"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* ===================================================================
              TAB 4: RESTORATION HISTORY (SECTION D)
              =================================================================== */}
          <TabsContent value="restore_history" className="space-y-4 m-0">
            <Card className="border-border/80 shadow-card">
              <CardHeader className="pb-3 border-b border-border/70">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <CardTitle className="text-base font-bold flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-primary" />
                      Restoration Audit History
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Permanent audit record of all full replacements, durations, safety backup links, and integrity verifications.
                    </CardDescription>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <div className="relative flex-1 sm:w-64">
                      <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                      <Input
                        placeholder="Search restore ID or filename..."
                        value={restoreSearch}
                        onChange={(e) => {
                          setRestoreSearch(e.target.value);
                          setRestoreHistPage(1);
                        }}
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-muted/50 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border/60">
                      <tr>
                        <th className="px-4 py-3">Restoration ID</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Source Archive</th>
                        <th className="px-4 py-3">Restored Data</th>
                        <th className="px-4 py-3">Safety Backup</th>
                        <th className="px-4 py-3">Duration</th>
                        <th className="px-4 py-3">Admin</th>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3 text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {restoreHistoryData?.items && restoreHistoryData.items.length > 0 ? (
                        restoreHistoryData.items.map((item) => (
                          <tr key={item.restorationId || item.id} className="hover:bg-muted/30 transition-colors">
                            <td className="px-4 py-2.5 font-mono font-medium text-foreground">{item.restorationId}</td>
                            <td className="px-4 py-2.5">
                              <Badge variant={item.status === "completed" ? "default" : "destructive"} className="text-[10px]">
                                {item.status.toUpperCase()}
                              </Badge>
                            </td>
                            <td className="px-4 py-2.5 text-muted-foreground font-mono truncate max-w-xs">{item.filename}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">
                              {item.restoredRecords.toLocaleString()} rec / {item.restoredTables} tbl
                            </td>
                            <td className="px-4 py-2.5 font-mono text-muted-foreground text-[10px] truncate max-w-[140px]" title={item.safetyBackupRef || ""}>
                              {item.safetyBackupRef || "N/A"}
                            </td>
                            <td className="px-4 py-2.5 text-muted-foreground">{item.durationSeconds}s</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{item.initiatedBy || "admin"}</td>
                            <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">
                              {new Date(item.createdAt).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {item.verificationSummary && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setViewVerificationItem(item)}
                                  className="h-7 text-[11px] text-primary"
                                >
                                  <Info className="h-3 w-3 mr-1" /> View
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">
                            No restoration history records found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {restoreHistoryData && restoreHistoryData.total > restoreHistoryData.limit && (
                  <div className="flex items-center justify-between p-3 border-t border-border/60 text-xs text-muted-foreground">
                    <div>
                      Page {restoreHistPage} of {Math.ceil(restoreHistoryData.total / restoreHistoryData.limit)} ({restoreHistoryData.total} items)
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setRestoreHistPage((p) => Math.max(p - 1, 1))}
                        disabled={restoreHistPage <= 1}
                        className="h-7 w-7 p-0"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setRestoreHistPage((p) => p + 1)}
                        disabled={restoreHistPage >= Math.ceil(restoreHistoryData.total / restoreHistoryData.limit)}
                        className="h-7 w-7 p-0"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* =======================================================================
          MODAL 1: ADMINISTRATOR CONFIRMATION & RE-AUTHENTICATION DIALOG
          ======================================================================= */}
      <Dialog open={showConfirmModal} onOpenChange={setShowConfirmModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              <DialogTitle>Confirm Database Replacement</DialogTitle>
            </div>
            <DialogDescription className="text-xs leading-relaxed pt-2">
              Restoring this backup will replace the current POS business data with data from the selected backup.
              Transactions created after the backup date may be lost. A safety backup of the current database will be created automatically before restoration.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            {/* Acknowledgement Checkbox */}
            <div className="flex items-start gap-2.5 p-3 rounded-lg border border-border/80 bg-muted/40">
              <Checkbox
                id="ack-checkbox"
                checked={hasAcknowledged}
                onCheckedChange={(c) => setHasAcknowledged(Boolean(c))}
                className="mt-0.5"
              />
              <Label htmlFor="ack-checkbox" className="text-xs leading-normal cursor-pointer select-none">
                I understand that this action replaces existing business transactions with data from the backup archive.
              </Label>
            </div>

            {/* Admin Password Re-auth */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-primary" />
                Administrator Password
              </Label>
              <Input
                type="password"
                placeholder="Enter your current password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                className="h-9 text-xs"
              />
            </div>

            {/* Typed Phrase Confirmation */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">
                Type <span className="font-mono text-destructive font-bold">RESTORE DATABASE</span> to confirm:
              </Label>
              <Input
                placeholder="RESTORE DATABASE"
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                className="h-9 text-xs font-mono"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setShowConfirmModal(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={!hasAcknowledged || confirmPhrase.trim() !== "RESTORE DATABASE" || !adminPassword}
              onClick={handleStartRestoration}
              className="gap-1.5 font-bold"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Start Restoration
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* =======================================================================
          MODAL 2: LIVE RESTORATION PROGRESS & RESULT DIALOG
          ======================================================================= */}
      <Dialog open={showProgressModal} onOpenChange={(open) => !isRestoring && setShowProgressModal(open)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Database className="h-5 w-5 text-primary" />
              <DialogTitle>
                {isRestoring ? "Database Restoration in Progress" : restoreErrorMsg ? "Restoration Failed" : "Restoration Complete"}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              {isRestoring
                ? "Please keep this browser window open. The server is executing atomic replacement."
                : restoreErrorMsg
                ? "The database operation encountered an error and was safely rolled back."
                : "All database tables and sequences have been verified."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-3">
            {/* Progress Bar */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground">
                  Step {activeStageIndex} of {RESTORATION_STAGES.length}
                </span>
                <span className="font-mono text-muted-foreground">
                  {Math.round((activeStageIndex / RESTORATION_STAGES.length) * 100)}%
                </span>
              </div>
              <Progress value={(activeStageIndex / RESTORATION_STAGES.length) * 100} className="h-2" />
            </div>

            {/* Current Stage Message */}
            <div className="rounded-lg border border-border/80 bg-muted/30 p-3 text-xs flex items-center gap-2.5">
              {isRestoring ? (
                <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
              ) : restoreErrorMsg ? (
                <AlertCircle className="h-4 w-4 text-destructive shrink-0" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              )}
              <span className="font-medium text-foreground">{progressMessage}</span>
            </div>

            {/* Error Message Box */}
            {restoreErrorMsg && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <strong>Error Details:</strong> {restoreErrorMsg}
              </div>
            )}

            {/* Success Details Box */}
            {restoreSuccessData && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs space-y-2 text-foreground">
                <div className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" />
                  Restoration Verified Successfully!
                </div>
                <div className="text-muted-foreground">
                  Restored {restoreSuccessData.restoredRecords?.toLocaleString()} records across {restoreSuccessData.restoredTables} tables in {restoreSuccessData.durationSeconds}s.
                </div>
                <div className="text-muted-foreground text-[11px]">
                  Safety backup preserved at: <span className="font-mono font-medium text-foreground">{restoreSuccessData.safetyBackup}</span>
                </div>
                <div className="pt-1 text-[11px] font-semibold text-primary">
                  All previous user sessions have been invalidated. Please log in again to resume counter checkout.
                </div>
              </div>
            )}

            {/* 12 Stages Checklist */}
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1 text-xs">
              {RESTORATION_STAGES.map((stage, idx) => {
                const stageNum = idx + 1;
                const isPassed = stageNum < activeStageIndex || (!isRestoring && !restoreErrorMsg);
                const isCurrent = stageNum === activeStageIndex && isRestoring;
                return (
                  <div
                    key={idx}
                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md transition-colors ${
                      isCurrent
                        ? "bg-primary/10 text-primary font-semibold"
                        : isPassed
                        ? "text-foreground"
                        : "text-muted-foreground/50"
                    }`}
                  >
                    {isPassed ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    ) : isCurrent ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                    ) : (
                      <span className="h-3.5 w-3.5 flex items-center justify-center text-[10px] text-muted-foreground/60">•</span>
                    )}
                    <span>{stage}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <DialogFooter>
            {!isRestoring && (
              <Button
                size="sm"
                className="w-full sm:w-auto"
                onClick={() => {
                  setShowProgressModal(false);
                  if (restoreSuccessData) {
                    // Redirect to login page to re-authenticate session
                    window.location.href = "/";
                  }
                }}
              >
                {restoreSuccessData ? "Proceed to Login" : "Close"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* =======================================================================
          MODAL 3: VIEW VERIFICATION SUMMARY DIALOG
          ======================================================================= */}
      <Dialog open={Boolean(viewVerificationItem)} onOpenChange={(open) => !open && setViewVerificationItem(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              Restoration Verification Report
            </DialogTitle>
            <DialogDescription className="text-xs">
              Operation ID: {viewVerificationItem?.restorationId}
            </DialogDescription>
          </DialogHeader>

          {viewVerificationItem?.verificationSummary && (
            <div className="py-2">
              <pre className="p-3 rounded-lg bg-muted/60 border border-border/70 text-[11px] font-mono overflow-x-auto text-foreground">
                {JSON.stringify(JSON.parse(viewVerificationItem.verificationSummary), null, 2)}
              </pre>
            </div>
          )}

          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setViewVerificationItem(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
