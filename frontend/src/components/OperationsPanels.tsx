import { FormEvent, useEffect, useState } from "react";
import { apiJson, formatMxn, Product, RawMaterial, WholesaleTier } from "../api";

export type SaleRecord = {
  id: string;
  receiptNumber: number;
  totalCents: number;
  createdAt: string;
  lines: Array<{ id: string; quantity: number; returnedQuantity: number; product?: { name: string; sku: string } }>;
};

export type MaterialMovement = {
  id: string;
  movementType: string;
  previousStock: number;
  quantityDelta: number;
  resultingStock: number;
  note: string;
  createdAt: string;
  rawMaterial?: { name: string; internalCode: string; unitOfMeasure: string };
  actorName?: string;
};

export type ProductMovement = {
  id: string;
  type: string;
  quantity: number;
  note: string;
  createdAt: string;
  productName: string;
  actorName: string;
};

export type WebOrderRecord = {
  id: string;
  customerName: string;
  customerEmail: string;
  shippingPostalCode: string;
  totalCents: number;
  status: string;
  createdAt: string;
};

export type SecurityEventRecord = {
  id: string;
  eventType: string;
  email: string | null;
  ipAddress: string | null;
  createdAt: string;
};

export function roleLabel(role: string): string {
  const map: Record<string, string> = {
    ADMIN: "Administrador",
    MANAGER: "Gerente",
    CASHIER: "Cajero",
    WAREHOUSE: "Almacenista",
    FORMULATOR: "Preparador",
    AUDITOR: "Auditor",
  };
  return map[role] ?? role;
}

export function materialTypeLabel(type: string): string {
  const map: Record<string, string> = {
    ESSENCE: "Esencia",
    PERFUMOL: "Perfumol",
    ALCOHOL: "Alcohol / Fijador",
    FIXATIVE: "Fijador",
    CONTAINER: "Envase",
    ATOMIZER: "Atomizador",
    CAP: "Tapa",
    PACKAGING: "Empaque",
  };
  return map[type] ?? type;
}

export function movementTypeLabel(type: string): string {
  const map: Record<string, string> = {
    PURCHASE_IN: "Entrada de compra",
    SALE_PREPARATION: "Preparación de venta",
    REFILL_PREPARATION: "Rellenado de envase",
    WASTE: "Merma",
    ADJUSTMENT: "Ajuste de cantidad",
    POS_SALE: "Venta en mostrador",
    CUSTOMER_RETURN: "Devolución",
    RECEIPT: "Entrada",
  };
  return map[type] ?? type;
}

export function orderStatusLabel(status: string): string {
  const map: Record<string, string> = {
    PENDING_PAYMENT: "Pendiente de pago",
    PAID: "Pagado",
    PREPARING: "En preparación",
    SHIPPED: "Enviado",
    FULFILLED: "Entregado",
    CANCELLED: "Cancelado",
  };
  return map[status] ?? status;
}

export function securityEventLabel(type: string): string {
  const map: Record<string, string> = {
    LOGIN_SUCCESS: "Inicio de sesión",
    LOGIN_FAILED: "Contraseña incorrecta",
    LOGIN_LOCKED: "Acceso bloqueado temporalmente",
    SESSION_REVOKED: "Sesión cerrada",
  };
  return map[type] ?? type;
}

export function ProductAndLotForms({
  products,
  materials,
  movements,
  productMovements,
  canEditStock,
  onDone,
  onError,
}: {
  products: Product[];
  materials: RawMaterial[];
  movements: MaterialMovement[];
  productMovements: ProductMovement[];
  canEditStock: boolean;
  onDone: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [newProductQty, setNewProductQty] = useState("");
  const [productReason, setProductReason] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>, fn: (fd: FormData) => Promise<string>) {
    e.preventDefault();
    const form = e.currentTarget;
    try {
      const msg = await fn(new FormData(form));
      form.reset();
      await onDone(msg);
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo guardar.");
    }
  }

  async function saveProductQuantity(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingProduct) return;
    try {
      const res = await apiJson<{ stockOnHand: number; changedBy: string }>(
        `/api/products/${editingProduct.id}/set-stock`,
        {
          method: "POST",
          body: JSON.stringify({ newStock: Number(newProductQty), note: productReason }),
        },
      );
      setEditingProduct(null);
      setProductReason("");
      await onDone(`Existencia de ${editingProduct.name} actualizada a ${res.stockOnHand} (registrado por ${res.changedBy}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo actualizar la cantidad.");
    }
  }

  return (
    <div style={{ display: "grid", gap: 18, marginTop: 18 }}>
      {/* Existencia de perfumes con edición auditada */}
      <div className="card">
        <h3>Existencias de perfumes (cada cambio registra quién lo hace)</h3>
        {editingProduct && (
          <form
            onSubmit={saveProductQuantity}
            style={{ margin: "12px 0", padding: 14, borderRadius: 10, background: "var(--surface-alt)", border: "1px solid var(--gold)", display: "grid", gap: 10 }}
          >
            <strong>Editando cantidad de: {editingProduct.name}</strong>
            <div style={{ display: "grid", gridTemplateColumns: "160px 1fr auto auto", gap: 8, alignItems: "end" }}>
              <label style={{ fontSize: "0.82rem" }}>
                Nueva cantidad
                <input
                  type="number"
                  min="0"
                  required
                  value={newProductQty}
                  onChange={(e) => setNewProductQty(e.target.value)}
                  style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }}
                />
              </label>
              <label style={{ fontSize: "0.82rem" }}>
                Motivo del cambio (obligatorio)
                <input
                  required
                  minLength={3}
                  value={productReason}
                  onChange={(e) => setProductReason(e.target.value)}
                  placeholder="Ej. Conteo físico, reposición de tienda, frasco roto…"
                  style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }}
                />
              </label>
              <button className="btn btn-primary" type="submit">Guardar</button>
              <button className="btn" type="button" onClick={() => setEditingProduct(null)}>Cancelar</button>
            </div>
          </form>
        )}

        <table className="table" style={{ marginTop: 10 }}>
          <thead>
            <tr><th>Perfume</th><th>Presentación</th><th>Precio</th><th>Existencia</th>{canEditStock && <th>Acción</th>}</tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td><strong>{p.name}</strong><br /><small style={{ color: "var(--ink-muted)" }}>{p.brand} · {p.fragrance}</small></td>
                <td>{p.presentation}</td>
                <td>{formatMxn(p.priceCents)}</td>
                <td style={{ fontWeight: 700, color: p.stockOnHand <= p.lowStockAt ? "var(--danger)" : "inherit" }}>
                  {p.stockOnHand} pz
                </td>
                {canEditStock && (
                  <td>
                    <button
                      className="btn"
                      onClick={() => {
                        setEditingProduct(p);
                        setNewProductQty(String(p.stockOnHand));
                        setProductReason("");
                      }}
                    >
                      Editar cantidad
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="two-col">
        <div className="card">
          <h3>Agregar nuevo perfume</h3>
          <form
            className="form-grid"
            style={{ marginTop: 10 }}
            onSubmit={(e) =>
              submit(e, async (fd) => {
                await apiJson("/api/products", {
                  method: "POST",
                  body: JSON.stringify({
                    sku: fd.get("sku"),
                    name: fd.get("name"),
                    brand: fd.get("brand"),
                    fragrance: fd.get("fragrance"),
                    presentation: fd.get("presentation"),
                    volumeMl: Number(fd.get("volumeMl") || 100),
                    priceCents: Math.round(Number(fd.get("price") || 0) * 100),
                    refillPriceCents: fd.get("refillPrice") ? Math.round(Number(fd.get("refillPrice")) * 100) : null,
                    costCents: Math.round(Number(fd.get("cost") || 0) * 100),
                    stockOnHand: Number(fd.get("stock") || 0),
                    lowStockAt: Number(fd.get("lowStockAt") || 2),
                    containsAlcohol: fd.get("containsAlcohol") === "on",
                    allowsRefill: fd.get("allowsRefill") === "on",
                  }),
                });
                return "Perfume registrado correctamente.";
              })
            }
          >
            <label>Clave interna<input name="sku" required placeholder="Ej. PER-SAU-100" /></label>
            <label>Nombre del perfume<input name="name" required placeholder="Ej. Sauvage 100 ml" /></label>
            <label>Marca o línea<input name="brand" required defaultValue="Atelier" /></label>
            <label>Aroma / Familia<input name="fragrance" required placeholder="Ej. Amaderada fresca" /></label>
            <label>Presentación<input name="presentation" required defaultValue="100 ml" /></label>
            <label>Tamaño en mililitros (ml)<input name="volumeMl" type="number" defaultValue="100" required /></label>
            <label>Precio con envase ($)<input name="price" type="number" step="0.01" required /></label>
            <label>Precio de rellenado ($)<input name="refillPrice" type="number" step="0.01" placeholder="Opcional" /></label>
            <label>Cantidad inicial disponible<input name="stock" type="number" min="0" defaultValue="10" required /></label>
            <label style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
              <input name="allowsRefill" type="checkbox" defaultChecked /> Se puede vender en rellenado
            </label>
            <label style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
              <input name="containsAlcohol" type="checkbox" defaultChecked /> Contiene alcohol
            </label>
            <button className="btn btn-primary" type="submit">Guardar perfume</button>
          </form>
        </div>

        <div style={{ display: "grid", gap: 18 }}>
          <div className="card">
            <h3>Registrar entrada de compra (lote nuevo)</h3>
            <form
              className="form-grid"
              style={{ marginTop: 10 }}
              onSubmit={(e) =>
                submit(e, async (fd) => {
                  const id = String(fd.get("materialId"));
                  await apiJson(`/api/raw-materials/${id}/lots`, {
                    method: "POST",
                    body: JSON.stringify({
                      lotCode: fd.get("lotCode"),
                      supplierName: fd.get("supplierName") || "",
                      unitCostCents: Math.round(Number(fd.get("unitCost") || 0) * 100),
                      quantity: Number(fd.get("quantity")),
                      expiresAt: fd.get("expiresAt") ? new Date(String(fd.get("expiresAt"))).toISOString() : null,
                      notes: fd.get("notes") || "",
                    }),
                  });
                  return "Entrada de mercancía guardada.";
                })
              }
            >
              <label>
                Esencia o insumo
                <select name="materialId" required>
                  <option value="">Selecciona esencia, perfumol o envase</option>
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </label>
              <label>Número de lote<input name="lotCode" required placeholder="Ej. LOTE-DIC-01" /></label>
              <label>Cantidad que entra (gramos o piezas)<input name="quantity" type="number" step="0.1" min="0.1" required /></label>
              <label>Costo por gramo o pieza ($)<input name="unitCost" type="number" step="0.01" defaultValue="0" /></label>
              <label>Proveedor<input name="supplierName" /></label>
              <label>Fecha de caducidad (opcional)<input name="expiresAt" type="date" /></label>
              <button className="btn btn-gold" type="submit">Guardar entrada</button>
            </form>
          </div>

          <div className="card">
            <h3>Registrar merma o desperdicio</h3>
            <form
              className="form-grid"
              style={{ marginTop: 10 }}
              onSubmit={(e) =>
                submit(e, async (fd) => {
                  const id = String(fd.get("materialId"));
                  const qty = Math.abs(Number(fd.get("quantityDelta")));
                  await apiJson(`/api/raw-materials/${id}/adjust`, {
                    method: "POST",
                    body: JSON.stringify({
                      quantityDelta: -qty,
                      movementType: "WASTE",
                      note: fd.get("note"),
                    }),
                  });
                  return "Merma registrada en el historial.";
                })
              }
            >
              <label>
                Esencia o insumo
                <select name="materialId" required>
                  <option value="">Selecciona esencia o insumo</option>
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>{m.name} ({m.stockOnHand} {m.unitOfMeasure === "GRAM" ? "g" : "pz"})</option>
                  ))}
                </select>
              </label>
              <label>Cantidad perdida (gramos o piezas)<input name="quantityDelta" type="number" step="0.1" min="0.1" required placeholder="Ej. 15" /></label>
              <label>Motivo (obligatorio)<input name="note" required minLength={3} placeholder="Ej. Derrame al preparar" /></label>
              <button className="btn" type="submit">Registrar merma</button>
            </form>
          </div>
        </div>
      </div>

      {/* Historial con QUIÉN lo hizo */}
      <div className="two-col">
        <div className="card">
          <h3>Historial de cambios en esencias e insumos</h3>
          <table className="table" style={{ marginTop: 10 }}>
            <thead><tr><th>Fecha</th><th>Insumo</th><th>Tipo</th><th>Antes → Después</th><th>Quién lo hizo</th></tr></thead>
            <tbody>
              {movements.slice(0, 25).map((mv) => (
                <tr key={mv.id}>
                  <td><small>{new Date(mv.createdAt).toLocaleString("es-MX")}</small></td>
                  <td><strong>{mv.rawMaterial?.name ?? "—"}</strong><br /><small style={{ color: "var(--ink-muted)" }}>{mv.note}</small></td>
                  <td><span className="pill">{movementTypeLabel(mv.movementType)}</span></td>
                  <td>{mv.previousStock} → <strong>{mv.resultingStock}</strong></td>
                  <td><strong>{mv.actorName ?? "Sistema"}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3>Historial de cambios en perfumes</h3>
          <table className="table" style={{ marginTop: 10 }}>
            <thead><tr><th>Fecha</th><th>Perfume</th><th>Movimiento</th><th>Cambio</th><th>Quién lo hizo</th></tr></thead>
            <tbody>
              {productMovements.slice(0, 25).map((pm) => (
                <tr key={pm.id}>
                  <td><small>{new Date(pm.createdAt).toLocaleString("es-MX")}</small></td>
                  <td><strong>{pm.productName}</strong><br /><small style={{ color: "var(--ink-muted)" }}>{pm.note}</small></td>
                  <td><span className="pill">{movementTypeLabel(pm.type)}</span></td>
                  <td style={{ fontWeight: 700, color: pm.quantity < 0 ? "var(--danger)" : "var(--success)" }}>
                    {pm.quantity > 0 ? `+${pm.quantity}` : pm.quantity}
                  </td>
                  <td><strong>{pm.actorName}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function ReturnsPanel({
  sales,
  hasOpenRegister,
  onDone,
  onError,
}: {
  sales: SaleRecord[];
  hasOpenRegister: boolean;
  onDone: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [pendingReturn, setPendingReturn] = useState<{
    saleLineId: string;
    label: string;
    quantity: number;
    reason: string;
  } | null>(null);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const returnable = sales.flatMap((s) =>
    s.lines
      .filter((l) => l.quantity > l.returnedQuantity)
      .map((l) => ({ sale: s, line: l, remaining: l.quantity - l.returnedQuantity })),
  );

  async function confirmReturn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pendingReturn) return;
    setSubmitting(true);
    try {
      const res = await apiJson<{ refundCents: number; pointsReversed: number; authorizedBy?: string }>("/api/pos/returns", {
        method: "POST",
        body: JSON.stringify({
          idempotencyKey: crypto.randomUUID(),
          saleLineId: pendingReturn.saleLineId,
          quantity: pendingReturn.quantity,
          reason: pendingReturn.reason,
          authEmail,
          authPassword,
        }),
      });
      setPendingReturn(null);
      setAuthEmail("");
      setAuthPassword("");
      await onDone(
        `Devolución de ${formatMxn(res.refundCents)} autorizada${res.authorizedBy ? ` por ${res.authorizedBy}` : ""}${res.pointsReversed > 0 ? ` (${res.pointsReversed} puntos descontados)` : ""}.`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo registrar la devolución.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="card" style={{ marginTop: 18 }}>
      <h3>Registrar devolución de cliente</h3>
      <p style={{ color: "var(--ink-muted)", fontSize: "0.88rem" }}>
        Toda devolución o cancelación requiere confirmación con usuario y contraseña. Si el cliente acumuló puntos, se ajustan automáticamente.
      </p>
      {!hasOpenRegister && (
        <div className="alert alert-error" style={{ marginTop: 10 }}>
          La caja está cerrada. Abre un turno en <strong>Corte y Arqueo</strong> para poder devolver efectivo.
        </div>
      )}
      <form
        className="form-grid"
        style={{ marginTop: 10, maxWidth: 540 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!hasOpenRegister) {
            onError("Abre la caja en Corte y Arqueo antes de registrar una devolución.");
            return;
          }
          const fd = new FormData(e.currentTarget);
          const saleLineId = String(fd.get("saleLineId") ?? "");
          const quantity = Number(fd.get("quantity") ?? 1);
          const reason = String(fd.get("reason") ?? "").trim();
          const match = returnable.find((r) => r.line.id === saleLineId);
          if (!match) {
            onError("Selecciona una venta y perfume válido.");
            return;
          }
          setPendingReturn({
            saleLineId,
            label: `Ticket #${match.sale.receiptNumber} · ${match.line.product?.name ?? "Perfume"}`,
            quantity,
            reason,
          });
        }}
      >
        <label>
          Venta y perfume
          <select name="saleLineId" required>
            <option value="">Selecciona el ticket y producto</option>
            {returnable.map(({ sale, line, remaining }) => (
              <option key={line.id} value={line.id}>
                Ticket #{sale.receiptNumber} · {line.product?.name ?? "Perfume"} (disponibles: {remaining})
              </option>
            ))}
          </select>
        </label>
        <label>Cantidad a devolver<input name="quantity" type="number" min="1" defaultValue="1" required /></label>
        <label>Motivo de la devolución<input name="reason" required minLength={3} placeholder="Ej. Cambio de fragancia" /></label>
        <button className="btn btn-primary" disabled={returnable.length === 0} type="submit">
          Devolver efectivo
        </button>
      </form>

      {pendingReturn && (
        <div className="modal-backdrop" onClick={() => !submitting && setPendingReturn(null)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <h2 style={{ color: "var(--accent)" }}>Autorizar devolución</h2>
              <button type="button" className="btn" onClick={() => setPendingReturn(null)} disabled={submitting}>Cancelar</button>
            </div>
            <div style={{ padding: 10, borderRadius: 10, background: "var(--surface-alt)", border: "1px solid var(--border)", marginBottom: 12, fontSize: "0.88rem" }}>
              <div><strong>{pendingReturn.label}</strong></div>
              <div>Cantidad: <strong>{pendingReturn.quantity}</strong> · Motivo: <strong>{pendingReturn.reason}</strong></div>
            </div>
            <form className="form-grid" onSubmit={confirmReturn}>
              <label>
                Correo / Usuario que autoriza
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="admin@perfumaria.local"
                  autoFocus
                />
              </label>
              <label>
                Contraseña
                <input
                  type="password"
                  required
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="Ingresa tu contraseña"
                />
              </label>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? "Verificando…" : "Confirmar y devolver efectivo"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function StoreCheckoutAndOrders({
  products,
  orders,
  canManageOrders,
  onDone,
  onError,
}: {
  products: Product[];
  orders: WebOrderRecord[];
  canManageOrders: boolean;
  onDone: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [webCart, setWebCart] = useState<Record<string, number>>({});
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const cartEntries = Object.entries(webCart)
    .map(([id, qty]) => ({ product: products.find((p) => p.id === id), qty }))
    .filter((x): x is { product: Product; qty: number } => Boolean(x.product && x.qty > 0));
  const totalItems = cartEntries.reduce((s, x) => s + x.qty, 0);
  const total = cartEntries.reduce((sum, x) => sum + x.product.priceCents * x.qty, 0);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
          <div>
            <h2>Catálogo de tienda en línea</h2>
            <p style={{ color: "var(--ink-muted)", fontSize: "0.88rem", margin: "4px 0 0" }}>
              Envíos a toda la República Mexicana. Solo se muestran productos con existencia disponible.
            </p>
          </div>
          <button type="button" className="btn btn-gold" onClick={() => setCheckoutOpen(true)}>
            Ver carrito y solicitar pedido ({totalItems}) · {formatMxn(total)}
          </button>
        </div>

        <div className="catalog-cards">
          {products.filter((p) => p.stockOnHand > 0).map((p) => (
            <article className="perfume-card" key={p.id}>
              {p.imageUrl ? (
                <div className="perfume-photo-box">
                  <img src={p.imageUrl} alt={p.name} />
                </div>
              ) : (
                <div className="perfume-monogram">
                  <strong>{p.brand.slice(0, 1)}</strong>
                  <span>{p.presentation}</span>
                </div>
              )}
              <h3 style={{ fontSize: "0.98rem" }}>{p.name}</h3>
              <small style={{ color: "var(--ink-muted)" }}>{p.brand} · {p.fragrance}</small>
              <strong>{formatMxn(p.priceCents)}</strong>
              <button
                className="btn btn-primary"
                style={{ marginTop: "auto" }}
                onClick={() => setWebCart((cur) => ({ ...cur, [p.id]: Math.min(p.stockOnHand, (cur[p.id] ?? 0) + 1) }))}
              >
                Agregar al carrito
              </button>
            </article>
          ))}
        </div>
      </div>

      {checkoutOpen && (
        <div className="modal-backdrop" onClick={() => setCheckoutOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h2>Datos para pedido en línea</h2>
              <button type="button" className="btn" onClick={() => setCheckoutOpen(false)}>Cerrar</button>
            </div>
            {cartEntries.length === 0 ? (
              <p style={{ color: "var(--ink-muted)", fontSize: "0.9rem" }}>Tu carrito está vacío. Agrega perfumes del catálogo primero.</p>
            ) : (
              <div className="totals-box" style={{ marginBottom: 14 }}>
                {cartEntries.map(({ product, qty }) => (
                  <div className="totals-row" key={product.id}>
                    <span>{qty} × {product.name}</span>
                    <strong>{formatMxn(product.priceCents * qty)}</strong>
                  </div>
                ))}
                <div className="totals-row grand"><span>Total estimado</span><strong>{formatMxn(total)}</strong></div>
              </div>
            )}
            <form
              className="form-grid"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const fd = new FormData(form);
                try {
                  await apiJson("/api/store/checkout", {
                    method: "POST",
                    body: JSON.stringify({
                      idempotencyKey: crypto.randomUUID(),
                      customerName: fd.get("customerName"),
                      customerEmail: fd.get("customerEmail"),
                      customerPhone: fd.get("customerPhone"),
                      shippingAddress: fd.get("shippingAddress"),
                      shippingPostalCode: fd.get("shippingPostalCode"),
                      privacyConsent: fd.get("privacyConsent") === "on",
                      lines: cartEntries.map((x) => ({ productId: x.product.id, quantity: x.qty })),
                    }),
                  });
                  form.reset();
                  setWebCart({});
                  setCheckoutOpen(false);
                  await onDone("Pedido registrado. Queda pendiente de confirmar pago y envío.");
                } catch (err) {
                  onError(err instanceof Error ? err.message : "No se pudo registrar el pedido.");
                }
              }}
            >
              <label>Nombre completo<input name="customerName" required /></label>
              <label>Correo electrónico<input name="customerEmail" type="email" required /></label>
              <label>Teléfono / WhatsApp<input name="customerPhone" required /></label>
              <label>Dirección de entrega<input name="shippingAddress" required /></label>
              <label>Código Postal (5 dígitos)<input name="shippingPostalCode" pattern="\d{5}" required placeholder="30700" /></label>
              <label style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <input name="privacyConsent" type="checkbox" required /> Acepto el Aviso de Privacidad
              </label>
              <button className="btn btn-gold" disabled={cartEntries.length === 0} type="submit">Solicitar pedido</button>
            </form>
          </div>
        </div>
      )}

      {canManageOrders && (
        <div className="card">
          <h3>Pedidos recibidos en línea</h3>
          <table className="table" style={{ marginTop: 10 }}>
            <thead><tr><th>Folio</th><th>Cliente</th><th>C.P.</th><th>Total</th><th>Estado</th><th>Acción</th></tr></thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td><strong>{o.id.slice(-8).toUpperCase()}</strong></td>
                  <td><strong>{o.customerName}</strong><br /><small>{o.customerEmail}</small></td>
                  <td>{o.shippingPostalCode}</td>
                  <td>{formatMxn(o.totalCents)}</td>
                  <td><span className="pill">{orderStatusLabel(o.status)}</span></td>
                  <td style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                    {o.status !== "CANCELLED" && o.status !== "FULFILLED" && (
                      <>
                        {o.status === "PAID" && (
                          <button className="btn btn-gold" style={{ padding: "4px 8px", fontSize: "0.78rem" }} onClick={async () => { await apiJson(`/api/admin/orders/${o.id}/status`, { method: "POST", body: JSON.stringify({ status: "PREPARING" }) }); await onDone("Pedido marcado En preparación."); }}>
                            Preparar
                          </button>
                        )}
                        {o.status === "PREPARING" && (
                          <button className="btn btn-primary" style={{ padding: "4px 8px", fontSize: "0.78rem" }} onClick={async () => { await apiJson(`/api/admin/orders/${o.id}/status`, { method: "POST", body: JSON.stringify({ status: "SHIPPED" }) }); await onDone("Pedido marcado como Enviado."); }}>
                            Enviar
                          </button>
                        )}
                        {o.status === "SHIPPED" && (
                          <button className="btn btn-primary" style={{ padding: "4px 8px", fontSize: "0.78rem" }} onClick={async () => { await apiJson(`/api/admin/orders/${o.id}/status`, { method: "POST", body: JSON.stringify({ status: "FULFILLED" }) }); await onDone("Pedido marcado como Entregado."); }}>
                            Entregado
                          </button>
                        )}
                      </>
                    )}
                    {o.status === "PENDING_PAYMENT" && (
                      <button
                        className="btn"
                        onClick={async () => {
                          try {
                            await apiJson(`/api/admin/orders/${o.id}/cancel`, { method: "POST", body: "{}" });
                            await onDone("Pedido cancelado.");
                          } catch (err) {
                            onError(err instanceof Error ? err.message : "No se pudo cancelar.");
                          }
                        }}
                      >
                        Cancelar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function SecurityStaffAndTiersPanel({
  isAdmin,
  tiers,
  securityEvents,
  onDone,
  onError,
}: {
  isAdmin: boolean;
  tiers: WholesaleTier[];
  securityEvents: SecurityEventRecord[];
  onDone: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [staffList, setStaffList] = useState<Array<{ id: string; name: string; email: string; role: string; disabled: boolean; createdAt: string }>>([]);

  async function loadStaff() {
    if (!isAdmin) return;
    try {
      const res = await apiJson<{ users: typeof staffList }>("/api/admin/staff");
      setStaffList(res.users ?? []);
    } catch {
      // Ignorar si no tiene permisos
    }
  }

  useEffect(() => {
    void loadStaff();
  }, [isAdmin]);

  async function updateStaffMember(u: (typeof staffList)[number], nextRole: string, nextDisabled: boolean) {
    try {
      await apiJson(`/api/admin/staff/${u.id}`, {
        method: "PUT",
        body: JSON.stringify({ role: nextRole, disabled: nextDisabled }),
      });
      await loadStaff();
      await onDone(`Permisos de ${u.name} actualizados.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo actualizar el usuario.");
    }
  }

  return (
    <div style={{ display: "grid", gap: 18, marginTop: 18 }}>
      {isAdmin && (
        <div className="card">
          <h3>Control de usuarios y roles</h3>
          <p style={{ color: "var(--ink-muted)", fontSize: "0.86rem", margin: "4px 0 12px" }}>
            Cambia el rol o activa/desactiva el acceso de cualquier empleado. Cada cambio queda registrado.
          </p>
          <table className="table">
            <thead>
              <tr><th>Empleado</th><th>Correo</th><th>Rol / Permisos</th><th>Estado</th><th>Acción</th></tr>
            </thead>
            <tbody>
              {staffList.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.name}</strong></td>
                  <td><small>{u.email}</small></td>
                  <td>
                    <select
                      value={u.role}
                      onChange={(e) => void updateStaffMember(u, e.target.value, u.disabled)}
                      style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid var(--border)" }}
                    >
                      <option value="ADMIN">Administrador</option>
                      <option value="MANAGER">Gerente</option>
                      <option value="CASHIER">Cajero / Vendedor</option>
                      <option value="WAREHOUSE">Almacenista</option>
                      <option value="FORMULATOR">Preparador</option>
                      <option value="AUDITOR">Auditor</option>
                    </select>
                  </td>
                  <td>
                    <span className={`pill ${!u.disabled ? "pill-refill" : ""}`}>
                      {u.disabled ? "Desactivado" : "Activo"}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void updateStaffMember(u, u.role, !u.disabled)}
                    >
                      {u.disabled ? "Activar" : "Desactivar"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="two-col">
      {isAdmin && (
        <div className="card">
          <h3>Agregar empleado al sistema</h3>
          <form
            className="form-grid"
            style={{ marginTop: 10 }}
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const fd = new FormData(form);
              try {
                await apiJson("/api/admin/staff", {
                  method: "POST",
                  body: JSON.stringify({
                    name: fd.get("name"),
                    email: fd.get("email"),
                    password: fd.get("password"),
                    role: fd.get("role"),
                  }),
                });
                form.reset();
                await loadStaff();
                await onDone("Empleado agregado correctamente.");
              } catch (err) {
                onError(err instanceof Error ? err.message : "No se pudo agregar al empleado.");
              }
            }}
          >
            <label>Nombre completo<input name="name" required /></label>
            <label>Correo electrónico<input name="email" type="email" required /></label>
            <label>Contraseña (mínimo 12 caracteres)<input name="password" type="password" minLength={12} required /></label>
            <label>
              Puesto / Permisos
              <select name="role" defaultValue="CASHIER">
                <option value="CASHIER">Cajero (Ventas, cobros y caja)</option>
                <option value="FORMULATOR">Preparador (Recetas y gramajes)</option>
                <option value="WAREHOUSE">Almacenista (Entradas y códigos)</option>
                <option value="AUDITOR">Auditor (Revisión de historial)</option>
                <option value="MANAGER">Gerente</option>
                <option value="ADMIN">Administrador</option>
              </select>
            </label>
            <button className="btn btn-primary" type="submit">Guardar empleado</button>
          </form>

          <h3 style={{ marginTop: 22 }}>Niveles de descuento para mayoristas</h3>
          <table className="table" style={{ marginTop: 8 }}>
            <thead><tr><th>Nivel</th><th>Compra acumulada</th><th>Descuento</th><th>Vigencia</th></tr></thead>
            <tbody>
              {tiers.map((t) => (
                <tr key={t.id}>
                  <td><strong>{t.name}</strong></td>
                  <td>{formatMxn(t.minLifetimeSpendCents)}</td>
                  <td>{t.discountPercent}%</td>
                  <td>{t.benefitValidityDays} días</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card">
        <h3>Registro de accesos al sistema</h3>
        {securityEvents.length === 0 ? (
          <p style={{ color: "var(--ink-muted)", fontSize: "0.88rem" }}>Sin accesos registrados todavía.</p>
        ) : (
          <table className="table" style={{ marginTop: 10 }}>
            <thead><tr><th>Fecha</th><th>Actividad</th><th>Usuario</th></tr></thead>
            <tbody>
              {securityEvents.slice(0, 25).map((ev) => (
                <tr key={ev.id}>
                  <td><small>{new Date(ev.createdAt).toLocaleString("es-MX")}</small></td>
                  <td><span className="pill">{securityEventLabel(ev.eventType)}</span></td>
                  <td><small>{ev.email ?? "—"}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      </div>
    </div>
  );
}
