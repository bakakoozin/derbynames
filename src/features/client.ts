export class ApiError extends Error {
  constructor(public status: number, public data: Record<string, unknown>) {
    super(typeof data.error === "string" ? data.error : "Le serveur ne répond pas.");
  }
}

export async function api<T>(url: string, input?: unknown): Promise<T> {
  const response = await fetch(url, input === undefined ? { cache: "no-store" } : {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, result);
  return result as T;
}

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Une erreur est survenue.";
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
