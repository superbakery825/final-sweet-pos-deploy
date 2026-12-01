import { format } from "date-fns";
import { Printer, Share2, Download } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { type BankAccount, type Employee, type Salary } from "@shared/schema";
import { Button } from "@/components/ui/button";

const money = (value: number) => `Rs. ${Number(value || 0).toLocaleString(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;

interface EmployeePaymentSlipProps {
  payment: Salary;
  employee: Employee;
  company?: {
    companyName?: string | null;
    address?: string | null;
    phone1?: string | null;
    phone2?: string | null;
  } | null;
  bankAccount?: BankAccount | null;
  onClose?: () => void;
}

export function EmployeePaymentSlip({ payment, employee, company, bankAccount, onClose }: EmployeePaymentSlipProps) {
  const rawPaymentDate = payment.paymentDate || (payment as any).payment_date;
  const formattedPaymentDate = rawPaymentDate ? format(new Date(rawPaymentDate), "dd MMM yyyy") : "—";
  const printSlip = () => window.print();

  const downloadPDF = () => {
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const employeeName = employee.name.trim() || "Employee";
    const paymentDateStr = rawPaymentDate ? format(new Date(rawPaymentDate), "yyyy-MM-dd") : "date";
    const fileName = `Payment_Slip_${employeeName.replace(/[^a-z0-9]+/gi, "_")}_PAY-${payment.id}_${paymentDateStr}.pdf`;

    // Header - Company Info
    doc.setFont("times", "bold");
    doc.setFontSize(20);
    doc.text(company?.companyName || "SUPER BAKERY", 14, 20);

    doc.setFont("times", "normal");
    doc.setFontSize(10);
    let topY = 26;
    if (company?.address) {
      doc.text(company.address, 14, topY);
      topY += 5;
    }
    const contact = [company?.phone1, company?.phone2].filter(Boolean).join(" · ");
    if (contact) {
      doc.text(`Contact: ${contact}`, 14, topY);
      topY += 5;
    }

    // Voucher info right side
    doc.setFont("times", "bold");
    doc.setFontSize(14);
    doc.text("EMPLOYEE PAYMENT SLIP", pageWidth - 14, 20, { align: "right" });
    doc.setFont("times", "normal");
    doc.setFontSize(11);
    doc.text(`Voucher No: PAY-${payment.id}`, pageWidth - 14, 27, { align: "right" });
    doc.text(`Date: ${formattedPaymentDate}`, pageWidth - 14, 33, { align: "right" });

    // Divider line
    const dividerY = Math.max(topY + 2, 38);
    doc.setDrawColor(180, 180, 180);
    doc.setLineWidth(0.5);
    doc.line(14, dividerY, pageWidth - 14, dividerY);

    // Employee & Payment Details Table
    const empSalary = Number(employee.salary || 0);
    const prevBalance = Number((employee as any).previousBalance ?? (employee as any).previous_balance ?? 0);

    autoTable(doc, {
      startY: dividerY + 6,
      head: [["Employee Information", "Payment Information"]],
      body: [
        [
          `Name: ${employee.name}\nDesignation: ${employee.designation || "—"}\nCNIC: ${employee.cnicNumber || "—"}\nPhone: ${employee.phone || "—"}`,
          `Voucher: PAY-${payment.id}\nPayment Date: ${formattedPaymentDate}\nMonthly Salary: ${money(empSalary)}\nPrevious Balance: ${money(prevBalance)}`
        ]
      ],
      theme: "grid",
      headStyles: {
        font: "times",
        fontStyle: "bold",
        fontSize: 10,
        fillColor: [30, 41, 59],
        textColor: 255
      },
      styles: {
        font: "times",
        fontSize: 10,
        cellPadding: 4,
        lineColor: [200, 200, 200]
      },
      columnStyles: {
        0: { cellWidth: (pageWidth - 28) / 2 },
        1: { cellWidth: (pageWidth - 28) / 2 }
      }
    });

    const afterInfoY = (doc as any).lastAutoTable?.finalY || 80;

    // Payment Amount Breakdown Table
    const paymentMethodLabel = payment.paymentMethod === "bank" ? "Bank Transfer" : "Cash";
    const paymentAccountDetail = payment.paymentMethod === "bank" && bankAccount
      ? `${bankAccount.bankName} (${bankAccount.accountNumber || "—"})`
      : "Cash in Hand";

    autoTable(doc, {
      startY: afterInfoY + 6,
      head: [["Description", "Account / Method", "Amount"]],
      body: [
        [
          `Salary / Advance Payment\n${payment.notes ? `Note: ${payment.notes}` : "No additional note"}`,
          `${paymentMethodLabel}\n${paymentAccountDetail}`,
          money(Number(payment.amount || 0))
        ]
      ],
      theme: "grid",
      headStyles: {
        font: "times",
        fontStyle: "bold",
        fontSize: 10,
        fillColor: [30, 41, 59],
        textColor: 255
      },
      styles: {
        font: "times",
        fontSize: 10,
        cellPadding: 5,
        lineColor: [200, 200, 200]
      },
      columnStyles: {
        0: { cellWidth: "auto" },
        1: { cellWidth: 55 },
        2: { cellWidth: 45, halign: "right", fontStyle: "bold" }
      },
      foot: [
        ["Total Paid Amount", "", money(Number(payment.amount || 0))]
      ],
      footStyles: {
        font: "times",
        fontStyle: "bold",
        fontSize: 11,
        fillColor: [240, 243, 246],
        textColor: [15, 23, 42],
        halign: "right"
      }
    });

    const finalTableY = (doc as any).lastAutoTable?.finalY || 140;

    // Signatures
    const sigY = finalTableY + 35;
    if (sigY + 15 < pageHeight) {
      doc.setDrawColor(120, 120, 120);
      doc.setLineWidth(0.4);
      doc.line(20, sigY, 75, sigY);
      doc.line(pageWidth - 75, sigY, pageWidth - 20, sigY);

      doc.setFont("times", "normal");
      doc.setFontSize(10);
      doc.text("Employee Signature", 47.5, sigY + 5, { align: "center" });
      doc.text("Authorized Signature", pageWidth - 47.5, sigY + 5, { align: "center" });
    }

    // Footer
    doc.setFont("times", "italic");
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`Generated on ${format(new Date(), "dd MMM yyyy, hh:mm a")} · Computer Generated Receipt`, pageWidth / 2, pageHeight - 10, { align: "center" });

    doc.save(fileName);
  };

  const shareSlip = async () => {
    const methodStr = (payment.paymentMethod || (payment as any).payment_method) === "bank" ? "Bank Transfer" : "Cash";
    const text = `${company?.companyName || "SUPER BAKERY"}\nEmployee Payment Slip\nEmployee: ${employee.name}\nAmount: ${money(Number(payment.amount))}\nDate: ${formattedPaymentDate}\nPayment method: ${methodStr}\nReference: PAY-${payment.id}`;
    if (navigator.share) {
      await navigator.share({ title: "Employee Payment Slip", text });
    } else {
      await navigator.clipboard?.writeText(text);
    }
  };

  const isBankMethod = (payment.paymentMethod || (payment as any).payment_method) === "bank";

  return (
    <section className="employee-payment-slip rounded-xl border bg-card p-5 shadow-sm font-serif" data-testid={`employee-payment-slip-${payment.id}`}>
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <div className="text-xl font-bold font-serif">{company?.companyName || "SUPER BAKERY"}</div>
          <div className="text-sm text-muted-foreground">{company?.address || "Payment receipt"}</div>
          <div className="text-sm text-muted-foreground">{[company?.phone1, company?.phone2].filter(Boolean).join(" · ")}</div>
        </div>
        <div className="text-right">
          <div className="text-xs uppercase tracking-wider text-muted-foreground">Payment Slip</div>
          <div className="font-semibold font-mono">PAY-{payment.id}</div>
        </div>
      </div>

      <div className="mb-5 grid gap-3 rounded-lg bg-muted/50 p-4 sm:grid-cols-2">
        <div><div className="text-xs text-muted-foreground">Employee</div><div className="font-semibold">{employee.name}</div></div>
        <div><div className="text-xs text-muted-foreground">Designation</div><div className="font-medium">{employee.designation || "—"}</div></div>
        <div><div className="text-xs text-muted-foreground">CNIC / Phone</div><div className="font-medium font-mono">{employee.cnicNumber || "—"} · {employee.phone || "—"}</div></div>
        <div><div className="text-xs text-muted-foreground">Payment date</div><div className="font-medium font-mono">{formattedPaymentDate}</div></div>
      </div>

      <div className="flex items-center justify-between border-y py-4">
        <div>
          <div className="text-sm text-muted-foreground">Paid amount</div>
          <div className="text-3xl font-bold text-primary font-mono">{money(Number(payment.amount))}</div>
        </div>
        <div className="text-right">
          <div className="text-sm text-muted-foreground">Payment method</div>
          <div className="font-semibold">{isBankMethod ? "Bank Transfer" : "Cash"}</div>
          {isBankMethod && bankAccount && (
            <div className="text-xs text-muted-foreground font-mono">{bankAccount.bankName} · {bankAccount.accountNumber}</div>
          )}
        </div>
      </div>

      <div className="mt-4 text-sm">
        <span className="font-medium">Note:</span> {payment.notes || "No additional note"}
      </div>
      <div className="mt-6 flex flex-wrap gap-2 no-print">
        <Button onClick={downloadPDF} data-testid={`button-download-payment-slip-pdf-${payment.id}`}>
          <Download className="mr-2 h-4 w-4" /> Download PDF (A4)
        </Button>
        <Button variant="outline" onClick={printSlip} data-testid={`button-print-payment-slip-${payment.id}`}>
          <Printer className="mr-2 h-4 w-4" /> Print Slip
        </Button>
        <Button variant="outline" onClick={shareSlip} data-testid={`button-share-payment-slip-${payment.id}`}>
          <Share2 className="mr-2 h-4 w-4" /> Share Slip
        </Button>
        {onClose && <Button variant="ghost" onClick={onClose}>Close</Button>}
      </div>
      <div className="mt-6 border-t pt-3 text-center text-xs text-muted-foreground">This slip confirms receipt of the payment shown above.</div>
    </section>
  );
}