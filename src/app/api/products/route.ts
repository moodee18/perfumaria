import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET() {
  const products = await db.product.findMany({
    where: { active: true },
    orderBy: [{ stockOnHand: "desc" }, { name: "asc" }],
    select: {
      id: true,
      sku: true,
      name: true,
      brand: true,
      fragrance: true,
      presentation: true,
      volumeMl: true,
      description: true,
      imageUrl: true,
      priceCents: true,
      stockOnHand: true,
      containsAlcohol: true,
    },
  });
  return NextResponse.json({ products });
}
