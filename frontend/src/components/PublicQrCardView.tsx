import { useEffect, useState } from "react";
import { apiJson, formatMxn } from "../api";
import { QrTokenBadge } from "./BarcodeSvg";

type PublicCard = {
  cardType: "RETAIL" | "WHOLESALE";
  blocked: boolean;
  qrToken: string;
  customerFirstName: string;
  pointsBalance: number;
  lifetimeSpendCents: number;
  nextTier: { name: string; discountPercent: number; remainingCents: number } | null;
  availableBenefits: Array<{ id: string; discountPercent: number; expiresAt: string; tierName?: string }>;
};

export function PublicQrCardView({ qrToken }: { qrToken: string }) {
  const [card, setCard] = useState<PublicCard | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiJson<PublicCard>(`/api/store/card/${encodeURIComponent(qrToken)}`)
      .then(setCard)
      .catch((err) => setError(err instanceof Error ? err.message : "No se encontró esta tarjeta."));
  }, [qrToken]);

  return (
    <div className="login-wrapper">
      <div className="card login-card" style={{ textAlign: "center" }}>
        <p className="eyebrow">ATELIER PERFUMERÍA · TARJETA DIGITAL</p>
        {error && <div className="alert alert-error">{error}</div>}
        {!card && !error && <p>Consultando tarjeta…</p>}
        {card && (
          <>
            <h1>Hola, {card.customerFirstName}</h1>
            <span className={`pill ${card.cardType === "WHOLESALE" ? "pill-gold" : "pill-refill"}`} style={{ margin: "8px 0 14px" }}>
              {card.cardType === "WHOLESALE" ? "Programa Mayorista" : "Programa de Puntos"}
            </span>
            {card.blocked ? (
              <div className="alert alert-error">Esta tarjeta se encuentra bloqueada. Acude a sucursal.</div>
            ) : (
              <>
                <QrTokenBadge token={card.qrToken} />
                <div className="totals-box" style={{ marginTop: 14, textAlign: "left" }}>
                  {card.cardType === "RETAIL" ? (
                    <div className="totals-row grand">
                      <span>Saldo disponible</span>
                      <strong>{card.pointsBalance} pts</strong>
                    </div>
                  ) : (
                    <>
                      <div className="totals-row">
                        <span>Compras acumuladas</span>
                        <strong>{formatMxn(card.lifetimeSpendCents)}</strong>
                      </div>
                      {card.nextTier && (
                        <div className="totals-row">
                          <span>Para nivel {card.nextTier.name} ({card.nextTier.discountPercent}%)</span>
                          <strong>Faltan {formatMxn(card.nextTier.remainingCents)}</strong>
                        </div>
                      )}
                      {card.availableBenefits.length > 0 && (
                        <div className="totals-row grand" style={{ color: "var(--success)" }}>
                          <span>Descuento listo en próxima compra</span>
                          <strong>{card.availableBenefits[0].discountPercent}%</strong>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
            <a className="btn" href="/" style={{ display: "inline-block", marginTop: 16, textDecoration: "none" }}>
              Ir al sistema
            </a>
          </>
        )}
      </div>
    </div>
  );
}
