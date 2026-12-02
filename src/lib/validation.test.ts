import { describe, expect, it } from "vitest";
import { createInternalEan13, isInternalEan13 } from "./barcodes";
import { barcodeAssignmentSchema, checkoutSchema, productSchema } from "./validation";

const checkout = {
  idempotencyKey: "70f6ea58-171c-4054-8db3-3dc2e82baf70",
  customerName: "Cliente de prueba",
  customerEmail: "cliente@example.test",
  customerPhone: "9621234567",
  shippingAddress: "Calle de prueba 12, Centro",
  shippingPostalCode: "30700",
  privacyConsent: true,
  lines: [{ productId: "product-1", quantity: 1 }],
};

describe("input validation", () => {
  it("accepts a valid Mexico shipping postal code and itemized checkout", () => {
    expect(checkoutSchema.safeParse(checkout).success).toBe(true);
  });

  it("rejects malformed or non-five-digit postal codes", () => {
    expect(checkoutSchema.safeParse({ ...checkout, shippingPostalCode: "3070" }).success).toBe(false);
    expect(checkoutSchema.safeParse({ ...checkout, shippingPostalCode: "abcde" }).success).toBe(false);
  });

  it("requires explicit privacy consent for an online order", () => {
    expect(checkoutSchema.safeParse({ ...checkout, privacyConsent: false }).success).toBe(false);
  });

  it("requires secure image URLs for catalog products", () => {
    const product = {
      sku: "TEST-001",
      name: "Fragancia de prueba",
      brand: "Marca de prueba",
      fragrance: "Cítrica",
      presentation: "50 ml",
      priceCents: 50000,
      costCents: 25000,
    };

    expect(productSchema.safeParse({ ...product, imageUrl: "https://example.test/perfume.jpg" }).success).toBe(true);
    expect(productSchema.safeParse({ ...product, imageUrl: "http://example.test/perfume.jpg" }).success).toBe(false);
  });

  it("generates unique-looking internal EAN-13 codes with a valid check digit", () => {
    const first = createInternalEan13(1n);
    const second = createInternalEan13(2n);

    expect(first).toHaveLength(13);
    expect(first.startsWith("2")).toBe(true);
    expect(isInternalEan13(first)).toBe(true);
    expect(isInternalEan13(second)).toBe(true);
    expect(second).not.toBe(first);
    expect(isInternalEan13(`${first.slice(0, 12)}${(Number(first[12]) + 1) % 10}`)).toBe(false);
    expect(isInternalEan13("1234567890128")).toBe(false);
  });

  it("accepts only valid internal EAN-13 values for product barcode input", () => {
    const product = {
      sku: "TEST-001",
      name: "Fragancia de prueba",
      brand: "Marca de prueba",
      fragrance: "Cítrica",
      presentation: "50 ml",
      priceCents: 50000,
      costCents: 25000,
    };

    expect(productSchema.safeParse({ ...product, barcode: createInternalEan13(123n) }).success).toBe(true);
    expect(productSchema.safeParse({ ...product, barcode: "1234567890128" }).success).toBe(false);
    expect(barcodeAssignmentSchema.safeParse({ productIds: ["a", "a"] }).success).toBe(false);
  });
});
