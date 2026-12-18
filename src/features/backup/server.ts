import { randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getTableColumns, sql, type Table } from "drizzle-orm";
import { getDb } from "~/db";
import {
  accountsTable, actionsTable, adminAuditTable, clubAccessRequestsTable, clubMembershipsTable,
  clubRosterEntriesTable, clubsTable, contactRepliesTable, contactsTable, derbynamesTable,
  derbynameRenameHistoryTable, emailLinksTable, historyTable, lineupResultsTable, lineupTable, paymentsTable,
  privacyErasuresTable, privacyExportsTable, sessionsTable, usersTable,
} from "~/db/schema";
import { digest, requireAccount, type Transaction } from "../account/server";
import { audit } from "../admin/directory";
import { eraseSubject, privacySignature, subjectDigest } from "../contact/privacy";
import { endpoint, HttpError, json, readBody, writeEndpoint } from "../http";
import { preparationOf } from "../lineup/model";
import { workspaceOf } from "../lineup/workspace";
import { reportDetails } from "../lineup/report";
import { isMatchCount } from "../lineup/match";
import { makeZip, readZip, zipResponse, ZIP_LIMIT } from "./zip";

const tables = {
  users: usersTable, clubs: clubsTable, derbynames: derbynamesTable,
  derbyname_rename_history: derbynameRenameHistoryTable, history: historyTable, actions: actionsTable,
  club_access_requests: clubAccessRequestsTable, club_memberships: clubMembershipsTable,
  club_roster_entries: clubRosterEntriesTable, payments: paymentsTable, accounts: accountsTable,
  contacts: contactsTable, contact_replies: contactRepliesTable, lineups: lineupTable,
  admin_audit: adminAuditTable, lineup_results: lineupResultsTable,
};
type Key = keyof typeof tables;
type RecordRow = Record<string, unknown>;
type Rows = Record<Key, RecordRow[]>;
type Snapshot = { createdAt: string; rows: Rows; counts: Record<Key, number> };
const keys = Object.keys(tables) as Key[];
const filename = "derbynames.json";
const directory = () => process.env.BACKUP_DIR || ".local-backups";

function malformed(): never { throw new HttpError(400, "Le contenu de la sauvegarde est invalide."); }

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return malformed();
  return value as Record<string, unknown>;
}

function decodeRows(table: Table, input: unknown, legacyResults = false): RecordRow[] {
  if (!Array.isArray(input)) return malformed();
  const columns = Object.entries(getTableColumns(table));
  return input.map((raw) => {
    const original = object(raw);
    const row = legacyResults && !Object.hasOwn(original, "details") ? { ...original, details: null } : original;
    if (Object.keys(row).length !== columns.length) return malformed();
    const clean: RecordRow = {};
    for (const [key, column] of columns) {
      const field = row[key];
      if (!Object.hasOwn(row, key)) return malformed();
      if (field === null && !column.notNull) {
        clean[key] = null;
        continue;
      }
      switch (column.dataType) {
        case "number":
          if (typeof field !== "number" || !Number.isInteger(field) || field < -2147483648 || field > 2147483647) return malformed();
          break;
        case "boolean":
          if (typeof field !== "boolean") return malformed();
          break;
        case "string": {
          if (typeof field !== "string") return malformed();
          const max = (column as typeof column & { length?: number }).length;
          if (max && Array.from(field).length > max) return malformed();
          if (!max && Buffer.byteLength(field) > 65_535) return malformed();
          break;
        }
        case "date":
          if (typeof field !== "string" || !Number.isFinite(Date.parse(field))) return malformed();
          clean[key] = new Date(field);
          continue;
        case "json":
          object(field);
          break;
        default: return malformed();
      }
      clean[key] = field;
    }
    return clean;
  });
}

function unique(rows: RecordRow[], key: (row: RecordRow) => string) {
  const values = new Set(rows.map(key));
  if (values.size !== rows.length) return malformed();
  return values;
}

function readSnapshot(archive: Buffer): Snapshot {
  let parsed: unknown;
  try { parsed = JSON.parse(readZip(archive, filename).toString("utf8")); }
  catch (error) {
    if (error instanceof HttpError) throw error;
    return malformed();
  }
  const doc = object(parsed);
  const manifest = object(doc.manifest);
  const data = object(doc.data);
  if ((manifest.version !== 1 && manifest.version !== 2 && manifest.version !== 3) || manifest.assets !== 0 || typeof manifest.createdAt !== "string" ||
      !Number.isFinite(Date.parse(manifest.createdAt)) || Date.parse(manifest.createdAt) > Date.now() + 60_000 ||
      manifest.sha256 !== digest(JSON.stringify(data)) || Object.keys(data).length !== keys.length - (manifest.version === 1 ? 1 : 0)) return malformed();
  const rows = Object.fromEntries(keys.map((key) => [key, manifest.version === 1 && key === "lineup_results" ? [] : decodeRows(tables[key], data[key], key === "lineup_results" && manifest.version === 2)])) as Rows;
  const counts = Object.fromEntries(keys.map((key) => [key, rows[key].length])) as Snapshot["counts"];
  const recordedCounts = object(manifest.counts);
  if (keys.some((key) =>
    !(manifest.version === 1 && key === "lineup_results") && recordedCounts[key] !== counts[key])) return malformed();
  for (const key of keys) {
    if (key === "lineup_results") unique(rows[key], (row) => JSON.stringify([row.userId, row.id]));
    else if (key !== "derbynames") unique(rows[key], (row) => String(row.id ?? row.userId));
  }
  const users = unique(rows.users, (row) => String(row.id));
  unique(rows.users, (row) => String(row.email).toLowerCase());
  unique(rows.derbynames, (row) => String(row.directoryId));
  unique(rows.derbynames, (row) => JSON.stringify([row.derbyname, row.email, row.derbyType]).toLowerCase());
  const contacts = unique(rows.contacts, (row) => String(row.id));
  for (const row of rows.lineups) {
    try { row.state = (row.state as { version?: number })?.version === 2
      ? workspaceOf(row.state, Number(row.userId)) : preparationOf(row.state); }
    catch { return malformed(); }
  }
  if ([...rows.accounts, ...rows.lineups, ...rows.lineup_results].some((row) => !users.has(String(row.userId))) ||
      rows.lineup_results.some((row) => !isMatchCount(row.rotations) || !isMatchCount(row.penalties)) ||
      rows.contact_replies.some((row) => !contacts.has(String(row.contactId))) ||
      rows.actions.some((row) => row.token !== null || row.status === "pending")) return malformed();
  for (const row of rows.lineup_results) {
    try { row.details = reportDetails(row.details, Number(row.penalties)); }
    catch { return malformed(); }
  }
  return { createdAt: manifest.createdAt, counts, rows };
}

async function makeSnapshot(tx: Transaction) {
  const data = Object.fromEntries(await Promise.all(keys.map(async (key) => {
    const rows = await tx.select().from(tables[key]);
    if (key === "lineups") return [key, rows.map((row) => {
      const lineup = row as typeof lineupTable.$inferSelect;
      return { ...lineup, state: (lineup.state as { version?: number })?.version === 2
        ? workspaceOf(lineup.state, lineup.userId) : preparationOf(lineup.state) };
    })];
    return [key, key === "actions" ? rows.map((row) => {
      const action = row as typeof actionsTable.$inferSelect;
      return { ...action, token: null, status: action.status === "pending" ? "cancelled" : action.status };
    }) : rows];
  })));
  const serialized = JSON.stringify(data);
  const counts = Object.fromEntries(keys.map((key) => [key, data[key].length]));
  const manifest = { version: 3, createdAt: new Date().toISOString(), assets: 0, counts, sha256: digest(serialized) };
  return makeZip(filename, Buffer.from(JSON.stringify({ manifest, data })));
}

async function persist(name: string, value: string | Buffer) {
  const root = directory();
  await mkdir(root, { mode: 0o700, recursive: true });
  const temp = join(root, name + ".new");
  await writeFile(temp, value, { mode: 0o600 });
  await rename(temp, join(root, name));
}

function signPreview(actorId: number, archive: Buffer, time: string) {
  return privacySignature(`restore:${actorId}:${time}:${digest(archive.toString("base64"))}`);
}

export const getBackup = endpoint(async ({ request }) => {
  await requireAccount(request, true);
  const [rows] = await getDb().execute(sql`SELECT COALESCE(SUM(data_length + index_length), 0) AS bytes
    FROM information_schema.tables WHERE table_schema = DATABASE()`);
  const data = rows as unknown as { bytes: number | string }[];
  const previous = await readFile(join(directory(), "last-export.json"), "utf8")
    .then((value) => JSON.parse(value) as { bytes: number; date: string }).catch(() => null);
  return json({ databaseBytes: Number(data[0]?.bytes || 0), assetBytes: 0, previous });
});

export const postBackup = writeEndpoint(async ({ request }) => {
  const actor = await requireAccount(request, true);
  const phase = new URL(request.url).searchParams.get("action");
  const db = getDb();
  if (phase === "export") {
    const archive = await db.transaction(async (tx) => {
      await audit(tx, actor.id, "backup-export", 1);
      return makeSnapshot(tx);
    });
    await persist("last-export.json", JSON.stringify({ bytes: archive.length, date: new Date().toISOString() }));
    return zipResponse(archive, "derbynames-sauvegarde.zip");
  }
  if (phase !== "preview" && phase !== "restore") throw new HttpError(400, "Action inconnue.");
  const archive = await readBody(request, ZIP_LIMIT);
  const snapshot = readSnapshot(archive);
  if (phase === "preview") {
    const time = String(Date.now());
    return json({
      bytes: archive.byteLength, createdAt: snapshot.createdAt, counts: snapshot.counts, assetBytes: 0,
      approval: time + "." + signPreview(actor.id, archive, time),
    });
  }
  const approval = request.headers.get("x-restore-preview") || "";
  const parts = /^(\d{13})\.([0-9a-f]{64})$/.exec(approval);
  if (!parts || Date.now() - Number(parts[1]) > 15 * 60_000 || Number(parts[1]) > Date.now() ||
    !timingSafeEqual(Buffer.from(parts[2], "hex"), Buffer.from(signPreview(actor.id, archive, parts[1]), "hex"))) {
    throw new HttpError(409, "Prévisualisez de nouveau cette sauvegarde avant de la restaurer.");
  }

  await db.transaction(async (tx) => {
    const before = await makeSnapshot(tx);
    await persist("before-restore.zip", before);
    const erasures = await tx.select().from(privacyErasuresTable);
    const revisions = new Map((await tx.select().from(lineupTable)).map((lineup) => [lineup.userId, lineup.revision]));
    for (const row of snapshot.rows.lineups) {
      row.revision = Math.max(Number(row.revision), revisions.get(Number(row.userId)) ?? 0) + 1;
      row.mutationId = randomUUID();
    }
    await tx.delete(sessionsTable);
    await tx.delete(emailLinksTable);
    await tx.delete(privacyExportsTable);
    for (const key of [...keys].reverse()) await tx.delete(tables[key]);
    for (const key of keys) {
      const rows = snapshot.rows[key];
      // The tables were selected from a closed list and every row was decoded against its columns.
      for (let offset = 0; offset < rows.length; offset += 100) {
        await tx.insert(tables[key]).values(rows.slice(offset, offset + 100) as never[]);
      }
    }
    const erased = new Map(erasures.map((entry) => [entry.subjectDigest, entry.erasedAt]));
    if (erased.size) {
      const subjects = new Set([
        ...snapshot.rows.users.map((row) => String(row.email)),
        ...snapshot.rows.derbynames.map((row) => String(row.email)),
        ...snapshot.rows.contacts.map((row) => String(row.email)),
        ...snapshot.rows.club_memberships.map((row) => String(row.email)),
        ...snapshot.rows.club_access_requests.map((row) => String(row.requesterEmail)),
        ...snapshot.rows.club_roster_entries.filter((row) => row.email).map((row) => String(row.email)),
        ...snapshot.rows.history.filter((row) => row.changedBy?.toString().includes("@")).map((row) => String(row.changedBy)),
      ]);
      for (const email of subjects) {
        const erasedAt = erased.get(subjectDigest(email));
        if (erasedAt && +erasedAt >= Date.parse(snapshot.createdAt)) await eraseSubject(tx, email, false);
      }
    }
    await audit(tx, actor.id, "backup-restore", 1);
  });
  return json({ ok: true, signedOut: true });
});
