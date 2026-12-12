import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useState, useEffect, useRef } from "react";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Building, ImageIcon, MessageSquareText, Printer, ReceiptText, Settings, Trash2, Upload } from "lucide-react";
import { DEFAULT_RECEIPT_SETTINGS, getReceiptSettings, getNormalizedPrintCalibration, type ReceiptSettings } from "@/lib/receipt-generator";

interface CompanySettings extends ReceiptSettings {
  id?: number;
  companyName: string;
  logo?: string | null;
  address?: string | null;
  phone1?: string | null;
  phone2?: string | null;
  printerType: string;
}

const defaultCompanyForm: CompanySettings = {
  companyName: "My Company",
  logo: "",
  address: "",
  phone1: "",
  phone2: "",
  printerType: "a4",
  ...DEFAULT_RECEIPT_SETTINGS,
};

const asNumber = (value: string) => (value === "" ? 0 : Number(value));

const ALLOWED_LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const optimizeLogo = (file: File): Promise<string> => new Promise((resolve, reject) => {
  if (!ALLOWED_LOGO_TYPES.has(file.type)) {
    reject(new Error("Only PNG, JPG, and WEBP logo images are supported."));
    return;
  }

  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  image.onerror = () => {
    URL.revokeObjectURL(objectUrl);
    reject(new Error("Unable to process the logo image."));
  };
  image.onload = () => {
    URL.revokeObjectURL(objectUrl);
    const maxDimension = 1200;
    const scale = Math.min(1, maxDimension / image.naturalWidth, maxDimension / image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      reject(new Error("Unable to process the logo image."));
      return;
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    resolve(canvas.toDataURL("image/webp", 0.85));
  };
  image.src = objectUrl;
});

function ReceiptSettingsPreview({ settings, companyName }: { settings: ReceiptSettings; companyName: string }) {
  const smsPreview = settings.receiptSmsTemplate
    .replaceAll("{companyName}", companyName || "My Company")
    .replaceAll("{customerName}", "Walk-in Customer")
    .replaceAll("{footerNote}", settings.receiptFooterNote);

  return (
    <aside className="lg:sticky lg:top-6">
      <Card className="overflow-hidden">
        <CardHeader className="border-b bg-muted/30 pb-4">
          <CardTitle className="text-base">Live receipt preview</CardTitle>
          <CardDescription>Preview updates as you adjust the controls.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 p-4">
          <article className="mx-auto w-full max-w-[320px] bg-white px-3 py-4 font-serif text-black shadow-sm ring-1 ring-black/15">
            <header className="mb-3 text-center">
              <h2 className="font-bold uppercase tracking-[0.08em]" style={{ fontSize: settings.receiptHeaderFontSize }}>
                {companyName || "MY COMPANY"}
              </h2>
              <p className="mt-1 text-[11px] font-semibold">Sample receipt</p>
            </header>
            <div className="mb-3 border border-black text-[10px]">
              <div className="grid grid-cols-2">
                <div className="border-r border-black px-1.5 py-1">Receipt No: <strong>000123</strong></div>
                <div className="px-1.5 py-1">Date: Aug-22-2026</div>
              </div>
            </div>
            <table className="w-full table-fixed border-collapse" style={{ fontSize: settings.receiptBodyFontSize }}>
              <thead>
                <tr className="bg-black text-white">
                  <th className="border border-black px-0.5 text-right" style={{ width: `${settings.receiptQuantityWidth / 90 * 100}%` }}>Qty</th>
                  <th className="border border-black px-1 text-left" style={{ width: `${settings.receiptItemNameWidth / 90 * 100}%` }}>Item Name</th>
                  <th className="border border-black px-0.5 text-right" style={{ width: `${settings.receiptPriceWidth / 90 * 100}%` }}>Price</th>
                  <th className="border border-black px-0.5 text-right" style={{ width: `${settings.receiptTotalWidth / 90 * 100}%` }}>Sum</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ height: settings.receiptRowHeight }}>
                  <td className="border border-black px-0.5 text-right">2</td>
                  <td className="border border-black px-1 uppercase">Fresh bread</td>
                  <td className="border border-black px-0.5 text-right">120</td>
                  <td className="border border-black px-0.5 text-right font-semibold">240</td>
                </tr>
                <tr style={{ height: settings.receiptRowHeight }}>
                  <td className="border border-black px-0.5 text-right">1</td>
                  <td className="border border-black px-1 uppercase">Chocolate cake</td>
                  <td className="border border-black px-0.5 text-right">950</td>
                  <td className="border border-black px-0.5 text-right font-semibold">950</td>
                </tr>
              </tbody>
            </table>
            <div className="mt-3 border-t border-black pt-2 text-right" style={{ fontSize: settings.receiptFooterFontSize }}>
              <strong>Total Bill: 1,190</strong>
            </div>
            <footer className="mt-4 border-t-2 border-black pt-2 text-center font-semibold" style={{ fontSize: settings.receiptFooterFontSize }}>
              <p>{settings.receiptFooterNote || "—"}</p>
              <p className="mt-1 text-[8px]">Software by NORAIZ ph:0304-7991150</p>
            </footer>
          </article>
          {settings.receiptSmsEnabled && (
            <div className="rounded-md border border-dashed bg-muted/40 p-3 text-sm">
              <p className="mb-1 flex items-center gap-2 font-medium"><MessageSquareText className="h-4 w-4" /> SMS footer preview</p>
              <p className="text-muted-foreground">{smsPreview}</p>
            </div>
          )}
        </CardContent>
      </Card>
    </aside>
  );
}

export default function SettingsPage() {
  const { toast } = useToast();
  const [companyForm, setCompanyForm] = useState<CompanySettings>(defaultCompanyForm);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const { data: companySettings, isLoading } = useQuery<Partial<CompanySettings>>({
    queryKey: ["/api/settings/company"],
  });

  useEffect(() => {
    if (companySettings) {
      setCompanyForm({
        ...defaultCompanyForm,
        ...companySettings,
        companyName: companySettings.companyName || "My Company",
        logo: companySettings.logo || "",
        address: companySettings.address || "",
        phone1: companySettings.phone1 || "",
        phone2: companySettings.phone2 || "",
        printerType: companySettings.printerType || "a4",
        ...getReceiptSettings(companySettings),
      });
    }
  }, [companySettings]);

  const updateSettingsMutation = useMutation({
    mutationFn: async (data: Partial<CompanySettings>) => apiRequest("PUT", "/api/settings/company", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/settings/company"] });
      toast({ title: "Settings saved successfully" });
    },
    onError: async (error: Error) => {
      toast({ title: error.message || "Failed to save settings", variant: "destructive" });
    }
  });

  const handleSaveCompany = () => updateSettingsMutation.mutate({
    companyName: companyForm.companyName,
    logo: companyForm.logo || null,
    address: companyForm.address || null,
    phone1: companyForm.phone1 || null,
    phone2: companyForm.phone2 || null,
  });

  const handleSavePrinter = () => updateSettingsMutation.mutate({ printerType: companyForm.printerType });

  const receiptColumnsTotal = companyForm.receiptItemNameWidth
    + companyForm.receiptQuantityWidth
    + companyForm.receiptPriceWidth
    + companyForm.receiptTotalWidth;
  const receiptSettings = getReceiptSettings(companyForm);
  const printCalibration = getNormalizedPrintCalibration(receiptSettings);
  const updateReceiptValue = <K extends keyof ReceiptSettings>(key: K, value: ReceiptSettings[K]) => {
    setCompanyForm((current) => ({ ...current, [key]: value }));
  };
  const handleSaveReceipt = () => {
    if (receiptColumnsTotal !== 90) {
      toast({ title: "Column widths must total 90%", description: "The four column widths must total 90% and are automatically scaled to 100% of the receipt table.", variant: "destructive" });
      return;
    }
    updateSettingsMutation.mutate({
      receiptRowHeight: companyForm.receiptRowHeight,
      receiptItemNameWidth: companyForm.receiptItemNameWidth,
      receiptQuantityWidth: companyForm.receiptQuantityWidth,
      receiptPriceWidth: companyForm.receiptPriceWidth,
      receiptTotalWidth: companyForm.receiptTotalWidth,
      receiptHeaderFontSize: companyForm.receiptHeaderFontSize,
      receiptBodyFontSize: companyForm.receiptBodyFontSize,
      receiptFooterFontSize: companyForm.receiptFooterFontSize,
      receiptFooterNote: companyForm.receiptFooterNote,
      receiptSmsEnabled: companyForm.receiptSmsEnabled,
      receiptSmsTemplate: companyForm.receiptSmsTemplate,
      receiptPrintableWidthMm: printCalibration.printableWidthMm,
      receiptHorizontalOffsetMm: printCalibration.effectiveOffsetMm,
      receiptTopPaddingMm: printCalibration.topPaddingMm,
    });
  };

  if (isLoading) return <div className="p-6">Loading settings...</div>;

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center gap-3">
        <Settings className="h-8 w-8 text-primary" />
        <h1 className="text-3xl font-bold">Settings</h1>
      </div>

      <Tabs defaultValue="company" className="w-full">
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="company">Company Info</TabsTrigger>
          <TabsTrigger value="printer">Printer Settings</TabsTrigger>
          <TabsTrigger value="receipt">Receipt Settings</TabsTrigger>
        </TabsList>

        <TabsContent value="company" className="space-y-6">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Building className="h-5 w-5" />Company Information</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2"><Label htmlFor="companyName">Company Name</Label><Input id="companyName" value={companyForm.companyName} onChange={(e) => setCompanyForm({ ...companyForm, companyName: e.target.value })} placeholder="Enter company name" data-testid="input-company-name" /></div>
              <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
                <div>
                  <Label className="flex items-center gap-2"><ImageIcon className="h-4 w-4 text-primary" />Company Logo</Label>
                  <p className="mt-1 text-sm text-muted-foreground">Upload a PNG, JPG, or WEBP logo. It will appear on the login screen.</p>
                </div>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border bg-background shadow-sm">
                    {companyForm.logo ? (
                      <img src={companyForm.logo} alt="Company logo preview" className="h-full w-full object-contain p-2" />
                    ) : (
                      <Building className="h-9 w-9 text-muted-foreground/50" />
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      ref={logoInputRef}
                      id="company-logo"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="max-w-xs cursor-pointer"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                         if (file.size > 5_000_000) {
                           toast({ title: "Logo is too large", description: "Please choose an image smaller than 5 MB.", variant: "destructive" });
                          event.target.value = "";
                          return;
                        }
                         optimizeLogo(file)
                           .then((logo) => setCompanyForm((current) => ({ ...current, logo })))
                           .catch((error: Error) => {
                             toast({ title: "Logo could not be processed", description: error.message, variant: "destructive" });
                             event.target.value = "";
                           });
                      }}
                      data-testid="input-company-logo"
                    />
                    {companyForm.logo && (
                      <Button type="button" variant="outline" onClick={() => {
                        setCompanyForm((current) => ({ ...current, logo: "" }));
                        if (logoInputRef.current) logoInputRef.current.value = "";
                      }} data-testid="button-remove-company-logo">
                        <Trash2 className="mr-2 h-4 w-4" />Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>
              <div className="grid gap-2"><Label htmlFor="address">Address</Label><Input id="address" value={companyForm.address || ""} onChange={(e) => setCompanyForm({ ...companyForm, address: e.target.value })} placeholder="Enter company address" data-testid="input-company-address" /></div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="grid gap-2"><Label htmlFor="phone1">Phone Number 1</Label><Input id="phone1" value={companyForm.phone1 || ""} onChange={(e) => setCompanyForm({ ...companyForm, phone1: e.target.value })} placeholder="e.g. 0300-1234567" data-testid="input-company-phone1" /></div>
                <div className="grid gap-2"><Label htmlFor="phone2">Phone Number 2</Label><Input id="phone2" value={companyForm.phone2 || ""} onChange={(e) => setCompanyForm({ ...companyForm, phone2: e.target.value })} placeholder="e.g. 042-35678901" data-testid="input-company-phone2" /></div>
              </div>
              <Button onClick={handleSaveCompany} disabled={updateSettingsMutation.isPending} data-testid="button-save-company">Save Company Info</Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="printer" className="space-y-6">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Printer className="h-5 w-5" />Printer Settings</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="printer-type">Paper Size for Receipt</Label>
                <Select value={companyForm.printerType} onValueChange={(v) => setCompanyForm({ ...companyForm, printerType: v })}>
                  <SelectTrigger id="printer-type" data-testid="select-printer-type"><SelectValue placeholder="Select paper size" /></SelectTrigger>
                  <SelectContent><SelectItem value="a4">A4 Paper (Standard)</SelectItem><SelectItem value="thermal">Thermal Paper (80mm)</SelectItem></SelectContent>
                </Select>
                <p className="mt-1 text-sm text-muted-foreground">{companyForm.printerType === "thermal" ? "Thermal paper is suitable for POS thermal printers (80mm width)" : "A4 paper is standard size for regular printers"}</p>
              </div>
              <Button onClick={handleSavePrinter} disabled={updateSettingsMutation.isPending} data-testid="button-save-printer">Save Printer Settings</Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="receipt" className="mt-6">
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><ReceiptText className="h-5 w-5" />Receipt layout</CardTitle>
                  <CardDescription>These values apply to receipt preview, browser printing, and PDF downloads. The four configurable columns total 90% and are automatically scaled across the full table width.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="grid gap-2 sm:max-w-xs">
                    <Label htmlFor="receipt-row-height">Item row height (px)</Label>
                    <Input id="receipt-row-height" type="number" min={16} max={80} value={companyForm.receiptRowHeight} onChange={(e) => updateReceiptValue("receiptRowHeight", asNumber(e.target.value))} />
                    <p className="text-xs text-muted-foreground">16–80 px</p>
                  </div>
                  <fieldset className="space-y-3">
                    <legend className="font-medium">Item table column widths</legend>
                    <p className={`text-sm ${receiptColumnsTotal === 90 ? "text-muted-foreground" : "font-medium text-destructive"}`}>Configured total: {receiptColumnsTotal}% of 90%</p>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      {([
                        ["receiptItemNameWidth", "Item name", 20, 70],
                        ["receiptQuantityWidth", "Quantity", 8, 35],
                        ["receiptPriceWidth", "Price", 8, 30],
                        ["receiptTotalWidth", "Total", 8, 35],
                      ] as const).map(([key, label, min, max]) => (
                        <div className="grid gap-2" key={key}>
                          <Label htmlFor={key}>{label} (%)</Label>
                          <Input id={key} type="number" min={min} max={max} value={companyForm[key]} onChange={(e) => updateReceiptValue(key, asNumber(e.target.value))} />
                        </div>
                      ))}
                    </div>
                  </fieldset>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Printer className="h-5 w-5" />Thermal print calibration (80mm)</CardTitle>
                  <CardDescription>Fine-tune alignment for physical 80mm thermal printers. The receipt is centered inside the 80mm roll by default and automatically clamped so calibration cannot cause horizontal overflow.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="grid gap-2">
                      <Label htmlFor="receiptPrintableWidthMm">Printable receipt width (mm)</Label>
                      <Input
                        id="receiptPrintableWidthMm"
                        type="number"
                        step={0.5}
                        min={58}
                        max={78}
                        value={companyForm.receiptPrintableWidthMm}
                        onChange={(e) => updateReceiptValue("receiptPrintableWidthMm", asNumber(e.target.value))}
                        data-testid="input-receipt-printable-width"
                      />
                      <p className="text-xs text-muted-foreground">58–78 mm (default 72 mm)</p>
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="receiptHorizontalOffsetMm">Horizontal print offset (mm)</Label>
                      <Input
                        id="receiptHorizontalOffsetMm"
                        type="number"
                        step={0.5}
                        min={-printCalibration.maxSafeOffsetMm}
                        max={printCalibration.maxSafeOffsetMm}
                        value={companyForm.receiptHorizontalOffsetMm}
                        onChange={(e) => updateReceiptValue("receiptHorizontalOffsetMm", asNumber(e.target.value))}
                        data-testid="input-receipt-horizontal-offset"
                      />
                      <p className="text-xs text-muted-foreground">-{printCalibration.maxSafeOffsetMm} to +{printCalibration.maxSafeOffsetMm} mm (+ shifts right, - shifts left)</p>
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="receiptTopPaddingMm">Top print padding (mm)</Label>
                      <Input
                        id="receiptTopPaddingMm"
                        type="number"
                        step={0.5}
                        min={0}
                        max={15}
                        value={companyForm.receiptTopPaddingMm}
                        onChange={(e) => updateReceiptValue("receiptTopPaddingMm", asNumber(e.target.value))}
                        data-testid="input-receipt-top-padding"
                      />
                      <p className="text-xs text-muted-foreground">0–15 mm (default 0 mm)</p>
                    </div>
                  </div>
                  <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground" data-testid="receipt-calibration-summary">
                    Effective 80mm layout: <strong>{printCalibration.marginLeftMm} mm</strong> left margin + <strong>{printCalibration.printableWidthMm} mm</strong> receipt + <strong>{printCalibration.marginRightMm} mm</strong> right margin = <strong>{printCalibration.paperWidthMm} mm</strong> total (top padding: <strong>{printCalibration.topPaddingMm} mm</strong>).
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader><CardTitle>Receipt typography and footer</CardTitle><CardDescription>Set the font size for the receipt header, body, and totals/footer independently.</CardDescription></CardHeader>
                <CardContent className="space-y-6">
                  <div className="grid gap-4 sm:grid-cols-3">
                    {([
                      ["receiptHeaderFontSize", "Header font (px)", 12, 32],
                      ["receiptBodyFontSize", "Body font (px)", 8, 20],
                      ["receiptFooterFontSize", "Totals & footer font (px)", 8, 20],
                    ] as const).map(([key, label, min, max]) => (
                      <div className="grid gap-2" key={key}>
                        <Label htmlFor={key}>{label}</Label>
                        <Input id={key} type="number" min={min} max={max} value={companyForm[key]} onChange={(e) => updateReceiptValue(key, asNumber(e.target.value))} />
                      </div>
                    ))}
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="receipt-footer-note">Footer / thank-you note</Label>
                    <Textarea id="receipt-footer-note" value={companyForm.receiptFooterNote} maxLength={300} rows={3} onChange={(e) => updateReceiptValue("receiptFooterNote", e.target.value)} />
                    <p className="text-xs text-muted-foreground">{companyForm.receiptFooterNote.length}/300 characters</p>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader><CardTitle className="flex items-center gap-2"><MessageSquareText className="h-5 w-5" />SMS footer note</CardTitle><CardDescription>This controls only the stored SMS footer template; this app does not send SMS messages.</CardDescription></CardHeader>
                <CardContent className="space-y-5">
                  <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
                    <div><Label htmlFor="receipt-sms-enabled" className="font-medium">Include an SMS footer note</Label><p className="mt-1 text-sm text-muted-foreground">Enable to store and preview the template.</p></div>
                    <Switch id="receipt-sms-enabled" checked={companyForm.receiptSmsEnabled} onCheckedChange={(checked) => updateReceiptValue("receiptSmsEnabled", checked)} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="receipt-sms-template">SMS template</Label>
                    <Textarea id="receipt-sms-template" value={companyForm.receiptSmsTemplate} maxLength={500} rows={4} disabled={!companyForm.receiptSmsEnabled} onChange={(e) => updateReceiptValue("receiptSmsTemplate", e.target.value)} />
                    <p className="text-xs text-muted-foreground">Available placeholders: {"{companyName}"}, {"{customerName}"}, {"{footerNote}"}. {companyForm.receiptSmsTemplate.length}/500 characters</p>
                  </div>
                </CardContent>
              </Card>

              <Button onClick={handleSaveReceipt} disabled={updateSettingsMutation.isPending || receiptColumnsTotal !== 90} data-testid="button-save-receipt-settings">
                Save Receipt Settings
              </Button>
            </div>
            <ReceiptSettingsPreview settings={receiptSettings} companyName={companyForm.companyName} />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
