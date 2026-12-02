import { afterEach, describe, expect, it } from "vitest";
import { buildParcel, shippingGuideStatus } from "./integrations";

const originalProvider = process.env.SHIPPING_PROVIDER;
const originalKey = process.env.SHIPPING_API_KEY;
const originalAlcoholApproval = process.env.ALCOHOL_SHIPPING_APPROVED;

afterEach(() => {
  restoreEnv("SHIPPING_PROVIDER", originalProvider);
  restoreEnv("SHIPPING_API_KEY", originalKey);
  restoreEnv("ALCOHOL_SHIPPING_APPROVED", originalAlcoholApproval);
});

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe("shipping safety gates", () => {
  it("blocks alcohol products unless written approval is explicitly configured", () => {
    process.env.SHIPPING_PROVIDER = "test-carrier";
    process.env.SHIPPING_API_KEY = "test-only";
    process.env.ALCOHOL_SHIPPING_APPROVED = "false";

    expect(shippingGuideStatus(true)).toBe("blocked");
  });

  it("does not mistake configured credentials for a working carrier adapter", () => {
    process.env.SHIPPING_PROVIDER = "test-carrier";
    process.env.SHIPPING_API_KEY = "test-only";
    process.env.ALCOHOL_SHIPPING_APPROVED = "true";

    expect(shippingGuideStatus(true)).toBe("adapter-required");
  });

  it("allows evaluating alcohol-free parcels without treating an absent provider as active", () => {
    process.env.SHIPPING_PROVIDER = "disabled";
    process.env.SHIPPING_API_KEY = "";
    process.env.ALCOHOL_SHIPPING_APPROVED = "false";

    expect(shippingGuideStatus(false)).toBe("disabled");
  });

  it("uses configured package dimensions and measured item weights without inventing parcel measurements", () => {
    expect(buildParcel(
      { tareWeightGrams: 80, lengthCm: 24, widthCm: 18, heightCm: 12 },
      [{ quantity: 2, packageWeightGrams: 150 }],
    )).toEqual({ weightGrams: 380, dimensionsCm: { length: 24, width: 18, height: 12 } });
    expect(() => buildParcel(
      { tareWeightGrams: 80, lengthCm: 24, widthCm: 18, heightCm: 12 },
      [{ quantity: 1, packageWeightGrams: null }],
    )).toThrow("Falta registrar el peso medido");
  });
});
