import { MovementType, Prisma, Role, SalePaymentMethod, SaleReturn } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, HttpError, readJson, requireSameOrigin } from "@/lib/http";
import { returnSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await requireRole([Role.ADMIN, Role.MANAGER, Role.CASHIER]);
    const input = returnSchema.parse(await readJson(request));
    let returned: SaleReturn;
    try {
      returned = await db.$transaction(
        async (tx) => {
        const existing = await tx.saleReturn.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
        if (existing) return existing;
        const line = await tx.saleLine.findUnique({
          where: { id: input.saleLineId },
          include: { sale: true, product: { select: { name: true } } },
        });
        if (!line) throw new HttpError(404, "Línea de venta no encontrada.");
        if (line.sale.paymentMethod !== SalePaymentMethod.CASH) {
          throw new HttpError(409, "Solo se devuelven ventas de efectivo. Los reembolsos en línea requieren el proveedor de pago.");
        }
        if (line.returnedQuantity + input.quantity > line.quantity) {
          throw new HttpError(409, "La cantidad supera las unidades que aún pueden devolverse.");
        }
        const register = await tx.cashRegister.findFirst({ where: { closedAt: null } });
        if (!register) throw new HttpError(409, "Abre la caja para registrar la devolución y el reembolso en efectivo.");

        const changed = await tx.saleLine.updateMany({
          where: { id: line.id, returnedQuantity: line.returnedQuantity },
          data: { returnedQuantity: { increment: input.quantity } },
        });
        if (changed.count !== 1) throw new HttpError(409, "La devolución cambió en paralelo. Actualiza la lista de ventas.");

        const refundCents = line.unitPriceCents * input.quantity;
        const entry = await tx.saleReturn.create({
          data: {
            idempotencyKey: input.idempotencyKey,
            saleLineId: line.id,
            cashierId: actor.id,
            quantity: input.quantity,
            refundCents,
            reason: input.reason,
          },
        });
        await tx.product.update({
          where: { id: line.productId },
          data: { stockOnHand: { increment: input.quantity } },
        });
        await tx.cashRegister.update({
          where: { id: register.id },
          data: { refundCents: { increment: refundCents } },
        });
        await tx.stockMovement.create({
          data: {
            productId: line.productId,
            actorId: actor.id,
            type: MovementType.CUSTOMER_RETURN,
            quantity: input.quantity,
            referenceId: entry.id,
            note: `Devolución de efectivo por ${line.product.name}: ${input.reason}`,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "pos.return.completed",
            entityType: "SaleReturn",
            entityId: entry.id,
            details: { saleId: line.saleId, quantity: input.quantity, refundCents },
          },
        });
        return entry;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      const known = error as { code?: string };
      if (known.code !== "P2002") throw error;
      const duplicate = await db.saleReturn.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (!duplicate) throw error;
      return NextResponse.json({ returned: duplicate }, { status: 200 });
    }
    return NextResponse.json({ returned }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
