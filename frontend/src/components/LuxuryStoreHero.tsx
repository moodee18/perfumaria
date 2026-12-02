import { useEffect, useRef, useState } from "react";
import { apiJson, formatMxn, Product } from "../api";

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
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!standalone) return;
    apiJson<{ products: Product[] }>("/api/store/products")
      .then((res) => setPublicProducts(res.products ?? []))
      .catch(() => undefined);
  }, [standalone]);

  useEffect(() => {
    if (!standalone) {
      const timer = window.setInterval(() => {
        setStepIndex((prev) => (prev + 1) % STORY_STEPS.length);
      }, 5500);
      return () => window.clearInterval(timer);
    }

    function onScroll() {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const scrollable = el.offsetHeight - window.innerHeight;
      if (scrollable <= 0) return;
      const raw = Math.min(1, Math.max(0, -rect.top / scrollable));
      setScrollProgress(raw);
      const idx = Math.min(STORY_STEPS.length - 1, Math.floor(raw * STORY_STEPS.length));
      setStepIndex(idx);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [standalone]);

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
          <span className="luxury-logo-mark">PM</span>
          <span>PERFU MARÍA</span>
        </div>
        <nav className="luxury-nav" aria-label="Navegación principal">
          <a href="#etapas" onClick={(e) => { if (!standalone) { e.preventDefault(); scrollToCatalog(); } }}>Proceso</a>
          <a href="#coleccion-fragancias" onClick={(e) => { e.preventDefault(); scrollToCatalog(); }}>Colección</a>
          {standalone ? (
            <a href="/" className="luxury-nav-pill">Acceso equipo</a>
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
                <div style={{ display: "flex", gap: 8 }}>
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

              <div id="perfumes-strip" className="perfumes-horizontal-strip">
                {publicProducts.filter((p) => p.stockOnHand > 0).map((p) => (
                  <article className="brand-perfume-card" key={p.id}>
                    <div className="brand-perfume-img-wrap">
                      {p.imageUrl ? (
                        <img src={p.imageUrl} alt={p.name} loading="lazy" />
                      ) : (
                        <div className="perfume-monogram"><strong>{p.brand.slice(0, 1)}</strong><span>{p.presentation}</span></div>
                      )}
                      <span className="brand-perfume-size">{p.presentation}</span>
                    </div>
                    <div className="brand-perfume-body">
                      <h3 className="brand-perfume-title">{p.name}</h3>
                      <div className="brand-perfume-price">{formatMxn(p.priceCents)}</div>
                      <small className="brand-perfume-brand">{p.brand} · {p.fragrance}</small>
                      <small className="brand-perfume-shipping">Envío disponible a todo México</small>
                    </div>
                  </article>
                ))}
              </div>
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
        </>
      )}
    </div>
  );
}
