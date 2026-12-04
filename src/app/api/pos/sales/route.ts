import { MovementType, Prisma, Role, SalePaymentMethod } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, HttpError, readJson, requireSameOrigin } from "@/lib/http";
import { saleSchema } from "@/lib/validation";

export async function GET() {
  try {
    await requireRole([Role.ADMIN, Role.MANAGER, Role.CASHIER]);
    const sales = await db.sale.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        lines: {
          include: {
            product: { select: { sku: true, name: true } },
            returns: { select: { quantity: true, refundCents: true, reason: true, createdAt: true } },
          },
        },
      },
    });
    return NextResponse.json({ sales });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await requireRole([Role.ADMIN, Role.MANAGER, Role.CASHIER]);
    const { lines, idempotencyKey } = saleSchema.parse(await readJson(request));
    const quantities = new Map<string, number>();
    for (const line of lines) quantities.set(line.productId, (quantities.get(line.productId) ?? 0) + line.quantity);

    const sale = await db.$transaction(
      async (tx) => {
        const existing = await tx.sale.findUnique({
          where: { idempotencyKey },
          include: { lines: { include: { product: { select: { name: true, sku: true } } } } },
        });
        if (existing) return existing;
        const register = await tx.cashRegister.findFirst({ where: { closedAt: null } });
        if (!register) throw new HttpError(409, "Abre la caja antes de registrar una venta.");
        const products = await tx.product.findMany({
          where: { id: { in: [...quantities.keys()] }, active: true },
        });
        if (products.length !== quantities.size) throw new HttpError(400, "Uno o más productos ya no están disponibles.");

        const saleLines = products.map((product) => {
          const quantity = quantities.get(product.id)!;
          return {
            productId: product.id,
            quantity,
            unitPriceCents: product.priceCents,
            lineTotalCents: product.priceCents * quantity,
          };
        });
        const totalCents = saleLines.reduce((sum, line) => sum + line.lineTotalCents, 0);

        for (const line of saleLines) {
          const changed = await tx.product.updateMany({
            where: { id: line.productId, active: true, stockOnHand: { gte: line.quantity } },
            data: { stockOnHand: { decrement: line.quantity } },
          });
          if (changed.count !== 1) throw new HttpError(409, "Existencia insuficiente. Actualiza el carrito.");
        }

        const created = await tx.sale.create({
          data: {
            idempotencyKey,
            cashierId: actor.id,
            registerId: register.id,
            subtotalCents: totalCents,
            totalCents,
            paymentMethod: SalePaymentMethod.CASH,
            lines: { create: saleLines },
          },
          include: { lines: { include: { product: { select: { name: true, sku: true } } } } },
        });

        for (const line of saleLines) {
          await tx.stockMovement.create({
            data: {
              productId: line.productId,
              actorId: actor.id,
              type: MovementType.POS_SALE,
              quantity: -line.quantity,
              referenceId: created.id,
              note: `Venta de mostrador #${created.receiptNumber}`,
            },
          });
        }
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "pos.sale.completed",
            entityType: "Sale",
            entityId: created.id,
            details: { receiptNumber: created.receiptNumber, totalCents },
          },
        });
        return created;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return NextResponse.json({ sale }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
