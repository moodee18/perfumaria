import { jsPDF } from "jspdf";
import { formatMxn } from "../api";

export type ReceiptData = {
  receiptNumber: number;
  createdAt: string;
  paymentMethod: string;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  cashReceivedCents: number;
  changeGivenCents: number;
  customerName?: string | null;
  customerPhone?: string | null;
  pointsEarned: number;
  newPointsBalance: number;
  newLifetimeSpendCents: number;
  items: Array<{ label: string; quantity: number; volumeMl: number; lineTotalCents: number }>;
};

async function loadLogoDataUrl(): Promise<string | null> {
  try {
    const res = await fetch("/images/logo-perfumaria.png");
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function buildReceiptPdf(receipt: ReceiptData): Promise<jsPDF> {
  const pmLabel =
    receipt.paymentMethod === "CASH"
      ? "Efectivo"
      : receipt.paymentMethod === "CARD"
        ? "Tarjeta"
        : "Transferencia";

  // Formato ticket térmico 80mm con altura dinámica
  const estimatedH = Math.max(150, 98 + receipt.items.length * 10 + (receipt.customerName ? 22 : 0));
  const doc = new jsPDF({ unit: "mm", format: [80, estimatedH] });

  // Encabezado vino borgoña
  doc.setFillColor(75, 20, 36);
  doc.rect(0, 0, 80, 36, "F");
  doc.setFillColor(201, 154, 62);
  doc.rect(0, 36, 80, 1.4, "F");

  const logo = await loadLogoDataUrl();
  if (logo) {
    doc.addImage(logo, "PNG", 32, 3, 16, 16);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont("times", "bold");
  doc.setFontSize(13);
  doc.text("PERFU MARÍA", 40, 24.5, { align: "center" });

  doc.setTextColor(232, 202, 130);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.text("ALTA PERFUMERÍA · COMPROBANTE DE COMPRA", 40, 29, { align: "center" });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(7.5);
  doc.text(
    `Ticket #${receipt.receiptNumber} · ${new Date(receipt.createdAt).toLocaleString("es-MX")}`,
    40,
    33.5,
    { align: "center" },
  );

  // Artículos
  let y = 44;
  doc.setTextColor(27, 23, 32);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);

  for (const it of receipt.items) {
    const lineText = `${it.quantity}x ${it.label} (${it.volumeMl} ml)`;
    const wrapped = doc.splitTextToSize(lineText, 50) as string[];
    doc.text(wrapped, 5, y);
    doc.setFont("helvetica", "bold");
    doc.text(formatMxn(it.lineTotalCents), 75, y, { align: "right" });
    doc.setFont("helvetica", "normal");
    y += Math.max(5.5, wrapped.length * 4.2) + 2;
  }

  // Línea divisoria
  doc.setDrawColor(215, 200, 178);
  doc.line(5, y, 75, y);
  y += 5;

  // Totales
  doc.setFontSize(8.2);
  doc.setTextColor(90, 82, 92);
  doc.text("Subtotal", 5, y);
  doc.text(formatMxn(receipt.subtotalCents), 75, y, { align: "right" });
  y += 5;

  if (receipt.discountCents > 0) {
    doc.setTextColor(31, 122, 83);
    doc.text("Descuento", 5, y);
    doc.text(`-${formatMxn(receipt.discountCents)}`, 75, y, { align: "right" });
    y += 5;
  }

  if (receipt.taxCents > 0) {
    doc.setTextColor(90, 82, 92);
    doc.text("IVA (16%)", 5, y);
    doc.text(formatMxn(receipt.taxCents), 75, y, { align: "right" });
    y += 5;
  }

  doc.setDrawColor(201, 154, 62);
  doc.line(5, y, 75, y);
  y += 6;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(143, 36, 56);
  doc.text("TOTAL PAGADO", 5, y);
  doc.setTextColor(27, 23, 32);
  doc.text(formatMxn(receipt.totalCents), 75, y, { align: "right" });
  y += 5.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(95, 88, 98);
  doc.text(`Método de pago: ${pmLabel}`, 5, y);
  if (receipt.changeGivenCents > 0) {
    doc.text(`Cambio: ${formatMxn(receipt.changeGivenCents)}`, 75, y, { align: "right" });
  }
  y += 7;

  // Tarjeta de lealtad / mayorista
  if (receipt.customerName) {
    doc.setFillColor(248, 240, 220);
    doc.setDrawColor(217, 184, 108);
    doc.roundedRect(5, y, 70, 14, 2, 2, "FD");
    doc.setTextColor(92, 64, 16);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text(receipt.customerName, 40, y + 5.5, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    const loyLine =
      receipt.pointsEarned > 0
        ? `+${receipt.pointsEarned} pts · Saldo actual: ${receipt.newPointsBalance} pts`
        : `Acumulado actualizado: ${formatMxn(receipt.newLifetimeSpendCents)}`;
    doc.text(loyLine, 40, y + 10.5, { align: "center" });
    y += 19;
  }

  doc.setTextColor(115, 105, 115);
  doc.setFont("times", "italic");
  doc.setFontSize(8);
  doc.text("Gracias por elegir tu aroma con Perfu María", 40, y + 3, { align: "center" });

  return doc;
}

export async function downloadAndOpenReceiptPdf(receipt: ReceiptData): Promise<void> {
  const doc = await buildReceiptPdf(receipt);
  const fileName = `Ticket-PerfuMaria-${receipt.receiptNumber}.pdf`;
  const blobUrl = URL.createObjectURL(doc.output("blob"));
  window.open(blobUrl, "_blank", "noopener");
  doc.save(fileName);
}

export async function sendReceiptPdfViaWhatsApp(receipt: ReceiptData, rawPhone: string): Promise<string> {
  const doc = await buildReceiptPdf(receipt);
  const fileName = `Ticket-PerfuMaria-${receipt.receiptNumber}.pdf`;
  const pdfBlob = doc.output("blob");
  const pdfFile = new File([pdfBlob], fileName, { type: "application/pdf" });

  // En celulares modernos (iOS/Android), comparte el archivo PDF directamente a WhatsApp
  if (typeof navigator !== "undefined" && navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
    try {
      await navigator.share({
        title: `Ticket Perfu María #${receipt.receiptNumber}`,
        text: `Hola, te compartimos tu comprobante de compra #${receipt.receiptNumber} de Perfu María.`,
        files: [pdfFile],
      });
      return "PDF compartido correctamente.";
    } catch {
      // Si el usuario cancela el menú compartir, continuamos con descarga + WhatsApp
    }
  }

  // En computadora: descarga el PDF y abre el chat de WhatsApp del cliente listo para adjuntarlo
  doc.save(fileName);
  const digits = rawPhone.replace(/\D+/g, "");
  const waPhone = digits.length === 10 ? `52${digits}` : digits;
  const msg = encodeURIComponent(
    `Hola${receipt.customerName ? ` ${receipt.customerName}` : ""}, te enviamos tu comprobante de compra #${receipt.receiptNumber} de *Perfu María* en PDF (${formatMxn(receipt.totalCents)}). ¡Gracias por tu preferencia!`,
  );
  const url = waPhone ? `https://wa.me/${waPhone}?text=${msg}` : `https://wa.me/?text=${msg}`;
  window.open(url, "_blank", "noopener");
  return `PDF "${fileName}" descargado y WhatsApp abierto para enviarlo.`;
}
