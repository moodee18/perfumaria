import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { createInternalEan13 } from "@/lib/barcodes";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, HttpError, readJson, requireSameOrigin } from "@/lib/http";
import { barcodeAssignmentSchema } from "@/lib/validation";

export async function GET() {
  try {
    await requireRole([Role.ADMIN, Role.MANAGER]);
    const [products, assigned] = await Promise.all([
      db.product.findMany({
        where: { barcode: null },
        orderBy: { name: "asc" },
        select: { id: true, sku: true, name: true, brand: true, fragrance: true, presentation: true },
      }),
      db.product.findMany({
        where: { barcode: { not: null } },
        orderBy: { name: "asc" },
        select: { id: true, sku: true, name: true, brand: true, fragrance: true, presentation: true, barcode: true },
      }),
    ]);
    return NextResponse.json({ products, assigned });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await requireRole([Role.ADMIN, Role.MANAGER]);
    const { productIds } = barcodeAssignmentSchema.parse(await readJson(request));
    const products = await db.$transaction(async (tx) => {
      const assigned = [];
      for (const productId of productIds) {
        const product = await tx.product.findFirst({
          where: { id: productId, barcode: null },
          select: { id: true, sku: true, name: true, brand: true, fragrance: true, presentation: true },
        });
        if (!product) throw new HttpError(409, "Uno o más productos ya tienen código o dejaron de estar disponibles.");

        let barcode: string;
        do {
          const [sequence] = await tx.$queryRaw<Array<{ value: bigint }>>`SELECT nextval('product_barcode_seq') AS value`;
          barcode = createInternalEan13(sequence.value);
        } while (
          await tx.product.findUnique({ where: { barcode }, select: { id: true } }) ||
          await tx.productBarcodeRegistry.findUnique({ where: { barcode }, select: { productId: true } })
        );

        const changed = await tx.product.updateMany({
          where: { id: product.id, barcode: null },
          data: { barcode },
        });
        if (changed.count !== 1) throw new HttpError(409, "El producto cambió mientras se asignaba el código. Actualiza la lista.");

        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "product.barcode.assigned",
            entityType: "Product",
            entityId: product.id,
            details: { sku: product.sku, barcode },
          },
        });
        assigned.push({ ...product, barcode });
      }
      return assigned;
    });
    return NextResponse.json({ products }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
