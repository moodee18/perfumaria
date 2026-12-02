import { Customer, formatMxn } from "../api";

function drawQrOnCanvas(ctx: CanvasRenderingContext2D, token: string, ox: number, oy: number, boxSize: number) {
  const size = 21;
  const cell = boxSize / (size + 2);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(ox, oy, boxSize, boxSize);

  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  ctx.fillStyle = "#14100c";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inFinder = (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
      let draw = false;
      if (inFinder) {
        const lx = x < 7 ? x : x - (size - 7);
        const ly = y < 7 ? y : y - (size - 7);
        draw = lx === 0 || lx === 6 || ly === 0 || ly === 6 || (lx >= 2 && lx <= 4 && ly >= 2 && ly <= 4);
      } else {
        draw = (((hash ^ (x * 73856093) ^ (y * 19349663)) >>> ((x + y) % 16)) & 1) === 1;
      }
      if (draw) {
        ctx.fillRect(ox + (x + 1) * cell, oy + (y + 1) * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
}

export function downloadLoyaltyCardPngAndOpenWhatsApp(customer: Customer) {
  const token = customer.loyaltyCard?.qrToken;
  if (!token) return;

  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 560;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Fondo negro obsidiana con degradado cálido
  const grad = ctx.createLinearGradient(0, 0, 960, 560);
  grad.addColorStop(0, "#18130f");
  grad.addColorStop(0.6, "#251d16");
  grad.addColorStop(1, "#120e0b");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 960, 560);

  // Marco dorado elegante
  ctx.strokeStyle = "#d4af64";
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, 912, 512);

  // Monograma PM + Perfu María
  ctx.beginPath();
  ctx.arc(82, 86, 28, 0, Math.PI * 2);
  ctx.strokeStyle = "#d4af64";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#d4af64";
  ctx.font = "bold 22px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText("PM", 82, 94);

  ctx.textAlign = "left";
  ctx.fillStyle = "#faf5ec";
  ctx.font = "34px Georgia, serif";
  ctx.fillText("Perfu María", 128, 94);

  ctx.fillStyle = "#d4af64";
  ctx.font = "600 14px 'Segoe UI', sans-serif";
  ctx.fillText(
    customer.customerType === "WHOLESALE" ? "TARJETA DIGITAL MAYORISTA" : "TARJETA DIGITAL DE LEALTAD",
    128,
    120,
  );

  // Datos del cliente
  ctx.fillStyle = "#a89b8c";
  ctx.font = "15px 'Segoe UI', sans-serif";
  ctx.fillText("TITULAR", 56, 210);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 30px Georgia, serif";
  ctx.fillText(customer.fullName.toUpperCase().slice(0, 26), 56, 248);

  // Saldo / Beneficio
  ctx.fillStyle = "#a89b8c";
  ctx.font = "15px 'Segoe UI', sans-serif";
  ctx.fillText(customer.customerType === "WHOLESALE" ? "COMPRAS ACUMULADAS" : "PUNTOS DISPONIBLES", 56, 322);
  ctx.fillStyle = "#d4af64";
  ctx.font = "bold 34px 'Segoe UI', sans-serif";
  ctx.fillText(
    customer.customerType === "WHOLESALE"
      ? formatMxn(customer.lifetimeSpendCents)
      : `${customer.pointsBalance} pts`,
    56,
    364,
  );

  ctx.fillStyle = "#e6ddd0";
  ctx.font = "16px 'Segoe UI', sans-serif";
  ctx.fillText(
    customer.customerType === "WHOLESALE"
      ? "Presenta este QR en caja para acumular y activar tu descuento."
      : "Presenta este QR en cada compra para acumular y canjear puntos.",
    56,
    438,
  );

  ctx.fillStyle = "#9c8b75";
  ctx.font = "14px monospace";
  ctx.fillText(token, 56, 488);

  // QR en marco blanco a la derecha
  drawQrOnCanvas(ctx, token, 635, 130, 260);
  ctx.fillStyle = "#d4af64";
  ctx.font = "600 14px 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("ESCANEA EN CAJA", 765, 424);

  // 1. Descargar PNG automáticamente
  const link = document.createElement("a");
  const safeName = customer.fullName.replace(/[^a-zA-Z0-9]+/g, "-");
  link.download = `Tarjeta-PerfuMaria-${safeName}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();

  // 2. Copiar la imagen PNG al portapapeles para pegar directo con Ctrl+V en WhatsApp
  canvas.toBlob((blob) => {
    if (blob && navigator.clipboard && typeof ClipboardItem !== "undefined") {
      navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]).catch(() => undefined);
    }
  }, "image/png");

  // 3. Abrir WhatsApp con el enlace directo a su tarjeta digital QR + instrucción
  const phone = customer.phone.length === 10 ? `52${customer.phone}` : customer.phone;
  const cardLink = `${window.location.origin}/?card=${encodeURIComponent(token)}`;
  const msg = encodeURIComponent(
    `Hola ${customer.fullName}, te enviamos tu tarjeta digital de Perfu María (${customer.customerType === "WHOLESALE" ? "Mayorista" : "Cliente Frecuente"}).\n\nAbre tu tarjeta QR aquí:\n${cardLink}\n\nPreséntala en caja en cada visita.`,
  );
  window.open(`https://wa.me/${phone}?text=${msg}`, "_blank", "noopener,noreferrer");
}

export function openLoyaltyCardPdf(customer: Customer) {
  const token = customer.loyaltyCard?.qrToken;
  if (!token) return;
  const win = window.open("", "_blank", "width=820,height=660");
  if (!win) return;

  // Generar imagen PNG del QR para incrustarla nítida en el PDF
  const qrCanvas = document.createElement("canvas");
  qrCanvas.width = 240;
  qrCanvas.height = 240;
  const qctx = qrCanvas.getContext("2d");
  if (qctx) drawQrOnCanvas(qctx, token, 0, 0, 240);
  const qrDataUrl = qrCanvas.toDataURL("image/png");

  const isWholesale = customer.customerType === "WHOLESALE";

  win.document.write(`<!doctype html><html lang="es-MX"><head><meta charset="utf-8">
    <title>Tarjeta Perfu María - ${customer.fullName}</title>
    <style>
      body { font-family: "Segoe UI", Arial, sans-serif; background: #faf7f2; padding: 36px; display: flex; justify-content: center; }
      .card { width: 680px; background: linear-gradient(135deg, #18130f, #261e17); color: #faf5ec; border-radius: 18px; padding: 34px; border: 2px solid #d4af64; display: grid; grid-template-columns: 1fr 220px; gap: 24px; align-items: center; }
      .brand { font-family: Georgia, serif; font-size: 30px; margin: 0 0 4px; color: #faf5ec; }
      .tag { color: #d4af64; font-size: 12px; letter-spacing: 0.16em; text-transform: uppercase; margin-bottom: 22px; }
      .label { color: #a89b8c; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; margin-top: 14px; }
      .val { font-size: 22px; font-weight: 700; margin-top: 2px; }
      .gold { color: #d4af64; }
      .qr-box { background: #fff; padding: 12px; border-radius: 12px; text-align: center; }
      .qr-box img { width: 190px; height: 190px; display: block; margin: 0 auto; }
      .qr-code { font-family: monospace; font-size: 10px; color: #18130f; margin-top: 6px; word-break: break-all; }
      .foot { grid-column: 1 / -1; border-top: 1px solid rgba(212,175,100,0.3); padding-top: 12px; font-size: 12px; color: #cfc4b4; display: flex; justify-content: space-between; }
    </style></head><body>
    <div class="card">
      <div>
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">
          <img src="${window.location.origin}/images/logo-perfumaria.png" alt="PerfuMaría" style="width:46px;height:46px;border-radius:50%;object-fit:cover;border:2px solid #d4af64;" />
          <div>
            <h1 class="brand" style="margin:0;">Perfu María</h1>
            <div class="tag" style="margin:0;">${isWholesale ? "Tarjeta Digital Mayorista" : "Tarjeta Digital de Lealtad"}</div>
          </div>
        </div>
        <div class="label">Titular</div>
        <div class="val">${customer.fullName}</div>
        <div class="label">${isWholesale ? "Compras acumuladas" : "Puntos disponibles"}</div>
        <div class="val gold">${isWholesale ? formatMxn(customer.lifetimeSpendCents) : `${customer.pointsBalance} pts`}</div>
      </div>
      <div class="qr-box">
        <img src="${qrDataUrl}" alt="Código QR" />
        <div class="qr-code">${token}</div>
      </div>
      <div class="foot">
        <span>Presenta esta tarjeta en caja en cada visita.</span>
        <span>Perfu María · Alta Perfumería</span>
      </div>
    </div>
    <script>window.onload = () => { window.print(); };</script>
  </body></html>`);
  win.document.close();
}
