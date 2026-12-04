export const API_BASE = import.meta.env.VITE_API_URL ?? "";

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? "No se pudo completar la operación.");
  }
  return data as T;
}

export function formatMxn(cents: number): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
  }).format((cents || 0) / 100);
}

export function isInternalEan13(value: string): boolean {
  if (!/^2\d{12}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(value[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return Number(value[12]) === (10 - (sum % 10)) % 10;
}

export type User = { id: string; name: string; email: string; role: string };

export type RawMaterial = {
  id: string;
  internalCode: string;
  barcode: string | null;
  name: string;
  materialType: string;
  unitOfMeasure: string;
  densityGPerMl: number;
  costPerUnitCents: number;
  stockOnHand: number;
  minStock: number;
  supplierName: string;
  lots?: Array<{ id: string; lotCode: string; remainingQty: number; expiresAt: string | null }>;
};

export type ProductFormula = {
  id: string;
  version: number;
  baseVolumeMl: number;
  essenceMaterialId: string;
  essenceGrams: number;
  perfumolMaterialId: string;
  perfumolGrams: number;
  containerMaterialId: string | null;
  atomizerMaterialId: string | null;
  capMaterialId: string | null;
  essenceMaterial?: RawMaterial;
  perfumolMaterial?: RawMaterial;
  containerMaterial?: RawMaterial;
};

export type Product = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  brand: string;
  fragrance: string;
  presentation: string;
  volumeMl: number | null;
  imageUrl?: string | null;
  priceCents: number;
  costCents: number;
  stockOnHand: number;
  lowStockAt: number;
  containsAlcohol: boolean;
  allowsRefill: boolean;
  refillPriceCents: number | null;
  formulas?: ProductFormula[];
};

export type WholesaleTier = {
  id: string;
  name: string;
  minLifetimeSpendCents: number;
  discountPercent: number;
  benefitValidityDays: number;
};

export type WholesaleBenefit = {
  id: string;
  discountPercent: number;
  status: string;
  expiresAt: string;
  tier?: WholesaleTier;
};

export type Customer = {
  id: string;
  customerType: "RETAIL" | "WHOLESALE";
  fullName: string;
  phone: string;
  email: string | null;
  rfc: string | null;
  businessName: string | null;
  lifetimeSpendCents: number;
  pointsBalance: number;
  loyaltyCard?: { id: string; qrToken: string; cardType: string; blocked: boolean; blockedReason: string | null };
  wholesaleBenefits?: WholesaleBenefit[];
};
