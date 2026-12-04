import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, readJson, requireSameOrigin } from "@/lib/http";
import { productSchema } from "@/lib/validation";

export async function GET() {
  try {
    await requireRole([Role.ADMIN, Role.MANAGER]);
    const products = await db.product.findMany({ orderBy: { updatedAt: "desc" } });
    return NextResponse.json({ products });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await requireRole([Role.ADMIN, Role.MANAGER]);
    const input = productSchema.parse(await readJson(request));
    const product = await db.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          ...input,
          barcode: input.barcode || null,
          imageUrl: input.imageUrl || null,
        },
      });
      if (created.stockOnHand > 0) {
        await tx.stockMovement.create({
          data: {
            productId: created.id,
            actorId: actor.id,
            type: "RECEIPT",
            quantity: created.stockOnHand,
            note: "Existencia inicial al crear el producto",
          },
        });
      }
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "product.created",
          entityType: "Product",
          entityId: created.id,
          details: { sku: created.sku },
        },
      });
      return created;
    });
    return NextResponse.json({ product }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
