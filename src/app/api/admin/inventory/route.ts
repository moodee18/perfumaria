import { MovementType, Prisma, Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, HttpError, readJson, requireSameOrigin } from "@/lib/http";
import { inventoryAdjustmentSchema } from "@/lib/validation";

export async function GET() {
  try {
    await requireRole([Role.ADMIN, Role.MANAGER]);
    const movements = await db.stockMovement.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        product: { select: { name: true, sku: true } },
        actor: { select: { name: true } },
      },
    });
    return NextResponse.json({ movements });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await requireRole([Role.ADMIN, Role.MANAGER]);
    const input = inventoryAdjustmentSchema.parse(await readJson(request));
    const movement = await db.$transaction(async (tx) => {
      const where: Prisma.ProductWhereInput = {
        id: input.productId,
        ...(input.quantity < 0 ? { stockOnHand: { gte: Math.abs(input.quantity) } } : {}),
      };
      const changed = await tx.product.updateMany({
        where,
        data:
          input.quantity < 0
            ? { stockOnHand: { decrement: Math.abs(input.quantity) } }
            : { stockOnHand: { increment: input.quantity } },
      });
      if (changed.count !== 1) throw new HttpError(409, "Producto inexistente o el ajuste dejaría el stock en negativo.");
      const entry = await tx.stockMovement.create({
        data: {
          productId: input.productId,
          actorId: actor.id,
          type: MovementType.ADJUSTMENT,
          quantity: input.quantity,
          note: input.note,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "inventory.adjusted",
          entityType: "Product",
          entityId: input.productId,
          details: { quantity: input.quantity, note: input.note },
        },
      });
      return entry;
    });
    return NextResponse.json({ movement }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
