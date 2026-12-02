import { Prisma, Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, HttpError, readJson, requireSameOrigin } from "@/lib/http";
import { registerSchema } from "@/lib/validation";

export async function GET() {
  try {
    await requireRole([Role.ADMIN, Role.MANAGER, Role.CASHIER]);
    const register = await db.cashRegister.findFirst({
      where: { closedAt: null },
      orderBy: { openedAt: "desc" },
      select: {
        id: true,
        openingCents: true,
        refundCents: true,
        openedAt: true,
        openedBy: { select: { name: true } },
      },
    });
    return NextResponse.json({ register });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await requireRole([Role.ADMIN, Role.MANAGER, Role.CASHIER]);
    const input = registerSchema.parse(await readJson(request));
    const register = await db.$transaction(
      async (tx) => {
        const open = await tx.cashRegister.findFirst({ where: { closedAt: null } });
        if (input.action === "open") {
          if (open) throw new HttpError(409, "Ya hay una caja abierta.");
          const created = await tx.cashRegister.create({
            data: { openingCents: input.openingCents, openedById: actor.id },
          });
          await tx.auditEvent.create({
            data: {
              actorId: actor.id,
              action: "register.opened",
              entityType: "CashRegister",
              entityId: created.id,
              details: { openingCents: input.openingCents },
            },
          });
          return created;
        }
        if (!open) throw new HttpError(409, "No hay una caja abierta.");
        const closed = await tx.cashRegister.update({
          where: { id: open.id },
          data: { closingCents: input.closingCents, closedAt: new Date(), closedById: actor.id },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "register.closed",
            entityType: "CashRegister",
            entityId: open.id,
            details: { closingCents: input.closingCents },
          },
        });
        return closed;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return NextResponse.json({ register }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
