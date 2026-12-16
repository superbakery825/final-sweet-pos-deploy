import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { format } from "date-fns";
import { ensureArabicFont, shapeUrdu, containsArabic } from "./urdu-pdf-helper";

export interface ReceiptItem {
  name: string;
  nameUrdu?: string;
  quantity: number;
  unitsInPrimary: number;
  primaryUnit: string;
  secondaryUnit: string;
  rate: number;
  total: number;
}

export interface ReceiptSettings {
  receiptRowHeight: number;
  receiptItemNameWidth: number;
  receiptQuantityWidth: number;
  receiptPriceWidth: number;
  receiptTotalWidth: number;
  receiptHeaderFontSize: number;
  receiptBodyFontSize: number;
  receiptFooterFontSize: number;
  receiptFooterNote: string;
  receiptSmsEnabled: boolean;
  receiptSmsTemplate: string;
  receiptPrintableWidthMm: number;
  receiptHorizontalOffsetMm: number;
  receiptTopPaddingMm: number;
}

export const DEFAULT_RECEIPT_SETTINGS: ReceiptSettings = {
  receiptRowHeight: 28,
  receiptItemNameWidth: 39,
  receiptQuantityWidth: 16,
  receiptPriceWidth: 15,
  receiptTotalWidth: 20,
  receiptHeaderFontSize: 19,
  receiptBodyFontSize: 10,
  receiptFooterFontSize: 10,
  receiptFooterNote: "Thanks for shopping with us! Visit again.",
  receiptSmsEnabled: false,
  receiptSmsTemplate: "Thanks for shopping with us! Visit again. — {companyName}",
  receiptPrintableWidthMm: 72,
  receiptHorizontalOffsetMm: 0,
  receiptTopPaddingMm: 0,
};

export interface NormalizedPrintCalibration {
  paperWidthMm: number;
  printableWidthMm: number;
  requestedOffsetMm: number;
  effectiveOffsetMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  topPaddingMm: number;
  maxSafeOffsetMm: number;
}

export function getNormalizedPrintCalibration(
  settings?: Partial<ReceiptSettings>,
  paperWidthMm = 80,
): NormalizedPrintCalibration {
  const resolved = getReceiptSettings(settings);
  const rawWidth = Number(resolved.receiptPrintableWidthMm);
  const printableWidthMm = Number.isFinite(rawWidth)
    ? Math.max(58, Math.min(78, rawWidth))
    : 72;

  const maxSafeOffsetMm = Number(((paperWidthMm - printableWidthMm) / 2).toFixed(2));
  const rawOffset = Number(resolved.receiptHorizontalOffsetMm);
  const requestedOffsetMm = Number.isFinite(rawOffset)
    ? Math.max(-6, Math.min(6, rawOffset))
    : 0;
  const effectiveOffsetMm = Number(
    Math.max(-maxSafeOffsetMm, Math.min(maxSafeOffsetMm, requestedOffsetMm)).toFixed(2),
  );

  const marginLeftMm = Number((maxSafeOffsetMm + effectiveOffsetMm).toFixed(2));
  const marginRightMm = Number((paperWidthMm - printableWidthMm - marginLeftMm).toFixed(2));

  const rawTop = Number(resolved.receiptTopPaddingMm);
  const topPaddingMm = Number.isFinite(rawTop)
    ? Number(Math.max(0, Math.min(15, rawTop)).toFixed(2))
    : 0;

  return {
    paperWidthMm,
    printableWidthMm,
    requestedOffsetMm,
    effectiveOffsetMm,
    marginLeftMm,
    marginRightMm,
    topPaddingMm,
    maxSafeOffsetMm,
  };
}

export function getReceiptSettings(settings?: Partial<ReceiptSettings>): ReceiptSettings {
  return { ...DEFAULT_RECEIPT_SETTINGS, ...(settings || {}) };
}

export interface ReceiptData {
  companyName: string;
  address?: string;
  phone1?: string;
  phone2?: string;
  receiptNo: string;
  date: Date;
  customerName: string;
  customerPhone?: string;
  salesperson?: string;
  items: ReceiptItem[];
  totalAmount: number;
  discount: number;
  netBill: number;
  received: number;
  balance: number;
  previousBalance: number;
  totalPayable: number;
  receiptType?: "sale" | "finance";
  partyLabel?: "Customer" | "Vendor";
  partyAddress?: string;
  hasAccountLedger?: boolean;
  totalPendingAmount?: number;
  paidAmount?: number;
  remainingAmount?: number;
  receiptLanguage?: "english" | "urdu";
  receiptSettings?: Partial<ReceiptSettings>;
}

export const getQtyDisplay = (item: ReceiptItem): string => {
  if (item.quantity < 0) return `${quantity(item.quantity)} ${item.secondaryUnit}`;
  const pUnits = Math.floor(item.quantity / item.unitsInPrimary);
  const sUnits = parseFloat((item.quantity % item.unitsInPrimary).toFixed(2));
  if (pUnits > 0 && sUnits > 0) return `${pUnits} ${item.primaryUnit} + ${sUnits} ${item.secondaryUnit}`;
  if (pUnits > 0) return `${pUnits} ${item.primaryUnit}`;
  return `${quantity(item.quantity)} ${item.secondaryUnit}`;
};

const safeNum = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export interface StandardizedReceiptSummary {
  totalItems: number;
  totalQty: number;
  totalBill: number;
  less: number;
  previousBalance: number;
  currentBill: number;
  received: number;
  currentBalance: number;
  totalBalance: number;
}

export function getStandardizedReceiptSummary(data: ReceiptData): StandardizedReceiptSummary {
  const items = Array.isArray(data.items) ? data.items : [];
  const totalItems = items.length;
  const totalQty = items.reduce((sum, item) => sum + safeNum(item?.quantity), 0);

  const isFinance = data.receiptType === "finance";
  const totalBill = isFinance ? 0 : safeNum(data.totalAmount);
  const less = isFinance ? 0 : safeNum(data.discount);
  const currentBill = isFinance ? 0 : safeNum(data.netBill);
  const previousBalance = safeNum(
    isFinance ? (data.totalPendingAmount ?? data.previousBalance) : data.previousBalance
  );
  const received = safeNum(
    isFinance ? (data.paidAmount ?? data.received) : data.received
  );
  const currentBalance = safeNum(
    isFinance ? (data.remainingAmount ?? data.balance) : data.balance
  );
  const totalBalance = safeNum(
    isFinance ? (data.remainingAmount ?? data.totalPayable) : data.totalPayable
  );

  return {
    totalItems,
    totalQty,
    totalBill,
    less,
    previousBalance,
    currentBill,
    received,
    currentBalance,
    totalBalance,
  };
}

const money = (value: number, precision = 2) => safeNum(value).toFixed(precision);
const quantity = (value: number) => {
  const n = safeNum(value);
  if (Number.isInteger(n)) return String(n);
  return parseFloat(n.toFixed(2)).toString();
};
export const formatSummaryMoney = (value: number) => safeNum(value).toFixed(2);
export const formatSummaryQty = (value: number) => safeNum(value).toFixed(3);

export const downloadReceiptPDF = (data: ReceiptData) => {
  const receiptSettings = getReceiptSettings(data.receiptSettings);
  const itemCount = data.items ? data.items.length : 0;
  // Calculate dynamic content height so thermal rolls don't feed 297mm of blank paper
  const estimatedHeight = Math.max(110, Math.min(600, 95 + (itemCount * 8) + (data.receiptType === "finance" ? 30 : 25)));
  const doc = new jsPDF({ unit: "mm", format: [80, estimatedHeight] });
  
  const isUrdu = data.receiptLanguage === "urdu" || containsArabic(data.companyName) || data.items.some(it => containsArabic(it.nameUrdu || ""));
  let activeFont = "times";
  if (isUrdu) {
    activeFont = ensureArabicFont(doc);
  }

  const calibration = getNormalizedPrintCalibration(receiptSettings, 80);
  const width = doc.internal.pageSize.getWidth();
  const left = calibration.marginLeftMm;
  const right = calibration.marginRightMm;
  const bottom = doc.internal.pageSize.getHeight() - 8;
  let y = 8 + calibration.topPaddingMm;

  const ensureSpace = (height: number) => {
    if (y + height <= bottom) return;
    doc.addPage();
    y = 8;
  };

  doc.setFont(activeFont, "bold");
  doc.setFontSize(receiptSettings.receiptHeaderFontSize * 0.75);
  const companyTitle = isUrdu ? shapeUrdu(data.companyName) : data.companyName.toUpperCase();
  doc.text(companyTitle, width / 2, y, { align: "center" });
  y += 5.5;

  doc.setFontSize(8);
  if (data.address) {
    doc.text(data.address.toUpperCase(), width / 2, y, { align: "center" });
    y += 4;
  }

  const phones = [data.phone1, data.phone2].filter(Boolean).join("  ");
  if (phones) {
    doc.text(phones, width / 2, y, { align: "center" });
    y += 4.5;
  }

  doc.setFont("times", "normal");
  const partyLabel = data.partyLabel || "Customer";
  const isWalkIn = !data.customerName || data.customerName.toLowerCase() === "walk-in customer" || data.customerName.toLowerCase() === "walk-in" || data.customerName.toLowerCase() === "walk-in vendor";
  const displayName = isWalkIn ? "Walk-in" : data.customerName;
  const hasAccountLedger = data.hasAccountLedger ?? (!isWalkIn && (Boolean(data.previousBalance && Math.abs(data.previousBalance) > 0.001) || Boolean(data.totalPayable && Math.abs(data.totalPayable - data.balance) > 0.001)));

  const detailRows: string[][] = [
    [`${data.receiptType === "finance" ? "Invoice" : "Receipt"} No: ${data.receiptNo}`, `Date: ${format(data.date, "MMM-dd-yyyy")}`],
  ];

  if (data.customerPhone) {
    detailRows.push([`${partyLabel}: ${displayName}`, `Phone: ${data.customerPhone}`]);
    if (data.salesperson) {
      detailRows.push([`Salesman: ${data.salesperson}`, `Time: ${format(data.date, "hh:mm a")}`]);
    } else {
      detailRows.push([`Time: ${format(data.date, "hh:mm a")}`, ""]);
    }
  } else {
    detailRows.push([`${partyLabel}: ${displayName}`, `Time: ${format(data.date, "hh:mm a")}`]);
    if (data.salesperson) {
      detailRows.push([`Salesman: ${data.salesperson}`, ""]);
    }
  }

  autoTable(doc, {
    startY: y,
    body: detailRows,
    theme: "grid",
    styles: { font: "times", fontSize: receiptSettings.receiptBodyFontSize * 0.75, cellPadding: receiptSettings.receiptRowHeight / 24, lineColor: [0, 0, 0], lineWidth: 0.2 },
    columnStyles: { 0: { cellWidth: 36 }, 1: { cellWidth: 36 } },
    margin: { left, right },
  });
  y = (doc as any).lastAutoTable.finalY;

  if (data.partyAddress) {
    autoTable(doc, {
      startY: y,
      body: [[`Address: ${data.partyAddress}`]],
      theme: "grid",
      styles: { font: "times", fontSize: receiptSettings.receiptBodyFontSize * 0.75, cellPadding: receiptSettings.receiptRowHeight / 24, lineColor: [0, 0, 0], lineWidth: 0.2 },
      margin: { left, right },
    });
    y = (doc as any).lastAutoTable.finalY;
  }

  const summary = getStandardizedReceiptSummary(data);

  y += 2.5;
  if (data.receiptType === "finance") {
    autoTable(doc, {
      startY: y,
      head: [["Payment Summary", "Amount"]],
      body: [
        ["Total Pending Amount", formatSummaryMoney(summary.previousBalance)],
        ["Paid Amount", formatSummaryMoney(summary.received)],
        ["Remaining Amount", formatSummaryMoney(summary.totalBalance)],
      ],
      theme: "grid",
      styles: { font: "times", fontSize: receiptSettings.receiptBodyFontSize * 0.75, cellPadding: receiptSettings.receiptRowHeight / 20, lineColor: [0, 0, 0], lineWidth: 0.2 },
      headStyles: { fillColor: [0, 0, 0], textColor: [255, 255, 255], fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 48 }, 1: { cellWidth: 24, halign: "right" } },
      margin: { left, right },
    });
    y = (doc as any).lastAutoTable.finalY + 3;
  } else {
    const receiptItems = data.items || [];
    autoTable(doc, {
      startY: y,
      head: [["Qty", "Item Name", "Price", "Sum"]],
      body: receiptItems.map((item) => [
        quantity(item.quantity),
        item.name.toUpperCase(),
        money(item.rate, 0),
        money(item.total, 0),
      ]),
      theme: "grid",
      styles: {
        font: "times",
        fontSize: receiptSettings.receiptBodyFontSize * 0.75,
        cellPadding: receiptSettings.receiptRowHeight / 24,
        lineColor: [0, 0, 0],
        lineWidth: 0.2,
        valign: "top",
      },
      headStyles: { fillColor: [0, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" },
      columnStyles: {
        0: { cellWidth: 72 * receiptSettings.receiptQuantityWidth / 90, halign: "right" },
        1: { cellWidth: 72 * receiptSettings.receiptItemNameWidth / 90 },
        2: { cellWidth: 72 * receiptSettings.receiptPriceWidth / 90, halign: "right" },
        3: { cellWidth: 72 * receiptSettings.receiptTotalWidth / 90, halign: "right" },
      },
      didParseCell: (hookData) => {
        if (hookData.section === "body" && Number(receiptItems[hookData.row.index]?.quantity) < 0) {
          hookData.cell.styles.textColor = [220, 38, 38];
        }
      },
      margin: { left, right },
    });
    y = (doc as any).lastAutoTable.finalY + 3;
  }

  // Standardized complete financial summary — always rendered on every receipt type
  ensureSpace(34);
  const footerBody: string[][] = [
    [`Total Items: ${summary.totalItems}`, `Total Bill: ${formatSummaryMoney(summary.totalBill)}`],
    [`Total Qty: ${formatSummaryQty(summary.totalQty)}`, `Less: ${formatSummaryMoney(summary.less)}`],
    [`Previous Balance: ${formatSummaryMoney(summary.previousBalance)}`, `Current Bill: ${formatSummaryMoney(summary.currentBill)}`],
    [`Current Balance: ${formatSummaryMoney(summary.currentBalance)}`, `Received: ${formatSummaryMoney(summary.received)}`],
    [`Total Balance: ${formatSummaryMoney(summary.totalBalance)}`, `Current Balance: ${formatSummaryMoney(summary.currentBalance)}`],
  ];

  autoTable(doc, {
    startY: y,
    body: footerBody,
    theme: "plain",
    styles: { font: "times", fontSize: receiptSettings.receiptFooterFontSize * 0.75, cellPadding: receiptSettings.receiptRowHeight / 32 },
    columnStyles: { 0: { cellWidth: 36 }, 1: { cellWidth: 36, halign: "right" } },
    margin: { left, right },
  });
  y = (doc as any).lastAutoTable.finalY + 2;

  const footerFontSize = receiptSettings.receiptFooterFontSize * 0.75;
  doc.setFont("times", "bold");
  doc.setFontSize(footerFontSize);
  const footerLines = doc.splitTextToSize(receiptSettings.receiptFooterNote, width - 8);
  const footerLineHeight = Math.max(3.2, footerFontSize * 0.45);
  const footerHeight = 4 + (footerLines.length * footerLineHeight) + 3.5;
  ensureSpace(footerHeight);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.45);
  doc.line(left, y, width - right, y);
  y += 4;
  doc.setFontSize(footerFontSize);
  doc.text(footerLines, width / 2, y, { align: "center" });
  y += footerLines.length * footerLineHeight;
  doc.setFontSize(Math.max(6, receiptSettings.receiptFooterFontSize * 0.6));
  doc.text("Software by NORAIZ ph:0304-7991150", width / 2, y, { align: "center" });

  const pdfBlob = doc.output("blob");
  const url = URL.createObjectURL(pdfBlob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `receipt-${data.receiptNo}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
