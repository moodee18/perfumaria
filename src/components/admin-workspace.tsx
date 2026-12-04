"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { isInternalEan13 } from "@/lib/barcodes";
import { formatMoney } from "@/lib/money";

type User = { id: string; name: string; email: string; role: "ADMIN" | "MANAGER" | "CASHIER" };
type Product = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  brand: string;
  fragrance: string;
  presentation: string;
  priceCents: number;
  costCents: number;
  stockOnHand: number;
  lowStockAt: number;
  containsAlcohol: boolean;
  packageWeightGrams: number | null;
  packageLengthCm: number | null;
  packageWidthCm: number | null;
  packageHeightCm: number | null;
};
type PackageProfile = { id: string; code: string; name: string; tareWeightGrams: number; lengthCm: number; widthCm: number; heightCm: number };
type CartLine = { product: Product; quantity: number };
type Register = { id: string; openingCents: number; refundCents: number; openedAt: string; openedBy: { name: string } } | null;
type Receipt = {
  number: number;
  totalCents: number;
  createdAt: string;
  lines: Array<{ id: string; quantity: number; unitPriceCents: number; product: { name: string; sku: string } }>;
};
type SaleRecord = {
  id: string;
  receiptNumber: number;
  createdAt: string;
  lines: Array<{
    id: string;
    quantity: number;
    returnedQuantity: number;
    product: { name: string; sku: string };
    returns: Array<{ quantity: number; refundCents: number; reason: string; createdAt: string }>;
  }>;
};
type Movement = {
  id: string;
  type: string;
  quantity: number;
  note: string;
  createdAt: string;
  product: { name: string; sku: string };
  actor: { name: string } | null;
};
type Order = {
  id: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingPostalCode: string;
  totalCents: number;
  status: string;
  paymentStatus: string;
  createdAt: string;
  expiresAt: string;
  lines: Array<{ quantity: number; product: { name: string; sku: string } }>;
};
type Status = { checkoutEnabled: boolean; payments: string; shipping: string; cfdi: string; alcoholShipping: string };
type Tab = "pos" | "returns" | "inventory" | "orders" | "integrations" | "staff";
type BarcodeProduct = Pick<Product, "id" | "sku" | "name" | "brand" | "fragrance" | "presentation">;
type BarcodeLabel = BarcodeProduct & { barcode: string };

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "No se pudo completar la acción.");
  return result as T;
}

export function AdminWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [tab, setTab] = useState<Tab>("pos");
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [packageProfiles, setPackageProfiles] = useState<PackageProfile[]>([]);
  const [register, setRegister] = useState<Register>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [loginLoading, setLoginLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [manualSearch, setManualSearch] = useState("");
  const [scannerCode, setScannerCode] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const saleAttempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const scannerInputRef = useRef<HTMLInputElement>(null);

  const loadWorkspace = useCallback(async () => {
    setError("");
    try {
      const current = await requestJson<{ user: User | null }>("/api/auth/me");
      setUser(current.user);
      if (!current.user) return;
      const catalogUrl = current.user.role === "CASHIER" ? "/api/pos/catalog" : "/api/admin/products";
      const [catalog, registerState, integrationStatus, salesState] = await Promise.all([
        requestJson<{ products: Product[] }>(catalogUrl),
        requestJson<{ register: Register }>("/api/pos/register"),
        requestJson<Status>("/api/status"),
        requestJson<{ sales: SaleRecord[] }>("/api/pos/sales"),
      ]);
      setProducts(catalog.products);
      setRegister(registerState.register);
      setStatus(integrationStatus);
      setSales(salesState.sales);
      if (current.user.role !== "CASHIER") {
        const [orderState, movementState, profileState] = await Promise.all([
          requestJson<{ orders: Order[] }>("/api/admin/orders"),
          requestJson<{ movements: Movement[] }>("/api/admin/inventory"),
          requestJson<{ profiles: PackageProfile[] }>("/api/admin/package-profiles"),
        ]);
        setOrders(orderState.orders);
        setMovements(movementState.movements);
        setPackageProfiles(profileState.profiles);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo cargar el panel.");
    } finally {
      setLoginLoading(false);
    }
  }, []);

  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);
  useEffect(() => {
    if (user?.id && tab === "pos") {
      const frame = window.requestAnimationFrame(() => scannerInputRef.current?.focus());
      return () => window.cancelAnimationFrame(frame);
    }
  }, [user?.id, tab, cart]);

  const cartLines = Object.values(cart);
  const totalCents = useMemo(
    () => cartLines.reduce((total, line) => total + line.product.priceCents * line.quantity, 0),
    [cartLines],
  );
  const lowStockCount = products.filter((product) => product.stockOnHand <= (product.lowStockAt ?? 0)).length;

  async function submitForm(
    event: FormEvent<HTMLFormElement>,
    url: string,
    onSuccess: (result: Record<string, unknown>, form: HTMLFormElement) => void,
  ) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const body: Record<string, unknown> = {};
    for (const [key, value] of form.entries()) body[key] = value;
    const optionalNumbers = ["volumeMl", "packageWeightGrams", "packageLengthCm", "packageWidthCm", "packageHeightCm"];
    for (const key of ["stockOnHand", "lowStockAt", "volumeMl", "packageWeightGrams", "packageLengthCm", "packageWidthCm", "packageHeightCm", "quantity", "tareWeightGrams", "lengthCm", "widthCm", "heightCm"]) {
      if (key in body) {
        const value = body[key];
        body[key] = value === "" && optionalNumbers.includes(key) ? null : Number(value);
      }
    }
    for (const [source, target] of [
      ["openingPesos", "openingCents"],
      ["closingPesos", "closingCents"],
      ["pricePesos", "priceCents"],
      ["costPesos", "costCents"],
    ]) {
      if (source in body) {
        body[target] = Math.round(Number(body[source]) * 100);
        delete body[source];
      }
    }
    for (const key of ["barcode", "imageUrl"]) {
      if (key in body && body[key] === "") body[key] = null;
    }
    if ("containsAlcohol" in body) body.containsAlcohol = body.containsAlcohol === "true";
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await requestJson<Record<string, unknown>>(url, { method: "POST", body: JSON.stringify(body) });
      setMessage("Cambios guardados.");
      onSuccess(result, formElement);
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo completar la acción.");
    } finally {
      setBusy(false);
    }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    await submitForm(event, "/api/auth/login", (result) => {
      setUser(result.user as User);
      setMessage("Sesión iniciada.");
    });
  }

  async function signOut() {
    setBusy(true);
    try {
      await requestJson("/api/auth/logout", { method: "POST", body: "{}" });
      setUser(null);
      setProducts([]);
      setOrders([]);
      setMessage("Sesión cerrada.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo cerrar sesión.");
    } finally {
      setBusy(false);
    }
  }

  function addPosProduct(product: Product) {
    setError("");
    setCart((current) => {
      const currentQuantity = current[product.id]?.quantity ?? 0;
      if (currentQuantity >= product.stockOnHand) {
        setError(`Existencia insuficiente de ${product.name}.`);
        return current;
      }
      return { ...current, [product.id]: { product, quantity: currentQuantity + 1 } };
    });
    if (tab === "pos") window.requestAnimationFrame(() => scannerInputRef.current?.focus());
  }

  function scanPosBarcode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const barcode = scannerCode.trim();
    setScannerCode("");
    if (!barcode) {
      scannerInputRef.current?.focus();
      return;
    }
    const product = products.find((entry) => entry.barcode === barcode);
    if (!product) {
      setError(`No se encontró un producto con el código ${barcode}.`);
    } else {
      addPosProduct(product);
    }
    window.requestAnimationFrame(() => scannerInputRef.current?.focus());
  }

  async function checkoutPos() {
    setBusy(true);
    setError("");
    setMessage("");
    setReceipt(null);
    const fingerprint = JSON.stringify(cartLines.map(({ product, quantity }) => [product.id, quantity]).sort());
    const key = saleAttempt.current?.fingerprint === fingerprint ? saleAttempt.current.key : crypto.randomUUID();
    saleAttempt.current = { fingerprint, key };
    try {
      const result = await requestJson<{ sale: { receiptNumber: number; totalCents: number; createdAt: string; lines: Receipt["lines"] } }>("/api/pos/sales", {
        method: "POST",
        body: JSON.stringify({
          idempotencyKey: key,
          lines: cartLines.map(({ product, quantity }) => ({ productId: product.id, quantity })),
        }),
      });
      setReceipt({
        number: result.sale.receiptNumber,
        totalCents: result.sale.totalCents,
        createdAt: result.sale.createdAt,
        lines: result.sale.lines,
      });
      saleAttempt.current = null;
      setCart({});
      setMessage("Venta registrada y existencias actualizadas.");
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo registrar la venta.");
    } finally {
      setBusy(false);
    }
  }

  async function changeOrder(orderId: string, action: "cancel" | "shipping") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (action === "shipping") await requestJson(`/api/admin/orders/${orderId}/shipping`, { method: "POST", body: "{}" });
      else await requestJson(`/api/admin/orders/${orderId}/cancel`, { method: "POST", body: "{}" });
      setMessage("Pedido actualizado.");
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo actualizar el pedido.");
    } finally {
      setBusy(false);
    }
  }

  if (loginLoading) {
    return <main className="admin-loading"><p role="status">Conectando al panel…</p></main>;
  }

  if (!user) {
    return (
      <main className="login-shell">
        <Link href="/" className="admin-back">← Volver a la tienda</Link>
        <section className="login-panel">
          <div className="login-mark">P<span>·</span></div>
          <p className="admin-eyebrow">PERFUMERÍA · TAPACHULA</p>
          <h1>Acceso de equipo</h1>
          <p className="login-copy">Administra ventas, existencias y pedidos desde una sola caja.</p>
          {error && <p className="admin-error" role="alert">{error}</p>}
          {message && <p className="admin-success" role="status">{message}</p>}
          <form onSubmit={signIn}>
            <label>Correo electrónico<input name="email" type="email" autoComplete="username" required /></label>
            <label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>
            <button className="admin-primary" disabled={busy}>{busy ? "Verificando…" : "Iniciar sesión"}</button>
          </form>
          <p className="login-footnote">El acceso se crea desde la configuración segura del sistema.</p>
        </section>
      </main>
    );
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Link href="/" className="admin-brand"><span>P</span> PERFUMERÍA</Link>
        <p className="sidebar-location">TAPACHULA · 30700</p>
        <nav className="admin-nav" aria-label="Panel de gestión">
          {([
            ["pos", "Punto de venta", "01"],
            ["returns", "Devoluciones", "02"],
            ...(user.role === "CASHIER" ? [] : [["inventory", "Inventario", "03"], ["orders", "Pedidos web", "04"]] as [string, string, string][]),
            ["integrations", "Integraciones", "05"],
            ...(user.role === "ADMIN" ? [["staff", "Equipo", "06"]] as [string, string, string][] : []),
          ] as [Tab, string, string][]).map(([id, label, index]) => (
            <button key={id} type="button" className={tab === id ? "admin-nav-item active" : "admin-nav-item"} onClick={() => setTab(id)}>
              <span>{index}</span>{label}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-user"><span>{user.name.slice(0, 1).toUpperCase()}</span><div><strong>{user.name}</strong><small>{roleLabel(user.role)}</small></div></div>
          <button type="button" className="signout-button" onClick={signOut} disabled={busy}>Cerrar sesión</button>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div><p className="admin-eyebrow">SUCURSAL ÚNICA · CHIAPAS</p><p className="admin-top-title">{tabLabel(tab)}</p></div>
          <Link className="open-store" href="/">Ver tienda ↗</Link>
        </header>
        <div className="admin-content">
          {error && <p className="admin-error" role="alert">{error}</p>}
          {message && <p className="admin-success" role="status">{message}</p>}

          {tab === "pos" && (
            <>
              <div className="dashboard-heading">
                <div><p className="admin-eyebrow">OPERACIÓN DE HOY</p><h1>Punto de venta</h1></div>
                <div className={register ? "register-pill register-open" : "register-pill"}><i />{register ? `Caja abierta · ${register.openedBy.name}` : "Caja cerrada"}</div>
              </div>
              <section className="metric-row" aria-label="Resumen de operación">
                <div className="metric-cell"><small>PRODUCTOS ACTIVOS</small><strong>{products.length}</strong><span>En catálogo</span></div>
                <div className="metric-cell"><small>STOCK BAJO</small><strong>{lowStockCount.toString().padStart(2, "0")}</strong><span>En o bajo mínimo</span></div>
                <div className="metric-cell"><small>CAJA</small><strong>{register ? "Abierta" : "Cerrada"}</strong><span>{register ? `Desde ${new Date(register.openedAt).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}` : "Apertura requerida"}</span></div>
              </section>
              <section className="pos-layout">
                <div className="pos-catalog">
                  <div className="panel-title"><div><p className="pos-section-kicker">VENTA DE MOSTRADOR</p><h2>Catálogo de fragancias</h2></div><span>{products.length} productos</span></div>
                  <div className="pos-tools">
                    <label className="pos-manual-search">
                      <span>Buscar manualmente</span>
                      <input value={manualSearch} onChange={(event) => setManualSearch(event.target.value)} placeholder="Nombre, marca, aroma o SKU" aria-label="Buscar producto por nombre, marca, aroma o SKU" />
                    </label>
                    <form className="pos-scanner-form" onSubmit={scanPosBarcode}>
                      <label htmlFor="pos-scanner">Lector de código de barras</label>
                      <div><input id="pos-scanner" ref={scannerInputRef} value={scannerCode} onChange={(event) => setScannerCode(event.target.value)} placeholder="Escanea y presiona Enter" autoComplete="off" /></div>
                    </form>
                  </div>
                  {products.length ? (() => {
                    const query = manualSearch.trim().toLocaleLowerCase("es-MX");
                    const visibleProducts = products.filter((product) =>
                      product.stockOnHand > 0 &&
                      [product.name, product.brand, product.fragrance, product.sku].some((value) => value.toLocaleLowerCase("es-MX").includes(query)),
                    );
                    return visibleProducts.length ? (
                      <div className="pos-product-grid">
                        {visibleProducts.map((product, index) => (
                          <button key={product.id} type="button" className="pos-product-card" onClick={() => addPosProduct(product)}>
                            <span className={`pos-product-art pos-tone-${index % 4}`}><i>{product.brand.slice(0, 1).toUpperCase()}</i><small>{product.presentation}</small></span>
                            <span className="pos-product-copy"><small>{product.brand} · {product.fragrance}</small><strong>{product.name}</strong><span>{product.sku} · {product.stockOnHand} disponibles</span></span>
                            <span className="pos-product-price">{formatMoney(product.priceCents)}<small>Agregar +</small></span>
                          </button>
                        ))}
                      </div>
                    ) : <p className="empty-admin">No hay coincidencias disponibles con esa búsqueda.</p>;
                  })() : <p className="empty-admin">Sin productos todavía. Registra el catálogo en Inventario.</p>}
                </div>
                <aside className="sale-ticket">
                  <div className="panel-title"><div><p className="pos-section-kicker">TICKET EN CURSO</p><h2>Carrito</h2></div><span>{cartLines.reduce((sum, line) => sum + line.quantity, 0)} artículos</span></div>
                  {cartLines.length ? (
                    <ul>
                      {cartLines.map(({ product, quantity }) => (
                        <li key={product.id}>
                          <div className="sale-line-info"><strong>{product.name}</strong><small>{product.brand} · {formatMoney(product.priceCents)} c/u</small></div>
                          <div className="sale-line-controls">
                            <button aria-label={`Quitar una unidad de ${product.name}`} type="button" onClick={() => {
                              setCart((current) => {
                                const next = { ...current };
                                if (quantity <= 1) delete next[product.id];
                                else next[product.id] = { product, quantity: quantity - 1 };
                                return next;
                              });
                            }}>−</button>
                            <span>{quantity}</span>
                            <button aria-label={`Agregar una unidad de ${product.name}`} type="button" disabled={quantity >= product.stockOnHand} onClick={() => addPosProduct(product)}>+</button>
                          </div>
                          <strong className="sale-line-total">{formatMoney(quantity * product.priceCents)}</strong>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="empty-ticket">Escanea un código o selecciona una fragancia para iniciar la venta.</p>}
                  <div className="sale-summary"><div><span>Subtotal</span><strong>{formatMoney(totalCents)}</strong></div><div className="sale-total"><span>Total a cobrar</span><strong>{formatMoney(totalCents)}</strong></div><small>Importes en pesos mexicanos (MXN)</small></div>
                  {register && register.refundCents > 0 && <p className="register-refunds">Reembolsos de efectivo registrados: {formatMoney(register.refundCents)}</p>}
                  {!register ? (
                    <form onSubmit={(event) => submitForm(event, "/api/pos/register", () => setMessage("Caja abierta."))}>
                      <label>Fondo inicial (MXN) <MoneyInput name="openingPesos" required defaultValue="0" /></label>
                      <input type="hidden" name="action" value="open" />
                      <button className="admin-primary" disabled={busy}>Abrir caja</button>
                    </form>
                  ) : (
                    <div className="ticket-actions">
                      <button type="button" className="admin-primary" disabled={busy || !cartLines.length} onClick={checkoutPos}>Cobrar en efectivo</button>
                      <form onSubmit={(event) => submitForm(event, "/api/pos/register", () => setMessage("Caja cerrada."))}>
                        <input type="hidden" name="action" value="close" />
                        <label>Efectivo contado al cierre (MXN) <MoneyInput name="closingPesos" required defaultValue="0" /></label>
                        <button className="admin-secondary" disabled={busy}>Cerrar caja</button>
                      </form>
                    </div>
                  )}
                  {receipt && (
                    <section className="receipt-notice" aria-label="Recibo de la venta">
                      <p role="status">Venta registrada · recibo #{receipt.number}</p>
                      <div id="print-receipt">
                        <strong>PERFUMERÍA · TAPACHULA, CHIAPAS</strong>
                        <span>Recibo #{receipt.number}</span>
                        <span>{new Date(receipt.createdAt).toLocaleString("es-MX")}</span>
                        {receipt.lines.map((line) => (
                          <span key={line.id}>{line.quantity} × {line.product.name} · {formatMoney(line.unitPriceCents * line.quantity)}</span>
                        ))}
                        <strong>Total · {formatMoney(receipt.totalCents)}</strong>
                        <span>Pago en efectivo · Sin CFDI</span>
                      </div>
                      <button type="button" className="print-receipt-button" onClick={() => window.print()}>Imprimir recibo</button>
                    </section>
                  )}
                </aside>
              </section>
            </>
          )}

          {tab === "inventory" && (
            <InventoryPanel products={products} movements={movements} profiles={packageProfiles} busy={busy} submitForm={submitForm} onUpdated={loadWorkspace} />
          )}

          {tab === "returns" && <ReturnsPanel sales={sales} busy={busy} submitForm={submitForm} />}

          {tab === "orders" && (
            <section className="orders-panel">
              <div className="dashboard-heading">
                <div><p className="admin-eyebrow">VENTA EN LÍNEA</p><h1>Pedidos</h1></div>
                <span className="order-note">Pendientes no equivalen a pagos confirmados.</span>
              </div>
              {orders.length ? (
                <div className="orders-table-wrap">
                  <table className="orders-table">
                    <thead><tr><th>Pedido</th><th>Cliente</th><th>Productos</th><th>Total</th><th>Estado</th><th>Acciones</th></tr></thead>
                    <tbody>{orders.map((order) => (
                      <tr key={order.id}>
                        <td><strong>{order.id.slice(-8).toUpperCase()}</strong><small>{new Date(order.createdAt).toLocaleString("es-MX")}</small></td>
                        <td><strong>{order.customerName}</strong><small>{order.customerEmail} · C.P. {order.shippingPostalCode}</small></td>
                        <td>{order.lines.map((line) => `${line.quantity} × ${line.product.name}`).join(", ")}</td>
                        <td>{formatMoney(order.totalCents)}</td>
                        <td><span className={`order-status ${order.status === "PENDING_PAYMENT" ? "pending" : "complete"}`}>{orderStatusLabel(order.status)}</span></td>
                        <td className="order-actions">
                          <button type="button" disabled={busy || order.status !== "PAID"} title={order.status !== "PAID" ? "Disponible tras confirmar el pago." : undefined} onClick={() => void changeOrder(order.id, "shipping")}>Crear guía</button>
                          {order.status === "PENDING_PAYMENT" && <button type="button" disabled={busy} onClick={() => void changeOrder(order.id, "cancel")}>Cancelar</button>}
                        </td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : <p className="empty-admin">Todavía no hay pedidos en línea.</p>}
            </section>
          )}

          {tab === "integrations" && status && (
            <section className="integration-panel">
              <div className="dashboard-heading"><div><p className="admin-eyebrow">ESTADO DE CONFIGURACIÓN</p><h1>Integraciones</h1></div></div>
              <p className="integration-warning">Estas funciones no emiten cobros, guías ni comprobantes hasta completar su integración y pruebas reales.</p>
              <div className="integration-table">
                <IntegrationRow title="Pagos en línea" status={status.payments} detail={`Checkout ${status.checkoutEnabled ? "habilitado para pedidos pendientes" : "deshabilitado"}. Sin credenciales no hay cobros.`} />
                <IntegrationRow title="Envíos nacionales" status={status.shipping} detail="Cotización y guía reales requieren un proveedor configurado y probado." />
                <IntegrationRow title="Perfumes con alcohol" status={status.alcoholShipping === "approval-required" ? "approval-required" : status.alcoholShipping} detail="No emitir guías sin autorización escrita de la paquetería para cada tipo de producto." />
                <IntegrationRow title="CFDI 4.0" status={status.cfdi} detail="Falta seleccionar y configurar un PAC, credenciales, certificados y validación del contador." />
              </div>
            </section>
          )}

          {tab === "staff" && user.role === "ADMIN" && (
            <section className="staff-panel">
              <div className="dashboard-heading"><div><p className="admin-eyebrow">PERMISOS DEL PERSONAL</p><h1>Crear acceso</h1></div></div>
              <p className="staff-note">Asigna solo el rol necesario para cada persona. La contraseña debe tener al menos 12 caracteres.</p>
              <form className="admin-form staff-form" onSubmit={(event) => submitForm(event, "/api/admin/staff", (result, form) => {
                form.reset();
                setMessage(`Acceso creado para ${(result.user as User).email}.`);
              })}>
                <label>Nombre<input name="name" required minLength={2} maxLength={120} /></label>
                <label>Correo electrónico<input name="email" type="email" required /></label>
                <label>Contraseña<input name="password" type="password" required minLength={12} autoComplete="new-password" /></label>
                <label>Rol<select name="role" defaultValue="CASHIER"><option value="CASHIER">Caja</option><option value="MANAGER">Gerencia</option><option value="ADMIN">Administración</option></select></label>
                <button className="admin-primary" disabled={busy}>Crear acceso</button>
              </form>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

function InventoryPanel({
  products,
  movements,
  profiles,
  busy,
  submitForm,
  onUpdated,
}: {
  products: Product[];
  movements: Movement[];
  profiles: PackageProfile[];
  busy: boolean;
  submitForm: (event: FormEvent<HTMLFormElement>, url: string, onSuccess: (result: Record<string, unknown>, form: HTMLFormElement) => void) => Promise<void>;
  onUpdated: () => Promise<void>;
}) {
  return (
    <section className="inventory-panel">
      <div className="dashboard-heading"><div><p className="admin-eyebrow">CATÁLOGO Y EXISTENCIAS</p><h1>Inventario</h1></div></div>
      <div className="inventory-columns">
        <div className="inventory-list">
          <div className="panel-title"><h2>Productos</h2><span>{products.length} registros</span></div>
          {products.length ? (
            <div className="inventory-table-wrap">
              <table className="inventory-table">
                <thead><tr><th>Producto / SKU</th><th>Precio</th><th>Costo</th><th>Stock</th></tr></thead>
                <tbody>{products.map((product) => (
                  <tr key={product.id}>
                    <td><strong>{product.name}</strong><small>{product.brand} · {product.sku} · {product.barcode ?? "Sin código"} · {product.containsAlcohol ? "con alcohol" : "sin alcohol"}</small></td>
                    <td>{formatMoney(product.priceCents)}</td>
                    <td>{formatMoney(product.costCents)}</td>
                    <td><span className={product.stockOnHand <= product.lowStockAt ? "stock-low" : ""}>{product.stockOnHand}</span></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="empty-admin">Agrega el primer producto para iniciar el catálogo.</p>}
        </div>
        <div className="inventory-actions">
          <section className="inventory-form-section">
            <div className="panel-title"><h2>Nuevo producto</h2></div>
            <form className="admin-form" onSubmit={(event) => submitForm(event, "/api/admin/products", (result, form) => {
              form.reset();
              void result;
            })}>
              <label>Nombre<input name="name" required minLength={2} /></label>
              <div className="admin-form-row"><label>Marca<input name="brand" required /></label><label>Fragancia<input name="fragrance" required /></label></div>
              <div className="admin-form-row"><label>SKU<input name="sku" required /></label><label>Presentación<input name="presentation" required placeholder="50 ml / roll-on" /></label></div>
              <div className="admin-form-row"><label>Volumen (ml)<input name="volumeMl" type="number" min="1" /></label><label>Código EAN-13 opcional<input name="barcode" inputMode="numeric" pattern="2[0-9]{12}" placeholder="Prefijo interno 2" /></label></div>
              <div className="admin-form-row"><label>Precio (MXN)<MoneyInput name="pricePesos" required defaultValue="" /></label><label>Costo (MXN)<MoneyInput name="costPesos" required defaultValue="" /></label></div>
              <div className="admin-form-row"><label>Stock inicial<input name="stockOnHand" type="number" min="0" defaultValue="0" required /></label><label>Alerta bajo<input name="lowStockAt" type="number" min="0" defaultValue="2" required /></label></div>
              <div className="admin-form-row"><label>Peso embalado (g)<input name="packageWeightGrams" type="number" min="1" /></label><span className="field-note">Registra el peso medido; requerido para cotizar envíos.</span></div>
              <div className="admin-form-row"><label>Largo individual (cm)<input name="packageLengthCm" type="number" min="1" /></label><label>Ancho individual (cm)<input name="packageWidthCm" type="number" min="1" /></label></div>
              <label>Alto individual (cm)<input name="packageHeightCm" type="number" min="1" /></label>
              <label>URL de imagen https<input name="imageUrl" type="url" /></label>
              <label>Descripción<textarea name="description" rows={2} maxLength={2000} /></label>
              <label className="checkbox-field"><input name="containsAlcohol" type="checkbox" value="true" /> Contiene alcohol · requiere revisión de envío</label>
              <button className="admin-primary" disabled={busy}>Guardar producto</button>
            </form>
          </section>
          <section className="inventory-form-section">
            <div className="panel-title"><h2>Ajuste de existencia</h2></div>
            <form className="admin-form" onSubmit={(event) => submitForm(event, "/api/admin/inventory", () => undefined)}>
              <label>Producto<select name="productId" required defaultValue=""><option value="" disabled>Selecciona SKU</option>{products.map((product) => <option key={product.id} value={product.id}>{product.sku} · {product.name}</option>)}</select></label>
              <label>Cantidad a ajustar<input name="quantity" type="number" step="1" required placeholder="Ej. 5 o -2" /></label>
              <label>Motivo<input name="note" required minLength={3} maxLength={300} placeholder="Recepción, conteo físico…" /></label>
              <button className="admin-secondary" disabled={busy || products.length === 0}>Registrar movimiento</button>
            </form>
          </section>
          <section className="inventory-form-section">
            <div className="panel-title"><h2>Movimientos recientes</h2><span>{movements.length} registros</span></div>
            {movements.length ? (
              <ul className="movement-list">{movements.slice(0, 12).map((movement) => (
                <li key={movement.id}>
                  <div><strong>{movement.product.sku} · {movement.product.name}</strong><small>{movement.note} · {movement.actor?.name ?? "Sistema"}</small></div>
                  <span className={movement.quantity < 0 ? "movement-negative" : ""}>{movement.quantity > 0 ? "+" : ""}{movement.quantity}</span>
                </li>
              ))}</ul>
            ) : <p className="empty-admin">Aún no hay movimientos.</p>}
          </section>
          <section className="inventory-form-section">
            <div className="panel-title"><h2>Perfiles de paquete</h2><span>{profiles.length} perfiles</span></div>
            <p className="field-note">Usa medidas reales de empaque exterior; `SHIPPING_PACKAGE_PROFILE` selecciona el perfil para cotizar.</p>
            {profiles.map((profile) => (
              <p className="profile-summary" key={profile.id}>
                <strong>{profile.name} · {profile.code}</strong>
                <small>{profile.lengthCm} × {profile.widthCm} × {profile.heightCm} cm · {profile.tareWeightGrams} g de embalaje</small>
              </p>
            ))}
            <form className="admin-form" onSubmit={(event) => submitForm(event, "/api/admin/package-profiles", (formResult, form) => {
              form.reset();
              void formResult;
            })}>
              <label>Código de perfil<input name="code" required placeholder="default" /></label>
              <label>Nombre<input name="name" required placeholder="Caja estándar" /></label>
              <label>Peso del embalaje (g)<input name="tareWeightGrams" type="number" min="1" required /></label>
              <div className="admin-form-row"><label>Largo (cm)<input name="lengthCm" type="number" min="1" required /></label><label>Ancho (cm)<input name="widthCm" type="number" min="1" required /></label></div>
              <label>Alto (cm)<input name="heightCm" type="number" min="1" required /></label>
              <button className="admin-secondary" disabled={busy}>Guardar perfil de paquete</button>
            </form>
          </section>
        </div>
      </div>
      <BarcodeManager busy={busy} onUpdated={onUpdated} />
    </section>
  );
}

function BarcodeManager({ busy, onUpdated }: { busy: boolean; onUpdated: () => Promise<void> }) {
  const [products, setProducts] = useState<BarcodeProduct[]>([]);
  const [assignedProducts, setAssignedProducts] = useState<BarcodeLabel[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [labelSelectedIds, setLabelSelectedIds] = useState<string[]>([]);
  const [labels, setLabels] = useState<BarcodeLabel[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadPending = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await requestJson<{ products: BarcodeProduct[]; assigned: BarcodeLabel[] }>("/api/admin/barcodes");
      setProducts(result.products);
      setAssignedProducts(result.assigned);
      setSelectedIds((current) => current.filter((id) => result.products.some((product) => product.id === id)));
      setLabelSelectedIds((current) => current.filter((id) => result.assigned.some((product) => product.id === id)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudieron cargar los productos sin código.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadPending(); }, [loadPending]);

  async function assign(productIds: string[]) {
    if (!productIds.length) return;
    setSaving(true);
    setError("");
    try {
      const result = await requestJson<{ products: BarcodeLabel[] }>("/api/admin/barcodes", {
        method: "POST",
        body: JSON.stringify({ productIds }),
      });
      setLabels(result.products);
      setSelectedIds([]);
      setLabelSelectedIds(result.products.map((product) => product.id));
      await Promise.all([loadPending(), onUpdated()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudieron asignar los códigos.");
    } finally {
      setSaving(false);
    }
  }

  function toggleSelection(productId: string) {
    setSelectedIds((current) => current.includes(productId)
      ? current.filter((id) => id !== productId)
      : [...current, productId]);
  }

  function printLabels() {
    document.body.classList.add("printing-barcodes");
    window.addEventListener("afterprint", () => document.body.classList.remove("printing-barcodes"), { once: true });
    window.print();
  }

  const allSelected = products.length > 0 && selectedIds.length === products.length;
  const printableProducts = assignedProducts.filter((product) => isInternalEan13(product.barcode));
  const allLabelsSelected = printableProducts.length > 0 && labelSelectedIds.length === printableProducts.length;

  return (
    <section className="barcode-manager">
      <div className="dashboard-heading">
        <div><p className="admin-eyebrow">IDENTIFICACIÓN DE PRODUCTOS</p><h2>Códigos de barras EAN-13</h2></div>
        <span className="barcode-prefix">Prefijo interno · 2</span>
      </div>
      <p className="barcode-explainer">Asigna códigos únicos a productos existentes. Una vez asignados, no se pueden cambiar ni reutilizar.</p>
      {error && <p className="admin-error" role="alert">{error}</p>}
      <div className="barcode-list-heading">
        <strong>Productos sin código</strong>
        <span>{loading ? "Cargando…" : `${products.length} pendientes`}</span>
      </div>
      {!loading && products.length > 0 && (
        <div className="barcode-batch-actions">
          <label><input type="checkbox" checked={allSelected} onChange={(event) => setSelectedIds(event.target.checked ? products.map((product) => product.id) : [])} /> Seleccionar todos</label>
          <button type="button" className="admin-primary" disabled={busy || saving || selectedIds.length === 0} onClick={() => void assign(selectedIds)}>
            Asignar a {selectedIds.length} seleccionados
          </button>
        </div>
      )}
      {loading ? <p className="empty-admin">Consultando inventario…</p> : products.length ? (
        <div className="barcode-product-list">
          {products.map((product) => (
            <div className="barcode-product-row" key={product.id}>
              <label><input type="checkbox" checked={selectedIds.includes(product.id)} onChange={() => toggleSelection(product.id)} /><span><strong>{product.name}</strong><small>{product.brand} · {product.fragrance} · {product.sku}</small></span></label>
              <button type="button" className="admin-secondary" disabled={busy || saving} onClick={() => void assign([product.id])}>Asignar código</button>
            </div>
          ))}
        </div>
      ) : <p className="empty-admin">Todos los productos ya tienen código de barras.</p>}
      {assignedProducts.length > 0 && (
        <section className="barcode-existing">
          <div className="barcode-list-heading">
            <strong>Códigos asignados · {assignedProducts.length}</strong>
            <button type="button" className="admin-secondary" disabled={!labelSelectedIds.length} onClick={() => setLabels(assignedProducts.filter((product) => labelSelectedIds.includes(product.id)))}>
              Vista previa de seleccionados ({labelSelectedIds.length})
            </button>
          </div>
          <label className="barcode-select-all"><input type="checkbox" checked={allLabelsSelected} onChange={(event) => setLabelSelectedIds(event.target.checked ? printableProducts.map((product) => product.id) : [])} /> Seleccionar todos para reimpresión</label>
          <div className="barcode-product-list">
            {assignedProducts.map((product) => (
              <div className="barcode-product-row" key={product.id}>
                <label>
                  {isInternalEan13(product.barcode) && <input type="checkbox" checked={labelSelectedIds.includes(product.id)} onChange={() => setLabelSelectedIds((current) => current.includes(product.id) ? current.filter((id) => id !== product.id) : [...current, product.id])} />}
                  <span><strong>{product.name}</strong><small>{product.brand} · {product.sku} · {product.barcode}{isInternalEan13(product.barcode) ? "" : " · código heredado no EAN-13"}</small></span>
                </label>
              </div>
            ))}
          </div>
        </section>
      )}
      {labels.length > 0 && (
        <section className="barcode-preview-section" aria-label="Vista previa de etiquetas">
          <div className="barcode-list-heading">
            <strong>Vista previa de etiquetas</strong>
            <button type="button" className="admin-secondary" onClick={printLabels}>Imprimir {labels.length} etiqueta{labels.length === 1 ? "" : "s"}</button>
          </div>
          <div id="barcode-labels">
            {labels.map((label) => (
              <article className="barcode-label" key={label.id}>
                <strong>{label.name}</strong>
                <span>{label.brand} · {label.presentation}</span>
                <EAN13Barcode value={label.barcode} />
                <small>{label.barcode}</small>
              </article>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}

const EAN13_PATTERNS = {
  L: ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"],
  G: ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"],
  R: ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"],
};
const EAN13_PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

function EAN13Barcode({ value }: { value: string }) {
  const digits = [...value].map(Number);
  const parity = EAN13_PARITY[digits[0]];
  const bits = [
    "101",
    ...digits.slice(1, 7).map((digit, index) => EAN13_PATTERNS[parity[index] as "L" | "G"][digit]),
    "01010",
    ...digits.slice(7).map((digit) => EAN13_PATTERNS.R[digit]),
    "101",
  ].join("");

  return (
    <svg className="barcode-symbol" viewBox="0 0 105 42" role="img" aria-label={`Código de barras ${value}`}>
      <g fill="#17131b">
        {[...bits].map((bit, index) => bit === "1" ? (
          <rect key={index} x={5 + index} y="2" width="1" height={index < 3 || (index >= 45 && index < 50) || index >= 92 ? 34 : 29} />
        ) : null)}
      </g>
      <text x="52.5" y="41" textAnchor="middle" fontSize="7" fill="#17131b">{value}</text>
    </svg>
  );
}

function ReturnsPanel({
  sales,
  busy,
  submitForm,
}: {
  sales: SaleRecord[];
  busy: boolean;
  submitForm: (event: FormEvent<HTMLFormElement>, url: string, onSuccess: (result: Record<string, unknown>, form: HTMLFormElement) => void) => Promise<void>;
}) {
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const returnable = sales.flatMap((sale) => sale.lines
    .filter((line) => line.quantity > line.returnedQuantity)
    .map((line) => ({
      sale,
      line,
      available: line.quantity - line.returnedQuantity,
    })));

  return (
    <section className="returns-panel">
      <div className="dashboard-heading">
        <div><p className="admin-eyebrow">DEVOLUCIONES DE MOSTRADOR</p><h1>Devoluciones</h1></div>
        <span className="order-note">Solo ventas en efectivo · requiere caja abierta</span>
      </div>
      <div className="return-form-card">
        <form className="admin-form" onSubmit={(event) => {
          const form = new FormData(event.currentTarget);
          const fingerprint = JSON.stringify([form.get("saleLineId"), form.get("quantity"), form.get("reason")]);
          const key = attempt.current?.fingerprint === fingerprint ? attempt.current.key : crypto.randomUUID();
          attempt.current = { fingerprint, key };
          const keyInput = event.currentTarget.elements.namedItem("idempotencyKey");
          if (keyInput instanceof HTMLInputElement) keyInput.value = key;
          void submitForm(event, "/api/pos/returns", (_result, formElement) => {
            formElement.reset();
            attempt.current = null;
          });
        }}>
          <input type="hidden" name="idempotencyKey" />
          <label>Producto vendido<select name="saleLineId" required defaultValue=""><option value="" disabled>Selecciona recibo y producto</option>
            {returnable.map(({ sale, line, available }) => (
              <option key={line.id} value={line.id}>#{sale.receiptNumber} · {line.product.name} · quedan {available} de {line.quantity}</option>
            ))}
          </select></label>
          <div className="admin-form-row"><label>Unidades a devolver<input name="quantity" type="number" min="1" defaultValue="1" required /></label><label>Motivo<input name="reason" minLength={3} maxLength={300} required placeholder="Motivo de devolución" /></label></div>
          <button className="admin-primary" disabled={busy || returnable.length === 0}>Registrar y reembolsar en efectivo</button>
        </form>
        {!returnable.length && <p className="empty-admin">No hay líneas de venta recientes disponibles para devolución.</p>}
      </div>
      <div className="inventory-form-section returns-history">
        <div className="panel-title"><h2>Devoluciones registradas</h2></div>
        {sales.some((sale) => sale.lines.some((line) => line.returns.length > 0)) ? (
          <ul className="movement-list">{sales.flatMap((sale) => sale.lines.flatMap((line) => line.returns.map((entry) => (
            <li key={`${line.id}-${entry.createdAt}`}>
              <div><strong>Recibo #{sale.receiptNumber} · {line.product.name} · {entry.quantity} unidad(es)</strong><small>{entry.reason} · {new Date(entry.createdAt).toLocaleString("es-MX")}</small></div>
              <span className="movement-negative">−{formatMoney(entry.refundCents)}</span>
            </li>
          ))))}</ul>
        ) : <p className="empty-admin">Sin devoluciones registradas en las últimas 50 ventas.</p>}
      </div>
    </section>
  );
}

function MoneyInput({ name, defaultValue, required }: { name: string; defaultValue: string; required?: boolean }) {
  return <input name={name} type="number" inputMode="decimal" min="0" step="0.01" defaultValue={defaultValue} required={required} aria-label={`${name} en pesos`} />;
}

function IntegrationRow({ title, status, detail }: { title: string; status: string; detail: string }) {
  const labels: Record<string, string> = {
    disabled: "Deshabilitada",
    "configuration-required": "Requiere credenciales",
    "adapter-required": "Adaptador del proveedor pendiente",
    blocked: "Bloqueada",
    "approval-required": "Requiere aprobación escrita",
    "written-approval-configured": "Aprobación declarada · revisar evidencia",
  };
  return <div className="integration-row"><div><strong>{title}</strong><p>{detail}</p></div><span className={`integration-status ${status}`}>{labels[status] ?? status}</span></div>;
}

function roleLabel(role: User["role"]) {
  return role === "ADMIN" ? "Administración" : role === "MANAGER" ? "Gerencia" : "Caja";
}

function tabLabel(tab: Tab) {
  return ({ pos: "Punto de venta", returns: "Devoluciones", inventory: "Inventario", orders: "Pedidos web", integrations: "Integraciones", staff: "Equipo" })[tab];
}

function orderStatusLabel(status: string) {
  const labels: Record<string, string> = {
    PENDING_PAYMENT: "Pendiente de pago",
    PAID: "Pagado",
    CANCELLED: "Cancelado",
    FULFILLED: "Surtido",
  };
  return labels[status] ?? status;
}
