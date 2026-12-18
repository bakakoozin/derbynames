import { createHmac } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import {
  accountsTable, actionsTable, clubAccessRequestsTable, clubMembershipsTable, clubRosterEntriesTable,
  contactRepliesTable, contactsTable, derbynamesTable, derbynameRenameHistoryTable, emailLinksTable,
  historyTable, lineupResultsTable, lineupTable, privacyErasuresTable, privacyExportsTable, sessionsTable, usersTable,
} from "~/db/schema";
import type { Database, Transaction } from "../account/server";
import { HttpError } from "../http";
import { cleanWorkspace, workspaceOf } from "../lineup/workspace";
import type { MatchDetails } from "../lineup/match";

export function privacySignature(value: string) {
  const key = process.env.PRIVACY_KEY;
  if (!key || key.length < 32) throw new HttpError(503, "La clé de protection des données doit être configurée.");
  return createHmac("sha256", key).update(value).digest("hex");
}

export const subjectDigest = (email: string) => privacySignature("subject:" + email.trim().toLowerCase());

export async function collectSubject(db: Database, email: string) {
  const [user] = await db.select().from(usersTable).where(eq(usersTable.email, email)).limit(1);
  const requests = await db.select().from(contactsTable).where(eq(contactsTable.email, email));
  const contactIds = requests.map(({ id }) => id);
  const [account, entries, renames, history, actions, clubRequests, memberships, roster, replies, lineups, allLineups, allMatchResults] = await Promise.all([
    user ? db.select().from(accountsTable).where(eq(accountsTable.userId, user.id)) : [],
    db.select().from(derbynamesTable).where(eq(derbynamesTable.email, email)),
    db.select().from(derbynameRenameHistoryTable).where(eq(derbynameRenameHistoryTable.email, email)),
    db.select().from(historyTable).where(eq(historyTable.changedBy, email)),
    user ? db.select({
      type: actionsTable.actionType, status: actionsTable.status, createdAt: actionsTable.createdAt, completedAt: actionsTable.completedAt,
    }).from(actionsTable).where(eq(actionsTable.userId, user.id)) : [],
    db.select().from(clubAccessRequestsTable).where(eq(clubAccessRequestsTable.requesterEmail, email)),
    db.select().from(clubMembershipsTable).where(eq(clubMembershipsTable.email, email)),
    db.select().from(clubRosterEntriesTable).where(eq(clubRosterEntriesTable.email, email)),
    contactIds.length ? db.select({
      contactId: contactRepliesTable.contactId, message: contactRepliesTable.message,
      sentAt: contactRepliesTable.createdAt,
    }).from(contactRepliesTable).where(and(inArray(contactRepliesTable.contactId, contactIds), eq(contactRepliesTable.status, "sent"))) : [],
    user ? db.select().from(lineupTable).where(eq(lineupTable.userId, user.id)) : [],
    db.select({ userId: lineupTable.userId, state: lineupTable.state }).from(lineupTable),
    db.select().from(lineupResultsTable),
  ]);
  const ownedIds = new Set(entries.map(({ directoryId }) => directoryId));
  const isOwnedPlayer = (player: { directoryId?: string }) => Boolean(player.directoryId && ownedIds.has(player.directoryId));
  const ownLineups = lineups.map(({ state, userId }) => {
    const stored = workspaceOf(state, userId);
    const references = new Map(stored.players.map((player, index) => [player.id, "joueur-" + (index + 1)]));
    return {
      drafts: stored.drafts.map(({ title, date, lineups }) => ({
        title, date, lineups: lineups.map((line) => Object.fromEntries(
          Object.entries(line).map(([role, id]) => [role, id ? references.get(id) : null]),
        )),
      })),
      players: stored.players.map((player) => isOwnedPlayer(player)
        ? { ref: references.get(player.id), derbyName: player.derbyName, rosterNumber: player.rosterNumber, positionAffinity: player.positionAffinity }
        : { ref: references.get(player.id) }),
    };
  });
  const linkedEntries = allLineups.flatMap(({ state, userId }) => workspaceOf(state, userId).players
    .filter(isOwnedPlayer).map(({ derbyName, rosterNumber, positionAffinity }) => ({ derbyName, rosterNumber, positionAffinity })),
  );
  const matchResults = allMatchResults.filter((row) => row.userId === user?.id).map(({ finishedAt, rotations, penalties, details }) => {
    const report = details as MatchDetails | null;
    return {
      finishedAt, rotations, penalties, details: report && {
        title: report.title, date: report.date, jams: report.jams,
        players: report.players.filter(isOwnedPlayer).map(({ derbyName, rosterNumber, penalties, positions }) =>
          ({ derbyName, rosterNumber, penalties, positions })),
      },
    };
  });
  const linkedMatchResults = allMatchResults.filter((row) => row.userId !== user?.id).flatMap(({ finishedAt, details }) =>
    ((details as MatchDetails | null)?.players ?? []).filter(isOwnedPlayer).map(({ derbyName, rosterNumber, penalties, positions }) => (
      { finishedAt, derbyName, rosterNumber, penalties, positions }
    )),
  );
  return {
    email, user, account, entries, renames, actions, memberships, roster, requests, replies, ownLineups, linkedEntries, matchResults, linkedMatchResults,
    history: history.map(({ oldValue: _old, newValue: _new, ...event }) => event),
    clubRequests: clubRequests.map(({ adminNote: _note, ...entry }) => entry),
  };
}

export async function eraseSubject(tx: Transaction, email: string, record = true) {
  const [user] = await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.email, email)).limit(1);
  const entries = await tx.select({ id: derbynamesTable.directoryId }).from(derbynamesTable).where(eq(derbynamesTable.email, email));
  const requests = await tx.select({ id: contactsTable.id }).from(contactsTable).where(eq(contactsTable.email, email));
  const contactIds = requests.map(({ id }) => id);
  if (contactIds.length) {
    await tx.delete(contactRepliesTable).where(inArray(contactRepliesTable.contactId, contactIds));
    await tx.delete(privacyExportsTable).where(inArray(privacyExportsTable.contactId, contactIds));
  }
  await tx.delete(contactsTable).where(eq(contactsTable.email, email));
  await tx.delete(emailLinksTable).where(eq(emailLinksTable.email, email));
  await tx.delete(clubAccessRequestsTable).where(eq(clubAccessRequestsTable.requesterEmail, email));
  await tx.delete(clubMembershipsTable).where(eq(clubMembershipsTable.email, email));
  await tx.delete(clubRosterEntriesTable).where(eq(clubRosterEntriesTable.email, email));
  await tx.delete(derbynameRenameHistoryTable).where(eq(derbynameRenameHistoryTable.email, email));
  await tx.delete(historyTable).where(eq(historyTable.changedBy, email));
  await tx.delete(derbynamesTable).where(eq(derbynamesTable.email, email));
  if (user) {
    await tx.delete(sessionsTable).where(eq(sessionsTable.userId, user.id));
    await tx.delete(accountsTable).where(eq(accountsTable.userId, user.id));
    await tx.delete(actionsTable).where(eq(actionsTable.userId, user.id));
    await tx.delete(lineupResultsTable).where(eq(lineupResultsTable.userId, user.id));
    await tx.delete(lineupTable).where(eq(lineupTable.userId, user.id));
    await tx.delete(usersTable).where(eq(usersTable.id, user.id));
  }
  if (entries.length) {
    const removedDirectoryIds = new Set(entries.map(({ id }) => id));
    for (const row of await tx.select().from(lineupTable)) {
      const state = workspaceOf(row.state, row.userId);
      if (!state.players.some(({ directoryId }) => directoryId && removedDirectoryIds.has(directoryId))) continue;
      await tx.update(lineupTable).set({
        state: cleanWorkspace(state, removedDirectoryIds), revision: row.revision + 1,
      }).where(eq(lineupTable.userId, row.userId));
    }
    for (const row of await tx.select().from(lineupResultsTable)) {
      const details = row.details as MatchDetails | null;
      if (!details) continue;
      const players = details.players.filter(({ directoryId }) => !directoryId || !removedDirectoryIds.has(directoryId));
      if (players.length === details.players.length) continue;
      await tx.update(lineupResultsTable).set({ details: { ...details, players } }).where(and(
        eq(lineupResultsTable.userId, row.userId), eq(lineupResultsTable.id, row.id),
      ));
    }
  }
  if (record) {
    const erasedAt = new Date();
    await tx.insert(privacyErasuresTable).values({ subjectDigest: subjectDigest(email), erasedAt })
      .onDuplicateKeyUpdate({ set: { erasedAt } });
  }
}
