import { useMemo, useState } from "react";
import { apiJson, formatMxn } from "../api";

export type CashMovementRow = {
  id: string;
  movementType: "EXPENSE" | "WITHDRAWAL" | "CASH_IN";
  amountCents: number;
  reason: string;
  createdAt: string;
  actorName: string;
};

export type RegisterSummaryCurrent = {
  id: string;
  openingCents: number;
  refundCents: number;
  openedAt: string;
  openedByName: string;
  salesCount: number;
  salesTotalCents: number;
  cashSalesCents?: number;
  cardSalesCents?: number;
  transferSalesCents?: number;
  discountsTotalCents: number;
  cashInCents?: number;
  withdrawalsCents?: number;
  expensesCents?: number;
  expectedCashCents: number;
  movements?: CashMovementRow[];
};

export type RegisterHistoryRow = {
  id: string;
  openedAt: string;
  closedAt: string;
  openedByName: string;
  closedByName: string;
  openingCents: number;
  salesCount: number;
  salesTotalCents: number;
  refundCents: number;
  expectedCashCents: number;
  countedCashCents: number;
  differenceCents: number;
};

const DENOMINATIONS = [
  { key: "1000", label: "Billete de $1,000", cents: 100000 },
  { key: "500", label: "Billete de $500", cents: 50000 },
  { key: "200", label: "Billete de $200", cents: 20000 },
  { key: "100", label: "Billete de $100", cents: 10000 },
  { key: "50", label: "Billete de $50", cents: 5000 },
  { key: "20", label: "Billete de $20", cents: 2000 },
  { key: "10", label: "Moneda de $10", cents: 1000 },
  { key: "5", label: "Moneda de $5", cents: 500 },
  { key: "2", label: "Moneda de $2", cents: 200 },
  { key: "1", label: "Moneda de $1", cents: 100 },
  { key: "0.5", label: "Moneda de $0.50", cents: 50 },
];

export function CashCutPanel({
  current,
  history,
  onDone,
  onError,
}: {
  current: RegisterSummaryCurrent | null;
  history: RegisterHistoryRow[];
  onDone: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState("");
  const [openingInput, setOpeningInput] = useState("0");
  const [movType, setMovType] = useState<"EXPENSE" | "WITHDRAWAL" | "CASH_IN">("EXPENSE");
  const [movAmount, setMovAmount] = useState("");
  const [movReason, setMovReason] = useState("");

  const countedCents = useMemo(
    () => DENOMINATIONS.reduce((sum, d) => sum + (counts[d.key] || 0) * d.cents, 0),
    [counts],
  );

  const differenceCents = current ? countedCents - current.expectedCashCents : 0;

  async function handleOpen() {
    try {
      await apiJson("/api/pos/register", {
        method: "POST",
        body: JSON.stringify({
          action: "open",
          amountCents: Math.round(Number(openingInput || 0) * 100),
        }),
      });
      setOpeningInput("0");
      await onDone("Caja abierta correctamente.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo abrir la caja.");
    }
  }

  async function handleAddCashMovement() {
    try {
      await apiJson("/api/pos/register/movements", {
        method: "POST",
        body: JSON.stringify({
          movementType: movType,
          amountCents: Math.round(Number(movAmount || 0) * 100),
          reason: movReason,
        }),
      });
      setMovAmount("");
      setMovReason("");
      await onDone("Movimiento de caja registrado.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo registrar el movimiento.");
    }
  }

  async function handleCloseWithArqueo() {
    try {
      const res = await apiJson<{ cut: { expectedCents: number; countedCents: number; differenceCents: number; closedByName: string } }>(
        "/api/pos/register",
        {
          method: "POST",
          body: JSON.stringify({
            action: "close",
            amountCents: countedCents,
            denominations: counts,
            notes,
          }),
        },
      );
      setCounts({});
      setNotes("");
      const diffText =
        res.cut.differenceCents === 0
          ? "La caja cuadró exacto."
          : res.cut.differenceCents > 0
            ? `Sobrante de ${formatMxn(res.cut.differenceCents)}.`
            : `Faltante de ${formatMxn(Math.abs(res.cut.differenceCents))}.`;
      await onDone(`Corte y arqueo guardado por ${res.cut.closedByName}. ${diffText}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo cerrar la caja.");
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {!current ? (
        <div className="card" style={{ maxWidth: 480 }}>
          <h2>Abrir turno de caja</h2>
          <p style={{ color: "var(--ink-muted)", fontSize: "0.9rem" }}>
            Ingresa con cuánto efectivo inicia la caja hoy para poder cobrar y realizar el corte al final del turno.
          </p>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label>
              Efectivo inicial en caja (MXN)
              <input
                type="number"
                step="0.50"
                min="0"
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
              />
            </label>
            <button className="btn btn-primary" onClick={handleOpen}>
              Abrir caja
            </button>
          </div>
        </div>
      ) : (
        <div className="two-col">
          <div className="card">
            <h2>Arqueo de efectivo (conteo de billetes y monedas)</h2>
            <p style={{ color: "var(--ink-muted)", fontSize: "0.88rem" }}>
              Cuenta cuántos billetes y monedas tienes físicamente en la caja. El sistema calculará el total y la diferencia automáticamente.
            </p>
            <div className="denom-grid">
              {DENOMINATIONS.map((d) => {
                const qty = counts[d.key] || 0;
                return (
                  <div className="denom-row" key={d.key}>
                    <span>{d.label}</span>
                    <input
                      type="number"
                      min="0"
                      value={qty === 0 ? "" : qty}
                      placeholder="0"
                      onChange={(e) =>
                        setCounts((cur) => ({ ...cur, [d.key]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))
                      }
                    />
                    <strong>{formatMxn(qty * d.cents)}</strong>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2>Resumen del corte actual</h2>
            <small style={{ color: "var(--ink-muted)" }}>
              Turno abierto por <strong>{current.openedByName}</strong> el {new Date(current.openedAt).toLocaleString("es-MX")}
            </small>

            <div className="totals-box">
              <div className="totals-row"><span>Fondo inicial</span><strong>{formatMxn(current.openingCents)}</strong></div>
              <div className="totals-row"><span>Ventas en efectivo</span><strong>+{formatMxn(current.cashSalesCents ?? current.salesTotalCents)}</strong></div>
              {(current.cardSalesCents ?? 0) > 0 && (
                <div className="totals-row"><span>Ventas con tarjeta (no entra a cajón)</span><span>{formatMxn(current.cardSalesCents ?? 0)}</span></div>
              )}
              {(current.transferSalesCents ?? 0) > 0 && (
                <div className="totals-row"><span>Ventas por transferencia (no entra a cajón)</span><span>{formatMxn(current.transferSalesCents ?? 0)}</span></div>
              )}
              {(current.cashInCents ?? 0) > 0 && (
                <div className="totals-row"><span>Entradas de efectivo</span><strong>+{formatMxn(current.cashInCents ?? 0)}</strong></div>
              )}
              {(current.withdrawalsCents ?? 0) > 0 && (
                <div className="totals-row"><span>Retiros de caja</span><strong>−{formatMxn(current.withdrawalsCents ?? 0)}</strong></div>
              )}
              {(current.expensesCents ?? 0) > 0 && (
                <div className="totals-row"><span>Gastos pagados de caja</span><strong>−{formatMxn(current.expensesCents ?? 0)}</strong></div>
              )}
              <div className="totals-row"><span>Descuentos otorgados</span><span>{formatMxn(current.discountsTotalCents)}</span></div>
              <div className="totals-row"><span>Devoluciones entregadas</span><strong>−{formatMxn(current.refundCents)}</strong></div>
              <div className="totals-row grand"><span>Efectivo esperado en caja</span><strong>{formatMxn(current.expectedCashCents)}</strong></div>
            </div>

            <div className="totals-box" style={{ background: "#fff", border: "1px solid var(--gold)" }}>
              <div className="totals-row"><span>Total contado en arqueo</span><strong>{formatMxn(countedCents)}</strong></div>
              <div
                className="totals-row grand"
                style={{
                  color:
                    differenceCents === 0
                      ? "var(--success)"
                      : differenceCents > 0
                        ? "var(--gold-dark)"
                        : "var(--danger)",
                }}
              >
                <span>
                  {differenceCents === 0 ? "Caja cuadrada" : differenceCents > 0 ? "Sobrante" : "Faltante"}
                </span>
                <strong>
                  {differenceCents > 0 ? "+" : ""}
                  {formatMxn(differenceCents)}
                </strong>
              </div>
            </div>

            <div className="form-grid">
              <label>
                Observaciones del cierre (opcional)
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej. Todo en orden / se dejó cambio en caja"
                />
              </label>
              <button className="btn btn-primary" onClick={handleCloseWithArqueo}>
                Confirmar arqueo y cerrar caja
              </button>
            </div>
          </div>
        </div>
      )}

      {current && (
        <div className="two-col">
          <div className="card">
            <h3>Registrar gasto, retiro o entrada de efectivo</h3>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label>
                Tipo de movimiento
                <select value={movType} onChange={(e) => setMovType(e.target.value as "EXPENSE" | "WITHDRAWAL" | "CASH_IN")}>
                  <option value="EXPENSE">Gasto pagado de caja (ej. bolsas, agua, mensajería)</option>
                  <option value="WITHDRAWAL">Retiro de efectivo (resguardo / banco)</option>
                  <option value="CASH_IN">Entrada de efectivo (cambio adicional)</option>
                </select>
              </label>
              <label>Monto ($)<input type="number" step="0.50" min="0.50" value={movAmount} onChange={(e) => setMovAmount(e.target.value)} placeholder="Ej. 150" /></label>
              <label>Motivo (obligatorio)<input value={movReason} onChange={(e) => setMovReason(e.target.value)} placeholder="Describe en qué se usó o quién retiró" /></label>
              <button className="btn btn-gold" disabled={!movAmount || movReason.trim().length < 3} onClick={handleAddCashMovement}>
                Guardar movimiento de caja
              </button>
            </div>
          </div>

          <div className="card">
            <h3>Movimientos de efectivo del turno actual</h3>
            {!current.movements || current.movements.length === 0 ? (
              <p style={{ color: "var(--ink-muted)", fontSize: "0.88rem" }}>Sin gastos ni retiros en este turno.</p>
            ) : (
              <table className="table" style={{ marginTop: 10 }}>
                <thead><tr><th>Hora</th><th>Tipo</th><th>Monto</th><th>Motivo</th><th>Quién</th></tr></thead>
                <tbody>
                  {current.movements.map((m) => (
                    <tr key={m.id}>
                      <td><small>{new Date(m.createdAt).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}</small></td>
                      <td>
                        <span className={`pill ${m.movementType === "CASH_IN" ? "pill-refill" : ""}`}>
                          {m.movementType === "EXPENSE" ? "Gasto" : m.movementType === "WITHDRAWAL" ? "Retiro" : "Entrada"}
                        </span>
                      </td>
                      <td style={{ fontWeight: 700 }}>{formatMxn(m.amountCents)}</td>
                      <td><small>{m.reason}</small></td>
                      <td><strong>{m.actorName}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      <div className="card">
        <h3>Historial de cortes de caja</h3>
        {history.length === 0 ? (
          <p style={{ color: "var(--ink-muted)", fontSize: "0.9rem" }}>Aún no se han cerrado turnos de caja.</p>
        ) : (
          <table className="table" style={{ marginTop: 10 }}>
            <thead>
              <tr>
                <th>Fecha de cierre</th>
                <th>Abrió</th>
                <th>Cerró</th>
                <th>Ventas</th>
                <th>Esperado</th>
                <th>Contado</th>
                <th>Resultado</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td><small>{new Date(h.closedAt).toLocaleString("es-MX")}</small></td>
                  <td>{h.openedByName}</td>
                  <td><strong>{h.closedByName}</strong></td>
                  <td>{h.salesCount} ({formatMxn(h.salesTotalCents)})</td>
                  <td>{formatMxn(h.expectedCashCents)}</td>
                  <td><strong>{formatMxn(h.countedCashCents)}</strong></td>
                  <td>
                    <span
                      className={`pill ${h.differenceCents === 0 ? "pill-refill" : h.differenceCents > 0 ? "pill-gold" : ""}`}
                      style={h.differenceCents < 0 ? { background: "#fbeae8", color: "var(--danger)", borderColor: "#f0c2bd" } : undefined}
                    >
                      {h.differenceCents === 0
                        ? "Cuadró exacto"
                        : h.differenceCents > 0
                          ? `Sobrante +${formatMxn(h.differenceCents)}`
                          : `Faltante ${formatMxn(h.differenceCents)}`}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
