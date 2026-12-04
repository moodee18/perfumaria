import { createHmac, timingSafeEqual } from "node:crypto";
import { OrderStatus, PaymentStatus, Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { errorResponse, HttpError, readLimitedText } from "@/lib/http";

type TestPaymentEvent = {
  id: string;
  type: "payment.succeeded";
  orderId: string;
  amountCents: number;
};

function validSignature(body: string, supplied: string, secret: string) {
  const expected = createHmac("sha256", secret).update(body).digest();
  let received: Buffer;
  try {
    received = Buffer.from(supplied, "hex");
  } catch {
    return false;
  }
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function POST(request: Request) {
  if (process.env.PAYMENT_PROVIDER !== "internal-hmac") {
    return NextResponse.json({ error: "No hay un adaptador de pagos configurado." }, { status: 503 });
  }
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  const signature = request.headers.get("x-webhook-signature") ?? "";
  if (!secret) {
    return NextResponse.json({ error: "Webhook no disponible." }, { status: 503 });
  }
  let rawBody: string;
  try {
    rawBody = await readLimitedText(request, 65536);
  } catch (error) {
    return errorResponse(error);
  }
  if (!validSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Firma de webhook inválida." }, { status: 401 });
  }

  let event: TestPaymentEvent;
  try {
    const value = JSON.parse(rawBody) as Partial<TestPaymentEvent>;
    if (
      typeof value.id !== "string" ||
      value.id.length < 1 ||
      value.id.length > 200 ||
      value.type !== "payment.succeeded" ||
      typeof value.orderId !== "string" ||
      !Number.isSafeInteger(value.amountCents) ||
      (value.amountCents ?? 0) < 0
    ) {
      return NextResponse.json({ error: "Evento no válido." }, { status: 400 });
    }
    event = value as TestPaymentEvent;
  } catch {
    return NextResponse.json({ error: "El cuerpo del webhook no es JSON válido." }, { status: 400 });
  }

  try {
    await db.$transaction(
      async (tx) => {
        await tx.webhookEvent.create({ data: { provider: "internal-hmac", eventId: event.id } });
        const order = await tx.order.findUnique({ where: { id: event.orderId } });
        if (
          !order ||
          order.status !== OrderStatus.PENDING_PAYMENT ||
          order.paymentStatus !== PaymentStatus.UNPAID ||
          order.totalCents !== event.amountCents ||
          order.expiresAt <= new Date()
        ) {
          throw new HttpError(409, "Pedido vencido o importe/estado de pago no coincide.");
        }
        await tx.order.update({
          where: { id: order.id },
          data: { status: OrderStatus.PAID, paymentStatus: PaymentStatus.PAID },
        });
        await tx.webhookEvent.update({
          where: { provider_eventId: { provider: "internal-hmac", eventId: event.id } },
          data: { processedAt: new Date() },
        });
        await tx.auditEvent.create({
          data: {
            action: "payment.webhook.accepted",
            entityType: "Order",
            entityId: order.id,
            details: { provider: "internal-hmac", eventId: event.id },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return NextResponse.json({ received: true });
  } catch (error) {
    const known = error as { code?: string };
    if (known.code === "P2002") return NextResponse.json({ received: true, duplicate: true });
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Payment webhook processing failed", error);
    return NextResponse.json({ error: "No se pudo aplicar el evento de pago." }, { status: 500 });
  }
}
