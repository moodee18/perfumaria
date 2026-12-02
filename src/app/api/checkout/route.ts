import { MovementType, OrderStatus, PaymentStatus, Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { errorResponse, HttpError, readJson, requireSameOrigin } from "@/lib/http";
import { privacyNoticeConfig } from "@/lib/integrations";
import { releaseExpiredOrders } from "@/lib/orders";
import { checkoutSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    if (process.env.STORE_CHECKOUT_ENABLED !== "true") {
      throw new HttpError(503, "La tienda en línea aún no está habilitada para recibir pedidos.");
    }
    const privacyNotice = privacyNoticeConfig();
    if (!privacyNotice.version || !privacyNotice.url) {
      throw new HttpError(503, "Publica y configura un aviso de privacidad HTTPS antes de recopilar datos de pedidos.");
    }

    const input = checkoutSchema.parse(await readJson(request));
    const quantities = new Map<string, number>();
    for (const line of input.lines) {
      quantities.set(line.productId, (quantities.get(line.productId) ?? 0) + line.quantity);
    }
    if ([...quantities.values()].some((quantity) => quantity > 50)) {
      throw new HttpError(400, "La cantidad por producto excede el límite permitido.");
    }

    await releaseExpiredOrders();
    const existing = await db.order.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      select: { id: true, status: true, totalCents: true },
    });
    if (existing) return NextResponse.json({ order: existing }, { status: 200 });

    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    let order: { id: string; status: OrderStatus; totalCents: number };
    try {
      order = await db.$transaction(
        async (tx) => {
        const products = await tx.product.findMany({
          where: { id: { in: [...quantities.keys()] }, active: true },
        });
        if (products.length !== quantities.size) throw new HttpError(400, "Uno o más productos ya no están disponibles.");

        const lines = products.map((product) => {
          const quantity = quantities.get(product.id)!;
          return {
            productId: product.id,
            quantity,
            unitPriceCents: product.priceCents,
            lineTotalCents: product.priceCents * quantity,
          };
        });
        const totalCents = lines.reduce((sum, line) => sum + line.lineTotalCents, 0);

        for (const line of lines) {
          const changed = await tx.product.updateMany({
            where: { id: line.productId, active: true, stockOnHand: { gte: line.quantity } },
            data: { stockOnHand: { decrement: line.quantity } },
          });
          if (changed.count !== 1) throw new HttpError(409, "Existencia insuficiente. Actualiza el carrito.");
        }

        const created = await tx.order.create({
          data: {
            idempotencyKey: input.idempotencyKey,
            customerName: input.customerName,
            customerEmail: input.customerEmail.toLowerCase(),
            customerPhone: input.customerPhone,
            shippingAddress: input.shippingAddress,
            shippingPostalCode: input.shippingPostalCode,
            privacyNoticeVersion: privacyNotice.version,
            subtotalCents: totalCents,
            totalCents,
            expiresAt,
            status: OrderStatus.PENDING_PAYMENT,
            paymentStatus: PaymentStatus.UNPAID,
            lines: { create: lines },
          },
          select: { id: true, status: true, totalCents: true },
        });

        for (const line of lines) {
          await tx.stockMovement.create({
            data: {
              productId: line.productId,
              type: MovementType.WEB_RESERVATION,
              quantity: -line.quantity,
              referenceId: created.id,
              note: "Reserva temporal de pedido en línea; pendiente de pago",
            },
          });
        }
        await tx.auditEvent.create({
          data: {
            action: "order.created",
            entityType: "Order",
            entityId: created.id,
            details: { totalCents, expiresAt: expiresAt.toISOString() },
          },
        });
        return created;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      const known = error as { code?: string };
      if (known.code !== "P2002") throw error;
      const duplicate = await db.order.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true, status: true, totalCents: true },
      });
      if (!duplicate) throw error;
      return NextResponse.json({ order: duplicate }, { status: 200 });
    }

    return NextResponse.json(
      {
        order: { ...order, expiresAt: expiresAt.toISOString() },
        notice: "Pedido pendiente, no pagado. El equipo debe confirmar costo de envío y pago antes de surtir.",
      },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
