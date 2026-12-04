import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function errorResponse(error: unknown) {
  if (error instanceof HttpError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "Hay datos incompletos o inválidos.", issues: error.issues },
      { status: 400 },
    );
  }
  const known = error as { code?: string };
  if (known?.code === "P2002") {
    return NextResponse.json({ error: "El registro ya existe; revisa los identificadores únicos." }, { status: 409 });
  }
  if (known?.code === "P2034") {
    return NextResponse.json({ error: "La operación coincidió con otro cambio. Actualiza e inténtalo de nuevo." }, { status: 409 });
  }
  console.error("Unhandled API error", error);
  return NextResponse.json({ error: "Ocurrió un error interno." }, { status: 500 });
}

export async function readJson(request: Request) {
  const body = await readLimitedText(request, 1_048_576);
  try {
    return JSON.parse(body);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "El cuerpo de la solicitud no es JSON válido.");
  }
}

export async function readLimitedText(request: Request, maxBytes: number) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > maxBytes) throw new HttpError(413, "La solicitud excede el tamaño permitido.");
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, "La solicitud excede el tamaño permitido.");
    }
    chunks.push(value);
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

export function requireSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const expected = process.env.APP_ORIGIN;
  let matches = false;
  try {
    matches = Boolean(origin && expected && new URL(origin).origin === new URL(expected).origin);
  } catch {
    matches = false;
  }
  if (!matches) {
    throw new HttpError(403, "Origen de solicitud no permitido.");
  }
}
