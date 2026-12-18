import type { APIEvent } from "@solidjs/start/server";
import mysql, { type RowDataPacket } from "mysql2/promise";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function json(data: unknown, status = 200, headers?: HeadersInit) {
  const resultHeaders = new Headers(headers);
  resultHeaders.set("Cache-Control", "no-store");
  return Response.json(data, { status, headers: resultHeaders });
}

export function endpoint(handler: (event: APIEvent) => Promise<Response>) {
  return async (event: APIEvent) => {
    try {
      return await handler(event);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error("Échec API", error instanceof Error ? error.name : "UnknownError");
      return json({ error: "Une erreur est survenue." }, 500);
    }
  };
}

export async function readBody(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "Corps de requête manquant.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new HttpError(413, "Fichier ou formulaire trop volumineux.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function body(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    throw new HttpError(415, "Format JSON requis.");
  }
  const bytes = await readBody(request, 128 * 1024);
  try {
    const data: unknown = JSON.parse(bytes.toString("utf8"));
    if (data && typeof data === "object" && !Array.isArray(data)) return data as Record<string, unknown>;
  } catch { /* Invalid JSON is handled below. */ }
  throw new HttpError(400, "Formulaire invalide.");
}

export function requireSameOrigin(request: Request) {
  const expected = new URL(process.env.FRONTEND_URL || request.url).origin;
  if (request.headers.get("origin") !== expected) throw new HttpError(403, "Origine non autorisée.");
}

/** Serializes HTTP writes across app instances, including the legacy validation routes. */
export async function withWrite<T>(run: () => Promise<T>): Promise<T> {
  const connection = await mysql.createConnection(process.env.DATABASE_URL!);
  try {
    const [rows] = await connection.query<RowDataPacket[]>(
      "SELECT GET_LOCK(CONCAT('dn:', LEFT(SHA2(DATABASE(), 256), 60)), 5) AS acquired",
    );
    if (rows[0]?.acquired !== 1) throw new HttpError(503, "Une opération est en cours. Réessayez.");
    return await run();
  } finally {
    // Closing the dedicated connection releases the lock, including on failure.
    await connection.end().catch(() => connection.destroy());
  }
}

export function writeEndpoint(handler: (event: APIEvent) => Promise<Response>) {
  return endpoint(async (event) => {
    requireSameOrigin(event.request);
    return withWrite(() => handler(event));
  });
}

export function legacyWrite(handler: (event: APIEvent) => Promise<Response>) {
  return endpoint((event) => withWrite(() => handler(event)));
}

export function textField(value: unknown, label: string, maximum: number, optional = false) {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length > maximum || (!optional && text.length === 0)) throw new HttpError(400, label + " invalide.");
  return text;
}

export function listOfIds(value: unknown, maximum?: number): string[] {
  if (!Array.isArray(value) || !value.length || (maximum !== undefined && value.length > maximum) ||
      value.some((id) => typeof id !== "string" || !id || id.length > 255)) {
    throw new HttpError(400, "Sélection invalide.");
  }
  return [...new Set<string>(value)];
}
