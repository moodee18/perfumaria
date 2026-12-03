import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiJson, Customer, formatMxn, Product, RawMaterial, User, WholesaleTier } from "./api";
import {
  ConcentrationType,
  defaultConcentrationForName,
  getOfficialPriceCents,
  getVolumesForConcentration,
} from "./pricing";
import { Code128LikeSvg, Ean13Svg, QrTokenBadge } from "./components/BarcodeSvg";
import { CameraScannerModal } from "./components/CameraScannerModal";
import { CashCutPanel, RegisterHistoryRow, RegisterSummaryCurrent } from "./components/CashCutPanel";
import { DirectEssenceSelection, EssenceBuilderPos } from "./components/EssenceBuilderPos";
import { ExecutiveDashboardPanel } from "./components/ExecutiveDashboardPanel";
import { downloadLoyaltyCardPngAndOpenWhatsApp, openLoyaltyCardPdf } from "./components/LoyaltyCardExport";
import { LuxuryStoreHero } from "./components/LuxuryStoreHero";
import { ProductsManagerPanel } from "./components/ProductsManagerPanel";
import { PublicQrCardView } from "./components/PublicQrCardView";
import { downloadAndOpenReceiptPdf, ReceiptData, sendReceiptPdfViaWhatsApp } from "./components/ReceiptPdf";
import { UsersRolesPanel } from "./components/UsersRolesPanel";
import {
  MaterialMovement,
  materialTypeLabel,
  ProductAndLotForms,
  ProductMovement,
  ReturnsPanel,
  roleLabel,
  SaleRecord,
  SecurityEventRecord,
  SecurityStaffAndTiersPanel,
  StoreCheckoutAndOrders,
  WebOrderRecord,
} from "./components/OperationsPanels";

type Tab = "pos" | "sales" | "returns" | "cashcut" | "products" | "materials" | "barcodes" | "loyalty" | "store" | "dashboard" | "users";

type CartItem = {
  key: string;
  kind: "PRODUCT" | "ESSENCE";
  product?: Product;
  essence?: RawMaterial;
  container?: RawMaterial | null;
  essenceGrams?: number;
  perfumolGrams?: number;
  unitPriceCents?: number;
  label: string;
  serviceMode: "WITH_CONTAINER" | "REFILL" | "PURE_ESSENCE";
  concentration?: ConcentrationType;
  volumeMl: number;
  quantity: number;
};

type ScannedCard = {
  qrToken: string;
  cardType: "RETAIL" | "WHOLESALE";
  customer: Customer;
};

type DashboardSummary = {
  salesTodayCents: number;
  salesCountToday: number;
  unitsSoldToday: number;
  essenceGramsToday: number;
  perfumolGramsToday: number;
  customersCount: number;
  alertsCount: number;
  lowRawMaterials: Array<{ id: string; internalCode: string; name: string; stockOnHand: number; minStock: number; unitOfMeasure: string }>;
  lowProducts: Array<{ id: string; sku: string; name: string; stockOnHand: number; lowStockAt: number }>;
};

function getAvailableUnits(product: Product, mode: "WITH_CONTAINER" | "REFILL", volumeMl: number, allMaterials: RawMaterial[]): number {
  const formula = product.formulas?.[0];
  if (!formula) {
    return Math.max(0, product.stockOnHand);
  }
  const scale = volumeMl / formula.baseVolumeMl;
  const essence = allMaterials.find((m) => m.id === formula.essenceMaterialId) ?? formula.essenceMaterial;
  const perfumol = allMaterials.find((m) => m.id === formula.perfumolMaterialId) ?? formula.perfumolMaterial;
  if (!essence || !perfumol) return 0;

  const needEssence = formula.essenceGrams * scale;
  const needPerfumol = formula.perfumolGrams * scale;
  let maxUnits = needEssence > 0 ? Math.floor(essence.stockOnHand / needEssence) : 9999;
  if (needPerfumol > 0) {
    maxUnits = Math.min(maxUnits, Math.floor(perfumol.stockOnHand / needPerfumol));
  }
  if (mode === "WITH_CONTAINER" && formula.containerMaterialId) {
    const container = allMaterials.find((m) => m.id === formula.containerMaterialId) ?? formula.containerMaterial;
    if (!container) return 0;
    maxUnits = Math.min(maxUnits, Math.floor(container.stockOnHand));
  }
  return Math.max(0, maxUnits);
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("pos");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Datos principales
  const [products, setProducts] = useState<Product[]>([]);
  const [materials, setMaterials] = useState<RawMaterial[]>([]);
  const [materialMovements, setMaterialMovements] = useState<MaterialMovement[]>([]);
  const [productMovements, setProductMovements] = useState<ProductMovement[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [orders, setOrders] = useState<WebOrderRecord[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEventRecord[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [tiers, setTiers] = useState<WholesaleTier[]>([]);
  const [registerSummary, setRegisterSummary] = useState<{ current: RegisterSummaryCurrent | null; history: RegisterHistoryRow[] }>({
    current: null,
    history: [],
  });
  const [summary, setSummary] = useState<DashboardSummary | null>(null);

  // POS estado
  const [posView, setPosView] = useState<"essence" | "ready">("ready");
  const [cameraMode, setCameraMode] = useState<"BARCODE" | "QR" | null>(null);
  const [scannerValue, setScannerValue] = useState("");
  const [manualSearch, setManualSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState("ALL");
  const [onlyInStock, setOnlyInStock] = useState(true);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [parkedOrders, setParkedOrders] = useState<Array<{ id: string; label: string; cart: CartItem[]; card: ScannedCard | null }>>([]);
  const [activeCard, setActiveCard] = useState<ScannedCard | null>(null);
  const [pointsToRedeem, setPointsToRedeem] = useState(0);
  const [applyWholesale, setApplyWholesale] = useState(false);
  const [discountMode, setDiscountMode] = useState<"PERCENT" | "AMOUNT">("PERCENT");
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [includeVat, setIncludeVat] = useState(false);
  const [loyaltyQuickInput, setLoyaltyQuickInput] = useState("");
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "CARD" | "TRANSFER">("CASH");
  const [cashReceivedInput, setCashReceivedInput] = useState("");
  const [charging, setCharging] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<ReceiptData | null>(null);
  const [receiptPhone, setReceiptPhone] = useState("");
  const [cancellingSale, setCancellingSale] = useState<SaleRecord | null>(null);
  const [cancelEmail, setCancelEmail] = useState("");
  const [cancelPassword, setCancelPassword] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const scannerRef = useRef<HTMLInputElement>(null);

  // Edición directa de existencia de materias primas
  const [editingMaterial, setEditingMaterial] = useState<RawMaterial | null>(null);
  const [newMaterialQty, setNewMaterialQty] = useState("");
  const [materialReason, setMaterialReason] = useState("");

  // Códigos de barras
  const [pendingProductBarcodes, setPendingProductBarcodes] = useState<Product[]>([]);
  const [assignedProductBarcodes, setAssignedProductBarcodes] = useState<Product[]>([]);
  const [selectedProdIds, setSelectedProdIds] = useState<string[]>([]);
  const [selectedMatIds, setSelectedMatIds] = useState<string[]>([]);
  const [printLabels, setPrintLabels] = useState<Array<{ title: string; subtitle: string; code: string; isEan13: boolean }>>([]);
  const [selectedPrintCodes, setSelectedPrintCodes] = useState<string[]>([]);
  const [barcodeSearch, setBarcodeSearch] = useState("");
  const [salesSearch, setSalesSearch] = useState("");
  const [lastWhatsappUrl, setLastWhatsappUrl] = useState("");

  const loadAll = useCallback(async () => {
    setError("");
    try {
      const me = await apiJson<{ user: User | null }>("/api/auth/me");
      setUser(me.user);
      if (!me.user) return;

      const [posData, matData, prodMovData, loyData, dashData, salesData, regData] = await Promise.all([
        apiJson<{ products: Product[] }>("/api/pos/catalog"),
        apiJson<{ materials: RawMaterial[]; movements: MaterialMovement[] }>("/api/raw-materials"),
        apiJson<{ movements: ProductMovement[] }>("/api/products/movements"),
        apiJson<{ customers: Customer[]; tiers: WholesaleTier[] }>("/api/loyalty/customers"),
        apiJson<DashboardSummary>("/api/dashboard/summary"),
        apiJson<{ sales: SaleRecord[] }>("/api/pos/sales"),
        apiJson<{ current: RegisterSummaryCurrent | null; history: RegisterHistoryRow[] }>("/api/pos/register/summary"),
      ]);

      setProducts(posData.products);
      setMaterials(matData.materials);
      setMaterialMovements(matData.movements ?? []);
      setProductMovements(prodMovData.movements ?? []);
      setSales(salesData.sales ?? []);
      setCustomers(loyData.customers);
      setTiers(loyData.tiers);
      setSummary(dashData);
      setRegisterSummary(regData);

      if (["ADMIN", "MANAGER", "WAREHOUSE"].includes(me.user.role)) {
        const bcData = await apiJson<{ products: Product[]; assigned: Product[] }>("/api/admin/barcodes");
        setPendingProductBarcodes(bcData.products);
        setAssignedProductBarcodes(bcData.assigned);
      }
      if (["ADMIN", "MANAGER", "AUDITOR"].includes(me.user.role)) {
        const ordData = await apiJson<{ orders: WebOrderRecord[] }>("/api/admin/orders");
        setOrders(ordData.orders ?? []);
      }
      if (["ADMIN", "AUDITOR"].includes(me.user.role)) {
        const secData = await apiJson<{ securityEvents: SecurityEventRecord[] }>("/api/security/events");
        setSecurityEvents(secData.securityEvents ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar los datos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => setError(""), 6500);
    return () => window.clearTimeout(t);
  }, [error]);

  useEffect(() => {
    if (user && tab === "pos") {
      const id = window.requestAnimationFrame(() => scannerRef.current?.focus());
      return () => window.cancelAnimationFrame(id);
    }
  }, [user, tab, cart]);

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const fd = new FormData(e.currentTarget);
    try {
      const res = await apiJson<{ user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") }),
      });
      setUser(res.user);
      setNotice(`Bienvenido, ${res.user.name}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Correo o contraseña incorrectos.");
    }
  }

  async function handleLogout() {
    await apiJson("/api/auth/logout", { method: "POST", body: "{}" });
    setUser(null);
    setCart([]);
    setActiveCard(null);
  }

  function addDirectEssenceToCart(selection: DirectEssenceSelection) {
    setError("");
    const key = `ESS|${selection.essence.id}|${selection.container?.id ?? "NONE"}|${selection.volumeMl}|${selection.essenceGrams}|${selection.perfumolGrams}`;
    const existingQty = cart.find((c) => c.key === key)?.quantity ?? 0;
    const nextQty = existingQty + 1;

    if (selection.essence.stockOnHand < selection.essenceGrams * nextQty) {
      setError(`No hay suficiente ${selection.essence.name} para agregar otra unidad.`);
      return;
    }
    if (selection.container && selection.container.stockOnHand < nextQty) {
      setError(`No hay suficientes envases (${selection.container.name}).`);
      return;
    }

    setCart((prev) => {
      const existing = prev.find((i) => i.key === key);
      if (existing) {
        return prev.map((i) => (i.key === key ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [
        ...prev,
        {
          key,
          kind: "ESSENCE",
          essence: selection.essence,
          container: selection.container,
          essenceGrams: selection.essenceGrams,
          perfumolGrams: selection.perfumolGrams,
          unitPriceCents: selection.unitPriceCents,
          label: selection.label,
          serviceMode: selection.container ? "WITH_CONTAINER" : selection.pureEssenceOnly ? "PURE_ESSENCE" : "REFILL",
          volumeMl: selection.volumeMl,
          quantity: 1,
        },
      ];
    });
    setNotice(`${selection.label} agregado al ticket.`);
    window.requestAnimationFrame(() => scannerRef.current?.focus());
  }

  function addToCart(product: Product, mode: "WITH_CONTAINER" | "REFILL", volumeMl?: number) {
    setError("");
    const concentration = defaultConcentrationForName(product.name);
    const ml = volumeMl ?? 100;
    const available = getAvailableUnits(product, mode, ml, materials);
    const key = `${product.id}|${mode}|${concentration}|${ml}`;

    const alreadyInCart = cart
      .filter((i) => i.kind === "PRODUCT" && i.product?.id === product.id && (!product.formulas?.[0] || i.key === key))
      .reduce((sum, i) => sum + i.quantity, 0);

    if (available <= 0 || alreadyInCart >= available) {
      setError(`Sin existencia suficiente de "${product.name}". Disponible: ${available}.`);
      window.requestAnimationFrame(() => scannerRef.current?.focus());
      return;
    }

    setCart((prev) => {
      const existing = prev.find((i) => i.key === key);
      if (existing) {
        return prev.map((i) => (i.key === key ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [
        ...prev,
        { key, kind: "PRODUCT", product, label: product.name, serviceMode: mode, concentration, volumeMl: ml, quantity: 1 },
      ];
    });
    setNotice(`${product.name} (${concentration === "ELIXIR" ? "Elixir" : "Perfume"} · ${ml} ml) agregado.`);
    window.requestAnimationFrame(() => scannerRef.current?.focus());
  }

  function updateCartQuantity(item: CartItem, nextQty: number) {
    setError("");
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((c) => c.key !== item.key));
      return;
    }
    if (item.kind === "ESSENCE" && item.essence) {
      const needEss = (item.essenceGrams ?? 0) * nextQty;
      if (item.essence.stockOnHand < needEss) {
        setError(`Solo hay ${item.essence.stockOnHand} g de ${item.essence.name}.`);
        return;
      }
      if (item.container && item.container.stockOnHand < nextQty) {
        setError(`Solo hay ${item.container.stockOnHand} envase(s) de ${item.container.name}.`);
        return;
      }
    } else if (item.product) {
      const available = getAvailableUnits(item.product, item.serviceMode === "REFILL" ? "REFILL" : "WITH_CONTAINER", item.volumeMl, materials);
      if (nextQty > available) {
        setError(`Solo hay existencia para ${available} unidad(es) de "${item.product.name}".`);
        return;
      }
    }
    setCart((prev) => prev.map((c) => (c.key === item.key ? { ...c, quantity: nextQty } : c)));
  }

  async function processScannedCode(rawCode: string) {
    const code = rawCode.trim();
    setScannerValue("");
    setError("");
    if (!code) {
      scannerRef.current?.focus();
      return;
    }
    try {
      const res = await apiJson<{
        matchType: "PRODUCT" | "ESSENCE" | "LOYALTY_CARD";
        product?: Product;
        linkedProduct?: Product;
        card?: ScannedCard;
      }>(`/api/pos/scan/${encodeURIComponent(code)}`);

      if (res.matchType === "PRODUCT" && res.product) {
        addToCart(res.product, "WITH_CONTAINER");
      } else if (res.matchType === "ESSENCE" && res.linkedProduct) {
        addToCart(res.linkedProduct, "REFILL");
      } else if (res.matchType === "LOYALTY_CARD" && res.card) {
        setActiveCard(res.card);
        setApplyWholesale(res.card.cardType === "WHOLESALE");
        setPointsToRedeem(0);
        setNotice(`Cliente identificado: ${res.card.customer.fullName}`);
      } else {
        setError(`El código ${code} no tiene un perfume asignado todavía.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `No se encontró ningún producto con el código ${code}.`);
    } finally {
      window.requestAnimationFrame(() => scannerRef.current?.focus());
    }
  }

  async function handleScanSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await processScannedCode(scannerValue);
  }

  const cartSummary = useMemo(() => {
    let subtotal = 0;
    let totalEssenceG = 0;
    let totalPerfumolG = 0;

    for (const item of cart) {
      if (item.kind === "ESSENCE") {
        subtotal += (item.unitPriceCents ?? 0) * item.quantity;
        totalEssenceG += (item.essenceGrams ?? 0) * item.quantity;
        totalPerfumolG += (item.perfumolGrams ?? 0) * item.quantity;
      } else if (item.product) {
        const conc = item.concentration ?? defaultConcentrationForName(item.product.name);
        const unitPrice = getOfficialPriceCents(conc, item.volumeMl, item.serviceMode === "REFILL");
        subtotal += unitPrice * item.quantity;
        const formula = item.product.formulas?.[0];
        if (formula) {
          const baseMl = formula.baseVolumeMl || 100;
          const scale = item.volumeMl / baseMl;
          totalEssenceG += formula.essenceGrams * scale * item.quantity;
          totalPerfumolG += formula.perfumolGrams * scale * item.quantity;
        }
      }
    }

    let loyaltyDiscount = 0;
    const availBenefit = activeCard?.customer.wholesaleBenefits?.[0];
    if (activeCard?.cardType === "WHOLESALE" && applyWholesale && availBenefit) {
      loyaltyDiscount = Math.round(subtotal * (availBenefit.discountPercent / 100));
    } else if (activeCard?.cardType === "RETAIL" && pointsToRedeem > 0) {
      loyaltyDiscount = Math.min(subtotal, pointsToRedeem * 100);
    }

    const afterLoyalty = Math.max(0, subtotal - loyaltyDiscount);
    const manualDiscountCents =
      discountValue > 0
        ? discountMode === "PERCENT"
          ? Math.min(afterLoyalty, Math.round(afterLoyalty * (Math.min(100, discountValue) / 100)))
          : Math.min(afterLoyalty, Math.round(discountValue * 100))
        : 0;

    const discount = Math.min(subtotal, loyaltyDiscount + manualDiscountCents);
    const netBeforeVat = Math.max(0, subtotal - discount);
    const vatCents = includeVat ? Math.round(netBeforeVat * 0.16) : 0;

    return {
      subtotal,
      discount,
      manualDiscountCents,
      vatCents,
      total: netBeforeVat + vatCents,
      totalEssenceG: Number(totalEssenceG.toFixed(2)),
      totalPerfumolG: Number(totalPerfumolG.toFixed(2)),
      availBenefit,
    };
  }, [cart, activeCard, applyWholesale, pointsToRedeem, discountMode, discountValue, includeVat]);

  async function completeSale() {
    setError("");
    setNotice("");
    setCharging(true);
    const snapshotItems = cart.map((i) => {
      const conc = i.concentration ?? defaultConcentrationForName(i.label);
      const unit =
        i.kind === "ESSENCE"
          ? (i.unitPriceCents ?? 0)
          : getOfficialPriceCents(conc, i.volumeMl, i.serviceMode === "REFILL");
      const concTag = i.kind === "PRODUCT" ? (conc === "ELIXIR" ? " · Elixir" : " · Perfume") : "";
      return { label: `${i.label}${concTag}`, quantity: i.quantity, volumeMl: i.volumeMl, lineTotalCents: unit * i.quantity };
    });
    const receivedCents =
      paymentMethod === "CASH"
        ? Math.max(cartSummary.total, Math.round((Number(cashReceivedInput) || cartSummary.total / 100) * 100))
        : cartSummary.total;
    try {
      const res = await apiJson<{
        sale: {
          receiptNumber: number;
          createdAt?: string;
          subtotalCents?: number;
          discountCents?: number;
          taxCents?: number;
          totalCents: number;
          pointsEarned: number;
          newPointsBalance?: number;
          newLifetimeSpendCents?: number;
          customerName?: string | null;
          paymentMethod?: string;
          cashReceivedCents?: number;
          changeGivenCents?: number;
        };
        unlockedWholesaleBenefit?: { tier: string; discountPercent: number } | null;
      }>("/api/pos/sales", {
        method: "POST",
        body: JSON.stringify({
          idempotencyKey: crypto.randomUUID(),
          lines: cart.map((i) =>
            i.kind === "ESSENCE"
              ? {
                productId: null,
                quantity: i.quantity,
                serviceMode: i.serviceMode,
                customVolumeMl: i.volumeMl,
                essenceMaterialId: i.essence?.id,
                essenceGrams: i.essenceGrams,
                perfumolGrams: i.perfumolGrams,
                containerMaterialId: i.container?.id ?? null,
                unitPriceCents: i.unitPriceCents,
                itemLabel: i.label,
              }
              : (() => {
                const conc = i.concentration ?? defaultConcentrationForName(i.label);
                const unitPriceCents = getOfficialPriceCents(conc, i.volumeMl, i.serviceMode === "REFILL");
                return {
                  productId: i.product?.id,
                  quantity: i.quantity,
                  serviceMode: i.serviceMode,
                  customVolumeMl: i.volumeMl,
                  unitPriceCents,
                  itemLabel: `${i.label} (${conc === "ELIXIR" ? "Elixir" : "Perfume"} ${i.volumeMl} ml)`,
                };
              })(),
          ),
          loyaltyQrToken: activeCard?.qrToken ?? null,
          pointsToRedeem,
          applyWholesaleBenefit: applyWholesale,
          manualDiscountCents: cartSummary.manualDiscountCents,
          includeVat,
          paymentMethod,
          cashReceivedCents: receivedCents,
        }),
      });

      const extra = res.unlockedWholesaleBenefit
        ? ` ¡Nivel ${res.unlockedWholesaleBenefit.tier} desbloqueado (${res.unlockedWholesaleBenefit.discountPercent}%)!`
        : res.sale.pointsEarned > 0
          ? ` (+${res.sale.pointsEarned} pts acreditados)`
          : res.sale.customerName
            ? ` (compra sumada a ${res.sale.customerName})`
            : "";

      setNotice(`Venta #${res.sale.receiptNumber} cobrada por ${formatMxn(res.sale.totalCents)}.${extra}`);
      setLastReceipt({
        receiptNumber: res.sale.receiptNumber,
        createdAt: res.sale.createdAt ?? new Date().toISOString(),
        paymentMethod: res.sale.paymentMethod ?? paymentMethod,
        subtotalCents: res.sale.subtotalCents ?? cartSummary.subtotal,
        discountCents: res.sale.discountCents ?? cartSummary.discount,
        taxCents: res.sale.taxCents ?? cartSummary.vatCents,
        totalCents: res.sale.totalCents,
        cashReceivedCents: res.sale.cashReceivedCents ?? receivedCents,
        changeGivenCents: res.sale.changeGivenCents ?? Math.max(0, receivedCents - res.sale.totalCents),
        customerName: res.sale.customerName ?? activeCard?.customer.fullName ?? null,
        customerPhone: activeCard?.customer.phone ?? "",
        pointsEarned: res.sale.pointsEarned ?? 0,
        newPointsBalance: res.sale.newPointsBalance ?? 0,
        newLifetimeSpendCents: res.sale.newLifetimeSpendCents ?? 0,
        items: snapshotItems,
      });
      setReceiptPhone(activeCard?.customer.phone ?? "");
      setCheckoutOpen(false);
      setMobileCartOpen(false);
      setCart([]);
      setActiveCard(null);
      setPointsToRedeem(0);
      setDiscountValue(0);
      setIncludeVat(false);
      setCashReceivedInput("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo completar la venta.");
    } finally {
      setCharging(false);
    }
  }

  async function saveMaterialQuantity(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingMaterial) return;
    try {
      const res = await apiJson<{ stockOnHand: number; changedBy: string }>(
        `/api/raw-materials/${editingMaterial.id}/set-stock`,
        {
          method: "POST",
          body: JSON.stringify({ newStock: Number(newMaterialQty), note: materialReason }),
        },
      );
      setEditingMaterial(null);
      setMaterialReason("");
      setNotice(`Cantidad de ${editingMaterial.name} actualizada a ${res.stockOnHand} (registrado por ${res.changedBy}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo actualizar la cantidad.");
    }
  }

  async function assignProductBarcodes(ids: string[]) {
    if (!ids.length) return;
    setError("");
    try {
      const res = await apiJson<{ products: Product[] }>("/api/admin/barcodes", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      const labels = res.products.map((p) => ({
        title: p.name,
        subtitle: `${p.brand} · ${p.presentation}`,
        code: p.barcode ?? "",
        isEan13: true,
      }));
      setPrintLabels(labels);
      setSelectedPrintCodes(labels.map((l) => l.code));
      setSelectedProdIds([]);
      setNotice(`Se asignaron ${res.products.length} código(s) de barras.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron asignar los códigos.");
    }
  }

  async function assignMaterialBarcodes(ids: string[]) {
    if (!ids.length) return;
    setError("");
    try {
      const res = await apiJson<{ materials: RawMaterial[] }>("/api/raw-materials/barcodes", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      const labels = res.materials.map((m) => ({
        title: m.name,
        subtitle: `${materialTypeLabel(m.materialType)}`,
        code: m.barcode ?? m.internalCode,
        isEan13: false,
      }));
      setPrintLabels(labels);
      setSelectedPrintCodes(labels.map((l) => l.code));
      setSelectedMatIds([]);
      setNotice(`Se asignaron ${res.materials.length} código(s) a esencias e insumos.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron asignar los códigos.");
    }
  }

  const [loginBgIdx, setLoginBgIdx] = useState(0);
  useEffect(() => {
    if (user) return;
    const t = window.setInterval(() => setLoginBgIdx((i) => (i + 1) % 4), 4500);
    return () => window.clearInterval(t);
  }, [user]);

  const urlParams = new URLSearchParams(window.location.search);
  const publicQrParam = urlParams.get("card");
  if (publicQrParam) {
    return <PublicQrCardView qrToken={publicQrParam} />;
  }
  if (urlParams.get("tienda") === "1") {
    return <LuxuryStoreHero standalone />;
  }

  if (loading) return <div className="login-wrapper"><p>Cargando sistema de perfumería…</p></div>;

  if (!user) {
    const loginImages = [
      "/images/story-1-hero.png",
      "/images/story-2-essence.png",
      "/images/story-3-maceration.png",
      "/images/story-4-bottle.png",
    ];
    return (
      <div className="luxury-login-wrap">
        {loginImages.map((src, idx) => (
          <div
            key={src}
            className={`login-bg-slide ${idx === loginBgIdx ? "active" : ""}`}
            style={{ backgroundImage: `url(${src})` }}
            aria-hidden="true"
          />
        ))}
        <div className="login-bg-overlay" aria-hidden="true" />

        <div className="luxury-login-card">
          <div className="luxury-login-header">
            <img
              src="/images/logo-perfumaria.png"
              alt="Perfu María"
              style={{
                width: 68,
                height: 68,
                borderRadius: "50%",
                objectFit: "cover",
                border: "2.5px solid var(--gold)",
                boxShadow: "0 6px 20px rgba(0,0,0,0.45)",
                marginBottom: 8,
              }}
            />
            <p className="eyebrow" style={{ color: "#e6c982", margin: "0 0 2px" }}>ALTA PERFUMERÍA</p>
            <h1 style={{ color: "#ffffff", fontSize: "1.55rem", letterSpacing: "0.06em" }}>Perfu María</h1>
            <small style={{ color: "rgba(250,245,236,0.75)", fontSize: "0.8rem" }}>Acceso al sistema de sucursal</small>
          </div>

          <div style={{ padding: "22px 24px 24px" }}>
            {error && <div className="alert alert-error" style={{ marginBottom: 12 }}>{error}</div>}
            <form className="form-grid" onSubmit={handleLogin}>
              <label>
                Correo electrónico
                <input name="email" type="email" required autoComplete="username" placeholder="usuario@perfumaria.com" />
              </label>
              <label>
                Contraseña
                <input name="password" type="password" required autoComplete="current-password" placeholder="••••••••" />
              </label>
              <button
                className="btn btn-gold"
                type="submit"
                style={{ padding: "11px 16px", fontSize: "0.96rem", fontWeight: 700, letterSpacing: "0.04em", marginTop: 4 }}
              >
                Entrar al sistema
              </button>
            </form>
            <div style={{ textAlign: "center", marginTop: 14 }}>
              <a
                href="/?tienda=1"
                style={{ fontSize: "0.82rem", color: "var(--accent)", textDecoration: "none", fontWeight: 600 }}
              >
                Ver tienda en línea →
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const hasOpenRegister = Boolean(registerSummary.current);
  const canEditStock = ["ADMIN", "MANAGER", "WAREHOUSE", "FORMULATOR"].includes(user.role);

  const brands = Array.from(new Set(products.map((p) => p.brand))).sort();

  const visibleProducts = products.filter((p) => {
    if (brandFilter !== "ALL" && p.brand !== brandFilter) return false;
    const q = manualSearch.trim().toLowerCase();
    const matchesSearch = !q || [p.name, p.brand, p.fragrance, p.sku, p.barcode ?? ""].some((v) => v.toLowerCase().includes(q));
    if (!matchesSearch) return false;
    if (!onlyInStock) return true;
    const defaultMl = p.formulas?.[0]?.baseVolumeMl ?? p.volumeMl ?? 100;
    const availBottle = getAvailableUnits(p, "WITH_CONTAINER", defaultMl, materials);
    const availRefill = p.allowsRefill ? getAvailableUnits(p, "REFILL", defaultMl, materials) : 0;
    return availBottle > 0 || availRefill > 0;
  });

  const pendingMaterials = materials.filter((m) => !m.barcode);

  return (
    <div className="app-shell">
      {mobileMenuOpen && <div className="sidebar-backdrop" onClick={() => setMobileMenuOpen(false)} />}
      <aside className={`sidebar ${mobileMenuOpen ? "is-open" : ""}`}>
        <div className="brand" style={{ justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <img src="/images/logo-perfumaria.png" alt="PerfuMaría" style={{ width: 38, height: 38, borderRadius: "50%", objectFit: "cover", border: "1.5px solid var(--gold)" }} />
            <span>Perfu María</span>
          </div>
          <button type="button" className="mobile-close-btn" onClick={() => setMobileMenuOpen(false)} aria-label="Cerrar menú">✕</button>
        </div>
        <nav className="nav-list">
          <small style={{ color: "#9c8b75", fontSize: "0.68rem", letterSpacing: "0.14em", padding: "6px 12px 2px" }}>VENDER (POS)</small>
          {([
            ["pos", "🛍️ Caja (POS)"],
            ["sales", "🧾 Ventas"],
            ["returns", "↩️ Devoluciones"],
            ["cashcut", "💵 Corte y Arqueo"],
            ["loyalty", "💳 Clientes y Lealtad"],
          ] as Array<[Tab, string]>).map(([id, label]) => (
            <button key={id} className={`nav-btn ${tab === id ? "active" : ""}`} onClick={() => { setTab(id); setMobileMenuOpen(false); }}>
              <span>{label}</span>
            </button>
          ))}

          {user.role !== "CASHIER" && (
            <>
              <small style={{ color: "#9c8b75", fontSize: "0.68rem", letterSpacing: "0.14em", padding: "12px 12px 2px" }}>INVENTARIO Y FÓRMULAS</small>
              {([
                ["products", "🧴 Productos y Precios"],
                ["materials", "🧪 Inventario y Recetas"],
                ["barcodes", "🏷️ Códigos de barras"],
              ] as Array<[Tab, string]>).map(([id, label]) => (
                <button key={id} className={`nav-btn ${tab === id ? "active" : ""}`} onClick={() => { setTab(id); setMobileMenuOpen(false); }}>
                  <span>{label}</span>
                </button>
              ))}
            </>
          )}

          <small style={{ color: "#9c8b75", fontSize: "0.68rem", letterSpacing: "0.14em", padding: "12px 12px 2px" }}>TIENDA Y DIRECCIÓN</small>
          {([
            ...(user.role !== "CASHIER" ? ([["dashboard", "📊 Panel de Dirección"]] as Array<[Tab, string]>) : []),
            ...(user.role === "ADMIN" ? ([["users", "👥 Usuarios y Roles"]] as Array<[Tab, string]>) : []),
            ["store", "🌐 Tienda en línea"],
          ] as Array<[Tab, string]>).map(([id, label]) => (
            <button key={id} className={`nav-btn ${tab === id ? "active" : ""}`} onClick={() => { setTab(id); setMobileMenuOpen(false); }}>
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <strong>{user.name}</strong>
          <span style={{ color: "#b59148" }}>{roleLabel(user.role)}</span>
          <button
            className="btn"
            onClick={() => {
              window.location.href = `${window.location.pathname}?r=${Date.now()}`;
            }}
          >
            🔄 Recargar app
          </button>
          <button className="btn" onClick={() => setShowHelp((v) => !v)}>Ayuda rápida</button>
          <button className="btn" onClick={handleLogout}>Salir</button>
        </div>
      </aside>

      <main className={`main-area ${tab === "pos" ? "pos-active" : ""}`}>
        <header className="topbar">
          <div className="topbar-left" style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú"
            >
              ☰
            </button>
            <div style={{ minWidth: 0 }}>
              <p className="eyebrow">PERFU MARÍA</p>
              <h1>
              {tab === "pos" && "Caja (POS)"}
              {tab === "sales" && "Historial de Ventas"}
              {tab === "returns" && "Devoluciones de Clientes"}
              {tab === "cashcut" && "Corte de caja y Arqueo"}
              {tab === "products" && "Productos y Precios"}
              {tab === "materials" && "Inventario de Esencias, Perfumes y Recetas"}
              {tab === "barcodes" && "Códigos de barras y Etiquetas"}
              {tab === "loyalty" && "Tarjetas de Lealtad y Mayoristas"}
              {tab === "store" && "Tienda en línea"}
              {tab === "dashboard" && "Panel de Dirección"}
              {tab === "users" && "Usuarios y Roles"}
            </h1>
            </div>
          </div>
          <div className="topbar-right" style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: "auto" }}>
            <button
              className={`pill ${hasOpenRegister ? "pill-refill" : ""}`}
              style={{ cursor: "pointer" }}
              onClick={() => setTab("cashcut")}
            >
              {hasOpenRegister ? `Caja abierta · ${registerSummary.current?.openedByName}` : "Caja cerrada · Abrir turno"}
            </button>
            {tab === "pos" && (
              <button
                type="button"
                className="btn btn-primary mobile-cart-btn"
                onClick={() => setMobileCartOpen(true)}
                aria-label="Abrir orden de venta"
              >
                🛒 {cart.reduce((s, i) => s + i.quantity, 0)}
              </button>
            )}
          </div>
        </header>

        {(error || notice) && (
          <div className="toast-stack" aria-live="polite">
            {error && (
              <div className="toast-popup toast-error" role="alert">
                <span>⚠️ {error}</span>
                <button type="button" onClick={() => setError("")} aria-label="Cerrar">✕</button>
              </div>
            )}
            {notice && (
              <div className="toast-popup toast-success" role="status">
                <span>✓ {notice}</span>
                <button type="button" onClick={() => setNotice("")} aria-label="Cerrar">✕</button>
              </div>
            )}
          </div>
        )}

        {cameraMode && (
          <CameraScannerModal
            mode={cameraMode}
            onDetected={(code) => {
              setCameraMode(null);
              void processScannedCode(code);
            }}
            onClose={() => setCameraMode(null)}
          />
        )}

        {checkoutOpen && (
          <div className="modal-backdrop" onClick={() => !charging && setCheckoutOpen(false)}>
            <div className="modal-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <h2 style={{ color: "var(--accent)" }}>Cobrar venta</h2>
                <button type="button" className="btn" onClick={() => setCheckoutOpen(false)} disabled={charging}>Cancelar</button>
              </div>
              <div style={{ padding: 12, borderRadius: 10, background: "var(--surface-alt)", border: "1px solid var(--border)", marginBottom: 14, textAlign: "center" }}>
                <small style={{ color: "var(--ink-muted)" }}>TOTAL A COBRAR</small>
                <div style={{ fontSize: "1.9rem", fontWeight: 700, color: "var(--ink)" }}>{formatMxn(cartSummary.total)}</div>
                {activeCard && (
                  <small style={{ color: "var(--success)", display: "block", marginTop: 4 }}>
                    Cliente: <strong>{activeCard.customer.fullName}</strong> ({activeCard.cardType === "WHOLESALE" ? "Mayorista" : "Cliente frecuente"})
                  </small>
                )}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginBottom: 14 }}>
                {([
                  ["CASH", "Efectivo"],
                  ["CARD", "Tarjeta"],
                  ["TRANSFER", "Transferencia"],
                ] as const).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    className={`btn ${paymentMethod === m ? "btn-primary" : ""}`}
                    onClick={() => setPaymentMethod(m)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {paymentMethod === "CASH" && (() => {
                const recCents = Math.round((Number(cashReceivedInput) || 0) * 100);
                const changeCents = Math.max(0, recCents - cartSummary.total);
                return (
                  <div style={{ display: "grid", gap: 10, marginBottom: 14 }}>
                    <label style={{ display: "grid", gap: 4, fontSize: "0.86rem", fontWeight: 600 }}>
                      Efectivo recibido ($)
                      <input
                        type="number"
                        step="0.50"
                        min={0}
                        value={cashReceivedInput}
                        onChange={(e) => setCashReceivedInput(e.target.value)}
                        style={{ padding: "10px 12px", fontSize: "1.1rem", fontWeight: 700 }}
                        autoFocus
                      />
                    </label>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button type="button" className="discount-chip" onClick={() => setCashReceivedInput((cartSummary.total / 100).toFixed(2))}>Exacto</button>
                      {[100, 200, 500, 1000, 2000].map((bill) => (
                        <button key={bill} type="button" className="discount-chip" onClick={() => setCashReceivedInput(String(bill))}>
                          ${bill}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 12px", borderRadius: 8, background: "#e8f5ee", color: "var(--success)", fontWeight: 700 }}>
                      <span>Cambio a entregar</span>
                      <span>{formatMxn(changeCents)}</span>
                    </div>
                  </div>
                );
              })()}

              <button
                type="button"
                className="btn btn-indigo"
                style={{ width: "100%", padding: "13px 16px", fontSize: "1rem" }}
                disabled={charging}
                onClick={completeSale}
              >
                {charging ? "Procesando venta…" : "Confirmar cobro y emitir ticket"}
              </button>
            </div>
          </div>
        )}

        {lastReceipt && (() => {
          const pmLabel =
            lastReceipt.paymentMethod === "CASH"
              ? "Efectivo"
              : lastReceipt.paymentMethod === "CARD"
                ? "Tarjeta"
                : "Transferencia";
          const buildWhatsappUrl = () => {
            const digits = receiptPhone.replace(/\D+/g, "");
            const waPhone = digits.length === 10 ? `52${digits}` : digits;
            const linesTxt = lastReceipt.items
              .map((it) => `• ${it.quantity}× ${it.label} (${it.volumeMl} ml) — ${formatMxn(it.lineTotalCents)}`)
              .join("\n");
            const loyaltyLine = lastReceipt.customerName
              ? lastReceipt.pointsEarned > 0
                ? `\n⭐ Cliente: ${lastReceipt.customerName}\n+${lastReceipt.pointsEarned} pts · Saldo: ${lastReceipt.newPointsBalance} pts`
                : `\n👑 Cliente: ${lastReceipt.customerName}\nAcumulado: ${formatMxn(lastReceipt.newLifetimeSpendCents)}`
              : "";
            const text =
              `✨ *PERFU MARÍA* ✨\n` +
              `Comprobante de compra *#${lastReceipt.receiptNumber}*\n` +
              `Fecha: ${new Date(lastReceipt.createdAt).toLocaleString("es-MX")}\n\n` +
              `${linesTxt}\n\n` +
              `Subtotal: ${formatMxn(lastReceipt.subtotalCents)}\n` +
              (lastReceipt.discountCents > 0 ? `Descuento: -${formatMxn(lastReceipt.discountCents)}\n` : "") +
              (lastReceipt.taxCents > 0 ? `IVA (16%): ${formatMxn(lastReceipt.taxCents)}\n` : "") +
              `*TOTAL: ${formatMxn(lastReceipt.totalCents)}*\n` +
              `Método de pago: ${pmLabel}` +
              (lastReceipt.changeGivenCents > 0 ? ` (Cambio: ${formatMxn(lastReceipt.changeGivenCents)})` : "") +
              `${loyaltyLine}\n\n` +
              `Gracias por elegir tu aroma con *Perfu María* 🌹`;
            return waPhone
              ? `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`
              : `https://wa.me/?text=${encodeURIComponent(text)}`;
          };

          return (
            <div className="modal-backdrop" onClick={() => setLastReceipt(null)}>
              <div
                className="modal-dialog"
                onClick={(e) => e.stopPropagation()}
                style={{ maxWidth: 420, padding: 0, overflow: "hidden", border: "1.5px solid var(--gold)", background: "#fcfaf6" }}
              >
                <div
                  style={{
                    background: "linear-gradient(135deg, #220d16 0%, #6d1b2f 55%, #1d1522 100%)",
                    color: "#faf5ec",
                    padding: "20px 18px 16px",
                    textAlign: "center",
                    borderBottom: "3px solid var(--gold)",
                  }}
                >
                  <img
                    src="/images/logo-perfumaria.png"
                    alt="Perfu María"
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: "50%",
                      objectFit: "cover",
                      border: "2.5px solid var(--gold)",
                      boxShadow: "0 4px 16px rgba(0,0,0,0.35)",
                      marginBottom: 8,
                    }}
                  />
                  <h2 style={{ fontSize: "1.35rem", letterSpacing: "0.08em", color: "#fff" }}>PERFU MARÍA</h2>
                  <div style={{ fontSize: "0.7rem", letterSpacing: "0.18em", color: "#e6c982", marginTop: 2 }}>
                    ALTA PERFUMERÍA · COMPROBANTE DE COMPRA
                  </div>
                  <div style={{ marginTop: 10, display: "inline-flex", alignItems: "center", gap: 8, padding: "4px 12px", borderRadius: 999, background: "rgba(255,255,255,0.12)", border: "1px solid rgba(230,201,130,0.45)", fontSize: "0.78rem" }}>
                    <strong>Ticket #{lastReceipt.receiptNumber}</strong>
                    <span>·</span>
                    <span>{new Date(lastReceipt.createdAt).toLocaleString("es-MX")}</span>
                  </div>
                </div>

                <div style={{ padding: "16px 18px" }}>
                  <div style={{ display: "grid", gap: 8, fontSize: "0.86rem", marginBottom: 12 }}>
                    {lastReceipt.items.map((it, idx) => (
                      <div key={idx} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, paddingBottom: 6, borderBottom: "1px dashed #e6dccb" }}>
                        <span>
                          <strong style={{ color: "var(--accent)" }}>{it.quantity}×</strong> {it.label}{" "}
                          <small style={{ color: "var(--ink-muted)" }}>({it.volumeMl} ml)</small>
                        </span>
                        <strong style={{ whiteSpace: "nowrap" }}>{formatMxn(it.lineTotalCents)}</strong>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: "grid", gap: 5, fontSize: "0.88rem", padding: "10px 12px", borderRadius: 10, background: "#f5efe4", border: "1px solid var(--border)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "var(--ink-muted)" }}>Subtotal</span>
                      <span>{formatMxn(lastReceipt.subtotalCents)}</span>
                    </div>
                    {lastReceipt.discountCents > 0 && (
                      <div style={{ display: "flex", justifyContent: "space-between", color: "var(--success)", fontWeight: 600 }}>
                        <span>Descuento</span>
                        <span>−{formatMxn(lastReceipt.discountCents)}</span>
                      </div>
                    )}
                    {lastReceipt.taxCents > 0 && (
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span style={{ color: "var(--ink-muted)" }}>IVA (16%)</span>
                        <span>{formatMxn(lastReceipt.taxCents)}</span>
                      </div>
                    )}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderTop: "1.5px solid var(--gold)", paddingTop: 8, marginTop: 4 }}>
                      <strong style={{ color: "var(--accent)", letterSpacing: "0.05em" }}>TOTAL PAGADO</strong>
                      <strong style={{ fontSize: "1.3rem", color: "var(--ink)" }}>{formatMxn(lastReceipt.totalCents)}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", color: "var(--ink-muted)", fontSize: "0.78rem" }}>
                      <span>Método: <strong>{pmLabel}</strong></span>
                      {lastReceipt.changeGivenCents > 0 && <span>Cambio: <strong>{formatMxn(lastReceipt.changeGivenCents)}</strong></span>}
                    </div>
                  </div>

                  {lastReceipt.customerName && (
                    <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 10, background: "linear-gradient(135deg, #fbf4e3, #f3e4be)", border: "1px solid #d9b86c", fontSize: "0.84rem", textAlign: "center" }}>
                      <div style={{ fontWeight: 700, color: "#5c4010" }}>{lastReceipt.customerName}</div>
                      {lastReceipt.pointsEarned > 0
                        ? <div>+{lastReceipt.pointsEarned} pts acreditados · Saldo actual: <strong>{lastReceipt.newPointsBalance} pts</strong></div>
                        : <div>Acumulado actualizado: <strong>{formatMxn(lastReceipt.newLifetimeSpendCents)}</strong></div>}
                    </div>
                  )}

                  <p style={{ textAlign: "center", fontSize: "0.76rem", color: "var(--ink-muted)", margin: "12px 0 0", fontStyle: "italic" }}>
                    Gracias por elegir tu aroma con Perfu María ✨
                  </p>

                  <div className="no-print" style={{ marginTop: 14, display: "grid", gap: 8 }}>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        value={receiptPhone}
                        onChange={(e) => setReceiptPhone(e.target.value)}
                        placeholder="WhatsApp del cliente (10 dígitos)…"
                        style={{ flex: 1, padding: "8px 10px", fontSize: "0.84rem", borderRadius: 8, border: "1px solid var(--border)" }}
                      />
                      <button
                        type="button"
                        className="btn-whatsapp"
                        style={{ whiteSpace: "nowrap", border: 0, cursor: "pointer" }}
                        onClick={async () => {
                          const msg = await sendReceiptPdfViaWhatsApp(lastReceipt, receiptPhone);
                          setNotice(msg);
                        }}
                      >
                        Enviar PDF WhatsApp
                      </button>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ flex: 1 }}
                        onClick={async () => {
                          await downloadAndOpenReceiptPdf(lastReceipt);
                          setNotice(`Ticket #${lastReceipt.receiptNumber} descargado en PDF.`);
                        }}
                      >
                        Imprimir / Descargar PDF
                      </button>
                      <button type="button" className="btn" onClick={() => setLastReceipt(null)}>
                        Cerrar
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {showHelp && (
          <div className="modal-backdrop" onClick={() => setShowHelp(false)}>
            <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <h2>Guía rápida de uso</h2>
                <button className="btn" onClick={() => setShowHelp(false)}>Cerrar</button>
              </div>
              <ol style={{ margin: 0, paddingLeft: 20, fontSize: "0.92rem", lineHeight: 1.7 }}>
                <li><strong>Abrir caja:</strong> entra a <em>Corte y Arqueo</em> e ingresa tu efectivo inicial antes de cobrar.</li>
                <li><strong>Vender:</strong> en <em>Caja y Ventas</em> escanea un código o elige un perfume, selecciona método de pago y da clic en <em>Cobrar</em>.</li>
                <li><strong>Inventario y etiquetas:</strong> en <em>Inventario y Recetas</em> puedes editar cantidades (siempre guarda quién lo hizo) y en <em>Códigos de barras</em> imprimir etiquetas.</li>
                <li><strong>Cierre y reportes PDF:</strong> al final del turno haz el arqueo en <em>Corte y Arqueo</em> y genera tus reportes en PDF o respaldo desde <em>Panel de Dirección</em>.</li>
              </ol>
            </div>
          </div>
        )}

        {/* ==================== CAJA Y VENTAS ==================== */}
        {tab === "pos" && (
          <>
            {mobileCartOpen && <div className="sidebar-backdrop" onClick={() => setMobileCartOpen(false)} />}
            <section className="pos-grid">
              <div className="card pos-catalog-card">
                <div className="scanner-bar" style={{ padding: "10px 12px", marginBottom: 12 }}>
                  <form className="scanner-input-wrap" onSubmit={handleScanSubmit}>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input
                        ref={scannerRef}
                        value={scannerValue}
                        onChange={(e) => setScannerValue(e.target.value)}
                        placeholder="Escanea código de barras…"
                        autoComplete="off"
                      />
                      <button
                        type="button"
                        className="btn btn-gold"
                        title="Escanear código de barras con cámara"
                        aria-label="Escanear código de barras"
                        style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "9px 12px" }}
                        onClick={() => setCameraMode("BARCODE")}
                      >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 7V5a2 2 0 0 1 2-2h2" />
                          <path d="M17 3h2a2 2 0 0 1 2 2v2" />
                          <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
                          <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                          <path d="M7 8v8" />
                          <path d="M10 8v8" />
                          <path d="M14 8v8" />
                          <path d="M17 8v8" />
                        </svg>
                      </button>
                    </div>
                  </form>
                  <div className="search-input-wrap">
                    <input
                      value={manualSearch}
                      onChange={(e) => setManualSearch(e.target.value)}
                      placeholder="🔍 Buscar perfume, marca o aroma…"
                    />
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span className="btn btn-primary" style={{ cursor: "default" }}>
                      Perfumes ({visibleProducts.length})
                    </span>
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.84rem", cursor: "pointer" }}>
                    <input type="checkbox" checked={onlyInStock} onChange={(e) => setOnlyInStock(e.target.checked)} />
                    Mostrar solo con existencia
                  </label>
                </div>

                {posView === "ready" && brands.length > 1 && (
                  <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 8, marginBottom: 8 }}>
                    <button
                      type="button"
                      className={`discount-chip ${brandFilter === "ALL" ? "active" : ""}`}
                      onClick={() => setBrandFilter("ALL")}
                    >
                      Todos ({products.length})
                    </button>
                    {brands.map((b) => (
                      <button
                        key={b}
                        type="button"
                        className={`discount-chip ${brandFilter === b ? "active" : ""}`}
                        style={{ whiteSpace: "nowrap" }}
                        onClick={() => setBrandFilter(b)}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                )}

                {posView === "essence" ? (
                  <EssenceBuilderPos
                    materials={materials}
                    searchQuery={manualSearch}
                    onAddSelection={addDirectEssenceToCart}
                  />
                ) : visibleProducts.length === 0 ? (
                  <p style={{ color: "var(--ink-muted)" }}>No hay perfumes con existencia disponible para esta búsqueda.</p>
                ) : (
                  <div className="catalog-cards">
                    {visibleProducts.map((product) => {
                      const formula = product.formulas?.[0];
                      const defaultMl = formula?.baseVolumeMl ?? product.volumeMl ?? 100;
                      const availBottle = getAvailableUnits(product, "WITH_CONTAINER", defaultMl, materials);
                      const availRefill = product.allowsRefill ? getAvailableUnits(product, "REFILL", defaultMl, materials) : 0;

                      return (
                        <article
                          className="perfume-card"
                          key={product.id}
                          onClick={() => {
                            if (availBottle > 0) addToCart(product, "WITH_CONTAINER");
                          }}
                          style={{ cursor: availBottle > 0 ? "pointer" : "not-allowed", opacity: availBottle > 0 ? 1 : 0.65 }}
                          title={availBottle > 0 ? "Toca para agregar a la orden de venta" : "Sin existencia"}
                        >
                          {product.imageUrl ? (
                            <div className="perfume-photo-box">
                              <img src={product.imageUrl} alt={product.name} />
                            </div>
                          ) : (
                            <div className="perfume-monogram">
                              <strong style={{ fontSize: "1.3rem" }}>{product.brand.slice(0, 1)}</strong>
                              <span>{product.presentation}</span>
                            </div>
                          )}
                          <div>
                            <small style={{ color: "var(--ink-muted)" }}>{product.brand} · {product.fragrance}</small>
                            <h3 style={{ fontSize: "1rem", marginTop: 2 }}>{product.name}</h3>
                            <div style={{ marginTop: 6, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              {availBottle > 0 ? (
                                <span className="pill pill-refill">{availBottle} disponible(s)</span>
                              ) : (
                                <span className="pill" style={{ background: "#fbeae8", color: "var(--danger)", borderColor: "#f0c2bd" }}>
                                  Agotado
                                </span>
                              )}
                            </div>
                            {formula && (
                              <small style={{ color: "var(--gold-dark)", display: "block", marginTop: 6 }}>
                                Preparado al momento ({formula.baseVolumeMl} ml)
                              </small>
                            )}
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: "auto" }}>
                            <strong style={{ color: "var(--accent)", fontSize: "1.05rem" }}>{formatMxn(product.priceCents)}</strong>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>

              <aside className={`card cart-panel ${mobileCartOpen ? "is-open" : ""}`}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, paddingBottom: 10, borderBottom: "1px solid var(--border)" }}>
                  <div>
                    <h2 style={{ fontSize: "1.05rem", letterSpacing: "0.04em", color: "var(--accent)" }}>ORDEN DE VENTA</h2>
                    <small style={{ color: "var(--ink-muted)", fontStyle: "italic" }}>Pedido en mostrador & caja</small>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span className="pill">{cart.reduce((s, i) => s + i.quantity, 0)} art.</span>
                    {cart.length > 0 && (
                      <>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: "5px 9px", fontSize: "0.78rem" }}
                          onClick={() => {
                            const label = activeCard?.customer.fullName || `Orden #${parkedOrders.length + 1}`;
                            setParkedOrders((prev) => [...prev, { id: crypto.randomUUID(), label, cart, card: activeCard }]);
                            setCart([]);
                            setActiveCard(null);
                            setNotice(`Orden "${label}" puesta en espera.`);
                          }}
                        >
                          Pausar
                        </button>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: "5px 9px", fontSize: "0.78rem", color: "var(--danger)" }}
                          onClick={() => {
                            setCart([]);
                            setDiscountValue(0);
                            setIncludeVat(false);
                          }}
                        >
                          Vaciar
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="mobile-close-btn"
                      style={{ color: "var(--ink)", borderColor: "var(--border)" }}
                      onClick={() => setMobileCartOpen(false)}
                      aria-label="Cerrar orden"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                {parkedOrders.length > 0 && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "6px 8px", borderRadius: 8, background: "var(--surface-alt)", border: "1px solid var(--border)" }}>
                    <small style={{ color: "var(--ink-muted)", alignSelf: "center" }}>En espera:</small>
                    {parkedOrders.map((po) => (
                      <button
                        key={po.id}
                        type="button"
                        className="discount-chip"
                        onClick={() => {
                          setCart(po.cart);
                          setActiveCard(po.card);
                          setParkedOrders((prev) => prev.filter((x) => x.id !== po.id));
                          setNotice(`Orden "${po.label}" retomada.`);
                        }}
                      >
                        ▶ {po.label} ({po.cart.reduce((s, i) => s + i.quantity, 0)})
                      </button>
                    ))}
                  </div>
                )}

                <form
                  style={{ display: "flex", gap: 6 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const q = loyaltyQuickInput.trim();
                    if (!q) return;
                    const lower = q.toLowerCase();
                    const found = customers.find(
                      (c) =>
                        c.loyaltyCard?.qrToken.toLowerCase() === lower ||
                        c.phone.replace(/\D+/g, "").includes(q.replace(/\D+/g, "") || "___") ||
                        c.fullName.toLowerCase().includes(lower),
                    );
                    if (found?.loyaltyCard?.qrToken) {
                      void processScannedCode(found.loyaltyCard.qrToken);
                    } else {
                      void processScannedCode(q);
                    }
                    setLoyaltyQuickInput("");
                  }}
                >
                  <input
                    value={loyaltyQuickInput}
                    onChange={(e) => setLoyaltyQuickInput(e.target.value)}
                    placeholder="Cliente lealtad: QR, teléfono o nombre…"
                    style={{ fontSize: "0.84rem", padding: "8px 10px" }}
                  />
                  <button
                    type="button"
                    className="btn btn-indigo"
                    title="Escanear QR de cliente"
                    aria-label="Escanear QR de cliente"
                    style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "8px 11px" }}
                    onClick={() => setCameraMode("QR")}
                  >
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="7" height="7" rx="1" />
                      <rect x="14" y="3" width="7" height="7" rx="1" />
                      <rect x="3" y="14" width="7" height="7" rx="1" />
                      <path d="M14 14h3v3h-3z" />
                      <path d="M20 14v3h-1" />
                      <path d="M14 20h3" />
                      <path d="M20 20h1" />
                    </svg>
                  </button>
                </form>

                {activeCard && (
                  <div style={{ padding: 10, borderRadius: 10, background: "#f8f0dc", border: "1px solid #e4cfa0", fontSize: "0.85rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <div>
                        <strong>{activeCard.customer.fullName}</strong>{" "}
                        <span className={`pill ${activeCard.cardType === "WHOLESALE" ? "pill-wholesale" : "pill-refill"}`}>
                          {activeCard.cardType === "WHOLESALE" ? "Mayorista" : "Cliente frecuente"}
                        </span>
                      </div>
                      <button type="button" className="btn" style={{ padding: "2px 6px", fontSize: "0.75rem" }} onClick={() => setActiveCard(null)}>Quitar</button>
                    </div>
                    {activeCard.cardType === "RETAIL" ? (
                      <div style={{ marginTop: 6 }}>
                        <span>Puntos disponibles: <strong>{activeCard.customer.pointsBalance} pts</strong></span>
                        <label style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
                          Usar puntos:
                          <input
                            type="number"
                            min={0}
                            max={activeCard.customer.pointsBalance}
                            value={pointsToRedeem}
                            onChange={(e) => setPointsToRedeem(Number(e.target.value))}
                            style={{ width: 70, padding: 4 }}
                          />
                        </label>
                      </div>
                    ) : (
                      <div style={{ marginTop: 6 }}>
                        <span>Compras acumuladas: <strong>{formatMxn(activeCard.customer.lifetimeSpendCents)}</strong></span>
                        {cartSummary.availBenefit ? (
                          <label style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
                            <input type="checkbox" checked={applyWholesale} onChange={(e) => setApplyWholesale(e.target.checked)} />
                            Aplicar {cartSummary.availBenefit.discountPercent}% ({cartSummary.availBenefit.tier?.name})
                          </label>
                        ) : (
                          <small style={{ display: "block" }}>Sin descuento disponible para esta compra.</small>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="order-lines-scroll">
                  {cart.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "56px 16px", color: "var(--ink-muted)" }}>
                      <div style={{ width: 52, height: 52, margin: "0 auto 12px", borderRadius: 14, border: "1.5px dashed var(--border)", display: "grid", placeItems: "center", fontSize: "1.4rem", color: "var(--accent)" }}>
                        ✦
                      </div>
                      <strong style={{ display: "block", color: "var(--ink)", marginBottom: 4 }}>Orden de venta vacía</strong>
                      <small>Toca un perfume del catálogo o escanea un código para agregarlo a la orden.</small>
                    </div>
                  ) : (
                    cart.map((item) => {
                      const conc = item.concentration ?? defaultConcentrationForName(item.label);
                      const lineUnitCents =
                        item.kind === "ESSENCE"
                          ? (item.unitPriceCents ?? 0)
                          : getOfficialPriceCents(conc, item.volumeMl, item.serviceMode === "REFILL");
                      const allowedVols = getVolumesForConcentration(conc);

                      return (
                        <div className="cart-line" key={item.key}>
                          <div className="cart-line-top">
                            <div>
                              <strong style={{ fontSize: "0.92rem" }}>{item.label}</strong>
                              <div style={{ fontSize: "0.8rem", color: "var(--accent)", fontWeight: 600 }}>
                                {formatMxn(lineUnitCents * item.quantity)}
                              </div>
                            </div>
                            <div className="qty-stepper">
                              <button type="button" onClick={() => updateCartQuantity(item, item.quantity - 1)}>−</button>
                              <strong>{item.quantity}</strong>
                              <button type="button" onClick={() => updateCartQuantity(item, item.quantity + 1)}>+</button>
                            </div>
                          </div>
                          <div className="cart-line-meta">
                            {item.kind === "PRODUCT" ? (
                              <>
                                <select
                                  value={item.serviceMode === "REFILL" ? "REFILL" : "WITH_CONTAINER"}
                                  onChange={(e) => {
                                    const nextMode = e.target.value as "WITH_CONTAINER" | "REFILL";
                                    setCart((prev) =>
                                      prev.map((c) => (c.key === item.key ? { ...c, serviceMode: nextMode } : c)),
                                    );
                                  }}
                                  style={{ padding: "2px 6px", borderRadius: 6, width: "auto", fontSize: "0.76rem", fontWeight: 600 }}
                                >
                                  <option value="WITH_CONTAINER">Con envase</option>
                                  <option value="REFILL">Rellenado</option>
                                </select>
                                <select
                                  value={conc}
                                  onChange={(e) => {
                                    const nextConc = e.target.value as ConcentrationType;
                                    const nextVols = getVolumesForConcentration(nextConc);
                                    const nextMl = nextVols.includes(item.volumeMl) ? item.volumeMl : nextVols[0];
                                    setCart((prev) =>
                                      prev.map((c) => (c.key === item.key ? { ...c, concentration: nextConc, volumeMl: nextMl } : c)),
                                    );
                                  }}
                                  style={{ padding: "2px 6px", borderRadius: 6, width: "auto", fontSize: "0.76rem", fontWeight: 600 }}
                                >
                                  <option value="PERFUME">Perfume (30%)</option>
                                  <option value="ELIXIR">Elixir (45-50%)</option>
                                </select>
                                <select
                                  value={allowedVols.includes(item.volumeMl) ? item.volumeMl : allowedVols[0]}
                                  onChange={(e) => {
                                    const nextMl = Number(e.target.value);
                                    setCart((prev) => prev.map((c) => (c.key === item.key ? { ...c, volumeMl: nextMl } : c)));
                                  }}
                                  style={{ padding: "2px 6px", borderRadius: 6, width: "auto", fontSize: "0.76rem" }}
                                >
                                  {allowedVols.map((ml) => (
                                    <option key={ml} value={ml}>
                                      {ml} ml · {formatMxn(getOfficialPriceCents(conc, ml, item.serviceMode === "REFILL"))}
                                    </option>
                                  ))}
                                </select>
                              </>
                            ) : (
                              <small>{item.volumeMl} ml</small>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12, display: "grid", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--ink-muted)" }}>Promo / Desc.:</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <div style={{ display: "inline-flex", border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" }}>
                        <button
                          type="button"
                          onClick={() => setDiscountMode("PERCENT")}
                          style={{
                            border: 0,
                            padding: "5px 10px",
                            cursor: "pointer",
                            fontWeight: 700,
                            background: discountMode === "PERCENT" ? "var(--indigo)" : "#fff",
                            color: discountMode === "PERCENT" ? "#fff" : "var(--ink)",
                          }}
                        >
                          %
                        </button>
                        <button
                          type="button"
                          onClick={() => setDiscountMode("AMOUNT")}
                          style={{
                            border: 0,
                            padding: "5px 10px",
                            cursor: "pointer",
                            fontWeight: 700,
                            background: discountMode === "AMOUNT" ? "var(--indigo)" : "#fff",
                            color: discountMode === "AMOUNT" ? "#fff" : "var(--ink)",
                          }}
                        >
                          $
                        </button>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={discountMode === "PERCENT" ? 100 : undefined}
                        step="any"
                        value={discountValue || ""}
                        placeholder="0"
                        onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value) || 0))}
                        style={{ width: 78, padding: "5px 8px", textAlign: "right", fontWeight: 600 }}
                      />
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                    {[0, 5, 10, 15, 20].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        className={`discount-chip ${discountMode === "PERCENT" && discountValue === pct ? "active" : ""}`}
                        onClick={() => {
                          setDiscountMode("PERCENT");
                          setDiscountValue(pct);
                        }}
                      >
                        {pct === 0 ? "0%" : `-${pct}%`}
                      </button>
                    ))}
                  </div>

                  <div className="totals-box">
                    <div className="totals-row"><span>Subtotal</span><strong>{formatMxn(cartSummary.subtotal)}</strong></div>
                    <div className="totals-row" style={{ color: "var(--success)" }}>
                      <span>Descuento</span><strong>−{formatMxn(cartSummary.discount)}</strong>
                    </div>
                    <div className="totals-row" style={{ alignItems: "center" }}>
                      <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: "0.86rem" }}>
                        <input type="checkbox" checked={includeVat} onChange={(e) => setIncludeVat(e.target.checked)} />
                        Agregar IVA (16%)
                      </label>
                      <span>{formatMxn(cartSummary.vatCents)}</span>
                    </div>
                    <div className="totals-row grand" style={{ color: "var(--gold-dark)" }}>
                      <span>TOTAL A COBRAR</span>
                      <strong style={{ color: "var(--ink)", fontSize: "1.35rem" }}>{formatMxn(cartSummary.total)}</strong>
                    </div>
                  </div>

                  {!hasOpenRegister ? (
                    <button type="button" className="btn btn-primary" style={{ padding: "13px 16px", fontSize: "0.95rem" }} onClick={() => setTab("cashcut")}>
                      Abrir caja para poder cobrar
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-indigo"
                      style={{ padding: "13px 16px", fontSize: "0.95rem", letterSpacing: "0.04em" }}
                      disabled={cart.length === 0}
                      onClick={() => {
                        setPaymentMethod("CASH");
                        setCashReceivedInput((cartSummary.total / 100).toFixed(2));
                        setCheckoutOpen(true);
                      }}
                    >
                      COBRAR Y EMITIR TICKET
                    </button>
                  )}
                </div>
              </aside>
            </section>
          </>
        )}

        {/* ==================== HISTORIAL DE VENTAS ==================== */}
        {tab === "sales" && (() => {
          const q = salesSearch.trim().toLowerCase();
          const filteredSales = q
            ? sales.filter(
              (s) =>
                String(s.receiptNumber).includes(q) ||
                new Date(s.createdAt).toLocaleString("es-MX").toLowerCase().includes(q) ||
                s.lines.some((l) => (l.product?.name ?? "").toLowerCase().includes(q)),
            )
            : sales;
          const totalAmount = filteredSales.reduce((sum, s) => sum + s.totalCents, 0);
          const avgTicket = filteredSales.length > 0 ? Math.round(totalAmount / filteredSales.length) : 0;

          return (
            <section style={{ display: "grid", gap: 16 }}>
              <div className="metrics-grid">
                <div className="metric-card">
                  <small>VENTAS REGISTRADAS</small>
                  <strong>{filteredSales.length}</strong>
                </div>
                <div className="metric-card">
                  <small>TOTAL VENDIDO</small>
                  <strong style={{ color: "var(--success)" }}>{formatMxn(totalAmount)}</strong>
                </div>
                <div className="metric-card">
                  <small>TICKET PROMEDIO</small>
                  <strong>{formatMxn(avgTicket)}</strong>
                </div>
              </div>

              <div className="card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
                  <h2>Historial de ventas</h2>
                  <input
                    value={salesSearch}
                    onChange={(e) => setSalesSearch(e.target.value)}
                    placeholder="Buscar por # ticket, perfume o fecha…"
                    style={{ maxWidth: 320, padding: "8px 12px", borderRadius: 8, border: "1.5px solid var(--gold)", background: "#fff" }}
                  />
                </div>

                {filteredSales.length === 0 ? (
                  <p style={{ color: "var(--ink-muted)" }}>Aún no hay ventas registradas que coincidan con la búsqueda.</p>
                ) : (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Ticket</th>
                        <th>Fecha y hora</th>
                        <th>Artículos vendidos</th>
                        <th style={{ textAlign: "right" }}>Total</th>
                        <th style={{ textAlign: "right" }}>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSales.map((s) => {
                        const raw = s as SaleRecord & {
                          subtotalCents?: number;
                          discountCents?: number;
                          paymentMethod?: string;
                          cashReceivedCents?: number;
                          changeGivenCents?: number;
                          pointsEarned?: number;
                          customerName?: string | null;
                          customerPhone?: string | null;
                          customerPoints?: number;
                          customerSpend?: number;
                        };
                        const fullyCancelled = s.lines.length > 0 && s.lines.every((l) => l.returnedQuantity >= l.quantity);
                        const toReceipt = (): ReceiptData => ({
                          receiptNumber: s.receiptNumber,
                          createdAt: s.createdAt,
                          paymentMethod: raw.paymentMethod ?? "CASH",
                          subtotalCents: raw.subtotalCents ?? s.totalCents,
                          discountCents: raw.discountCents ?? 0,
                          taxCents: Math.max(0, s.totalCents - ((raw.subtotalCents ?? s.totalCents) - (raw.discountCents ?? 0))),
                          totalCents: s.totalCents,
                          cashReceivedCents: raw.cashReceivedCents ?? s.totalCents,
                          changeGivenCents: raw.changeGivenCents ?? 0,
                          customerName: raw.customerName ?? null,
                          customerPhone: raw.customerPhone ?? "",
                          pointsEarned: raw.pointsEarned ?? 0,
                          newPointsBalance: raw.customerPoints ?? 0,
                          newLifetimeSpendCents: raw.customerSpend ?? 0,
                          items: s.lines.map((l) => {
                            const rl = l as typeof l & { volumeMl?: number; lineTotalCents?: number };
                            return {
                              label: l.product?.name ?? "Perfume",
                              quantity: l.quantity,
                              volumeMl: rl.volumeMl ?? 100,
                              lineTotalCents: rl.lineTotalCents ?? 0,
                            };
                          }),
                        });

                        return (
                          <tr key={s.id} style={{ opacity: fullyCancelled ? 0.6 : 1 }}>
                            <td>
                              <strong>#{s.receiptNumber}</strong>
                              {fullyCancelled && (
                                <div>
                                  <span className="pill" style={{ background: "#fbeae8", color: "var(--danger)", borderColor: "#f0c2bd" }}>
                                    Cancelada
                                  </span>
                                </div>
                              )}
                            </td>
                            <td>{new Date(s.createdAt).toLocaleString("es-MX")}</td>
                            <td>
                              {s.lines.map((l) => (
                                <div key={l.id} style={{ fontSize: "0.86rem" }}>
                                  <strong>{l.quantity}×</strong> {l.product?.name ?? "Perfume"}
                                  {l.returnedQuantity > 0 && (
                                    <span className="pill" style={{ marginLeft: 6, background: "#fbeae8", color: "var(--danger)", borderColor: "#f0c2bd" }}>
                                      Devuelto: {l.returnedQuantity}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </td>
                            <td style={{ textAlign: "right" }}>
                              <strong style={{ color: "var(--accent)" }}>{formatMxn(s.totalCents)}</strong>
                            </td>
                            <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                              <div style={{ display: "inline-flex", gap: 6 }}>
                                <button
                                  type="button"
                                  className="btn"
                                  style={{ padding: "5px 9px", fontSize: "0.78rem" }}
                                  onClick={() => {
                                    const r = toReceipt();
                                    setReceiptPhone(r.customerPhone ?? "");
                                    setLastReceipt(r);
                                  }}
                                >
                                  Ver ticket
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  style={{ padding: "5px 9px", fontSize: "0.78rem" }}
                                  onClick={async () => {
                                    await downloadAndOpenReceiptPdf(toReceipt());
                                    setNotice(`Ticket #${s.receiptNumber} descargado en PDF.`);
                                  }}
                                >
                                  PDF
                                </button>
                                {!fullyCancelled && (
                                  <button
                                    type="button"
                                    className="btn"
                                    style={{ padding: "5px 9px", fontSize: "0.78rem", color: "var(--danger)", borderColor: "#f0c2bd" }}
                                    onClick={() => {
                                      setCancelEmail("");
                                      setCancelPassword("");
                                      setCancellingSale(s);
                                    }}
                                  >
                                    Cancelar
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {cancellingSale && (
                <div className="modal-backdrop" onClick={() => !cancelBusy && setCancellingSale(null)}>
                  <div className="modal-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                      <h2 style={{ color: "var(--danger)" }}>Autorizar cancelación</h2>
                      <button type="button" className="btn" onClick={() => setCancellingSale(null)} disabled={cancelBusy}>Cerrar</button>
                    </div>
                    <p style={{ fontSize: "0.88rem", color: "var(--ink-muted)", marginTop: 0 }}>
                      Solo personal autorizado (<strong>Administrador o Gerente</strong>) puede cancelar el <strong>Ticket #{cancellingSale.receiptNumber}</strong> ({formatMxn(cancellingSale.totalCents)}). Se regresará el inventario y se ajustarán los puntos del cliente.
                    </p>
                    <form
                      className="form-grid"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setCancelBusy(true);
                        try {
                          const res = await apiJson<{ refundCents: number; authorizedBy: string }>(
                            `/api/pos/sales/${cancellingSale.id}/cancel`,
                            {
                              method: "POST",
                              body: JSON.stringify({ authEmail: cancelEmail, authPassword: cancelPassword }),
                            },
                          );
                          setCancellingSale(null);
                          setNotice(`Ticket #${cancellingSale.receiptNumber} cancelado (${formatMxn(res.refundCents)}) — autorizado por ${res.authorizedBy}.`);
                          await loadAll();
                        } catch (err) {
                          setError(err instanceof Error ? err.message : "No se pudo cancelar la venta.");
                        } finally {
                          setCancelBusy(false);
                        }
                      }}
                    >
                      <label>
                        Correo de personal autorizado
                        <input
                          type="email"
                          required
                          value={cancelEmail}
                          onChange={(e) => setCancelEmail(e.target.value)}
                          placeholder="admin@perfumaria.local"
                          autoFocus
                        />
                      </label>
                      <label>
                        Contraseña
                        <input
                          type="password"
                          required
                          value={cancelPassword}
                          onChange={(e) => setCancelPassword(e.target.value)}
                          placeholder="Ingresa tu contraseña"
                        />
                      </label>
                      <button type="submit" className="btn btn-primary" style={{ background: "var(--danger)", borderColor: "var(--danger)" }} disabled={cancelBusy}>
                        {cancelBusy ? "Verificando…" : "Confirmar cancelación de venta"}
                      </button>
                    </form>
                  </div>
                </div>
              )}
            </section>
          );
        })()}

        {/* ==================== DEVOLUCIONES ==================== */}
        {tab === "returns" && (
          <ReturnsPanel
            sales={sales}
            hasOpenRegister={hasOpenRegister}
            onDone={async (msg) => { setNotice(msg); await loadAll(); }}
            onError={setError}
          />
        )}

        {/* ==================== CORTE Y ARQUEO ==================== */}
        {tab === "cashcut" && (
          <CashCutPanel
            current={registerSummary.current}
            history={registerSummary.history}
            onDone={async (msg) => { setNotice(msg); await loadAll(); }}
            onError={setError}
          />
        )}

        {/* ==================== PRODUCTOS Y PRECIOS ==================== */}
        {tab === "products" && (
          <ProductsManagerPanel
            products={products}
            canEdit={["ADMIN", "MANAGER"].includes(user.role)}
            onDone={async (msg) => { setNotice(msg); await loadAll(); }}
            onError={setError}
          />
        )}

        {/* ==================== INVENTARIO Y RECETAS ==================== */}
        {tab === "materials" && (
          <>
            <section className="two-col">
              <div className="card">
                <h2>Esencias, Perfumol y Envases</h2>
                <p style={{ color: "var(--ink-muted)", fontSize: "0.86rem" }}>
                  Puedes editar cualquier cantidad directamente; el sistema siempre guarda quién hizo el cambio y el motivo.
                </p>

                {editingMaterial && (
                  <form
                    onSubmit={saveMaterialQuantity}
                    style={{ margin: "12px 0", padding: 14, borderRadius: 10, background: "var(--surface-alt)", border: "1px solid var(--gold)", display: "grid", gap: 10 }}
                  >
                    <strong>Editando cantidad de: {editingMaterial.name}</strong>
                    <div style={{ display: "grid", gridTemplateColumns: "150px 1fr auto auto", gap: 8, alignItems: "end" }}>
                      <label style={{ fontSize: "0.82rem" }}>
                        Nueva cantidad ({editingMaterial.unitOfMeasure === "GRAM" ? "g" : "pz"})
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          required
                          value={newMaterialQty}
                          onChange={(e) => setNewMaterialQty(e.target.value)}
                          style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }}
                        />
                      </label>
                      <label style={{ fontSize: "0.82rem" }}>
                        Motivo (obligatorio)
                        <input
                          required
                          minLength={3}
                          value={materialReason}
                          onChange={(e) => setMaterialReason(e.target.value)}
                          placeholder="Ej. Pesaje físico en báscula, compra recibida…"
                          style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--border)" }}
                        />
                      </label>
                      <button className="btn btn-primary" type="submit">Guardar</button>
                      <button className="btn" type="button" onClick={() => setEditingMaterial(null)}>Cancelar</button>
                    </div>
                  </form>
                )}

                <table className="table">
                  <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Disponible</th>{canEditStock && <th>Acción</th>}</tr></thead>
                  <tbody>
                    {materials.map((m) => (
                      <tr key={m.id}>
                        <td><code>{m.barcode ?? m.internalCode}</code></td>
                        <td><strong>{m.name}</strong></td>
                        <td>{materialTypeLabel(m.materialType)}</td>
                        <td style={{ color: m.stockOnHand <= m.minStock ? "var(--danger)" : "inherit", fontWeight: 700 }}>
                          {m.stockOnHand} {m.unitOfMeasure === "GRAM" ? "g" : "pz"}
                        </td>
                        {canEditStock && (
                          <td>
                            <button
                              className="btn"
                              onClick={() => {
                                setEditingMaterial(m);
                                setNewMaterialQty(String(m.stockOnHand));
                                setMaterialReason("");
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

              <div style={{ display: "grid", gap: 18 }}>
                <div className="card">
                  <h3>Agregar esencia, perfumol o envase</h3>
                  <form
                    className="form-grid"
                    style={{ marginTop: 10 }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const fd = new FormData(form);
                      await apiJson("/api/raw-materials", {
                        method: "POST",
                        body: JSON.stringify({
                          name: fd.get("name"),
                          materialType: fd.get("materialType"),
                          unitOfMeasure: fd.get("unitOfMeasure"),
                          densityGPerMl: 0.9,
                          costPerUnitCents: Math.round(Number(fd.get("cost") || 0) * 100),
                          minStock: Number(fd.get("minStock") || 0),
                          supplierName: fd.get("supplier") || "",
                        }),
                      });
                      form.reset();
                      setNotice("Insumo agregado correctamente.");
                      await loadAll();
                    }}
                  >
                    <label>Nombre<input name="name" required placeholder="Ej. Esencia One Million / Envase 50 ml" /></label>
                    <label>
                      Categoría
                      <select name="materialType" defaultValue="ESSENCE">
                        <option value="ESSENCE">Esencia</option>
                        <option value="PERFUMOL">Perfumol</option>
                        <option value="ALCOHOL">Alcohol / Fijador</option>
                        <option value="CONTAINER">Envase</option>
                        <option value="ATOMIZER">Atomizador</option>
                        <option value="CAP">Tapa</option>
                      </select>
                    </label>
                    <label>
                      Se mide en
                      <select name="unitOfMeasure" defaultValue="GRAM">
                        <option value="GRAM">Gramos (g)</option>
                        <option value="PIECE">Piezas (pz)</option>
                      </select>
                    </label>
                    <label>Costo por gramo o pieza ($)<input name="cost" type="number" step="0.01" defaultValue="0" /></label>
                    <label>Avisar cuando quede menos de<input name="minStock" type="number" step="0.1" defaultValue="100" /></label>
                    <label>Proveedor<input name="supplier" /></label>
                    <button className="btn btn-primary" type="submit">Guardar insumo</button>
                  </form>
                </div>

                <div className="card">
                  <h3>Receta del perfume (gramos de esencia y perfumol)</h3>
                  <form
                    className="form-grid"
                    style={{ marginTop: 10 }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const fd = new FormData(form);
                      await apiJson("/api/formulas", {
                        method: "POST",
                        body: JSON.stringify({
                          productId: fd.get("productId"),
                          baseVolumeMl: Number(fd.get("baseVolumeMl")),
                          essenceMaterialId: fd.get("essenceMaterialId"),
                          essenceGrams: Number(fd.get("essenceGrams")),
                          perfumolMaterialId: fd.get("perfumolMaterialId"),
                          perfumolGrams: Number(fd.get("perfumolGrams")),
                          containerMaterialId: fd.get("containerMaterialId") || null,
                          tolerancePercent: 2,
                        }),
                      });
                      form.reset();
                      setNotice("Receta guardada correctamente.");
                      await loadAll();
                    }}
                  >
                    <label>
                      Perfume
                      <select name="productId" required>
                        <option value="">Elige el perfume</option>
                        {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.presentation})</option>)}
                      </select>
                    </label>
                    <label>Tamaño base (ml)<input name="baseVolumeMl" type="number" defaultValue="100" required /></label>
                    <label>
                      Esencia que lleva
                      <select name="essenceMaterialId" required>
                        <option value="">Elige la esencia</option>
                        {materials.filter((m) => m.materialType === "ESSENCE").map((m) => (
                          <option key={m.id} value={m.id}>{m.name} ({m.stockOnHand} g)</option>
                        ))}
                      </select>
                    </label>
                    <label>Gramos de esencia<input name="essenceGrams" type="number" step="0.1" defaultValue="30" required /></label>
                    <label>
                      Perfumol que lleva
                      <select name="perfumolMaterialId" required>
                        <option value="">Elige el perfumol</option>
                        {materials.filter((m) => m.materialType === "PERFUMOL").map((m) => (
                          <option key={m.id} value={m.id}>{m.name} ({m.stockOnHand} g)</option>
                        ))}
                      </select>
                    </label>
                    <label>Gramos de perfumol<input name="perfumolGrams" type="number" step="0.1" defaultValue="70" required /></label>
                    <label>
                      Envase (no se descuenta en rellenado)
                      <select name="containerMaterialId">
                        <option value="">Sin envase asignado</option>
                        {materials.filter((m) => m.materialType === "CONTAINER").map((m) => (
                          <option key={m.id} value={m.id}>{m.name} ({m.stockOnHand} pz)</option>
                        ))}
                      </select>
                    </label>
                    <button className="btn btn-gold" type="submit">Guardar receta</button>
                  </form>
                </div>
              </div>
            </section>

            <ProductAndLotForms
              products={products}
              materials={materials}
              movements={materialMovements}
              productMovements={productMovements}
              canEditStock={canEditStock}
              onDone={async (msg) => { setNotice(msg); await loadAll(); }}
              onError={setError}
            />
          </>
        )}

        {/* ==================== CÓDIGOS DE BARRAS ==================== */}
        {tab === "barcodes" && (
          <section className="two-col">
            <div className="card">
              <h2>Perfumes sin código de barras</h2>
              <p style={{ color: "var(--ink-muted)", fontSize: "0.88rem" }}>
                Cada perfume recibe un código único que nunca se repite ni se puede cambiar después de asignarse.
              </p>
              <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                <button className="btn btn-primary" disabled={!selectedProdIds.length} onClick={() => assignProductBarcodes(selectedProdIds)}>
                  Asignar a seleccionados ({selectedProdIds.length})
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    const labels = assignedProductBarcodes.map((p) => ({
                      title: p.name,
                      subtitle: `${p.brand} · ${p.presentation}`,
                      code: p.barcode ?? "",
                      isEan13: true,
                    }));
                    setPrintLabels(labels);
                    setSelectedPrintCodes(labels.map((l) => l.code));
                  }}
                >
                  Ver etiquetas ya asignadas ({assignedProductBarcodes.length})
                </button>
              </div>
              <table className="table">
                <thead><tr><th></th><th>Perfume</th><th>Clave</th><th>Acción</th></tr></thead>
                <tbody>
                  {pendingProductBarcodes.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedProdIds.includes(p.id)}
                          onChange={() =>
                            setSelectedProdIds((cur) => (cur.includes(p.id) ? cur.filter((x) => x !== p.id) : [...cur, p.id]))
                          }
                        />
                      </td>
                      <td><strong>{p.name}</strong><br /><small>{p.brand} · {p.presentation}</small></td>
                      <td>{p.sku}</td>
                      <td><button className="btn" onClick={() => assignProductBarcodes([p.id])}>Crear código</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card">
              <h2>Esencias e insumos sin código</h2>
              <p style={{ color: "var(--ink-muted)", fontSize: "0.88rem" }}>
                Identifica cada botella de esencia con su propia etiqueta para evitar confusiones al preparar.
              </p>
              <button
                className="btn btn-gold"
                style={{ marginBottom: 12 }}
                disabled={!selectedMatIds.length}
                onClick={() => assignMaterialBarcodes(selectedMatIds)}
              >
                Asignar códigos ({selectedMatIds.length})
              </button>
              <table className="table">
                <thead><tr><th></th><th>Esencia / Insumo</th><th>Tipo</th><th>Acción</th></tr></thead>
                <tbody>
                  {pendingMaterials.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedMatIds.includes(m.id)}
                          onChange={() =>
                            setSelectedMatIds((cur) => (cur.includes(m.id) ? cur.filter((x) => x !== m.id) : [...cur, m.id]))
                          }
                        />
                      </td>
                      <td><strong>{m.name}</strong></td>
                      <td>{materialTypeLabel(m.materialType)}</td>
                      <td><button className="btn" onClick={() => assignMaterialBarcodes([m.id])}>Crear código</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {printLabels.length > 0 && (() => {
                const q = barcodeSearch.trim().toLowerCase();
                const filteredLabels = q
                  ? printLabels.filter(
                    (lbl) =>
                      lbl.title.toLowerCase().includes(q) ||
                      lbl.subtitle.toLowerCase().includes(q) ||
                      lbl.code.toLowerCase().includes(q),
                  )
                  : printLabels;
                const selectedCount = printLabels.filter((l) => selectedPrintCodes.includes(l.code)).length;

                return (
                  <div id="printable-labels" style={{ marginTop: 18 }}>
                    <div className="no-print" style={{ display: "grid", gap: 10, marginBottom: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                        <h3>Etiquetas listas para imprimir ({selectedCount} seleccionadas)</h3>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => setSelectedPrintCodes((cur) => Array.from(new Set([...cur, ...filteredLabels.map((l) => l.code)])))}
                          >
                            Seleccionar visibles ({filteredLabels.length})
                          </button>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => setSelectedPrintCodes([])}
                          >
                            Ninguna
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={selectedCount === 0}
                            onClick={() => window.print()}
                          >
                            Imprimir seleccionadas ({selectedCount})
                          </button>
                        </div>
                      </div>
                      <input
                        value={barcodeSearch}
                        onChange={(e) => setBarcodeSearch(e.target.value)}
                        placeholder="Buscar en tiempo real por nombre, marca o código de barras…"
                        style={{ padding: "9px 12px", borderRadius: 8, border: "1.5px solid var(--gold)", background: "#fff" }}
                      />
                    </div>

                    {filteredLabels.length === 0 ? (
                      <p className="no-print" style={{ color: "var(--ink-muted)", fontSize: "0.88rem" }}>
                        No se encontraron etiquetas para "{barcodeSearch}".
                      </p>
                    ) : (
                      <div className="label-sheet">
                        {filteredLabels.map((lbl, idx) => {
                          const isChecked = selectedPrintCodes.includes(lbl.code);
                          return (
                            <div
                              className={`barcode-label-card ${isChecked ? "" : "no-print"}`}
                              key={`${lbl.code}-${idx}`}
                              onClick={() =>
                                setSelectedPrintCodes((cur) =>
                                  cur.includes(lbl.code) ? cur.filter((c) => c !== lbl.code) : [...cur, lbl.code],
                                )
                              }
                              style={{
                                cursor: "pointer",
                                borderColor: isChecked ? "var(--accent-blue)" : "var(--border)",
                                background: isChecked ? "#fff" : "#f8f5ef",
                                opacity: isChecked ? 1 : 0.55,
                                position: "relative",
                              }}
                            >
                              <input
                                type="checkbox"
                                className="no-print"
                                checked={isChecked}
                                onChange={() => undefined}
                                style={{ position: "absolute", top: 8, right: 8, width: 16, height: 16, cursor: "pointer" }}
                              />
                              <strong style={{ fontSize: "0.82rem", paddingRight: 18 }}>{lbl.title}</strong>
                              <div style={{ fontSize: "0.72rem", color: "var(--ink-muted)", marginBottom: 4 }}>{lbl.subtitle}</div>
                              {lbl.isEan13 ? <Ean13Svg value={lbl.code} /> : <Code128LikeSvg value={lbl.code} />}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </section>
        )}

        {/* ==================== CLIENTES Y LEALTAD ==================== */}
        {tab === "loyalty" && (
          <section className="two-col">
            <div className="card">
              <h2>Clientes registrados y Tarjetas QR</h2>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "10px 0 16px" }}>
                {tiers.map((t) => (
                  <span className="pill pill-gold" key={t.id}>
                    {t.name}: {t.discountPercent}% al juntar {formatMxn(t.minLifetimeSpendCents)}
                  </span>
                ))}
              </div>
              <table className="table">
                <thead><tr><th>Cliente</th><th>Tipo</th><th>Puntos / Acumulado</th><th>Tarjeta digital</th></tr></thead>
                <tbody>
                  {customers.map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.fullName}</strong><br /><small>{c.phone}</small></td>
                      <td><span className={`pill ${c.customerType === "WHOLESALE" ? "pill-gold" : ""}`}>{c.customerType === "WHOLESALE" ? "Mayorista" : "Cliente frecuente"}</span></td>
                      <td>
                        {c.customerType === "RETAIL"
                          ? <strong>{c.pointsBalance} pts</strong>
                          : <><strong>{formatMxn(c.lifetimeSpendCents)}</strong><br /><small>{c.wholesaleBenefits?.length ? `${c.wholesaleBenefits[0].discountPercent}% listo para próxima compra` : "Acumulando"}</small></>}
                      </td>
                      <td>
                        {c.loyaltyCard && (
                          <div style={{ display: "grid", gap: 6, justifyItems: "center" }}>
                            <QrTokenBadge token={c.loyaltyCard.qrToken} />
                            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", justifyContent: "center" }}>
                              <button
                                type="button"
                                className="btn-whatsapp"
                                style={{ padding: "5px 9px", fontSize: "0.75rem", cursor: "pointer" }}
                                onClick={() => downloadLoyaltyCardPngAndOpenWhatsApp(c)}
                              >
                                Foto + WhatsApp
                              </button>
                              <button
                                type="button"
                                className="btn"
                                style={{ padding: "5px 9px", fontSize: "0.75rem" }}
                                onClick={() => openLoyaltyCardPdf(c)}
                              >
                                Tarjeta PDF
                              </button>
                              {["ADMIN", "MANAGER"].includes(user.role) && (
                                <button
                                  className="btn"
                                  style={{ padding: "4px 8px", fontSize: "0.75rem" }}
                                  onClick={async () => {
                                    await apiJson(`/api/loyalty/cards/${c.loyaltyCard!.id}/block`, {
                                      method: "POST",
                                      body: JSON.stringify({ blocked: !c.loyaltyCard!.blocked, reason: "Cambio desde panel" }),
                                    });
                                    setNotice(c.loyaltyCard!.blocked ? "Tarjeta reactivada." : "Tarjeta bloqueada.");
                                    await loadAll();
                                  }}
                                >
                                  {c.loyaltyCard.blocked ? "Activar" : "Bloquear"}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card">
              <h3>Registrar cliente nuevo y enviar tarjeta por WhatsApp</h3>
              <form
                className="form-grid"
                style={{ marginTop: 12 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const fd = new FormData(form);
                  const res = await apiJson<{ whatsappUrl: string }>("/api/loyalty/customers", {
                    method: "POST",
                    body: JSON.stringify({
                      customerType: fd.get("customerType"),
                      fullName: fd.get("fullName"),
                      phone: fd.get("phone"),
                      email: fd.get("email") || null,
                      rfc: fd.get("rfc") || null,
                      businessName: fd.get("businessName") || null,
                    }),
                  });
                  form.reset();
                  setLastWhatsappUrl(res.whatsappUrl);
                  setNotice("Cliente y tarjeta digital creados.");
                  await loadAll();
                }}
              >
                <label>
                  Tipo de tarjeta
                  <select name="customerType" defaultValue="RETAIL">
                    <option value="RETAIL">Cliente frecuente (acumula puntos)</option>
                    <option value="WHOLESALE">Mayorista (sube de descuento al acumular compras)</option>
                  </select>
                </label>
                <label>Nombre completo<input name="fullName" required /></label>
                <label>WhatsApp (10 dígitos)<input name="phone" required placeholder="9621234567" /></label>
                <label>Correo (opcional)<input name="email" type="email" /></label>
                <label>RFC (opcional, para factura)<input name="rfc" /></label>
                <label>Nombre del negocio (solo mayoristas)<input name="businessName" /></label>
                <button className="btn btn-primary" type="submit">Crear tarjeta digital</button>
              </form>
              {lastWhatsappUrl && (
                <div style={{ marginTop: 14 }}>
                  <a className="btn-whatsapp" href={lastWhatsappUrl} target="_blank" rel="noreferrer">
                    Enviar tarjeta por WhatsApp ↗
                  </a>
                </div>
              )}
            </div>
          </section>
        )}

        {/* ==================== TIENDA EN LÍNEA ==================== */}
        {tab === "store" && (
          <>
            <LuxuryStoreHero />
            <div id="coleccion-fragancias">
              <StoreCheckoutAndOrders
                products={products}
                orders={orders}
                canManageOrders={["ADMIN", "MANAGER", "AUDITOR"].includes(user.role)}
                onDone={async (msg) => { setNotice(msg); await loadAll(); }}
                onError={setError}
              />
            </div>
          </>
        )}

        {/* ==================== USUARIOS Y ROLES ==================== */}
        {tab === "users" && user.role === "ADMIN" && (
          <UsersRolesPanel
            currentUserId={user.id}
            securityEvents={securityEvents}
            onDone={async (msg) => { setNotice(msg); await loadAll(); }}
            onError={setError}
          />
        )}

        {/* ==================== PANEL DE DIRECCIÓN Y EQUIPO ==================== */}
        {tab === "dashboard" && user.role !== "CASHIER" && (
          <section>
            <ExecutiveDashboardPanel isAdmin={user.role === "ADMIN"} onNavigate={(target) => setTab(target)} />
            <SecurityStaffAndTiersPanel
              isAdmin={user.role === "ADMIN"}
              tiers={tiers}
              securityEvents={securityEvents}
              onDone={async (msg) => { setNotice(msg); await loadAll(); }}
              onError={setError}
            />
          </section>
        )}
      </main>

      <nav className="mobile-bottom-nav" aria-label="Navegación móvil">
        {user.role !== "CASHIER" && (
          <button type="button" className={tab === "dashboard" ? "active" : ""} onClick={() => setTab("dashboard")}>
            <span>📊</span>
            <small>Panel</small>
          </button>
        )}
        <button type="button" className={tab === "pos" ? "active" : ""} onClick={() => setTab("pos")}>
          <span>🛍️</span>
          <small>POS</small>
        </button>
        {user.role !== "CASHIER" && (
          <button type="button" className={tab === "products" ? "active" : ""} onClick={() => setTab("products")}>
            <span>🧴</span>
            <small>Catálogo</small>
          </button>
        )}
        <button type="button" className={tab === "loyalty" ? "active" : ""} onClick={() => setTab("loyalty")}>
          <span>💳</span>
          <small>Lealtad</small>
        </button>
        <button type="button" onClick={() => setMobileMenuOpen(true)}>
          <span>☰</span>
          <small>Más</small>
        </button>
      </nav>
    </div>
  );
}
