import { FormEvent, useState } from "react";
import { apiJson, formatMxn, Product } from "../api";

export function ProductsManagerPanel({
  products,
  canEdit,
  onDone,
  onError,
}: {
  products: Product[];
  canEdit: boolean;
  onDone: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Product | null>(null);
  const [stockTarget, setStockTarget] = useState<Product | null>(null);
  const [newStock, setNewStock] = useState("");
  const [stockReason, setStockReason] = useState("");

  // Campos del editor de producto / precios
  const [eName, setEName] = useState("");
  const [eBrand, setEBrand] = useState("");
  const [eFragrance, setEFragrance] = useState("");
  const [ePresentation, setEPresentation] = useState("");
  const [eVolumeMl, setEVolumeMl] = useState("100");
  const [ePrice, setEPrice] = useState("");
  const [eRefillPrice, setERefillPrice] = useState("");
  const [eCost, setECost] = useState("");
  const [eLowStock, setELowStock] = useState("2");
  const [eAllowsRefill, setEAllowsRefill] = useState(true);
  const [eContainsAlcohol, setEContainsAlcohol] = useState(true);
  const [eImageUrl, setEImageUrl] = useState("");
  const [newImageUrl, setNewImageUrl] = useState("");

  function readImageFile(file: File | undefined, onLoaded: (dataUrl: string) => void) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") onLoaded(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function startEdit(p: Product) {
    setStockTarget(null);
    setEditing(p);
    setEName(p.name);
    setEBrand(p.brand);
    setEFragrance(p.fragrance);
    setEPresentation(p.presentation);
    setEVolumeMl(String(p.volumeMl ?? 100));
    setEPrice((p.priceCents / 100).toFixed(2));
    setERefillPrice(p.refillPriceCents != null ? (p.refillPriceCents / 100).toFixed(2) : "");
    setECost((p.costCents / 100).toFixed(2));
    setELowStock(String(p.lowStockAt));
    setEAllowsRefill(p.allowsRefill);
    setEContainsAlcohol(p.containsAlcohol);
    setEImageUrl(p.imageUrl ?? "");
  }

  async function saveEdit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    try {
      const res = await apiJson<{ updatedBy: string }>(`/api/products/${editing.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: eName,
          brand: eBrand,
          fragrance: eFragrance,
          presentation: ePresentation,
          volumeMl: Number(eVolumeMl) || null,
          priceCents: Math.round(Number(ePrice || 0) * 100),
          refillPriceCents: eRefillPrice.trim() ? Math.round(Number(eRefillPrice) * 100) : null,
          costCents: Math.round(Number(eCost || 0) * 100),
          lowStockAt: Number(eLowStock || 2),
          containsAlcohol: eContainsAlcohol,
          allowsRefill: eAllowsRefill,
          active: true,
          imageUrl: eImageUrl,
        }),
      });
      setEditing(null);
      await onDone(`Producto y precios actualizados por ${res.updatedBy}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo actualizar el producto.");
    }
  }

  async function saveStock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!stockTarget) return;
    try {
      const res = await apiJson<{ stockOnHand: number; changedBy: string }>(`/api/products/${stockTarget.id}/set-stock`, {
        method: "POST",
        body: JSON.stringify({ newStock: Number(newStock), note: stockReason }),
      });
      setStockTarget(null);
      setStockReason("");
      await onDone(`Existencia de ${stockTarget.name} actualizada a ${res.stockOnHand} por ${res.changedBy}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo actualizar la existencia.");
    }
  }

  async function createProduct(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    try {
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
          imageUrl: newImageUrl || null,
        }),
      });
      form.reset();
      setNewImageUrl("");
      await onDone("Nuevo producto agregado al catálogo.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo agregar el producto.");
    }
  }

  const filtered = products.filter((p) => {
    const q = search.trim().toLowerCase();
    return !q || [p.name, p.brand, p.fragrance, p.sku, p.presentation].some((v) => v.toLowerCase().includes(q));
  });

  return (
    <div className="two-col">
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h2>Catálogo de productos y precios ({filtered.length})</h2>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar producto, marca o aroma…"
            style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)", minWidth: 220 }}
          />
        </div>

        {editing && (
          <form
            onSubmit={saveEdit}
            style={{ margin: "14px 0", padding: 14, borderRadius: 10, background: "var(--surface-alt)", border: "1px solid var(--gold)", display: "grid", gap: 10 }}
          >
            <strong>Editando: {editing.name}</strong>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <label style={{ fontSize: "0.82rem" }}>Nombre<input required value={eName} onChange={(e) => setEName(e.target.value)} style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} /></label>
              <label style={{ fontSize: "0.82rem" }}>Marca / Línea<input required value={eBrand} onChange={(e) => setEBrand(e.target.value)} style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} /></label>
              <label style={{ fontSize: "0.82rem" }}>Aroma<input required value={eFragrance} onChange={(e) => setEFragrance(e.target.value)} style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} /></label>
              <label style={{ fontSize: "0.82rem" }}>Presentación<input required value={ePresentation} onChange={(e) => setEPresentation(e.target.value)} style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} /></label>
              <label style={{ fontSize: "0.82rem" }}>Precio con envase ($)<input type="number" step="0.01" min="0" required value={ePrice} onChange={(e) => setEPrice(e.target.value)} style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)", fontWeight: 700 }} /></label>
              <label style={{ fontSize: "0.82rem" }}>Precio de rellenado ($)<input type="number" step="0.01" min="0" value={eRefillPrice} onChange={(e) => setERefillPrice(e.target.value)} placeholder="Opcional" style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} /></label>
              <label style={{ fontSize: "0.82rem" }}>Costo ($)<input type="number" step="0.01" min="0" required value={eCost} onChange={(e) => setECost(e.target.value)} style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} /></label>
              <label style={{ fontSize: "0.82rem" }}>Tamaño (ml)<input type="number" min="1" value={eVolumeMl} onChange={(e) => setEVolumeMl(e.target.value)} style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} /></label>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 10, alignItems: "center" }}>
              <div style={{ display: "grid", gap: 6 }}>
                <label style={{ fontSize: "0.82rem" }}>
                  Cambiar foto desde tu computadora
                  <input type="file" accept="image/*" onChange={(e) => readImageFile(e.target.files?.[0], setEImageUrl)} style={{ display: "block", marginTop: 4 }} />
                </label>
                <label style={{ fontSize: "0.82rem" }}>
                  O enlace de foto (URL)
                  <input value={eImageUrl} onChange={(e) => setEImageUrl(e.target.value)} placeholder="/images/perfumes/..." style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} />
                </label>
              </div>
              {eImageUrl && (
                <img src={eImageUrl} alt="Vista previa" style={{ width: 72, height: 72, objectFit: "contain", borderRadius: 8, background: "#fff", border: "1px solid var(--border)", padding: 4 }} />
              )}
            </div>
            <div style={{ display: "flex", gap: 14, fontSize: "0.84rem" }}>
              <label><input type="checkbox" checked={eAllowsRefill} onChange={(e) => setEAllowsRefill(e.target.checked)} /> Permite rellenado</label>
              <label><input type="checkbox" checked={eContainsAlcohol} onChange={(e) => setEContainsAlcohol(e.target.checked)} /> Contiene alcohol</label>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-primary" type="submit">Guardar cambios</button>
              <button className="btn" type="button" onClick={() => setEditing(null)}>Cancelar</button>
            </div>
          </form>
        )}

        {stockTarget && (
          <form
            onSubmit={saveStock}
            style={{ margin: "14px 0", padding: 14, borderRadius: 10, background: "var(--surface-alt)", border: "1px solid var(--gold)", display: "grid", gap: 10 }}
          >
            <strong>Cambiar cantidad de: {stockTarget.name}</strong>
            <div style={{ display: "grid", gridTemplateColumns: "140px 1fr auto auto", gap: 8, alignItems: "end" }}>
              <label style={{ fontSize: "0.82rem" }}>
                Nueva cantidad
                <input type="number" min="0" required value={newStock} onChange={(e) => setNewStock(e.target.value)} style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} />
              </label>
              <label style={{ fontSize: "0.82rem" }}>
                Motivo (obligatorio)
                <input required minLength={3} value={stockReason} onChange={(e) => setStockReason(e.target.value)} placeholder="Ej. Conteo físico, reposición…" style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }} />
              </label>
              <button className="btn btn-primary" type="submit">Guardar</button>
              <button className="btn" type="button" onClick={() => setStockTarget(null)}>Cancelar</button>
            </div>
          </form>
        )}

        <table className="table" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>Producto</th>
              <th>Precio</th>
              <th>Rellenado</th>
              <th>Existencia</th>
              {canEdit && <th>Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => (
              <tr key={p.id}>
                <td>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    {p.imageUrl && (
                      <img src={p.imageUrl} alt={p.name} style={{ width: 42, height: 42, objectFit: "contain", borderRadius: 6, background: "#f7f6f4", padding: 2 }} />
                    )}
                    <div>
                      <strong>{p.name}</strong>
                      <br />
                      <small style={{ color: "var(--ink-muted)" }}>{p.brand} · {p.presentation}</small>
                    </div>
                  </div>
                </td>
                <td><strong>{formatMxn(p.priceCents)}</strong></td>
                <td>{p.allowsRefill ? formatMxn(p.refillPriceCents ?? p.priceCents) : "—"}</td>
                <td style={{ fontWeight: 700, color: p.stockOnHand <= p.lowStockAt ? "var(--danger)" : "inherit" }}>
                  {p.stockOnHand} pz
                </td>
                {canEdit && (
                  <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button className="btn btn-gold" onClick={() => startEdit(p)}>Editar precio</button>
                    <button
                      className="btn"
                      onClick={() => {
                        setEditing(null);
                        setStockTarget(p);
                        setNewStock(String(p.stockOnHand));
                        setStockReason("");
                      }}
                    >
                      Cantidad
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Agregar nuevo producto</h2>
        <p style={{ color: "var(--ink-muted)", fontSize: "0.86rem" }}>
          Registra un perfume nuevo con su precio con envase, precio de rellenado y cantidad inicial.
        </p>
        <form className="form-grid" style={{ marginTop: 12 }} onSubmit={createProduct}>
          <label>Clave interna<input name="sku" required placeholder="Ej. PER-IMP-100" /></label>
          <label>Nombre del perfume<input name="name" required placeholder="Ej. Imperio 100 ml" /></label>
          <label>Marca o línea<input name="brand" required defaultValue="Atelier" /></label>
          <label>Aroma / Familia<input name="fragrance" required placeholder="Ej. Amaderada especiada" /></label>
          <label>Presentación<input name="presentation" required defaultValue="100 ml" /></label>
          <label>Tamaño (ml)<input name="volumeMl" type="number" defaultValue="100" required /></label>
          <label>Precio con envase ($)<input name="price" type="number" step="0.01" min="0" required /></label>
          <label>Precio de rellenado ($)<input name="refillPrice" type="number" step="0.01" min="0" placeholder="Opcional" /></label>
          <label>Costo ($)<input name="cost" type="number" step="0.01" min="0" defaultValue="0" /></label>
          <label>Cantidad inicial disponible<input name="stock" type="number" min="0" defaultValue="10" required /></label>
          <label>Avisar cuando quede menos de<input name="lowStockAt" type="number" min="0" defaultValue="2" required /></label>
          <label>
            Foto del perfume (desde tu computadora)
            <input type="file" accept="image/*" onChange={(e) => readImageFile(e.target.files?.[0], setNewImageUrl)} />
          </label>
          <label>O enlace de imagen (opcional)<input value={newImageUrl} onChange={(e) => setNewImageUrl(e.target.value)} placeholder="https://... o /images/perfumes/..." /></label>
          {newImageUrl && (
            <img src={newImageUrl} alt="Vista previa" style={{ width: 84, height: 84, objectFit: "contain", borderRadius: 8, background: "#f7f6f4", border: "1px solid var(--border)", padding: 4 }} />
          )}
          <label style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <input name="allowsRefill" type="checkbox" defaultChecked /> Se puede vender en rellenado
          </label>
          <label>
            Foto del perfume (desde tu computadora)
            <input type="file" accept="image/*" onChange={(e) => readImageFile(e.target.files?.[0], setNewImageUrl)} />
          </label>
          <label>O enlace de imagen (opcional)<input value={newImageUrl} onChange={(e) => setNewImageUrl(e.target.value)} placeholder="https://... o /images/perfumes/..." /></label>
          {newImageUrl && (
            <img src={newImageUrl} alt="Vista previa" style={{ width: 84, height: 84, objectFit: "contain", borderRadius: 8, background: "#f7f6f4", border: "1px solid var(--border)", padding: 4 }} />
          )}
          <label style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <input name="containsAlcohol" type="checkbox" defaultChecked /> Contiene alcohol
          </label>
          <button className="btn btn-primary" type="submit">Agregar producto</button>
        </form>
      </div>
    </div>
  );
}
