import { compare } from "bcryptjs";
import { NextResponse } from "next/server";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, readJson, requireSameOrigin } from "@/lib/http";
import { loginSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const body = loginSchema.parse(await readJson(request));
    const user = await db.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (!user || user.disabled || !(await compare(body.password, user.passwordHash))) {
      return NextResponse.json({ error: "Correo o contraseña incorrectos." }, { status: 401 });
    }
    await createSession(user.id);
    return NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
