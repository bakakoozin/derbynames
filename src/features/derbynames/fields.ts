import type { PendingClubPayload } from "~/utils/pending-club";

export const invalidDerbyText = /<script|<ifr|<em|<img|javascript:/i;
export const validDerbyName = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.trim().length <= 255 && !invalidDerbyText.test(value);
export const validRoster = (value: unknown): value is string | null | undefined =>
  value == null || (typeof value === "string" && value.length < 5 && !invalidDerbyText.test(value));

const clubFields = ["website", "facebookUrl", "instagramUrl", "twitterUrl", "logoUrl", "department", "parentClubId"] as const;

export function proposedClub(value: unknown): PendingClubPayload | null {
  if (!value || typeof value !== "object") return null;
  const fields = value as Record<string, unknown>;
  if (typeof fields.name !== "string" || fields.name.trim().length < 2) return null;
  const club: PendingClubPayload = { name: fields.name.trim() };
  for (const key of clubFields) {
    const field = fields[key];
    if (typeof field === "string" && field.trim()) club[key] = field.trim();
  }
  return club;
}
