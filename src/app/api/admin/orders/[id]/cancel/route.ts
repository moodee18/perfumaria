import { MovementType, OrderStatus, PaymentStatus, Prisma, Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, HttpError, requireSameOrigin } from "@/lib/http";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const actor = await requireRole([Role.ADMIN, Role.MANAGER]);
    const { id } = await context.params;
    const result = await db.$transaction(
      async (tx) => {
        const order = await tx.order.findUnique({ where: { id }, include: { lines: true } });
        if (!order) throw new HttpError(404, "Pedido no encontrado.");
        if (order.status !== OrderStatus.PENDING_PAYMENT || order.paymentStatus !== PaymentStatus.UNPAID) {
          throw new HttpError(409, "Solo se pueden cancelar pedidos pendientes y no pagados. Los reembolsos requieren integración con el proveedor.");
        }
        const updated = await tx.order.updateMany({
          where: { id, status: OrderStatus.PENDING_PAYMENT, paymentStatus: PaymentStatus.UNPAID },
          data: { status: OrderStatus.CANCELLED },
        });
        if (updated.count !== 1) throw new HttpError(409, "El pedido cambió mientras se procesaba la cancelación.");
        for (const line of order.lines) {
          await tx.product.update({ where: { id: line.productId }, data: { stockOnHand: { increment: line.quantity } } });
          await tx.stockMovement.create({
            data: {
              productId: line.productId,
              actorId: actor.id,
              type: MovementType.RESERVATION_RELEASE,
              quantity: line.quantity,
              referenceId: id,
              note: "Liberación de reserva por cancelación de pedido",
            },
          });
        }
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "order.cancelled",
            entityType: "Order",
            entityId: id,
            details: { releasedLines: order.lines.length },
          },
        });
        return { id, status: OrderStatus.CANCELLED };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return NextResponse.json({ order: result });
  } catch (error) {
    return errorResponse(error);
  }
}
