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

  // Formato ticket térmico 80mm con altura exacta calculada al contenido
  const estimatedH = Math.max(90, 82 + receipt.items.length * 10 + (receipt.customerName ? 20 : 0));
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

  // Ajustar altura final exacta al contenido (sin espacio en blanco sobrante)
  doc.internal.pageSize.height = Math.ceil(y + 9);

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
  const dataUri = doc.output("datauristring");
  const pdfBase64 = dataUri.includes(",") ? dataUri.split(",")[1] : dataUri;

  let pdfUrl = "";
  try {
    const res = await fetch("/api/documents/upload", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefix: `TKT-${receipt.receiptNumber}`, pdfBase64 }),
    });
    if (res.ok) {
      const data = (await res.json()) as { url?: string };
      pdfUrl = data.url ?? "";
    }
  } catch {
    // Si falla la subida, continuar con el mensaje sin enlace
  }

  const digits = rawPhone.replace(/\D+/g, "");
  const waPhone = digits.length === 10 ? `52${digits}` : digits;
  const text =
    `¡Hola! Gracias por tu compra en *Perfu María*.\n\n` +
    `Te compartimos tu *Ticket de Compra en PDF* (Ticket *#${receipt.receiptNumber}* · Total *${formatMxn(receipt.totalCents)}*) (Pagado).\n\n` +
    `Soriana Tapachula 17 Ote · IG/TikTok: @perfumaria_47 · FB: PerfuMaría` +
    (pdfUrl ? `\n\nVer / Descargar Ticket en PDF:\n${pdfUrl}` : "");

  const url = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(url, "_blank", "noopener,noreferrer");
  return pdfUrl ? "Enlace del Ticket PDF generado y WhatsApp abierto." : "WhatsApp abierto para enviar el comprobante.";
}
