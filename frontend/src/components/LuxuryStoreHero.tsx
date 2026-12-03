import { FormEvent, useEffect, useRef, useState } from "react";
import { apiJson, formatMxn, Product } from "../api";
import {
  ConcentrationType,
  defaultConcentrationForName,
  getOfficialPriceCents,
  getVolumesForConcentration,
} from "../pricing";

type StoryStep = {
  id: string;
  image: string;
  titleLead: string;
  titleAccent: string;
  caption: string;
};

const STORY_STEPS: StoryStep[] = [
  {
    id: "step-1",
    image: "/images/hero-perfume-1.jpg",
    titleLead: "Perfume que",
    titleAccent: "despierta despacio.",
    caption: "Alta perfumería preparada al momento, con el tiempo exacto que merece tu aroma.",
  },
  {
    id: "step-2",
    image: "/images/hero-perfume-2.jpg",
    titleLead: "Primero,",
    titleAccent: "las notas de salida.",
    caption: "Cítricos luminosos, especias finas y flores frescas que abren el primer instante.",
  },
  {
    id: "step-3",
    image: "/images/hero-perfume-3.jpg",
    titleLead: "Después,",
    titleAccent: "el corazón aromático.",
    caption: "Maderas cálidas, ámbar y resinas profundas que se fijan en tu piel durante horas.",
  },
  {
    id: "step-4",
    image: "/images/hero-perfume-1.jpg",
    titleLead: "Aquí",
    titleAccent: "está.",
    caption: "En frasco de colección o rellenando tu propio envase. Una esencia, mil emociones.",
  },
];

const PROCESS_STAGES = [
  { num: "01", title: "Selección de esencia", desc: "Elegimos esencias concentradas de alta fijación con perfiles amaderados, florales, cítricos y orientales." },
  { num: "02", title: "Equilibrio exacto", desc: "Cada tamaño (15, 30, 50, 100 o 120 ml) respeta su proporción precisa para mantener la intensidad original." },
  { num: "03", title: "Preparación al momento", desc: "Preparamos tu fragancia frente a ti, asegurando frescura total y cero almacenamiento prolongado." },
  { num: "04", title: "Frasco nuevo o rellenado", desc: "Llévatelo en envase de vidrio con atomizador de lujo o trae tu propio frasco para rellenarlo." },
];

export function LuxuryStoreHero({
  standalone = false,
  onDiscoverClick,
}: {
  standalone?: boolean;
  onDiscoverClick?: () => void;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [publicProducts, setPublicProducts] = useState<Product[]>([]);
  const [bag, setBag] = useState<Record<string, number>>({});
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<"CARD_TEST" | "SPEI_TEST" | "OXXO_TEST">("CARD_TEST");
  const [processingPay, setProcessingPay] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [orderConfirmation, setOrderConfirmation] = useState<{ folio: string; totalCents: number; status: string } | null>(null);
  const [trackOpen, setTrackOpen] = useState(false);
  const [trackFolio, setTrackFolio] = useState("");
  const [trackError, setTrackError] = useState("");
  const [trackedOrder, setTrackedOrder] = useState<{
    folio: string;
    customerFirstName: string;
    shippingPostalCode: string;
    totalCents: number;
    status: string;
    createdAt: string;
  } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  async function handleTrackOrder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTrackError("");
    setTrackedOrder(null);
    const clean = trackFolio.trim().replace(/^#/, "");
    if (!clean) return;
    try {
      const res = await apiJson<NonNullable<typeof trackedOrder>>(`/api/store/orders/track/${encodeURIComponent(clean)}`);
      setTrackedOrder(res);
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : "No encontramos ese folio.");
    }
  }

  const [cardConfig, setCardConfig] = useState<Record<string, { concentration: ConcentrationType; volumeMl: number }>>({});
  const [storeBrandFilter, setStoreBrandFilter] = useState("ALL");

  function getCardOption(p: Product) {
    const existing = cardConfig[p.id];
    if (existing) return existing;
    return { concentration: defaultConcentrationForName(p.name), volumeMl: 100 };
  }

  const bagItems = Object.entries(bag)
    .map(([key, qty]) => {
      const [id, concRaw, mlRaw] = key.split("|");
      const product = publicProducts.find((p) => p.id === id);
      if (!product || qty <= 0) return null;
      const concentration: ConcentrationType = concRaw === "ELIXIR" ? "ELIXIR" : "PERFUME";
      const volumeMl = Number(mlRaw) || 100;
      const unitPriceCents = getOfficialPriceCents(concentration, volumeMl, false);
      return { key, product, concentration, volumeMl, unitPriceCents, qty };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
  const bagCount = bagItems.reduce((s, x) => s + x.qty, 0);
  const bagTotalCents = bagItems.reduce((s, x) => s + x.unitPriceCents * x.qty, 0);

  function addToBag(product: Product, concentration: ConcentrationType, volumeMl: number) {
    const key = `${product.id}|${concentration}|${volumeMl}`;
    setBag((cur) => ({ ...cur, [key]: Math.min(product.stockOnHand, (cur[key] ?? 0) + 1) }));
  }

  async function submitPublicOrder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCheckoutError("");
    setProcessingPay(true);
    const form = e.currentTarget;
    const fd = new FormData(form);
    try {
      const res = await apiJson<{ folio?: string; id: string; totalCents: number; status: string }>("/api/store/checkout", {
        method: "POST",
        body: JSON.stringify({
          idempotencyKey: crypto.randomUUID(),
          customerName: fd.get("customerName"),
          customerEmail: fd.get("customerEmail"),
          customerPhone: fd.get("customerPhone"),
          shippingAddress: fd.get("shippingAddress"),
          shippingPostalCode: fd.get("shippingPostalCode"),
          privacyConsent: fd.get("privacyConsent") === "on",
          paymentMethod: payMethod,
          testPaymentApproved: true,
          lines: bagItems.map((x) => ({ productId: x.product.id, quantity: x.qty })),
        }),
      });
      setOrderConfirmation({
        folio: res.folio ?? res.id.slice(-8).toUpperCase(),
        totalCents: res.totalCents ?? bagTotalCents,
        status: res.status ?? "PAID",
      });
      setBag({});
      form.reset();
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : "No se pudo procesar el pago de prueba.");
    } finally {
      setProcessingPay(false);
    }
  }

  useEffect(() => {
    if (!standalone) return;
    apiJson<{ products: Product[] }>("/api/store/products")
      .then((res) => setPublicProducts(res.products ?? []))
      .catch(() => undefined);
  }, [standalone]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setStepIndex((prev) => {
        const next = (prev + 1) % STORY_STEPS.length;
        setScrollProgress(next / Math.max(1, STORY_STEPS.length - 1));
        return next;
      });
    }, 4500);
    return () => window.clearInterval(timer);
  }, []);

  const current = STORY_STEPS[stepIndex];

  function scrollToCatalog() {
    if (onDiscoverClick) {
      onDiscoverClick();
      return;
    }
    document.getElementById("coleccion-fragancias")?.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <div className={standalone ? "moenda-store" : "luxury-hero-embedded"}>
      {/* Encabezado transparente */}
      <header className="luxury-header">
        <div className="luxury-logo">
          <img src="/images/logo-perfumaria.png" alt="PerfuMaría" style={{ width: 42, height: 42, borderRadius: "50%", objectFit: "cover", border: "1.5px solid #d4af64" }} />
          <span>PERFU MARÍA</span>
        </div>
        <nav className="luxury-nav" aria-label="Navegación principal">
          <a href="#etapas" onClick={(e) => { if (!standalone) { e.preventDefault(); scrollToCatalog(); } }}>Proceso</a>
          <a href="#coleccion-fragancias" onClick={(e) => { e.preventDefault(); scrollToCatalog(); }}>Colección</a>
          {standalone ? (
            <>
              <button
                type="button"
                className="luxury-nav-pill"
                style={{ background: "transparent", color: "#faf5ec", cursor: "pointer" }}
                onClick={() => { setTrackError(""); setTrackedOrder(null); setTrackOpen(true); }}
              >
                Rastrear pedido
              </button>
              <button
                type="button"
                className="luxury-nav-pill"
                style={{ background: "rgba(212,175,100,0.18)", color: "#faf5ec", cursor: "pointer" }}
                onClick={() => { setOrderConfirmation(null); setCheckoutOpen(true); }}
              >
                Carrito ({bagCount})
              </button>
              <a href="/" className="luxury-nav-pill">Acceso equipo</a>
            </>
          ) : (
            <a href="/?tienda=1" target="_blank" rel="noreferrer" className="luxury-nav-pill">Ver experiencia completa ↗</a>
          )}
        </nav>
      </header>

      {/* SECCIÓN SCROLL-DRIVEN HERO (como el video de referencia) */}
      <div ref={stageRef} className={standalone ? "scroll-story-track" : "scroll-story-embedded"}>
        <section className="scroll-story-sticky" aria-label="Historia de la fragancia">
          {STORY_STEPS.map((step, idx) => (
            <div
              key={step.id}
              className={`luxury-hero-bg ${idx === stepIndex ? "is-active" : ""}`}
              style={{
                transform: `scale(${1 + scrollProgress * 0.09})`,
              }}
            >
              <img src={step.image} alt={`${step.titleLead} ${step.titleAccent}`} className="luxury-hero-img" />
            </div>
          ))}

          <div className="luxury-hero-scrim" aria-hidden="true" />

          <div className="luxury-hero-content" key={current.id}>
            <p className="luxury-eyebrow">PERFU MARÍA · ALTA FIJACIÓN</p>
            <h1 className="luxury-title">
              {current.titleLead}
              <br />
              <em className="luxury-title-italic">{current.titleAccent}</em>
            </h1>
            <p className="luxury-subtitle">{current.caption}</p>
            <div className="luxury-cta-row">
              <button type="button" className="luxury-btn-primary" onClick={scrollToCatalog}>
                DESCUBRIR FRAGANCIAS
              </button>
              <button type="button" className="luxury-btn-secondary" onClick={scrollToCatalog}>
                CONOCE NUESTRA COLECCIÓN
              </button>
            </div>
          </div>

          {/* Barra de progreso lateral / inferior */}
          <div className="luxury-indicators" role="tablist">
            {STORY_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                className={`luxury-indicator ${idx === stepIndex ? "active" : ""}`}
                onClick={() => setStepIndex(idx)}
                aria-label={`Etapa ${idx + 1}`}
              />
            ))}
          </div>

          {standalone && stepIndex < STORY_STEPS.length - 1 && (
            <div className="scroll-hint">Desliza para descubrir ↓</div>
          )}
        </section>
      </div>

      {standalone && (
        <>
          {/* Banda editorial deslizante (Marquee) */}
          <div className="moenda-marquee" aria-hidden="true">
            <div className="moenda-marquee-track">
              <span>Ámbar Dorado · Bergamota Italiana · Oud Imperial · Vainilla de Madagascar · Sándalo · Jazmín Nocturno · Cedro Blanco · </span>
              <span>Ámbar Dorado · Bergamota Italiana · Oud Imperial · Vainilla de Madagascar · Sándalo · Jazmín Nocturno · Cedro Blanco · </span>
            </div>
          </div>

          {/* 4 Etapas: "Cuatro etapas. Ninguna prisa." */}
          <section id="etapas" className="moenda-stages">
            <div className="moenda-container">
              <p className="eyebrow">NUESTRO PROCESO</p>
              <h2 className="moenda-heading-light">Cuatro etapas.<br /><em>Ninguna prisa.</em></h2>
              <div className="moenda-stage-grid">
                {PROCESS_STAGES.map((st) => (
                  <article className="moenda-stage-card" key={st.num}>
                    <span className="moenda-stage-num">{st.num}</span>
                    <h3>{st.title}</h3>
                    <p>{st.desc}</p>
                  </article>
                ))}
              </div>
            </div>
          </section>

          {/* Catálogo horizontal estilo shopping ("Ver Perfumes De Marca ›") */}
          <section id="coleccion-fragancias" className="moenda-dark-catalog">
            <div className="moenda-container">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 26, flexWrap: "wrap", gap: 12 }}>
                <div>
                  <p className="luxury-eyebrow">NUESTRA COLECCIÓN</p>
                  <h2 className="moenda-heading-dark" style={{ marginBottom: 0 }}>
                    Ver Perfumes De Marca <em>›</em>
                  </h2>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button
                    type="button"
                    className="btn btn-gold"
                    onClick={() => { setOrderConfirmation(null); setCheckoutOpen(true); }}
                  >
                    Ver carrito y pagar ({bagCount}) · {formatMxn(bagTotalCents)}
                  </button>
                  <button
                    type="button"
                    className="carousel-arrow"
                    aria-label="Anterior"
                    onClick={() => document.getElementById("perfumes-strip")?.scrollBy({ left: -320, behavior: "smooth" })}
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    className="carousel-arrow"
                    aria-label="Siguiente"
                    onClick={() => document.getElementById("perfumes-strip")?.scrollBy({ left: 320, behavior: "smooth" })}
                  >
                    ›
                  </button>
                </div>
              </div>

              {(() => {
                const inStock = publicProducts.filter((p) => p.stockOnHand > 0);
                const storeBrands = Array.from(new Set(inStock.map((p) => p.brand))).sort();
                const filteredStore = storeBrandFilter === "ALL" ? inStock : inStock.filter((p) => p.brand === storeBrandFilter);

                return (
                  <>
                    {storeBrands.length > 1 && (
                      <div className="luxury-brand-pills">
                        <button
                          type="button"
                          className={`luxury-brand-pill ${storeBrandFilter === "ALL" ? "active" : ""}`}
                          onClick={() => setStoreBrandFilter("ALL")}
                        >
                          Toda la colección ({inStock.length})
                        </button>
                        {storeBrands.map((b) => (
                          <button
                            key={b}
                            type="button"
                            className={`luxury-brand-pill ${storeBrandFilter === b ? "active" : ""}`}
                            onClick={() => setStoreBrandFilter(b)}
                          >
                            {b}
                          </button>
                        ))}
                      </div>
                    )}

                    <div id="perfumes-strip" className="perfumes-horizontal-strip">
                      {filteredStore.map((p) => {
                        const opt = getCardOption(p);
                        const allowedVols = getVolumesForConcentration(opt.concentration);
                        const currentMl = allowedVols.includes(opt.volumeMl) ? opt.volumeMl : allowedVols[0];
                        const livePrice = getOfficialPriceCents(opt.concentration, currentMl, false);
                        const isElixir = opt.concentration === "ELIXIR";

                        return (
                          <article className="boutique-perfume-card" key={p.id}>
                            <div className="boutique-img-stage">
                              {p.imageUrl ? (
                                <img src={p.imageUrl} alt={p.name} loading="lazy" />
                              ) : (
                                <div className="perfume-monogram"><strong>{p.brand.slice(0, 1)}</strong><span>{currentMl} ml</span></div>
                              )}
                              <span className={`boutique-badge ${isElixir ? "is-elixir" : ""}`}>
                                {isElixir ? "Elixir · 12–18 hrs" : "Perfume · 6–8 hrs"}
                              </span>
                            </div>

                            <div className="boutique-card-body">
                              <div className="boutique-brand-eyebrow">{p.brand} · {p.fragrance}</div>
                              <h3 className="boutique-title">{p.name}</h3>

                              <div className="boutique-price-row">
                                <span className="boutique-price">{formatMxn(livePrice)}</span>
                                <span className="boutique-ml-tag">{currentMl} ml · Con envase</span>
                              </div>

                              <div className="boutique-conc-toggle" role="group" aria-label="Concentración">
                                <button
                                  type="button"
                                  className={!isElixir ? "active" : ""}
                                  onClick={() => {
                                    const nextVols = getVolumesForConcentration("PERFUME");
                                    const nextMl = nextVols.includes(currentMl) ? currentMl : 100;
                                    setCardConfig((cur) => ({ ...cur, [p.id]: { concentration: "PERFUME", volumeMl: nextMl } }));
                                  }}
                                >
                                  Perfume 30%
                                </button>
                                <button
                                  type="button"
                                  className={isElixir ? "active" : ""}
                                  onClick={() => {
                                    const nextVols = getVolumesForConcentration("ELIXIR");
                                    const nextMl = nextVols.includes(currentMl) ? currentMl : 100;
                                    setCardConfig((cur) => ({ ...cur, [p.id]: { concentration: "ELIXIR", volumeMl: nextMl } }));
                                  }}
                                >
                                  Elixir 45–50%
                                </button>
                              </div>

                              <div className="boutique-size-grid" role="group" aria-label="Tamaño en mililitros">
                                {allowedVols.map((ml) => (
                                  <button
                                    key={ml}
                                    type="button"
                                    className={`boutique-size-pill ${currentMl === ml ? "active" : ""}`}
                                    onClick={() => setCardConfig((cur) => ({ ...cur, [p.id]: { concentration: opt.concentration, volumeMl: ml } }))}
                                  >
                                    {ml} ml
                                  </button>
                                ))}
                              </div>

                              <div className="boutique-card-footer">
                                <small className="boutique-shipping">Envase incluido · Envío a todo México</small>
                                <button
                                  type="button"
                                  className="boutique-add-btn"
                                  onClick={() => addToBag(p, opt.concentration, currentMl)}
                                >
                                  Agregar al carrito · {formatMxn(livePrice)}
                                </button>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </>
                );
              })()}
            </div>
          </section>

          {/* Banner cinematográfico con métricas */}
          <section className="moenda-metrics-banner">
            <div className="moenda-container">
              <h2 className="moenda-heading-dark">
                Cada frasco se prepara una sola vez.<br /><em>Para ti.</em>
              </h2>
              <div className="moenda-metrics-row">
                <div><strong>100%</strong><span>Preparado al momento</span></div>
                <div><strong>15–120 ml</strong><span>El tamaño que prefieras</span></div>
                <div><strong>Rellenado</strong><span>Trae tu propio envase</span></div>
                <div><strong>México</strong><span>Envíos a todo el país</span></div>
              </div>
            </div>
          </section>

          {/* Footer editorial de marca */}
          <footer className="moenda-footer">
            <div className="moenda-container">
              <p>¿Ya elegiste tu fragancia?</p>
              <div className="moenda-wordmark">Perfu María</div>
            </div>
          </footer>

          {checkoutOpen && (
            <div className="modal-backdrop" onClick={() => setCheckoutOpen(false)}>
              <div className="modal-dialog" style={{ color: "#181411" }} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <img src="/images/logo-perfumaria.png" alt="PerfuMaría" style={{ width: 38, height: 38, borderRadius: "50%", objectFit: "cover" }} />
                    <h2>Finalizar pedido · Perfu María</h2>
                  </div>
                  <button type="button" className="btn" onClick={() => setCheckoutOpen(false)}>Cerrar</button>
                </div>

                {orderConfirmation ? (
                  <div style={{ display: "grid", gap: 12, textAlign: "center", padding: "12px 0" }}>
                    <div className="alert alert-success">
                      <strong>¡Pago de prueba aprobado!</strong> Tu pedido fue registrado correctamente.
                    </div>
                    <p style={{ margin: 0 }}>Folio de pedido: <strong>#{orderConfirmation.folio}</strong></p>
                    <p style={{ margin: 0 }}>Total pagado: <strong>{formatMxn(orderConfirmation.totalCents)}</strong></p>
                    <small style={{ color: "var(--ink-muted)" }}>
                      Operación realizada en Pasarela de Prueba (sin cargo real). Ya aparece en el panel de Perfu María.
                    </small>
                    <button
                      type="button"
                      className="btn btn-gold"
                      onClick={() => {
                        setTrackFolio(orderConfirmation.folio);
                        setCheckoutOpen(false);
                        setTrackOpen(true);
                      }}
                    >
                      Ver seguimiento de mi pedido #{orderConfirmation.folio}
                    </button>
                    <button type="button" className="btn btn-primary" onClick={() => setCheckoutOpen(false)}>
                      Seguir explorando
                    </button>
                  </div>
                ) : (
                  <>
                    {checkoutError && <div className="alert alert-error">{checkoutError}</div>}
                    {bagItems.length === 0 ? (
                      <p style={{ color: "var(--ink-muted)" }}>Tu carrito está vacío. Agrega al menos un perfume para pagar.</p>
                    ) : (
                      <div className="totals-box" style={{ marginBottom: 14 }}>
                        {bagItems.map(({ product, qty }) => (
                          <div className="totals-row" key={product.id}>
                            <span>{qty} × {product.name}</span>
                            <strong>{formatMxn(product.priceCents * qty)}</strong>
                          </div>
                        ))}
                        <div className="totals-row grand"><span>Total a pagar</span><strong>{formatMxn(bagTotalCents)}</strong></div>
                      </div>
                    )}

                    <form className="form-grid" onSubmit={submitPublicOrder}>
                      <label>Nombre completo<input name="customerName" required /></label>
                      <label>Correo electrónico<input name="customerEmail" type="email" required /></label>
                      <label>Teléfono / WhatsApp<input name="customerPhone" required /></label>
                      <label>Dirección de envío<input name="shippingAddress" required /></label>
                      <label>Código Postal (5 dígitos)<input name="shippingPostalCode" pattern="\d{5}" required placeholder="30700" /></label>

                      <div style={{ padding: 12, borderRadius: 10, background: "#f8f4ec", border: "1px solid var(--gold)", display: "grid", gap: 8 }}>
                        <strong style={{ fontSize: "0.86rem" }}>Pasarela de pago (Modo prueba · Sin cargo real)</strong>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
                          {([
                            ["CARD_TEST", "Tarjeta ••4242"],
                            ["SPEI_TEST", "SPEI Prueba"],
                            ["OXXO_TEST", "OXXO Prueba"],
                          ] as const).map(([m, lbl]) => (
                            <button
                              key={m}
                              type="button"
                              className={`btn ${payMethod === m ? "btn-primary" : ""}`}
                              style={{ padding: "6px 4px", fontSize: "0.78rem" }}
                              onClick={() => setPayMethod(m)}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                        <small style={{ color: "var(--ink-muted)", fontSize: "0.76rem" }}>
                          No se capturan ni guardan datos reales de tarjeta; simula una aprobación exitosa para pruebas.
                        </small>
                      </div>

                      <label style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                        <input name="privacyConsent" type="checkbox" required /> Acepto el Aviso de Privacidad
                      </label>
                      <button className="btn btn-gold" disabled={bagItems.length === 0 || processingPay} type="submit">
                        {processingPay ? "Procesando pago de prueba…" : `Pagar ${formatMxn(bagTotalCents)} (Prueba)`}
                      </button>
                    </form>
                  </>
                )}
              </div>
            </div>
          )}
          {trackOpen && (
            <div className="modal-backdrop" onClick={() => setTrackOpen(false)}>
              <div className="modal-dialog" style={{ color: "#181411" }} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <h2>Seguimiento de pedido · Perfu María</h2>
                  <button type="button" className="btn" onClick={() => setTrackOpen(false)}>Cerrar</button>
                </div>
                <form className="form-grid" onSubmit={handleTrackOrder}>
                  <label>
                    Ingresa tu folio de pedido (ej. A1B2C3D4)
                    <input
                      value={trackFolio}
                      onChange={(e) => setTrackFolio(e.target.value)}
                      placeholder="Escribe tu folio sin #"
                      required
                    />
                  </label>
                  <button type="submit" className="btn btn-primary">Consultar estado</button>
                </form>

                {trackError && <div className="alert alert-error" style={{ marginTop: 12 }}>{trackError}</div>}

                {trackedOrder && (
                  <div style={{ marginTop: 16, display: "grid", gap: 12 }}>
                    <div className="totals-box">
                      <div className="totals-row"><span>Folio</span><strong>#{trackedOrder.folio}</strong></div>
                      <div className="totals-row"><span>Cliente</span><strong>{trackedOrder.customerFirstName}</strong></div>
                      <div className="totals-row"><span>Destino</span><strong>C.P. {trackedOrder.shippingPostalCode}</strong></div>
                      <div className="totals-row"><span>Total</span><strong>{formatMxn(trackedOrder.totalCents)}</strong></div>
                    </div>

                    {trackedOrder.status === "CANCELLED" ? (
                      <div className="alert alert-error">Este pedido fue cancelado.</div>
                    ) : (
                      <div style={{ display: "grid", gap: 8 }}>
                        {([
                          ["PAID", "1. Pedido recibido y pagado"],
                          ["PREPARING", "2. En preparación en Perfu María"],
                          ["SHIPPED", "3. Enviado a tu domicilio"],
                          ["FULFILLED", "4. Entregado"],
                        ] as const).map(([st, label], idx) => {
                          const orderRank: Record<string, number> = { PENDING_PAYMENT: 0, PAID: 1, PREPARING: 2, SHIPPED: 3, FULFILLED: 4 };
                          const done = (orderRank[trackedOrder.status] ?? 0) >= idx + 1;
                          return (
                            <div
                              key={st}
                              style={{
                                padding: "10px 12px",
                                borderRadius: 8,
                                border: `1px solid ${done ? "var(--success)" : "var(--border)"}`,
                                background: done ? "#e8f5ee" : "#faf7f2",
                                color: done ? "var(--success)" : "var(--ink-muted)",
                                fontWeight: done ? 600 : 400,
                              }}
                            >
                              {done ? "✓ " : "○ "}{label}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
