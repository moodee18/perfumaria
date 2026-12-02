import { useCallback, useEffect, useState } from "react";
import { apiJson, formatMxn } from "../api";
import { materialTypeLabel } from "./OperationsPanels";

type RangeKey = "today" | "7d" | "30d" | "all";

type ExecutiveData = {
  range: string;
  updatedAt: string;
  netSalesCents: number;
  salesCount: number;
  avgTicketCents: number;
  todaySalesCents: number;
  refundsCents: number;
  productionCostCents: number;
  cashExpensesCents: number;
  estimatedGrossProfitCents: number;
  essenceGramsUsed: number;
  perfumolGramsUsed: number;
  inventoryValuationCents: number;
  inventoryPiecesCount: number;
  avgMarginPercent: number;
  outOfStockCount: number;
  criticalCount: number;
  urgentItems: Array<{ id: string; name: string; category: string; stock: number; minStock: number; unit: string; urgent: boolean }>;
  pendingOrdersCount: number;
  loyalty: {
    enrolledCustomers: number;
    pointsCirculating: number;
    pointsRedeemed: number;
    recurringCustomers: number;
  };
  paymentBreakdown: {
    cashCents: number;
    cardCents: number;
    transferCents: number;
  };
  salesTrend: Array<{ dateLabel: string; totalCents: number; salesCount: number }>;
};

export function ExecutiveDashboardPanel({
  isAdmin,
  onNavigate,
}: {
  isAdmin: boolean;
  onNavigate: (tab: "pos" | "cashcut" | "products" | "materials" | "loyalty" | "store") => void;
}) {
  const [range, setRange] = useState<RangeKey>("all");
  const [data, setData] = useState<ExecutiveData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadExecutive = useCallback(async (selectedRange: RangeKey) => {
    setLoading(true);
    try {
      const res = await apiJson<ExecutiveData>(`/api/dashboard/executive?range=${selectedRange}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadExecutive(range);
  }, [range, loadExecutive]);

  if (loading && !data) {
    return <div className="card"><p>Cargando indicadores de dirección…</p></div>;
  }
  if (!data) return null;

  const totalPayments = Math.max(
    1,
    data.paymentBreakdown.cashCents + data.paymentBreakdown.cardCents + data.paymentBreakdown.transferCents,
  );
  const maxTrend = Math.max(1, ...data.salesTrend.map((d) => d.totalCents));

  function openPdfReport(kind: "sales" | "inventory") {
    if (!data) return;
    const win = window.open("", "_blank", "width=920,height=720");
    if (!win) return;

    const title = kind === "sales" ? "Reporte Ejecutivo de Ventas" : "Reporte de Inventario y Valuación";
    const rowsHtml =
      kind === "sales"
        ? `
          <tr><td>Ventas netas del periodo</td><td><strong>${formatMxn(data.netSalesCents)}</strong></td></tr>
          <tr><td>Número de ventas</td><td>${data.salesCount}</td></tr>
          <tr><td>Ticket promedio</td><td>${formatMxn(data.avgTicketCents)}</td></tr>
          <tr><td>Devoluciones</td><td>${formatMxn(data.refundsCents)}</td></tr>
          <tr><td>Costo estimado de insumos/productos</td><td>${formatMxn(data.productionCostCents)}</td></tr>
          <tr><td>Gastos pagados de caja</td><td>${formatMxn(data.cashExpensesCents)}</td></tr>
          <tr><td><strong>Utilidad bruta estimada</strong></td><td><strong>${formatMxn(data.estimatedGrossProfitCents)}</strong></td></tr>
          <tr><td>Ingresos en Efectivo</td><td>${formatMxn(data.paymentBreakdown.cashCents)}</td></tr>
          <tr><td>Ingresos con Tarjeta</td><td>${formatMxn(data.paymentBreakdown.cardCents)}</td></tr>
          <tr><td>Ingresos por Transferencia</td><td>${formatMxn(data.paymentBreakdown.transferCents)}</td></tr>
        `
        : `
          <tr><td>Valuación total del inventario</td><td><strong>${formatMxn(data.inventoryValuationCents)}</strong></td></tr>
          <tr><td>Perfumes en existencia</td><td>${data.inventoryPiecesCount} piezas</td></tr>
          <tr><td>Margen promedio estimado</td><td>${data.avgMarginPercent}%</td></tr>
          <tr><td>Artículos agotados</td><td>${data.outOfStockCount}</td></tr>
          <tr><td>Artículos en nivel mínimo</td><td>${data.criticalCount}</td></tr>
          <tr><td>Esencia utilizada en el periodo</td><td>${data.essenceGramsUsed} g</td></tr>
          <tr><td>Perfumol utilizado en el periodo</td><td>${data.perfumolGramsUsed} g</td></tr>
        `;

    win.document.write(`<!doctype html><html lang="es-MX"><head><meta charset="utf-8"><title>${title}</title>
      <style>
        body { font-family: "Segoe UI", Arial, sans-serif; color: #181411; padding: 32px; }
        h1 { font-family: Georgia, serif; margin: 0 0 4px; }
        .sub { color: #6c6258; font-size: 13px; margin-bottom: 24px; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; }
        th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e6ddd0; font-size: 14px; }
        th { background: #f3ede2; text-transform: uppercase; font-size: 12px; letter-spacing: 0.06em; }
        .footer { margin-top: 28px; font-size: 12px; color: #6c6258; }
      </style></head><body>
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:8px;">
        <img src="${window.location.origin}/images/logo-perfumaria.png" alt="PerfuMaría" style="width:52px;height:52px;border-radius:50%;object-fit:cover;border:2px solid #b59148;" />
        <div>
          <h1>PERFU MARÍA · ${title}</h1>
          <div class="sub" style="margin:0;">Soriana Tapachula 17 Ote · Generado el ${new Date().toLocaleString("es-MX")} · Periodo: ${range.toUpperCase()}</div>
        </div>
      </div>
      <table><thead><tr><th>Concepto</th><th>Importe / Valor</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      <div class="footer">Documento generado automáticamente desde el Panel de Dirección.</div>
      <script>window.onload = () => { window.print(); };</script>
    </body></html>`);
    win.document.close();
  }

  return (
    <div style={{ display: "grid", gap: 18 }}>
      {/* Barra superior ejecutiva con filtros de periodo */}
      <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div>
          <p className="eyebrow">CONTROL EJECUTIVO</p>
          <h2 style={{ marginBottom: 4 }}>Panel de Dirección</h2>
          <small style={{ color: "var(--ink-muted)" }}>
            Resumen en tiempo real de ventas, utilidades, inventario y lealtad · Actualizado {new Date(data.updatedAt).toLocaleTimeString("es-MX")}
          </small>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          {([
            ["today", "Hoy"],
            ["7d", "7 días"],
            ["30d", "30 días"],
            ["all", "Todo"],
          ] as Array<[RangeKey, string]>).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              className={`btn ${range === k ? "btn-primary" : ""}`}
              onClick={() => setRange(k)}
            >
              {lbl}
            </button>
          ))}
          <button type="button" className="btn btn-gold" onClick={() => void loadExecutive(range)}>
            Actualizar
          </button>
          <button type="button" className="btn" onClick={() => openPdfReport("sales")}>
            Ventas PDF
          </button>
          <button type="button" className="btn" onClick={() => openPdfReport("inventory")}>
            Inventario PDF
          </button>
          {isAdmin && (
            <a className="btn btn-primary" href="/api/admin/backup" style={{ textDecoration: "none" }}>
              Respaldo BD
            </a>
          )}
        </div>
      </div>

      {/* Fila 1 de indicadores clave */}
      <div className="metrics-grid">
        <div className="metric-card">
          <small>Ventas netas</small>
          <strong style={{ color: "var(--success)" }}>{formatMxn(data.netSalesCents)}</strong>
          <small style={{ display: "block", marginTop: 6 }}>
            {data.salesCount} venta(s) · Ticket prom. {formatMxn(data.avgTicketCents)}
          </small>
          <small style={{ color: "var(--gold-dark)" }}>Hoy: {formatMxn(data.todaySalesCents)}</small>
        </div>

        <div className="metric-card">
          <small>Devoluciones</small>
          <strong style={{ color: data.refundsCents > 0 ? "var(--danger)" : "inherit" }}>{formatMxn(data.refundsCents)}</strong>
          <button type="button" className="btn" style={{ marginTop: 10, padding: "4px 10px", fontSize: "0.78rem" }} onClick={() => onNavigate("pos")}>
            Ir a devoluciones →
          </button>
        </div>

        <div className="metric-card">
          <small>Stock por terminarse</small>
          <strong style={{ color: data.outOfStockCount + data.criticalCount > 0 ? "var(--danger)" : "var(--success)" }}>
            {data.outOfStockCount + data.criticalCount}
          </strong>
          <small style={{ display: "block", marginTop: 6 }}>
            {data.outOfStockCount} agotado(s) · {data.criticalCount} en mínimo
          </small>
          <button type="button" className="btn" style={{ marginTop: 6, padding: "4px 10px", fontSize: "0.78rem" }} onClick={() => onNavigate("materials")}>
            Revisar inventario →
          </button>
        </div>

        <div className="metric-card">
          <small>Valuación del inventario</small>
          <strong>{formatMxn(data.inventoryValuationCents)}</strong>
          <small style={{ display: "block", marginTop: 6 }}>
            Margen prom. {data.avgMarginPercent}% · {data.inventoryPiecesCount} perfumes
          </small>
          <button type="button" className="btn" style={{ marginTop: 6, padding: "4px 10px", fontSize: "0.78rem" }} onClick={() => onNavigate("products")}>
            Ver precios y costos →
          </button>
        </div>
      </div>

      {/* Fila 2 de indicadores financieros y operativos */}
      <div className="metrics-grid">
        <div className="metric-card">
          <small>Utilidad bruta estimada</small>
          <strong style={{ color: data.estimatedGrossProfitCents >= 0 ? "var(--success)" : "var(--danger)" }}>
            {formatMxn(data.estimatedGrossProfitCents)}
          </strong>
          <small style={{ display: "block", marginTop: 6 }}>
            Costo: {formatMxn(data.productionCostCents)} · Gastos: {formatMxn(data.cashExpensesCents)}
          </small>
        </div>

        <div className="metric-card">
          <small>Consumo de esencias</small>
          <strong>{data.essenceGramsUsed} g</strong>
          <small style={{ display: "block", marginTop: 6 }}>Perfumol usado: {data.perfumolGramsUsed} g</small>
        </div>

        <div className="metric-card">
          <small>Clientes en lealtad</small>
          <strong>{data.loyalty.enrolledCustomers}</strong>
          <small style={{ display: "block", marginTop: 6 }}>{data.loyalty.recurringCustomers} recurrente(s) (2+ compras)</small>
        </div>

        <div className="metric-card">
          <small>Pedidos web pendientes</small>
          <strong>{data.pendingOrdersCount}</strong>
          <button type="button" className="btn" style={{ marginTop: 8, padding: "4px 10px", fontSize: "0.78rem" }} onClick={() => onNavigate("store")}>
            Ver tienda en línea →
          </button>
        </div>
      </div>

      {/* Tarjeta de Programa de Lealtad */}
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h3>Programa de Lealtad Digital (Tarjetas QR y Mayoristas)</h3>
          <button type="button" className="btn" onClick={() => onNavigate("loyalty")}>Gestionar lealtad →</button>
        </div>
        <div className="metrics-grid" style={{ marginBottom: 0 }}>
          <div style={{ padding: 12, borderRadius: 8, background: "var(--surface-alt)" }}>
            <small style={{ color: "var(--ink-muted)" }}>Clientes inscritos</small>
            <strong style={{ display: "block", fontSize: "1.35rem" }}>{data.loyalty.enrolledCustomers}</strong>
          </div>
          <div style={{ padding: 12, borderRadius: 8, background: "var(--surface-alt)" }}>
            <small style={{ color: "var(--ink-muted)" }}>Puntos circulando</small>
            <strong style={{ display: "block", fontSize: "1.35rem", color: "var(--success)" }}>{data.loyalty.pointsCirculating} pts</strong>
          </div>
          <div style={{ padding: 12, borderRadius: 8, background: "var(--surface-alt)" }}>
            <small style={{ color: "var(--ink-muted)" }}>Puntos canjeados</small>
            <strong style={{ display: "block", fontSize: "1.35rem", color: "var(--gold-dark)" }}>{data.loyalty.pointsRedeemed} pts</strong>
          </div>
          <div style={{ padding: 12, borderRadius: 8, background: "var(--surface-alt)" }}>
            <small style={{ color: "var(--ink-muted)" }}>Clientes recurrentes</small>
            <strong style={{ display: "block", fontSize: "1.35rem" }}>{data.loyalty.recurringCustomers}</strong>
          </div>
        </div>
      </div>

      {/* Gráfica de Tendencia de Ventas */}
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <h3>Tendencia de ventas</h3>
          <small style={{ color: "var(--ink-muted)" }}>Últimos días con operación</small>
        </div>
        {data.salesTrend.length === 0 ? (
          <p style={{ color: "var(--ink-muted)", fontSize: "0.9rem" }}>Aún no hay ventas registradas en este periodo.</p>
        ) : (
          <div style={{ display: "flex", alignItems: "flex-end", gap: 18, height: 180, padding: "12px 16px 0", borderBottom: "1px solid var(--border)" }}>
            {data.salesTrend.map((day) => {
              const heightPct = Math.max(12, Math.round((day.totalCents / maxTrend) * 100));
              function openPdfReport(kind: "sales" | "inventory") {
    if (!data) return;
    const win = window.open("", "_blank", "width=920,height=720");
    if (!win) return;

    const title = kind === "sales" ? "Reporte Ejecutivo de Ventas" : "Reporte de Inventario y Valuación";
    const rowsHtml =
      kind === "sales"
        ? `
          <tr><td>Ventas netas del periodo</td><td><strong>${formatMxn(data.netSalesCents)}</strong></td></tr>
          <tr><td>Número de ventas</td><td>${data.salesCount}</td></tr>
          <tr><td>Ticket promedio</td><td>${formatMxn(data.avgTicketCents)}</td></tr>
          <tr><td>Devoluciones</td><td>${formatMxn(data.refundsCents)}</td></tr>
          <tr><td>Costo estimado de insumos/productos</td><td>${formatMxn(data.productionCostCents)}</td></tr>
          <tr><td>Gastos pagados de caja</td><td>${formatMxn(data.cashExpensesCents)}</td></tr>
          <tr><td><strong>Utilidad bruta estimada</strong></td><td><strong>${formatMxn(data.estimatedGrossProfitCents)}</strong></td></tr>
          <tr><td>Ingresos en Efectivo</td><td>${formatMxn(data.paymentBreakdown.cashCents)}</td></tr>
          <tr><td>Ingresos con Tarjeta</td><td>${formatMxn(data.paymentBreakdown.cardCents)}</td></tr>
          <tr><td>Ingresos por Transferencia</td><td>${formatMxn(data.paymentBreakdown.transferCents)}</td></tr>
        `
        : `
          <tr><td>Valuación total del inventario</td><td><strong>${formatMxn(data.inventoryValuationCents)}</strong></td></tr>
          <tr><td>Perfumes en existencia</td><td>${data.inventoryPiecesCount} piezas</td></tr>
          <tr><td>Margen promedio estimado</td><td>${data.avgMarginPercent}%</td></tr>
          <tr><td>Artículos agotados</td><td>${data.outOfStockCount}</td></tr>
          <tr><td>Artículos en nivel mínimo</td><td>${data.criticalCount}</td></tr>
          <tr><td>Esencia utilizada en el periodo</td><td>${data.essenceGramsUsed} g</td></tr>
          <tr><td>Perfumol utilizado en el periodo</td><td>${data.perfumolGramsUsed} g</td></tr>
        `;

    win.document.write(`<!doctype html><html lang="es-MX"><head><meta charset="utf-8"><title>${title}</title>
      <style>
        body { font-family: "Segoe UI", Arial, sans-serif; color: #181411; padding: 32px; }
        h1 { font-family: Georgia, serif; margin: 0 0 4px; }
        .sub { color: #6c6258; font-size: 13px; margin-bottom: 24px; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; }
        th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e6ddd0; font-size: 14px; }
        th { background: #f3ede2; text-transform: uppercase; font-size: 12px; letter-spacing: 0.06em; }
        .footer { margin-top: 28px; font-size: 12px; color: #6c6258; }
      </style></head><body>
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:8px;">
        <img src="${window.location.origin}/images/logo-perfumaria.png" alt="PerfuMaría" style="width:52px;height:52px;border-radius:50%;object-fit:cover;border:2px solid #b59148;" />
        <div>
          <h1>PERFU MARÍA · ${title}</h1>
          <div class="sub" style="margin:0;">Soriana Tapachula 17 Ote · Generado el ${new Date().toLocaleString("es-MX")} · Periodo: ${range.toUpperCase()}</div>
        </div>
      </div>
      <table><thead><tr><th>Concepto</th><th>Importe / Valor</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      <div class="footer">Documento generado automáticamente desde el Panel de Dirección.</div>
      <script>window.onload = () => { window.print(); };</script>
    </body></html>`);
    win.document.close();
  }

  return (
                <div key={day.dateLabel} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, height: "100%", justifyContent: "flex-end" }}>
                  <small style={{ fontWeight: 700, fontSize: "0.78rem" }}>{formatMxn(day.totalCents)}</small>
                  <div
                    style={{
                      width: "100%",
                      maxWidth: 56,
                      height: `${heightPct}%`,
                      borderRadius: "8px 8px 0 0",
                      background: "linear-gradient(180deg, #b59148 0%, #2b231b 100%)",
                    }}
                    title={`${day.dateLabel}: ${day.salesCount} venta(s)`}
                  />
                  <small style={{ color: "var(--ink-muted)", paddingBottom: 6 }}>{day.dateLabel}</small>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Fila inferior: Stock crítico + Ingresos por método de pago */}
      <div className="two-col">
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <h3>Productos e insumos por terminarse</h3>
            <span className="pill" style={{ background: "#fbeae8", color: "var(--danger)", borderColor: "#f0c2bd" }}>
              {data.urgentItems.length} aviso(s)
            </span>
          </div>
          {data.urgentItems.length === 0 ? (
            <p style={{ color: "var(--ink-muted)", fontSize: "0.9rem" }}>Todo tu inventario está en buen nivel.</p>
          ) : (
            <table className="table">
              <thead><tr><th>Artículo</th><th>Tipo</th><th>Actual</th><th>Mínimo</th></tr></thead>
              <tbody>
                {data.urgentItems.map((it) => (
                  <tr key={it.id}>
                    <td><strong>{it.name}</strong></td>
                    <td>{materialTypeLabel(it.category)}</td>
                    <td style={{ color: "var(--danger)", fontWeight: 700 }}>{it.stock} {it.unit}</td>
                    <td>{it.minStock} {it.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <h3>Ingresos por método de pago</h3>
            <button type="button" className="btn" onClick={() => onNavigate("cashcut")}>Ir a caja →</button>
          </div>
          <div style={{ display: "grid", gap: 14 }}>
            {([
              ["Efectivo", data.paymentBreakdown.cashCents, "#2a6b4e"],
              ["Tarjeta", data.paymentBreakdown.cardCents, "#b59148"],
              ["Transferencia", data.paymentBreakdown.transferCents, "#3b5998"],
            ] as Array<[string, number, string]>).map(([label, amount, color]) => {
              const pct = Math.round((amount / totalPayments) * 100);
              function openPdfReport(kind: "sales" | "inventory") {
    if (!data) return;
    const win = window.open("", "_blank", "width=920,height=720");
    if (!win) return;

    const title = kind === "sales" ? "Reporte Ejecutivo de Ventas" : "Reporte de Inventario y Valuación";
    const rowsHtml =
      kind === "sales"
        ? `
          <tr><td>Ventas netas del periodo</td><td><strong>${formatMxn(data.netSalesCents)}</strong></td></tr>
          <tr><td>Número de ventas</td><td>${data.salesCount}</td></tr>
          <tr><td>Ticket promedio</td><td>${formatMxn(data.avgTicketCents)}</td></tr>
          <tr><td>Devoluciones</td><td>${formatMxn(data.refundsCents)}</td></tr>
          <tr><td>Costo estimado de insumos/productos</td><td>${formatMxn(data.productionCostCents)}</td></tr>
          <tr><td>Gastos pagados de caja</td><td>${formatMxn(data.cashExpensesCents)}</td></tr>
          <tr><td><strong>Utilidad bruta estimada</strong></td><td><strong>${formatMxn(data.estimatedGrossProfitCents)}</strong></td></tr>
          <tr><td>Ingresos en Efectivo</td><td>${formatMxn(data.paymentBreakdown.cashCents)}</td></tr>
          <tr><td>Ingresos con Tarjeta</td><td>${formatMxn(data.paymentBreakdown.cardCents)}</td></tr>
          <tr><td>Ingresos por Transferencia</td><td>${formatMxn(data.paymentBreakdown.transferCents)}</td></tr>
        `
        : `
          <tr><td>Valuación total del inventario</td><td><strong>${formatMxn(data.inventoryValuationCents)}</strong></td></tr>
          <tr><td>Perfumes en existencia</td><td>${data.inventoryPiecesCount} piezas</td></tr>
          <tr><td>Margen promedio estimado</td><td>${data.avgMarginPercent}%</td></tr>
          <tr><td>Artículos agotados</td><td>${data.outOfStockCount}</td></tr>
          <tr><td>Artículos en nivel mínimo</td><td>${data.criticalCount}</td></tr>
          <tr><td>Esencia utilizada en el periodo</td><td>${data.essenceGramsUsed} g</td></tr>
          <tr><td>Perfumol utilizado en el periodo</td><td>${data.perfumolGramsUsed} g</td></tr>
        `;

    win.document.write(`<!doctype html><html lang="es-MX"><head><meta charset="utf-8"><title>${title}</title>
      <style>
        body { font-family: "Segoe UI", Arial, sans-serif; color: #181411; padding: 32px; }
        h1 { font-family: Georgia, serif; margin: 0 0 4px; }
        .sub { color: #6c6258; font-size: 13px; margin-bottom: 24px; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; }
        th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e6ddd0; font-size: 14px; }
        th { background: #f3ede2; text-transform: uppercase; font-size: 12px; letter-spacing: 0.06em; }
        .footer { margin-top: 28px; font-size: 12px; color: #6c6258; }
      </style></head><body>
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:8px;">
        <img src="${window.location.origin}/images/logo-perfumaria.png" alt="PerfuMaría" style="width:52px;height:52px;border-radius:50%;object-fit:cover;border:2px solid #b59148;" />
        <div>
          <h1>PERFU MARÍA · ${title}</h1>
          <div class="sub" style="margin:0;">Soriana Tapachula 17 Ote · Generado el ${new Date().toLocaleString("es-MX")} · Periodo: ${range.toUpperCase()}</div>
        </div>
      </div>
      <table><thead><tr><th>Concepto</th><th>Importe / Valor</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      <div class="footer">Documento generado automáticamente desde el Panel de Dirección.</div>
      <script>window.onload = () => { window.print(); };</script>
    </body></html>`);
    win.document.close();
  }

  return (
                <div key={label} style={{ display: "grid", gap: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.9rem" }}>
                    <strong>{label}</strong>
                    <span><strong>{formatMxn(amount)}</strong> ({pct}%)</span>
                  </div>
                  <div style={{ height: 10, borderRadius: 999, background: "var(--surface-alt)", overflow: "hidden" }}>
                    <div style={{ width: `${pct}%`, height: "100%", background: color, borderRadius: 999 }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
