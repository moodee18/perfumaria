import { z } from "zod";
import { isInternalEan13 } from "./barcodes";

const nonNegativeMoney = z.number().int().min(0).max(100_000_000);
const internalEan13 = z.string().trim().refine(isInternalEan13, "El código debe ser un EAN-13 válido con prefijo interno 2.");

export const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

export const productSchema = z.object({
  sku: z.string().trim().min(2).max(40),
  barcode: internalEan13.nullable().optional(),
  name: z.string().trim().min(2).max(120),
  brand: z.string().trim().min(1).max(80),
  fragrance: z.string().trim().min(1).max(120),
  presentation: z.string().trim().min(1).max(80),
  volumeMl: z.number().int().positive().max(10000).nullable().optional(),
  description: z.string().max(2000).default(""),
  imageUrl: z.url().max(2048).refine((value) => new URL(value).protocol === "https:").nullable().optional(),
  priceCents: nonNegativeMoney,
  costCents: nonNegativeMoney,
  stockOnHand: z.number().int().min(0).max(1_000_000).default(0),
  lowStockAt: z.number().int().min(0).max(100_000).default(2),
  containsAlcohol: z.boolean().default(false),
  packageWeightGrams: z.number().int().positive().max(50000).nullable().optional(),
  packageLengthCm: z.number().int().positive().max(300).nullable().optional(),
  packageWidthCm: z.number().int().positive().max(300).nullable().optional(),
  packageHeightCm: z.number().int().positive().max(300).nullable().optional(),
});

export const packageProfileSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9_-]+$/),
  name: z.string().trim().min(2).max(80),
  tareWeightGrams: z.number().int().positive().max(50000),
  lengthCm: z.number().int().positive().max(300),
  widthCm: z.number().int().positive().max(300),
  heightCm: z.number().int().positive().max(300),
});

export const inventoryAdjustmentSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().min(-100_000).max(100_000).refine((value) => value !== 0),
  note: z.string().trim().min(3).max(300),
});

export const barcodeAssignmentSchema = z.object({
  productIds: z.array(z.string().min(1)).min(1).max(500).refine((ids) => new Set(ids).size === ids.length),
});

export const cartLineSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().min(1).max(50),
});

export const checkoutSchema = z.object({
  idempotencyKey: z.uuid(),
  customerName: z.string().trim().min(2).max(120),
  customerEmail: z.email().max(254),
  customerPhone: z.string().trim().min(8).max(30),
  shippingAddress: z.string().trim().min(8).max(300),
  shippingPostalCode: z.string().regex(/^\d{5}$/),
  privacyConsent: z.literal(true),
  lines: z.array(cartLineSchema).min(1).max(30),
});

export const saleSchema = z.object({
  idempotencyKey: z.uuid(),
  lines: z.array(cartLineSchema).min(1).max(30),
});

export const returnSchema = z.object({
  idempotencyKey: z.uuid(),
  saleLineId: z.string().min(1),
  quantity: z.number().int().min(1).max(50),
  reason: z.string().trim().min(3).max(300),
});

export const registerSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open"), openingCents: nonNegativeMoney }),
  z.object({ action: z.literal("close"), closingCents: nonNegativeMoney }),
]);

export const staffSchema = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(2).max(120),
  password: z.string().min(12).max(200),
  role: z.enum(["ADMIN", "MANAGER", "CASHIER"]),
});
