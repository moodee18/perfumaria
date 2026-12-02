export type IntegrationStatus = "disabled" | "configuration-required" | "adapter-required" | "blocked";

export function integrationStatus(providerEnv: string, credentialEnv: string): IntegrationStatus {
  const provider = process.env[providerEnv]?.trim().toLowerCase();
  if (!provider || provider === "disabled") return "disabled";
  if (!process.env[credentialEnv]?.trim()) return "configuration-required";
  return "adapter-required";
}

export function shippingGuideStatus(containsAlcohol: boolean) {
  if (containsAlcohol && process.env.ALCOHOL_SHIPPING_APPROVED !== "true") return "blocked";
  return integrationStatus("SHIPPING_PROVIDER", "SHIPPING_API_KEY");
}

export interface PaymentAdapter {
  createCheckout(order: { id: string; totalCents: number; currency: "MXN" }): Promise<{ redirectUrl: string }>;
  verifyWebhook(rawBody: string, headers: Headers): Promise<{ eventId: string; orderId: string; amountCents: number }>;
  refund(input: { paymentId: string; amountCents: number; idempotencyKey: string }): Promise<{ refundId: string; status: "pending" | "succeeded" }>;
}

export interface CarrierAdapter {
  quote(input: {
    originPostalCode: string;
    destinationPostalCode: string;
    weightGrams: number;
    dimensionsCm: { length: number; width: number; height: number };
    containsAlcohol: boolean;
  }): Promise<{ amountCents: number; serviceName: string; estimatedDays: number }>;
  createGuide(orderId: string): Promise<{ trackingNumber: string; trackingUrl: string }>;
}

export function buildParcel(
  profile: { tareWeightGrams: number; lengthCm: number; widthCm: number; heightCm: number },
  items: Array<{ quantity: number; packageWeightGrams: number | null }>,
) {
  return {
    weightGrams: items.reduce((sum, item) => {
      if (item.packageWeightGrams === null) throw new Error("Falta registrar el peso medido de uno o más productos.");
      return sum + item.packageWeightGrams * item.quantity;
    }, profile.tareWeightGrams),
    dimensionsCm: { length: profile.lengthCm, width: profile.widthCm, height: profile.heightCm },
  };
}

export interface CfdiAdapter {
  issue(input: { orderId: string; receiverRfc: string; receiverPostalCode: string }): Promise<{ uuid: string; xmlUrl: string; pdfUrl: string }>;
}

export function privacyNoticeConfig() {
  const noticeUrl = process.env.PRIVACY_NOTICE_URL?.trim() ?? "";
  const noticeVersion = process.env.PRIVACY_NOTICE_VERSION?.trim() ?? "";
  try {
    if (new URL(noticeUrl).protocol === "https:" && noticeVersion) {
      return { url: noticeUrl, version: noticeVersion };
    }
  } catch {
    return { url: null, version: null };
  }
  return { url: null, version: null };
}

export function publicIntegrationStatus() {
  const privacyNotice = privacyNoticeConfig();
  return {
    checkoutEnabled: process.env.STORE_CHECKOUT_ENABLED === "true",
    privacyNoticeUrl: privacyNotice.url,
    privacyReady: Boolean(privacyNotice.url && privacyNotice.version),
    payments: integrationStatus("PAYMENT_PROVIDER", "PAYMENT_ACCESS_TOKEN"),
    shipping: integrationStatus("SHIPPING_PROVIDER", "SHIPPING_API_KEY"),
    cfdi: integrationStatus("CFDI_PROVIDER", "CFDI_PAC_API_KEY"),
    alcoholShipping: process.env.ALCOHOL_SHIPPING_APPROVED === "true" ? "written-approval-configured" : "approval-required",
  } as const;
}
