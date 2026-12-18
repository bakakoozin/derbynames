import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, like, or } from "drizzle-orm";
import { getDb } from "~/db";
import {
  adminAuditTable, clubsTable, derbynamesTable, derbynameRenameHistoryTable, clubAccessRequestsTable,
  clubMembershipsTable, clubRosterEntriesTable, paymentsTable,
} from "~/db/schema";
import { requireAccount, type Transaction } from "../account/server";
import { body, endpoint, HttpError, json, listOfIds, textField, writeEndpoint } from "../http";

export function audit(tx: Transaction, actorId: number, operation: string, affectedCount: number) {
  return tx.insert(adminAuditTable).values({ actorId, operation, affectedCount });
}

async function ensureClub(tx: Transaction, id: string | null) {
  if (id && !(await tx.select({ id: clubsTable.id }).from(clubsTable).where(eq(clubsTable.id, id)).limit(1)).length) {
    throw new HttpError(404, "Club introuvable.");
  }
}

async function ensureParent(tx: Transaction, id: string, parent: string | null) {
  const seen = new Set([id]);
  for (let cursor = parent; cursor;) {
    if (seen.has(cursor)) throw new HttpError(409, "Une section ne peut pas être son propre parent.");
    seen.add(cursor);
    const [club] = await tx.select({ parent: clubsTable.parentClubId }).from(clubsTable).where(eq(clubsTable.id, cursor)).limit(1);
    if (!club) throw new HttpError(404, "Club parent introuvable.");
    cursor = club.parent;
  }
}

const clubFields = ["website", "facebookUrl", "instagramUrl", "twitterUrl", "logoUrl"] as const;
function link(value: unknown) {
  const field = textField(value, "Lien", 500, true);
  if (!field) return null;
  try {
    const url = new URL(field);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return field;
  } catch { /* Invalid URL. */ }
  throw new HttpError(400, "Lien HTTP ou HTTPS attendu.");
}

export const getDirectory = endpoint(async ({ request }) => {
  await requireAccount(request, true);
  const query = new URL(request.url).searchParams;
  const keyword = (query.get("q") || "").trim().slice(0, 100).replace(/[\\%_]/g, "\\$&");
  const search = "%" + keyword + "%";
  const page = Math.max(0, Math.min(20_000, parseInt(query.get("page") || "0", 10) || 0));
  const db = getDb();
  const id = query.get("id");
  if (id) {
    const [row] = query.get("kind") === "clubs"
      ? await db.select().from(clubsTable).where(eq(clubsTable.id, id)).limit(1)
      : await db.select().from(derbynamesTable).where(eq(derbynamesTable.directoryId, id)).limit(1);
    if (!row) throw new HttpError(404, "Fiche introuvable.");
    return json({ row });
  }
  const clubs = await db.select({ id: clubsTable.id, name: clubsTable.name }).from(clubsTable).orderBy(asc(clubsTable.name));
  if (query.get("kind") === "clubs") {
    const rows = await db.select().from(clubsTable).where(keyword ? like(clubsTable.name, search) : undefined)
      .orderBy(asc(clubsTable.name), asc(clubsTable.id)).limit(51).offset(page * 50);
    return json({ rows: rows.slice(0, 50), next: rows.length > 50, clubs });
  }
  const rows = await db.select().from(derbynamesTable)
    .where(and(
      keyword ? or(like(derbynamesTable.derbyname, search), like(derbynamesTable.name, search), like(derbynamesTable.email, search)) : undefined,
      query.get("status") === "pending" ? eq(derbynamesTable.emailConfirmed, false) : undefined,
    ))
    .orderBy(asc(derbynamesTable.derbyname), asc(derbynamesTable.directoryId)).limit(51).offset(page * 50);
  return json({ rows: rows.slice(0, 50), next: rows.length > 50, clubs });
});

export const postDirectory = writeEndpoint(async ({ request }) => {
  const actor = await requireAccount(request, true);
  const input = await body(request);
  return getDb().transaction(async (tx) => {
    switch (input.action) {
      case "save-club": {
        const requestedId = textField(input.id, "Club", 255, true);
        const id = requestedId || "admin-" + randomUUID();
        const name = textField(input.name, "Nom du club", 255);
        const parentClubId = textField(input.parentClubId, "Club parent", 255, true) || null;
        const department = textField(input.department, "Département", 8, true) || null;
        await ensureClub(tx, requestedId || null);
        await ensureParent(tx, id, parentClubId);
        const links = Object.fromEntries(clubFields.map((key) => [key, link(input[key])]));
        const values = { name, parentClubId, department, ...links };
        if (requestedId) await tx.update(clubsTable).set(values).where(eq(clubsTable.id, id));
        else await tx.insert(clubsTable).values({ id, ...values, source: "admin" });
        await audit(tx, actor.id, input.action, 1);
        return json({ id });
      }
      case "save-entry": {
        const id = textField(input.id, "Fiche", 36);
        const derbyname = textField(input.derbyname, "Derby name", 255);
        const name = textField(input.name, "Nom", 255);
        const numRoster = textField(input.numRoster, "Numéro de roster", 50, true) || null;
        const clubId = textField(input.clubId, "Club", 255, true) || null;
        await ensureClub(tx, clubId);
        const [row] = await tx.select().from(derbynamesTable).where(eq(derbynamesTable.directoryId, id)).for("update");
        if (!row) throw new HttpError(404, "Fiche introuvable.");
        if (derbyname !== row.derbyname) {
          const [duplicate] = await tx.select({ id: derbynamesTable.directoryId }).from(derbynamesTable).where(and(
            eq(derbynamesTable.email, row.email), eq(derbynamesTable.derbyType, row.derbyType), eq(derbynamesTable.derbyname, derbyname),
          )).limit(1);
          if (duplicate && duplicate.id !== id) throw new HttpError(409, "Cette personne possède déjà cette fiche.");
          if (row.emailConfirmed) await tx.insert(derbynameRenameHistoryTable).values({
            email: row.email, derbyType: row.derbyType, oldDerbyname: row.derbyname, newDerbyname: derbyname,
            numRoster: row.numRoster, clubId: row.clubId,
          });
        }
        await tx.update(derbynamesTable).set({ derbyname, name, numRoster, clubId }).where(eq(derbynamesTable.directoryId, id));
        await audit(tx, actor.id, input.action, 1);
        return json({ id });
      }
      case "move-entries":
      case "delete-entries": {
        const ids = listOfIds(input.ids);
        const matching = inArray(derbynamesTable.directoryId, ids);
        if ((await tx.select({ id: derbynamesTable.directoryId }).from(derbynamesTable).where(matching).for("update")).length !== ids.length) {
          throw new HttpError(409, "La sélection a changé. Rechargez la liste.");
        }
        if (input.action === "delete-entries") await tx.delete(derbynamesTable).where(matching);
        else {
          const clubId = textField(input.clubId, "Club", 255, true) || null;
          await ensureClub(tx, clubId);
          await tx.update(derbynamesTable).set({ clubId }).where(matching);
        }
        await audit(tx, actor.id, input.action, ids.length);
        return json({ affected: ids.length });
      }
      case "delete-clubs": {
        const ids = listOfIds(input.ids);
        const matching = inArray(clubsTable.id, ids);
        if ((await tx.select({ id: clubsTable.id }).from(clubsTable).where(matching).for("update")).length !== ids.length) {
          throw new HttpError(409, "La sélection a changé. Rechargez la liste.");
        }
        const entries = await tx.select({ id: derbynamesTable.directoryId }).from(derbynamesTable).where(inArray(derbynamesTable.clubId, ids)).limit(1);
        const sections = await tx.select({ id: clubsTable.id }).from(clubsTable).where(inArray(clubsTable.parentClubId, ids));
        const access = await tx.select({ id: clubAccessRequestsTable.id }).from(clubAccessRequestsTable).where(inArray(clubAccessRequestsTable.clubId, ids)).limit(1);
        const members = await tx.select({ id: clubMembershipsTable.id }).from(clubMembershipsTable).where(inArray(clubMembershipsTable.clubId, ids)).limit(1);
        const roster = await tx.select({ id: clubRosterEntriesTable.id }).from(clubRosterEntriesTable).where(inArray(clubRosterEntriesTable.clubId, ids)).limit(1);
        const payments = await tx.select({ id: paymentsTable.id }).from(paymentsTable).where(inArray(paymentsTable.clubId, ids)).limit(1);
        if (entries.length || sections.some((section) => !ids.includes(section.id)) || access.length || members.length || roster.length || payments.length) {
          throw new HttpError(409, "Réaffectez les fiches et les sections et vérifiez les données premium liées avant de supprimer ce club.");
        }
        await tx.delete(clubsTable).where(matching);
        await audit(tx, actor.id, input.action, ids.length);
        return json({ affected: ids.length });
      }
      default: throw new HttpError(400, "Action inconnue.");
    }
  });
});
