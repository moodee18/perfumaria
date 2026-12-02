import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { releaseExpiredOrders } from "@/lib/orders";

export async function GET() {
  try {
    await requireRole([Role.ADMIN, Role.MANAGER]);
    await releaseExpiredOrders();
    const orders = await db.order.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { lines: { include: { product: { select: { name: true, sku: true } } } } },
    });
    return NextResponse.json({ orders });
  } catch (error) {
    return errorResponse(error);
  }
}
