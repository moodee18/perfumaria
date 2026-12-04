"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { formatMoney } from "@/lib/money";

type Product = {
  id: string;
  sku: string;
  name: string;
  brand: string;
  fragrance: string;
  presentation: string;
  volumeMl: number | null;
  description: string;
  imageUrl: string | null;
  priceCents: number;
  stockOnHand: number;
  containsAlcohol: boolean;
};

type CartLine = { product: Product; quantity: number };

export function Storefront() {
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "alcohol" | "alcohol-free">("all");
  const [loading, setLoading] = useState(true);
  const [checkoutEnabled, setCheckoutEnabled] = useState(false);
  const [privacyNoticeUrl, setPrivacyNoticeUrl] = useState<string | null>(null);
  const [demoCatalog, setDemoCatalog] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [placingOrder, setPlacingOrder] = useState(false);
  const checkoutAttempt = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/products").then(async (response) => {
        if (!response.ok) throw new Error("No pudimos cargar el catálogo.");
        return (await response.json()) as { products: Product[] };
      }),
      fetch("/api/status").then(async (response) => {
        if (!response.ok) throw new Error("No pudimos consultar el estado de la tienda.");
        return (await response.json()) as { checkoutEnabled: boolean; privacyReady: boolean; privacyNoticeUrl: string | null; demoCatalog: boolean };
      }),
    ])
      .then(([catalog, status]) => {
        setProducts(catalog.products);
        setCheckoutEnabled(status.checkoutEnabled && status.privacyReady);
        setPrivacyNoticeUrl(status.privacyNoticeUrl);
        setDemoCatalog(status.demoCatalog);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Error al cargar la tienda."))
      .finally(() => setLoading(false));
  }, []);

  const filteredProducts = useMemo(() => {
    const text = query.trim().toLocaleLowerCase("es-MX");
    return products.filter((product) => {
      const matchesText = !text || [product.name, product.brand, product.fragrance, product.sku]
        .some((value) => value.toLocaleLowerCase("es-MX").includes(text));
      const matchesKind =
        kind === "all" || (kind === "alcohol" ? product.containsAlcohol : !product.containsAlcohol);
      return matchesText && matchesKind;
    });
  }, [products, query, kind]);

  const cartLines = Object.values(cart);
  const cartCount = cartLines.reduce((sum, line) => sum + line.quantity, 0);
  const totalCents = cartLines.reduce((sum, line) => sum + line.product.priceCents * line.quantity, 0);

  function addToCart(product: Product) {
    setError("");
    setNotice("");
    setCart((current) => {
      const existing = current[product.id]?.quantity ?? 0;
      if (existing >= product.stockOnHand) {
        setError(`Solo hay ${product.stockOnHand} unidades disponibles de ${product.name}.`);
        return current;
      }
      return { ...current, [product.id]: { product, quantity: existing + 1 } };
    });
  }

  function setQuantity(productId: string, value: number) {
    setCart((current) => {
      const line = current[productId];
      if (!line) return current;
      if (value <= 0) {
        const next = { ...current };
        delete next[productId];
        return next;
      }
      if (value > line.product.stockOnHand) {
        setError(`Solo hay ${line.product.stockOnHand} unidades disponibles de ${line.product.name}.`);
        return current;
      }
      setError("");
      return { ...current, [productId]: { ...line, quantity: value } };
    });
  }

  async function placeOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setNotice("");
    setError("");
    if (!checkoutEnabled) {
      setError("La tienda aún no acepta pedidos: falta habilitar y probar la integración de pago.");
      return;
    }

    const form = new FormData(formElement);
    const fingerprint = JSON.stringify(cartLines.map(({ product, quantity }) => [product.id, quantity]).sort());
    const idempotencyKey =
      checkoutAttempt.current?.fingerprint === fingerprint ? checkoutAttempt.current.key : crypto.randomUUID();
    checkoutAttempt.current = { fingerprint, key: idempotencyKey };
    setPlacingOrder(true);
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          idempotencyKey,
          customerName: form.get("customerName"),
          customerEmail: form.get("customerEmail"),
          customerPhone: form.get("customerPhone"),
          shippingAddress: form.get("shippingAddress"),
          shippingPostalCode: form.get("shippingPostalCode"),
          privacyConsent: form.get("privacyConsent") === "on",
          lines: cartLines.map(({ product, quantity }) => ({ productId: product.id, quantity })),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "No se pudo registrar el pedido.");
      setNotice(`Pedido ${result.order.id} registrado. Está pendiente, no pagado; confirma envío y pago con la tienda.`);
      checkoutAttempt.current = null;
      setCart({});
      formElement.reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo registrar el pedido.");
    } finally {
      setPlacingOrder(false);
    }
  }

  return (
    <main>
      <header className="store-header">
        <Link className="wordmark" href="/" aria-label="Perfumería, inicio">
          <span className="wordmark-stamp" aria-hidden="true">P</span>
          <span>PERFUMERÍA <small>TAPACHULA · CHIAPAS</small></span>
        </Link>
        <nav className="store-nav" aria-label="Navegación principal">
          <a href="#catalogo">Fragancias</a>
          <a href="#origen">Nuestra tienda</a>
          <a className="cart-link" href="#carrito">Bolsa <span>{cartCount}</span></a>
        </nav>
      </header>

      <section className="store-intro">
        <div className="intro-copy">
          <p className="location-mark">DESDE TAPACHULA · C.P. 30700</p>
          <h1>Encuentra el aroma que <em>se siente tuyo.</em></h1>
          <p>Perfumes elegidos con cuidado, existencias claras y atención cercana desde el Soconusco.</p>
          <a className="button button-lime" href="#catalogo">Explorar fragancias <span aria-hidden="true">↘</span></a>
        </div>
        <div className="scent-scene" aria-label="Ilustración decorativa de un frasco de perfume" role="img">
          <div className="scent-ruler"><span>01</span><i /><span>EAU DE PARFUM</span></div>
          <div className="hero-bottle"><i className="bottle-cap" /><i className="bottle-neck" /><i className="bottle-body"><b>P</b><small>EAU DE<br />PARFUM</small></i></div>
          <span className="scene-note">UNA HUELLA,<br />NO UN RUIDO.</span>
          <span className="scene-orbit orbit-one" /><span className="scene-orbit orbit-two" />
        </div>
      </section>

      <section className="catalog-section" id="catalogo">
        <div className="catalog-heading">
          <div>
            <p className="section-index">EL CATÁLOGO</p>
            <h2>Un aroma para cada momento.</h2>
          </div>
          <p>Consulta precio y disponibilidad antes de agregar a tu bolsa.</p>
        </div>
        <div className="catalog-tools">
          <label className="search-field">
            <span className="sr-only">Buscar fragancia, marca o SKU</span>
            <span aria-hidden="true">⌕</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar marca, aroma o SKU" />
          </label>
          <div className="filter-group" aria-label="Filtrar por contenido de alcohol">
            {([
              ["all", "Todo"],
              ["alcohol", "Con alcohol"],
              ["alcohol-free", "Sin alcohol"],
            ] as const).map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={kind === value ? "filter-chip selected" : "filter-chip"}
                aria-pressed={kind === value}
                onClick={() => setKind(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {demoCatalog && <p className="demo-banner">Catálogo de demostración: productos, precios y existencias son datos sintéticos.</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {notice && <p className="notice notice-success" role="status">{notice}</p>}
        {loading ? (
          <p className="catalog-state" role="status">Cargando catálogo…</p>
        ) : filteredProducts.length ? (
          <div className="product-grid">
            {filteredProducts.map((product, index) => {
              const quantityInCart = cart[product.id]?.quantity ?? 0;
              return (
                <article className={`product-item tone-${index % 4}`} key={product.id}>
                  <div className="product-art">
                    <span className="product-volume">{product.volumeMl ? `${product.volumeMl} ML` : product.presentation}</span>
                    {product.imageUrl ? (
                      // Images are optional; the CSS bottle below remains the fallback.
                      <Image className="product-image" src={product.imageUrl} alt={`${product.name}, ${product.brand}`} width={280} height={280} unoptimized loading="lazy" />
                    ) : (
                      <div className="mini-bottle" aria-hidden="true"><i /><b>{product.brand.slice(0, 1).toUpperCase()}</b></div>
                    )}
                    {product.containsAlcohol && <span className="alcohol-tag">CON ALCOHOL</span>}
                    {!product.containsAlcohol && <span className="alcohol-tag alcohol-free-tag">SIN ALCOHOL</span>}
                  </div>
                  <div className="product-info">
                    <p className="product-brand">{product.brand} <span>·</span> {product.fragrance}</p>
                    <h3>{product.name}</h3>
                    <p className="product-presentation">{product.presentation} · SKU {product.sku}</p>
                    <div className="product-buy">
                      <div><strong>{formatMoney(product.priceCents)}</strong><small>{product.stockOnHand > 0 ? `${product.stockOnHand} disponibles` : "Agotado"}</small></div>
                      <button
                        type="button"
                        className="add-button"
                        disabled={product.stockOnHand < 1 || quantityInCart >= product.stockOnHand}
                        onClick={() => addToCart(product)}
                        aria-label={`Agregar ${product.name} a la bolsa`}
                      >
                        {quantityInCart ? `+ ${quantityInCart}` : "Agregar"}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="catalog-state">{loading ? "Cargando catálogo…" : "No encontramos productos con esos filtros."}</p>
        )}
      </section>

      <section className="checkout-section" id="carrito">
        <div className="checkout-note" id="origen">
          <p className="section-index">ATENCIÓN LOCAL, ALCANCE NACIONAL</p>
          <h2>De Tapachula para donde estés.</h2>
          <p>La cobertura, el costo de envío y la aceptación del transportista se confirman antes de surtir. Las fragancias con alcohol requieren autorización de transporte.</p>
          <p className="origin-address">Una sucursal · Tapachula, Chiapas · 30700</p>
        </div>
        <div className="cart-panel">
          <div className="cart-title"><div><p className="section-index">TU SELECCIÓN</p><h2>Bolsa <span>{cartCount.toString().padStart(2, "0")}</span></h2></div><a href="#catalogo">Seguir explorando ↗</a></div>
          {cartLines.length === 0 ? (
            <p className="cart-empty">Tu bolsa está vacía.<br /><span>Elige una fragancia para comenzar.</span></p>
          ) : (
            <>
              <ul className="cart-lines">
                {cartLines.map(({ product, quantity }) => (
                  <li key={product.id}>
                    <div><strong>{product.name}</strong><small>{product.brand} · {formatMoney(product.priceCents)} c/u</small></div>
                    <div className="quantity-control">
                      <button type="button" aria-label={`Quitar una unidad de ${product.name}`} onClick={() => setQuantity(product.id, quantity - 1)}>−</button>
                      <span>{quantity}</span>
                      <button type="button" aria-label={`Agregar una unidad de ${product.name}`} onClick={() => setQuantity(product.id, quantity + 1)}>+</button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="cart-total"><span>Subtotal de productos</span><strong>{formatMoney(totalCents)}</strong></div>
              <form className="checkout-form" onSubmit={placeOrder}>
                <label>Nombre completo<input name="customerName" autoComplete="name" required minLength={2} maxLength={120} /></label>
                <label>Correo electrónico<input name="customerEmail" type="email" autoComplete="email" required /></label>
                <label>Teléfono<input name="customerPhone" type="tel" autoComplete="tel" required minLength={8} /></label>
                <label className="address-field">Domicilio de entrega<textarea name="shippingAddress" autoComplete="street-address" rows={2} required minLength={8} /></label>
                <label>Código postal<input name="shippingPostalCode" inputMode="numeric" autoComplete="postal-code" pattern="\d{5}" required /></label>
                <label className="privacy-consent">
                  <input name="privacyConsent" type="checkbox" required />
                  <span>{privacyNoticeUrl ? <>Leí el <a href={privacyNoticeUrl} target="_blank" rel="noreferrer">aviso de privacidad</a>.</> : "Aviso de privacidad aún no configurado."}</span>
                </label>
                <button className="button button-dark checkout-button" disabled={placingOrder || !checkoutEnabled}>
                  {placingOrder ? "Registrando…" : "Solicitar pedido"}
                </button>
                <small className="checkout-disclaimer">
                  {checkoutEnabled
                    ? "El pedido queda pendiente de confirmación. Aún no se cobra ni se confirma el envío."
                    : "Pedidos deshabilitados hasta configurar el aviso de privacidad y la recepción de pedidos. No se recopilan datos ni se realiza cobro."}
                </small>
              </form>
            </>
          )}
        </div>
      </section>

      <footer className="store-footer">
        <Link className="wordmark footer-mark" href="/">P<span>·</span> PERFUMERÍA</Link>
        <p>Una sucursal en Tapachula, Chiapas · C.P. 30700</p>
        <Link href="/admin">Acceso de equipo</Link>
      </footer>
    </main>
  );
}
