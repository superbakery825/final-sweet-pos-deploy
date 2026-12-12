import { useState, useEffect, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Download, Printer } from "lucide-react";
import { format } from "date-fns";
import { ReceiptData, downloadReceiptPDF, getReceiptSettings, getNormalizedPrintCalibration } from "@/lib/receipt-generator";

interface ReceiptPreviewProps {
  data: ReceiptData | null;
  onClose: () => void;
  onPrint?: () => void;
}

const money = (value: number, precision = 0) => Number(value || 0).toFixed(precision);
const quantity = (value: number) => {
  const n = Number(value || 0);
  if (Number.isInteger(n)) return String(n);
  return parseFloat(n.toFixed(2)).toString();
};

function ReceiptRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex min-w-0 items-baseline justify-between gap-1 ${strong ? "font-bold" : ""}`}>
      <span className="min-w-0 break-words">{label}</span>
      <span className="shrink-0 whitespace-nowrap tabular-nums font-mono" dir="ltr">{value}</span>
    </div>
  );
}

export function ReceiptPreview({ data, onClose, onPrint = () => window.print() }: ReceiptPreviewProps) {
  const [language, setLanguage] = useState<"english" | "urdu">(data?.receiptLanguage || "english");
  const { data: companySettings } = useQuery<any>({
    queryKey: ["/api/settings/company"],
  });

  useEffect(() => {
    if (data?.receiptLanguage) {
      setLanguage(data.receiptLanguage);
    }
  }, [data]);

  if (!data) return null;

  const settingsCompanyName = companySettings?.companyName || companySettings?.company_name;
  const isPlaceholderName = !data.companyName || data.companyName === "My Company" || data.companyName === "SUPER BAKERY";
  const resolvedCompanyName = (isPlaceholderName && settingsCompanyName) ? settingsCompanyName : (data.companyName || settingsCompanyName || "My Company");
  const resolvedAddress = data.address || companySettings?.address || undefined;
  const resolvedPhone1 = data.phone1 || companySettings?.phone1 || companySettings?.phone_1 || undefined;
  const resolvedPhone2 = data.phone2 || companySettings?.phone2 || companySettings?.phone_2 || undefined;
  const resolvedReceiptData: ReceiptData = {
    ...data,
    companyName: resolvedCompanyName,
    address: resolvedAddress,
    phone1: resolvedPhone1,
    phone2: resolvedPhone2,
    receiptSettings: data.receiptSettings || companySettings,
  };

  const totalQty = data.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const isFinanceReceipt = data.receiptType === "finance";
  const partyLabel = data.partyLabel || "Customer";
  const receiptSettings = getReceiptSettings(resolvedReceiptData.receiptSettings);
  const printCalibration = getNormalizedPrintCalibration(receiptSettings);
  const printCalibrationStyle = {
    "--receipt-print-width": `${printCalibration.printableWidthMm}mm`,
    "--receipt-print-margin-left": `${printCalibration.marginLeftMm}mm`,
    "--receipt-print-top-padding": `${printCalibration.topPaddingMm}mm`,
  } as CSSProperties;
  const isWalkIn = !data.customerName || data.customerName.toLowerCase() === "walk-in customer" || data.customerName.toLowerCase() === "walk-in" || data.customerName.toLowerCase() === "walk-in vendor";
  const displayName = isWalkIn ? "Walk-in" : data.customerName;
  const hasAccountLedger = data.hasAccountLedger ?? (!isWalkIn && (Boolean(data.previousBalance && Math.abs(data.previousBalance) > 0.001) || Boolean(data.totalPayable && Math.abs(data.totalPayable - data.balance) > 0.001)));

  return (
    <Dialog open={!!data} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="receipt-preview-dialog flex w-[calc(100vw-1rem)] max-w-md max-h-[calc(100dvh-1rem)] flex-col overflow-hidden p-4 sm:p-6">
        <DialogHeader className="no-print">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <DialogTitle className="flex items-center gap-2">
              <Printer className="h-5 w-5" />
              Receipt Preview
            </DialogTitle>
            <div className="flex items-center gap-1 rounded-md bg-muted p-1 text-xs" data-testid="receipt-language-toggle">
              <button
                type="button"
                className={`px-3 py-1 rounded transition-colors ${language === "english" ? "bg-background text-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground"}`}
                onClick={() => setLanguage("english")}
                data-testid="toggle-receipt-english"
              >
                English
              </button>
              <button
                type="button"
                className={`px-3 py-1 rounded font-urdu text-xs transition-colors ${language === "urdu" ? "bg-background text-primary shadow-sm font-bold" : "text-muted-foreground hover:text-foreground"}`}
                onClick={() => setLanguage("urdu")}
                data-testid="toggle-receipt-urdu"
              >
                اردو
              </button>
            </div>
          </div>
        </DialogHeader>

        <div className="receipt-scroll-container min-h-0 w-full flex-1 overflow-auto pb-2 overscroll-contain">
          {language === "urdu" ? (
            /* URDU RECEIPT FORMAT */
            <article
              className="thermal-receipt urdu-receipt receipt-sample-layout mx-auto w-[320px] bg-white px-3 py-4 text-black font-urdu leading-[1.4]"
              dir="rtl"
              style={printCalibrationStyle}
              data-testid="receipt-preview-urdu"
            >
              <header className="mb-3 text-center">
                <h2 className="font-bold tracking-[0.02em]" style={{ fontSize: Math.max(receiptSettings.receiptHeaderFontSize, 17) }}>
                  {resolvedCompanyName}
                </h2>
                {resolvedAddress && <p className="mt-1 text-[12px] font-medium">{resolvedAddress}</p>}
                {(resolvedPhone1 || resolvedPhone2) && (
                  <p className="mt-1 text-[11px] font-medium" dir="ltr">
                    {[resolvedPhone1, resolvedPhone2].filter(Boolean).join("  ")}
                  </p>
                )}
              </header>

              <section className="mb-3 border border-black text-right" style={{ fontSize: receiptSettings.receiptBodyFontSize }}>
                <div className="grid grid-cols-2 border-b border-black">
                  <div className="border-l border-black px-1.5 py-0.5">
                    {isFinanceReceipt ? "انوائس نمبر: " : "رسید نمبر: "}<strong dir="ltr" className="inline-block font-mono">{data.receiptNo}</strong>
                  </div>
                  <div className="px-1.5 py-0.5">تاریخ: <span dir="ltr" className="inline-block font-mono">{format(data.date, "dd-MMM-yyyy")}</span></div>
                </div>
                <div className={`grid grid-cols-2 ${(data.partyAddress || data.salesperson || data.customerPhone) ? "border-b border-black" : ""}`}>
                  <div className="border-l border-black px-1.5 py-0.5">
                    {partyLabel === "Vendor" ? "وینڈر: " : "گاہک: "}<strong>{isWalkIn ? "عام گاہک" : displayName}</strong>
                  </div>
                  <div className="px-1.5 py-0.5">
                    {data.customerPhone ? (
                      <>فون: <span dir="ltr" className="inline-block font-mono">{data.customerPhone}</span></>
                    ) : (
                      <>وقت: <span dir="ltr" className="inline-block font-mono">{format(data.date, "hh:mm a")}</span></>
                    )}
                  </div>
                </div>
                {(data.salesperson || data.customerPhone) && (
                  <div className={`grid grid-cols-2 ${data.partyAddress ? "border-b border-black" : ""}`}>
                    <div className="border-l border-black px-1.5 py-0.5">
                      {data.salesperson ? `سیلزمین: ${data.salesperson}` : "وقت:"}
                    </div>
                    <div className="px-1.5 py-0.5">
                      <span dir="ltr" className="inline-block font-mono">{format(data.date, "hh:mm a")}</span>
                    </div>
                  </div>
                )}
                {data.partyAddress && <div className="border-t border-black px-1.5 py-0.5">پتہ: {data.partyAddress}</div>}
              </section>

              {isFinanceReceipt ? (
                <section className="mb-3 border border-black" style={{ fontSize: receiptSettings.receiptBodyFontSize }}>
                  <div className="border-b border-black bg-black px-1.5 py-1 font-bold text-white text-center">
                    ادائیگی کا خلاصہ
                  </div>
                  <div className="space-y-1 px-2 py-2">
                    <ReceiptRow label="کل واجب الادا رقم:" value={money(data.totalPendingAmount ?? data.previousBalance, 2)} />
                    <ReceiptRow label="ادا شدہ رقم:" value={money(data.paidAmount ?? data.received, 2)} strong />
                    <ReceiptRow label="بقایا رقم:" value={money(data.remainingAmount ?? data.balance, 2)} strong />
                  </div>
                </section>
              ) : (
                <>
                  <table className="receipt-item-table mb-2 w-full table-fixed border-collapse" style={{ fontSize: receiptSettings.receiptBodyFontSize }}>
                    <thead>
                      <tr className="bg-black text-white">
                        <th className="border border-black px-1 py-1 text-right font-semibold" style={{ width: `${receiptSettings.receiptItemNameWidth / 90 * 100}%` }}>آئٹم کا نام</th>
                        <th className="border border-black px-0.5 py-1 text-center font-semibold" style={{ width: `${receiptSettings.receiptQuantityWidth / 90 * 100}%` }}>تعداد</th>
                        <th className="border border-black px-0.5 py-1 text-left font-semibold" style={{ width: `${receiptSettings.receiptPriceWidth / 90 * 100}%` }}>قیمت</th>
                        <th className="border border-black px-0.5 py-1 text-left font-semibold" style={{ width: `${receiptSettings.receiptTotalWidth / 90 * 100}%` }}>کل رقم</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((item, index) => (
                        <tr key={`${item.name}-${index}`} style={{ height: receiptSettings.receiptRowHeight }} className={item.quantity < 0 ? "text-red-600" : ""}>
                          <td className="border border-black px-1 py-0.5 align-top text-right break-words font-medium">
                            {item.nameUrdu ? item.nameUrdu : item.name}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center align-top tabular-nums font-mono" dir="ltr">
                            {quantity(item.quantity)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-left align-top tabular-nums font-mono" dir="ltr">
                            {money(item.rate)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-left align-top font-semibold tabular-nums font-mono" dir="ltr">
                            {money(item.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <section className="border-t border-black pt-2">
                    <div className="grid grid-cols-2 gap-x-2 leading-5" style={{ fontSize: receiptSettings.receiptFooterFontSize }}>
                      <div className="min-w-0">
                        <ReceiptRow label="کل آئٹمز:" value={String(data.items.length)} />
                        <ReceiptRow label="کل تعداد:" value={quantity(totalQty)} />
                        {hasAccountLedger && (
                          <>
                            <div className="my-1 border-t border-black" />
                            <ReceiptRow label="سابقہ بقایا:" value={money(data.previousBalance)} strong />
                            <ReceiptRow label={data.totalPayable < 0 ? "کسٹمر کریڈٹ:" : "کل بقایا:"} value={money(data.totalPayable)} strong />
                          </>
                        )}
                      </div>
                      <div className="min-w-0">
                        <ReceiptRow label="کل بل:" value={money(data.totalAmount)} />
                        {data.discount > 0 && <ReceiptRow label="رعایت:" value={money(data.discount)} />}
                        {data.discount > 0 && <ReceiptRow label="خالص بل:" value={money(data.netBill)} strong />}
                        <ReceiptRow label="وصول شدہ:" value={money(data.received)} />
                        <ReceiptRow label={hasAccountLedger ? "بل بقایا:" : "بقایا / چینج:"} value={money(data.balance)} strong={!hasAccountLedger} />
                      </div>
                    </div>
                  </section>
                </>
              )}

              <footer className="mt-4 border-t-2 border-black pt-2 text-center font-semibold" style={{ fontSize: receiptSettings.receiptFooterFontSize }}>
                <p>تشریف آوری کا شکریہ! دوبارہ تشریف لائیں۔</p>
                <p className="mt-1 text-[8px]" dir="ltr">Software by NORAIZ ph:0304-7991150</p>
              </footer>
            </article>
          ) : (
            /* ENGLISH RECEIPT FORMAT (ORIGINAL PRESERVED) */
            <article
              className="thermal-receipt receipt-sample-layout mx-auto w-[320px] bg-white px-3 py-4 text-black font-serif leading-[1.3]"
              style={printCalibrationStyle}
              data-testid="receipt-preview"
            >
              <header className="mb-3 text-center">
                <h2 className="font-bold uppercase tracking-[0.08em]" style={{ fontSize: receiptSettings.receiptHeaderFontSize }}>{resolvedCompanyName}</h2>
                {resolvedAddress && <p className="mt-1 text-[12px] font-semibold uppercase">{resolvedAddress}</p>}
                {(resolvedPhone1 || resolvedPhone2) && (
                  <p className="mt-1 text-[11px] font-semibold">{[resolvedPhone1, resolvedPhone2].filter(Boolean).join("  ")}</p>
                )}
              </header>

              <section className="mb-3 border border-black" style={{ fontSize: receiptSettings.receiptBodyFontSize }}>
                <div className="grid grid-cols-2 border-b border-black">
                  <div className="border-r border-black px-1.5 py-0.5">
                    {isFinanceReceipt ? "Invoice" : "Receipt"} No: <strong>{data.receiptNo}</strong>
                  </div>
                  <div className="px-1.5 py-0.5">Date: {format(data.date, "MMM-dd-yyyy")}</div>
                </div>
                <div className={`grid grid-cols-2 ${(data.partyAddress || data.salesperson || data.customerPhone) ? "border-b border-black" : ""}`}>
                  <div className="border-r border-black px-1.5 py-0.5">
                    {partyLabel}: <strong>{displayName}</strong>
                  </div>
                  <div className="px-1.5 py-0.5">
                    {data.customerPhone ? `Phone: ${data.customerPhone}` : `Time: ${format(data.date, "hh:mm a")}`}
                  </div>
                </div>
                {(data.salesperson || data.customerPhone) && (
                  <div className={`grid grid-cols-2 ${data.partyAddress ? "border-b border-black" : ""}`}>
                    <div className="border-r border-black px-1.5 py-0.5">
                      {data.salesperson ? `Salesman: ${data.salesperson}` : "Time:"}
                    </div>
                    <div className="px-1.5 py-0.5">
                      {format(data.date, "hh:mm a")}
                    </div>
                  </div>
                )}
                {data.partyAddress && <div className="border-t border-black px-1.5 py-0.5">Address: {data.partyAddress}</div>}
              </section>

              {isFinanceReceipt ? (
                <section className="mb-3 border border-black" style={{ fontSize: receiptSettings.receiptBodyFontSize }}>
                  <div className="border-b border-black bg-black px-1.5 py-1 font-bold uppercase tracking-wide text-white">
                    Payment Summary
                  </div>
                  <div className="space-y-1 px-2 py-2">
                    <ReceiptRow label="Total Pending Amount:" value={money(data.totalPendingAmount ?? data.previousBalance, 2)} />
                    <ReceiptRow label="Paid Amount:" value={money(data.paidAmount ?? data.received, 2)} strong />
                    <ReceiptRow label="Remaining Amount:" value={money(data.remainingAmount ?? data.balance, 2)} strong />
                  </div>
                </section>
              ) : (
                <>
                  <table className="receipt-item-table mb-2 w-full table-fixed border-collapse" style={{ fontSize: receiptSettings.receiptBodyFontSize }}>
                    <thead>
                      <tr className="bg-black text-white">
                        <th className="border border-black px-0.5 py-1 text-right font-semibold" style={{ width: `${receiptSettings.receiptQuantityWidth / 90 * 100}%` }}>Qty</th>
                        <th className="border border-black px-1 py-1 text-left font-semibold" style={{ width: `${receiptSettings.receiptItemNameWidth / 90 * 100}%` }}>Item Name</th>
                        <th className="border border-black px-0.5 py-1 text-right font-semibold" style={{ width: `${receiptSettings.receiptPriceWidth / 90 * 100}%` }}>Price</th>
                        <th className="border border-black px-0.5 py-1 text-right font-semibold" style={{ width: `${receiptSettings.receiptTotalWidth / 90 * 100}%` }}>Sum</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((item, index) => (
                        <tr key={`${item.name}-${index}`} style={{ height: receiptSettings.receiptRowHeight }} className={item.quantity < 0 ? "text-red-600" : ""}>
                          <td className="border border-black px-0.5 py-0.5 text-right align-top tabular-nums">{quantity(item.quantity)}</td>
                          <td className="border border-black px-1 py-0.5 align-top break-words uppercase">{item.name}</td>
                          <td className="border border-black px-0.5 py-0.5 text-right align-top tabular-nums">{money(item.rate)}</td>
                          <td className="border border-black px-0.5 py-0.5 text-right align-top font-semibold tabular-nums">{money(item.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <section className="border-t border-black pt-2">
                    <div className="grid grid-cols-2 gap-x-2 leading-5" style={{ fontSize: receiptSettings.receiptFooterFontSize }}>
                      <div className="min-w-0">
                        <ReceiptRow label="Total Items:" value={String(data.items.length)} />
                        <ReceiptRow label="Total Qty:" value={quantity(totalQty)} />
                        {hasAccountLedger && (
                          <>
                            <div className="my-1 border-t border-black" />
                            <ReceiptRow label="Previous Balance:" value={money(data.previousBalance)} strong />
                            <ReceiptRow label={data.totalPayable < 0 ? "Customer Credit:" : "Total Balance:"} value={money(data.totalPayable)} strong />
                          </>
                        )}
                      </div>
                      <div className="min-w-0">
                        <ReceiptRow label="Total Bill:" value={money(data.totalAmount)} />
                        {data.discount > 0 && <ReceiptRow label="Less:" value={money(data.discount)} />}
                        {data.discount > 0 && <ReceiptRow label="Current Bill:" value={money(data.netBill)} strong />}
                        <ReceiptRow label="Received:" value={money(data.received)} />
                        <ReceiptRow label={hasAccountLedger ? "Current Bill Balance:" : "Balance / Change:"} value={money(data.balance)} strong={!hasAccountLedger} />
                      </div>
                    </div>
                  </section>
                </>
              )}

              <footer className="mt-4 border-t-2 border-black pt-2 text-center font-semibold" style={{ fontSize: receiptSettings.receiptFooterFontSize }}>
                <p>{receiptSettings.receiptFooterNote}</p>
                <p className="mt-1 text-[8px]">Software by NORAIZ ph:0304-7991150</p>
              </footer>
            </article>
          )}
        </div>

        <div className="no-print mt-2 flex shrink-0 flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose} data-testid="button-close-preview">
            Close
          </Button>
          <Button onClick={onPrint} data-testid="button-print-preview">
            <Printer className="mr-2 h-4 w-4" />
            Print ({language === "urdu" ? "اردو" : "English"})
          </Button>
          <Button variant="outline" onClick={() => downloadReceiptPDF({ ...resolvedReceiptData, receiptLanguage: language })} data-testid="button-download-pdf">
            <Download className="mr-2 h-4 w-4" />
            PDF
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
