import { OrderStatus, PaymentStatus, Role } from "@prisma/client";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { integrationStatus } from "@/lib/integrations";
import { errorResponse, HttpError, requireSameOrigin } from "@/lib/http";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    await requireRole([Role.ADMIN, Role.MANAGER]);
    const { id } = await context.params;
    const order = await db.order.findUnique({ where: { id }, select: { status: true, paymentStatus: true } });
    if (!order) throw new HttpError(404, "Pedido no encontrado.");
    if (order.status !== OrderStatus.PAID || order.paymentStatus !== PaymentStatus.PAID) {
      throw new HttpError(409, "Solo se puede solicitar CFDI para un pedido con pago confirmado.");
    }
    if (integrationStatus("CFDI_PROVIDER", "CFDI_PAC_API_KEY") !== "disabled") {
      throw new HttpError(503, "El adaptador de PAC y las validaciones fiscales aún no están implementados.");
    }
    throw new HttpError(503, "CFDI no configurado. No se timbró ni generó un comprobante.");
  } catch (error) {
    return errorResponse(error);
  }
}
