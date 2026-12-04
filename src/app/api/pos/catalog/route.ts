import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";

export async function GET() {
  try {
    await requireRole([Role.ADMIN, Role.MANAGER, Role.CASHIER]);
    const products = await db.product.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        sku: true,
        barcode: true,
        name: true,
        brand: true,
        fragrance: true,
        presentation: true,
        priceCents: true,
        stockOnHand: true,
        lowStockAt: true,
        containsAlcohol: true,
      },
    });
    return NextResponse.json({ products });
  } catch (error) {
    return errorResponse(error);
  }
}
