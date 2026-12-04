import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, readJson, requireSameOrigin } from "@/lib/http";
import { packageProfileSchema } from "@/lib/validation";

export async function GET() {
  try {
    await requireRole([Role.ADMIN, Role.MANAGER]);
    const profiles = await db.packageProfile.findMany({ where: { active: true }, orderBy: { name: "asc" } });
    return NextResponse.json({ profiles });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await requireRole([Role.ADMIN, Role.MANAGER]);
    const input = packageProfileSchema.parse(await readJson(request));
    const profile = await db.$transaction(async (tx) => {
      const created = await tx.packageProfile.create({ data: input });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "shipping.package-profile.created",
          entityType: "PackageProfile",
          entityId: created.id,
          details: {
            code: created.code,
            dimensionsCm: { length: created.lengthCm, width: created.widthCm, height: created.heightCm },
            tareWeightGrams: created.tareWeightGrams,
          },
        },
      });
      return created;
    });
    return NextResponse.json({ profile }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
