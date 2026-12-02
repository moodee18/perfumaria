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
    <div
      style={{
        minHeight: "100vh",
        background: "radial-gradient(circle at top, #271e17 0%, #100c09 70%)",
        display: "grid",
        placeItems: "center",
        padding: 20,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 420,
          background: "linear-gradient(155deg, #1d1712 0%, #2b2118 55%, #16110d 100%)",
          border: "2px solid #d4af64",
          borderRadius: 22,
          padding: "28px 24px",
          color: "#faf5ec",
          textAlign: "center",
          boxShadow: "0 24px 60px rgba(0, 0, 0, 0.55)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <img
            src="/images/logo-perfumaria.png"
            alt="PerfuMaría"
            style={{
              width: 72,
              height: 72,
              borderRadius: "50%",
              objectFit: "cover",
              border: "2px solid #d4af64",
              boxShadow: "0 6px 18px rgba(0,0,0,0.45)",
            }}
          />
          <p style={{ margin: 0, fontSize: "0.74rem", letterSpacing: "0.2em", color: "#d4af64", textTransform: "uppercase" }}>
            PERFU MARÍA · TARJETA DIGITAL
          </p>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {!card && !error && <p style={{ color: "#cfc4b4" }}>Cargando tu tarjeta…</p>}

        {card && (
          <>
            <h1 style={{ color: "#ffffff", fontSize: "1.9rem", margin: "0 0 10px" }}>Hola, {card.customerFirstName}</h1>
            <span
              style={{
                display: "inline-block",
                padding: "5px 14px",
                borderRadius: 999,
                fontSize: "0.78rem",
                fontWeight: 600,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                background: card.cardType === "WHOLESALE" ? "rgba(212,175,100,0.2)" : "rgba(42,107,78,0.28)",
                color: card.cardType === "WHOLESALE" ? "#f0cf85" : "#8be2b8",
                border: `1px solid ${card.cardType === "WHOLESALE" ? "#d4af64" : "#3fa375"}`,
                marginBottom: 18,
              }}
            >
              {card.cardType === "WHOLESALE" ? "Programa Mayorista" : "Cliente Frecuente"}
            </span>

            {card.blocked ? (
              <div className="alert alert-error">Esta tarjeta se encuentra bloqueada. Acude a sucursal.</div>
            ) : (
              <>
                <div
                  style={{
                    background: "#ffffff",
                    borderRadius: 16,
                    padding: "16px 14px 12px",
                    margin: "0 auto 18px",
                    maxWidth: 230,
                    color: "#181411",
                    boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
                  }}
                >
                  <QrTokenBadge token={card.qrToken} />
                </div>

                <div
                  style={{
                    background: "rgba(12, 9, 7, 0.72)",
                    border: "1px solid rgba(212, 175, 100, 0.45)",
                    borderRadius: 14,
                    padding: "14px 16px",
                    textAlign: "left",
                    display: "grid",
                    gap: 8,
                  }}
                >
                  {card.cardType === "RETAIL" ? (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ color: "#cfc4b4", fontSize: "0.9rem" }}>Puntos disponibles</span>
                      <strong style={{ color: "#f0cf85", fontSize: "1.25rem" }}>{card.pointsBalance} pts</strong>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ color: "#cfc4b4", fontSize: "0.9rem" }}>Compras acumuladas</span>
                        <strong style={{ color: "#f0cf85", fontSize: "1.2rem" }}>{formatMxn(card.lifetimeSpendCents)}</strong>
                      </div>
                      {card.nextTier && (
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.84rem", color: "#e6ddd0" }}>
                          <span>Nivel {card.nextTier.name} ({card.nextTier.discountPercent}%)</span>
                          <strong>Faltan {formatMxn(card.nextTier.remainingCents)}</strong>
                        </div>
                      )}
                      {card.availableBenefits.length > 0 && (
                        <div style={{ display: "flex", justifyContent: "space-between", color: "#8be2b8", fontWeight: 700 }}>
                          <span>Descuento listo</span>
                          <strong>{card.availableBenefits[0].discountPercent}%</strong>
                        </div>
                      )}
                    </>
                  )}
                </div>

                <p style={{ margin: "16px 0 0", fontSize: "0.78rem", color: "#b8aa99" }}>
                  Presenta este código QR en caja en cada visita · Soriana Tapachula 17 Ote
                </p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
