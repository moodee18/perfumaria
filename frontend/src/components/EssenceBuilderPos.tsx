import { useMemo, useState } from "react";
import { formatMxn, RawMaterial } from "../api";

export type DirectEssenceSelection = {
  essence: RawMaterial;
  container: RawMaterial | null;
  volumeMl: number;
  essenceGrams: number;
  perfumolGrams: number;
  pureEssenceOnly: boolean;
  unitPriceCents: number;
  label: string;
};

// Receta interna automática por tamaño (se descuenta en inventario pero NO se muestra al cliente en caja)
const SIZE_RECIPES = [
  { ml: 15, essenceG: 5, perfumolG: 10, suggestedPrice: 90 },
  { ml: 30, essenceG: 10, perfumolG: 20, suggestedPrice: 150 },
  { ml: 50, essenceG: 15, perfumolG: 35, suggestedPrice: 230 },
  { ml: 100, essenceG: 30, perfumolG: 70, suggestedPrice: 350 },
  { ml: 120, essenceG: 36, perfumolG: 84, suggestedPrice: 410 },
];

export function EssenceBuilderPos({
  materials,
  searchQuery,
  onAddSelection,
}: {
  materials: RawMaterial[];
  searchQuery: string;
  onAddSelection: (selection: DirectEssenceSelection) => void;
}) {
  const essences = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return materials.filter(
      (m) =>
        m.materialType === "ESSENCE" &&
        m.stockOnHand > 0 &&
        (!q || m.name.toLowerCase().includes(q) || (m.barcode ?? m.internalCode).toLowerCase().includes(q)),
    );
  }, [materials, searchQuery]);

  const containers = useMemo(
    () => materials.filter((m) => m.materialType === "CONTAINER" && m.stockOnHand > 0),
    [materials],
  );

  const perfumol = useMemo(
    () => materials.find((m) => m.materialType === "PERFUMOL"),
    [materials],
  );

  const [selectedEssenceId, setSelectedEssenceId] = useState<string>("");
  const [selectedContainerId, setSelectedContainerId] = useState<string>(""); // "" = solo rellenado
  const [volumeMl, setVolumeMl] = useState<number>(100);
  const [pricePesos, setPricePesos] = useState<string>("350");

  const selectedEssence = essences.find((e) => e.id === selectedEssenceId) ?? essences[0] ?? null;
  const selectedContainer = containers.find((c) => c.id === selectedContainerId) ?? null;
  const activeRecipe = SIZE_RECIPES.find((s) => s.ml === volumeMl) ?? SIZE_RECIPES[3];

  function selectSize(size: (typeof SIZE_RECIPES)[number]) {
    setVolumeMl(size.ml);
    const containerExtra = selectedContainer ? Math.round(selectedContainer.costPerUnitCents / 100) : 0;
    setPricePesos(String(size.suggestedPrice + containerExtra));
  }

  function handleContainerChange(nextId: string) {
    setSelectedContainerId(nextId);
    const nextContainer = containers.find((c) => c.id === nextId) ?? null;
    const containerExtra = nextContainer ? Math.round(nextContainer.costPerUnitCents / 100) : 0;
    setPricePesos(String(activeRecipe.suggestedPrice + containerExtra));
  }

  // Validación silenciosa de stock interno (esencia + perfumol + envase si aplica)
  const hasEnoughEssence = selectedEssence ? selectedEssence.stockOnHand >= activeRecipe.essenceG : false;
  const hasEnoughPerfumol = perfumol ? perfumol.stockOnHand >= activeRecipe.perfumolG : false;
  const hasEnoughContainer = !selectedContainer || selectedContainer.stockOnHand >= 1;
  const canAdd = Boolean(selectedEssence && hasEnoughEssence && hasEnoughPerfumol && hasEnoughContainer && Number(pricePesos) >= 0);

  function handleAdd() {
    if (!selectedEssence || !canAdd) return;
    const label = selectedContainer
      ? `${selectedEssence.name} · ${volumeMl} ml (${selectedContainer.name})`
      : `${selectedEssence.name} · ${volumeMl} ml (Rellenado)`;

    onAddSelection({
      essence: selectedEssence,
      container: selectedContainer,
      volumeMl,
      essenceGrams: activeRecipe.essenceG,
      perfumolGrams: activeRecipe.perfumolG,
      pureEssenceOnly: false,
      unitPriceCents: Math.round((Number(pricePesos) || 0) * 100),
      label,
    });
  }

  return (
    <div style={{ display: "grid", gap: 18 }}>
      {/* Paso 1: Fragancia */}
      <div>
        <p className="eyebrow">1. ELIGE LA FRAGANCIA</p>
        {essences.length === 0 ? (
          <p style={{ color: "var(--ink-muted)", fontSize: "0.9rem" }}>
            No hay fragancias disponibles en este momento.
          </p>
        ) : (
          <div className="catalog-cards" style={{ marginTop: 8 }}>
            {essences.map((ess) => {
              const isSelected = selectedEssence?.id === ess.id;
              return (
                <button
                  key={ess.id}
                  type="button"
                  onClick={() => setSelectedEssenceId(ess.id)}
                  className="perfume-card"
                  style={{
                    textAlign: "left",
                    cursor: "pointer",
                    borderColor: isSelected ? "var(--gold)" : "var(--border)",
                    boxShadow: isSelected ? "0 0 0 2px rgba(181,145,72,0.28)" : undefined,
                  }}
                >
                  <div className="perfume-monogram">
                    <strong style={{ fontSize: "1.2rem" }}>{ess.name.slice(0, 1).toUpperCase()}</strong>
                    <span>Disponible</span>
                  </div>
                  <strong style={{ fontSize: "0.98rem" }}>{ess.name}</strong>
                  <small style={{ color: "var(--ink-muted)" }}>{ess.barcode ?? ess.internalCode}</small>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Paso 2: Tamaño */}
      <div>
        <p className="eyebrow">2. ELIGE EL TAMAÑO</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          {SIZE_RECIPES.map((s) => (
            <button
              key={s.ml}
              type="button"
              className={`btn ${volumeMl === s.ml ? "btn-primary" : ""}`}
              onClick={() => selectSize(s)}
            >
              {s.ml} ml
            </button>
          ))}
        </div>
      </div>

      {/* Paso 3: Envase o Solo Rellenado */}
      <div>
        <p className="eyebrow">3. ENVASE O RELLENADO</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          <button
            type="button"
            className={`btn ${selectedContainerId === "" ? "btn-gold" : ""}`}
            onClick={() => handleContainerChange("")}
          >
            Solo rellenado (envase del cliente)
          </button>
          {containers.map((cont) => (
            <button
              key={cont.id}
              type="button"
              className={`btn ${selectedContainerId === cont.id ? "btn-primary" : ""}`}
              onClick={() => handleContainerChange(cont.id)}
            >
              {cont.name}
            </button>
          ))}
        </div>
      </div>

      {/* Confirmación limpia sin mostrar receta ni perfumol */}
      <div style={{ padding: 14, borderRadius: 10, background: "var(--surface-alt)", border: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div>
          <strong style={{ display: "block" }}>
            {selectedEssence ? `${selectedEssence.name} · ${volumeMl} ml` : "Elige una fragancia"}
          </strong>
          <small style={{ color: "var(--ink-muted)" }}>
            {selectedContainer ? `Con ${selectedContainer.name}` : "Solo rellenado (sin envase nuevo)"}
          </small>
          {(!hasEnoughEssence || !hasEnoughPerfumol) && selectedEssence && (
            <small style={{ color: "var(--danger)", display: "block", fontWeight: 600, marginTop: 4 }}>
              Sin existencia suficiente para preparar este tamaño.
            </small>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.85rem" }}>
            Precio $
            <input
              type="number"
              step="1"
              min="0"
              value={pricePesos}
              onChange={(e) => setPricePesos(e.target.value)}
              style={{ width: 92, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "#fff", fontWeight: 700 }}
            />
          </label>
          <button type="button" className="btn btn-primary" disabled={!canAdd} onClick={handleAdd}>
            Agregar al ticket ({formatMxn(Math.round((Number(pricePesos) || 0) * 100))})
          </button>
        </div>
      </div>
    </div>
  );
}
