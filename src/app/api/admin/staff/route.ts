import { hash } from "bcryptjs";
import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, readJson, requireSameOrigin } from "@/lib/http";
import { staffSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await requireRole([Role.ADMIN]);
    const input = staffSchema.parse(await readJson(request));
    const passwordHash = await hash(input.password, 12);
    const user = await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: input.email.toLowerCase(),
          name: input.name,
          passwordHash,
          role: input.role,
        },
        select: { id: true, email: true, name: true, role: true },
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "staff.created",
          entityType: "User",
          entityId: created.id,
          details: { role: created.role },
        },
      });
      return created;
    });
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
