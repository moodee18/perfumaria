import { MovementType, OrderStatus, Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export async function releaseExpiredOrders(now = new Date()) {
  const expired = await db.order.findMany({
    where: { status: OrderStatus.PENDING_PAYMENT, expiresAt: { lte: now } },
    select: { id: true },
    take: 100,
  });

  for (const { id } of expired) {
    await db.$transaction(
      async (tx) => {
        const order = await tx.order.findFirst({
          where: { id, status: OrderStatus.PENDING_PAYMENT, expiresAt: { lte: now } },
          include: { lines: true },
        });
        if (!order) return;

        const cancelled = await tx.order.updateMany({
          where: { id, status: OrderStatus.PENDING_PAYMENT },
          data: { status: OrderStatus.CANCELLED },
        });
        if (cancelled.count !== 1) return;

        for (const line of order.lines) {
          await tx.product.update({
            where: { id: line.productId },
            data: { stockOnHand: { increment: line.quantity } },
          });
          await tx.stockMovement.create({
            data: {
              productId: line.productId,
              type: MovementType.RESERVATION_RELEASE,
              quantity: line.quantity,
              referenceId: order.id,
              note: "Liberación de reserva de pedido vencido",
            },
          });
        }
        await tx.auditEvent.create({
          data: {
            action: "order.reservation.expired",
            entityType: "Order",
            entityId: order.id,
            details: { releasedLines: order.lines.length },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
