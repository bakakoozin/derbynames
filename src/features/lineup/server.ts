import { and, asc, desc, eq, inArray, like, or } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { getDb } from "~/db";
import { accountsTable, clubsTable, derbynamesTable, lineupResultsTable, lineupTable, usersTable } from "~/db/schema";
import { requireAccount, type Database, type Transaction } from "../account/server";
import { isPosition } from "../account/positions";
import { body, endpoint, HttpError, json, listOfIds, writeEndpoint } from "../http";
import { emptyState, normalizeState, preparationOf, withoutPlayers, type DirectoryPlayer } from "./model";
import { isMatchCount, type MatchDetails, type MatchReport } from "./match";
import { reportDetails } from "./report";
import { cleanWorkspace, uuidPattern, workspaceOf, type Workspace } from "./workspace";

async function openDrafts(db: Database | Transaction, owner: number, workspace: Workspace) {
  if (!workspace.drafts.length) return workspace;
  const finished = await db.select({ id: lineupResultsTable.id }).from(lineupResultsTable)
    .where(and(eq(lineupResultsTable.userId, owner), inArray(lineupResultsTable.id, workspace.drafts.map(({ id }) => id))));
  const ids = new Set(finished.map(({ id }) => id));
  return { ...workspace, drafts: workspace.drafts.filter(({ id }) => !ids.has(id)) };
}

async function missingPlayers(db: Database | Transaction, players: { directoryId?: string }[]) {
  const ids = [...new Set(players.flatMap(({ directoryId }) => directoryId ? [directoryId] : []))];
  if (!ids.length) return new Set<string>();
  const available = await db.select({ id: derbynamesTable.directoryId }).from(derbynamesTable).where(and(
    inArray(derbynamesTable.directoryId, ids), eq(derbynamesTable.emailConfirmed, true), eq(derbynamesTable.derbyType, "player"),
  ));
  const confirmed = new Set(available.map(({ id }) => id));
  return new Set(ids.filter((id) => !confirmed.has(id)));
}

const isWorkspace = (value: unknown) => (value as Partial<Workspace> | null)?.version === 2;
const updateRequired = () => new HttpError(409, "Rechargez Lineup pour retrouver vos préparations.");

export const getLineup = endpoint(async ({ request }) => {
  const account = await requireAccount(request);
  const db = getDb();
  const [stored] = await db.select().from(lineupTable).where(eq(lineupTable.userId, account.id)).limit(1);
  const raw = stored?.state ?? emptyState();
  const workspace = new URL(request.url).searchParams.has("workspace");
  if (!workspace && isWorkspace(raw)) throw updateRequired();
  const state = workspace ? await openDrafts(db, account.id, workspaceOf(raw, account.id)) : preparationOf(raw);
  return json({ owner: account.id, revision: stored?.revision || 0, state });
});

export const postLineup = writeEndpoint(async ({ request }) => {
  const account = await requireAccount(request);
  const input = await body(request);
  const workspace = input.kind === "workspace";
  if (!workspace && input.kind !== "preparation") throw new HttpError(400, "Rechargez Lineup pour synchroniser la préparation.");
  const mutationId = input.mutationId;
  if (input.owner !== account.id || typeof mutationId !== "string" || !uuidPattern.test(mutationId) ||
      !Number.isInteger(input.revision) || Number(input.revision) < 0) throw new HttpError(400, "Synchronisation invalide.");
  const db = getDb();
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(lineupTable).where(eq(lineupTable.userId, account.id)).for("update");
    const revision = existing?.revision || 0;
    const raw = existing?.state ?? emptyState();
    if (!workspace && isWorkspace(raw)) throw updateRequired();
    const current = async () => workspace ? openDrafts(tx, account.id, workspaceOf(raw, account.id)) : preparationOf(raw);
    if (existing?.mutationId === mutationId) return json({ revision, state: await current() });
    if (revision !== input.revision) return json({
      error: "Une autre version existe sur le serveur.", revision, state: await current(),
    }, 409);

    let state;
    if (workspace) {
      let next: Workspace;
      try {
        if (!isWorkspace(input.state)) throw new Error();
        next = workspaceOf(input.state, account.id);
      } catch { throw new HttpError(400, "Préparations invalides."); }
      state = await openDrafts(tx, account.id, cleanWorkspace(next, await missingPlayers(tx, next.players)));
    } else {
      let next;
      try { next = normalizeState(input.state); }
      catch { throw new HttpError(400, "Composition invalide."); }
      const missing = await missingPlayers(tx, next.players);
      state = preparationOf(withoutPlayers(next, new Set(next.players.filter(({ directoryId }) => directoryId && missing.has(directoryId)).map(({ id }) => id))));
    }
    const saved = { revision: revision + 1, mutationId, state };
    await tx.insert(lineupTable).values({ userId: account.id, ...saved }).onDuplicateKeyUpdate({ set: saved });
    return json({ revision: saved.revision, state });
  });
});

async function lookup(clubIds: string[], query: string, limit: number, offset = 0): Promise<DirectoryPlayer[]> {
  const keyword = (value: string) => "%" + value.replace(/[\\%_]/g, "\\$&") + "%";
  const parentClub = alias(clubsTable, "parent_club");
  const rows = await getDb().select({
    id: derbynamesTable.directoryId, derbyName: derbynamesTable.derbyname, rosterNumber: derbynamesTable.numRoster,
    clubId: derbynamesTable.clubId, clubName: clubsTable.name, parentClubName: parentClub.name,
    position: accountsTable.preferredPosition, shared: accountsTable.sharePosition,
  }).from(derbynamesTable)
    .leftJoin(usersTable, eq(derbynamesTable.email, usersTable.email))
    .leftJoin(accountsTable, eq(usersTable.id, accountsTable.userId))
    .leftJoin(clubsTable, eq(derbynamesTable.clubId, clubsTable.id))
    .leftJoin(parentClub, eq(clubsTable.parentClubId, parentClub.id))
    .where(and(
      eq(derbynamesTable.emailConfirmed, true), eq(derbynamesTable.derbyType, "player"),
      clubIds.length ? inArray(derbynamesTable.clubId, clubIds) : undefined,
      query ? or(like(derbynamesTable.derbyname, keyword(query)), like(derbynamesTable.numRoster, keyword(query.replace(/^#(?=.)/, "")))) : undefined,
    )).orderBy(asc(derbynamesTable.derbyname), asc(derbynamesTable.directoryId)).limit(limit).offset(offset);
  return rows.map(({ shared, position, rosterNumber, ...player }) => ({
    ...player, rosterNumber: rosterNumber || "", position: shared && isPosition(position) ? position : null,
  }));
}

export const getLineupDirectory = endpoint(async ({ request }) => {
  await requireAccount(request);
  const query = new URL(request.url).searchParams;
  if (query.has("clubs")) {
    const ids = listOfIds(query.getAll("clubs"), 10);
    const players = await lookup(ids, "", 1001);
    if (players.length > 1000) throw new HttpError(413, "Sélectionnez moins de clubs à précharger.");
    return json({ players });
  }
  const keyword = (query.get("q") || "").trim().slice(0, 100);
  const club = (query.get("club") || "").trim().slice(0, 255);
  if (keyword || club) {
    const page = Math.max(0, Math.min(20_000, parseInt(query.get("page") || "0", 10) || 0));
    const players = await lookup(club ? [club] : [], keyword, 41, page * 40);
    return json({ players: players.slice(0, 40), next: players.length > 40 });
  }
  const clubs = await getDb().select({ id: clubsTable.id, name: clubsTable.name, parentClubId: clubsTable.parentClubId }).from(clubsTable)
    .orderBy(asc(clubsTable.name));
  return json({ clubs: clubs.filter(({ id }) => id !== "autre"), players: [] });
});

async function matchResults(userId: number) {
  const rows = await getDb().select().from(lineupResultsTable).where(eq(lineupResultsTable.userId, userId))
    .orderBy(desc(lineupResultsTable.finishedAt), desc(lineupResultsTable.id));
  const results: MatchReport[] = rows.map(({ id, finishedAt, rotations, penalties, details }) =>
    ({ id, finishedAt: finishedAt.toISOString(), rotations, penalties, details: details as MatchDetails | null }));
  const totals = results.reduce((sum, item) => ({
    matches: sum.matches + 1, rotations: sum.rotations + item.rotations, penalties: sum.penalties + item.penalties,
  }), { matches: 0, rotations: 0, penalties: 0 });
  return { totals, results };
}

export const getMatchResults = endpoint(async ({ request }) => {
  const account = await requireAccount(request);
  return json(await matchResults(account.id));
});

export const postMatchResult = writeEndpoint(async ({ request }) => {
  const account = await requireAccount(request);
  const input = await body(request);
  const { id, rotations, penalties } = input;
  const finishedAt = typeof input.finishedAt === "string" ? new Date(input.finishedAt) : null;
  if (input.owner !== account.id || typeof id !== "string" || !uuidPattern.test(id) ||
      !finishedAt || !Number.isFinite(+finishedAt) || +finishedAt < 1000 || +finishedAt > 2_147_483_647_000 ||
      !isMatchCount(rotations) || !isMatchCount(penalties)) throw new HttpError(400, "Bilan de match invalide.");
  const recordedAt = new Date(Math.floor(+finishedAt / 1000) * 1000);
  let details: MatchDetails | null;
  try { details = reportDetails(input.details, penalties); }
  catch { throw new HttpError(400, "Détails de match invalides."); }
  const db = getDb();
  if (details) {
    const missing = await missingPlayers(db, details.players);
    details = { ...details, players: details.players.filter(({ directoryId }) => !directoryId || !missing.has(directoryId)) };
  }
  const [stored] = await db.select().from(lineupResultsTable)
    .where(and(eq(lineupResultsTable.userId, account.id), eq(lineupResultsTable.id, id))).limit(1);
  if (stored) {
    if ((details || stored.details) && (stored.rotations !== rotations || stored.penalties !== penalties ||
        +stored.finishedAt !== +recordedAt ||
        JSON.stringify(reportDetails(stored.details, stored.penalties)) !== JSON.stringify(details))) {
      return json({ error: "Un autre bilan a déjà été synchronisé pour ce match.", ...(await matchResults(account.id)) }, 409);
    }
  } else {
    await db.insert(lineupResultsTable).values({ userId: account.id, id, finishedAt: recordedAt, rotations, penalties, details });
  }
  return json({ id, ...(await matchResults(account.id)) });
});
