import { OrderStatus, PaymentStatus, Role } from "@prisma/client";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { buildParcel, shippingGuideStatus } from "@/lib/integrations";
import { errorResponse, HttpError, requireSameOrigin } from "@/lib/http";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    await requireRole([Role.ADMIN, Role.MANAGER]);
    const { id } = await context.params;
    const order = await db.order.findUnique({
      where: { id },
      include: { lines: { include: { product: { select: { containsAlcohol: true, packageWeightGrams: true } } } } },
    });
    if (!order) throw new HttpError(404, "Pedido no encontrado.");
    if (order.status !== OrderStatus.PAID || order.paymentStatus !== PaymentStatus.PAID) {
      throw new HttpError(409, "Solo se pueden solicitar guías para pedidos con pago confirmado.");
    }
    if (order.lines.some((line) => line.product.containsAlcohol) && shippingGuideStatus(true) === "blocked") {
      throw new HttpError(409, "Guía bloqueada: solicita y registra autorización escrita de la paquetería para perfume con alcohol.");
    }
    const profileCode = process.env.SHIPPING_PACKAGE_PROFILE ?? "default";
    const profile = await db.packageProfile.findFirst({ where: { code: profileCode, active: true } });
    if (!profile) throw new HttpError(409, `Configura un perfil de paquete medido con código "${profileCode}" antes de cotizar.`);
    try {
      buildParcel(profile, order.lines.map((line) => ({ quantity: line.quantity, packageWeightGrams: line.product.packageWeightGrams })));
    } catch (error) {
      throw new HttpError(409, error instanceof Error ? error.message : "Faltan datos de embalaje medidos.");
    }
    throw new HttpError(503, "El adaptador del transportista no está configurado. No se generó una guía.");
  } catch (error) {
    return errorResponse(error);
  }
}
