import { and, eq, sql } from "drizzle-orm";
import { getDb } from "~/db";
import { actionsTable, clubsTable, derbynamesTable, derbynameRenameHistoryTable, historyTable } from "~/db/schema";
import { makeUserProposedClubId } from "~/utils/pending-club";
import { invalidDerbyText, proposedClub, validDerbyName, validRoster } from "../derbynames/fields";
import { HttpError, textField } from "../http";

export async function saveAccountEntry(account: { id: number; email: string }, input: Record<string, unknown>) {
  const id = textField(input.id, "Fiche", 36);
  const name = input.name;
  const roster = input.numRoster;
  if (!validDerbyName(name)) throw new HttpError(400, "Derby name invalide.");
  const newClub = proposedClub(input.newClub);
  if (input.newClub != null && (!newClub || invalidDerbyText.test(JSON.stringify(newClub)))) {
    throw new HttpError(400, "Club proposé invalide.");
  }
  const derbyname = name.trim();
  return getDb().transaction(async (tx) => {
    const owned = and(eq(derbynamesTable.directoryId, id), eq(derbynamesTable.userId, account.id), eq(derbynamesTable.emailConfirmed, true));
    const [row] = await tx.select().from(derbynamesTable).where(owned).for("update");
    if (!row) throw new HttpError(404, "Fiche introuvable.");
    if (roster !== undefined && roster !== row.numRoster && !validRoster(roster)) throw new HttpError(400, "Numéro de roster invalide.");
    const sameType = and(eq(derbynamesTable.email, row.email), eq(derbynamesTable.derbyType, row.derbyType));
    const [duplicate] = await tx.select({ id: derbynamesTable.directoryId }).from(derbynamesTable)
      .where(and(sameType, eq(derbynamesTable.derbyname, derbyname), eq(derbynamesTable.emailConfirmed, true))).limit(1);
    if (duplicate && duplicate.id !== id) throw new HttpError(409, "Vous possédez déjà cette fiche.");

    let clubId = row.clubId;
    if (newClub) {
      const proposedName = textField(newClub.name, "Nom du club", 255);
      const parentClubId = textField(newClub.parentClubId, "Club parent", 255, true) || null;
      if (parentClubId && !(await tx.select({ id: clubsTable.id }).from(clubsTable).where(eq(clubsTable.id, parentClubId))).length) {
        throw new HttpError(404, "Club parent introuvable.");
      }
      clubId = makeUserProposedClubId(proposedName);
      await tx.insert(clubsTable).values({
        id: clubId, name: proposedName, parentClubId, source: "user_proposed",
        department: textField(newClub.department, "Département", 8, true) || null,
        website: textField(newClub.website, "Site web", 500, true) || null,
        facebookUrl: textField(newClub.facebookUrl, "Facebook", 500, true) || null,
        instagramUrl: textField(newClub.instagramUrl, "Instagram", 500, true) || null,
        twitterUrl: textField(newClub.twitterUrl, "X / Twitter", 500, true) || null,
        logoUrl: textField(newClub.logoUrl, "Logo", 500, true) || null,
      });
    } else if (input.clubId !== undefined && input.clubId !== "autre") {
      const selected = textField(input.clubId, "Club", 255, true);
      if (selected && !(await tx.select({ id: clubsTable.id }).from(clubsTable).where(eq(clubsTable.id, selected))).length) {
        throw new HttpError(404, "Club introuvable.");
      }
      clubId = selected || null;
    }

    await tx.update(actionsTable).set({ status: "cancelled", completedAt: new Date() }).where(and(
      eq(actionsTable.userId, account.id), eq(actionsTable.actionType, "derbyname.confirm"), eq(actionsTable.status, "pending"),
      sql`CASE WHEN JSON_VALID(${actionsTable.payload}) THEN JSON_UNQUOTE(JSON_EXTRACT(${actionsTable.payload}, '$.derbyType')) END = ${row.derbyType}`,
    ));
    await tx.delete(derbynamesTable).where(and(sameType, eq(derbynamesTable.emailConfirmed, false)));
    const numRoster = typeof roster === "string" ? roster.trim() || null : roster === null ? null : row.numRoster;
    if (row.derbyname.toLowerCase() !== derbyname.toLowerCase()) {
      await tx.insert(derbynameRenameHistoryTable).values({
        email: row.email, derbyType: row.derbyType, oldDerbyname: row.derbyname, newDerbyname: derbyname,
        numRoster: row.numRoster ?? numRoster, clubId: row.clubId ?? clubId,
      });
    }
    await tx.update(derbynamesTable).set({ derbyname, name: derbyname, numRoster, clubId }).where(owned);
    if (row.clubId !== clubId) await tx.insert(historyTable).values({
      derbyname, action: "club_changed", field: "clubId", oldValue: row.clubId ?? "", newValue: clubId ?? "", changedBy: account.email,
    });
    return { ok: true, id };
  });
}
