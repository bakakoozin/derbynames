import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, lt, sql } from "drizzle-orm";
import { getDb } from "~/db";
import { accountsTable, clubsTable, derbynamesTable, emailLinksTable, sessionsTable, usersTable } from "~/db/schema";
import { body, endpoint, HttpError, json, writeEndpoint } from "../http";
import { sendMail, siteUrl } from "../mail/server";
import { adminReturnPath } from "./return-path";
import { saveAccountEntry } from "./entry";
import { isPosition } from "./positions";

const cookieName = "dn_session";
const minute = 60_000;
const day = 24 * 60 * minute;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
export const newToken = () => randomBytes(32).toString("base64url");
export const digest = (token: string) => createHash("sha256").update(token).digest("hex");
export type Database = ReturnType<typeof getDb>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export function emailAddress(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Adresse e-mail invalide.");
  return email;
}

export function isAdminEmail(email: string) {
  return (process.env.ADMIN_EMAILS || "").split(",").some((entry) => entry.trim().toLowerCase() === email);
}

export async function makeEmailLink(email: string, purpose: "login" | "privacy", subject: string | null = null) {
  const db = getDb();
  const now = new Date();
  await db.delete(emailLinksTable).where(lt(emailLinksTable.expiresAt, now));
  const [recent] = await db.select({ count: sql<number>`count(*)` }).from(emailLinksTable)
    .where(and(eq(emailLinksTable.email, email), eq(emailLinksTable.purpose, purpose)));
  if (Number(recent.count) >= (purpose === "login" ? 3 : 5)) return null;
  const token = newToken();
  await db.insert(emailLinksTable).values({
    digest: digest(token), email, purpose, subject, expiresAt: new Date(+now + (purpose === "login" ? 20 * minute : day)),
  });
  return token;
}

export async function takeEmailLink(tx: Transaction, token: unknown, purpose: "login" | "privacy") {
  if (typeof token !== "string" || !tokenPattern.test(token)) throw new HttpError(400, "Lien invalide ou expiré.");
  const key = digest(token);
  const [link] = await tx.select().from(emailLinksTable).where(and(
    eq(emailLinksTable.digest, key), eq(emailLinksTable.purpose, purpose), gt(emailLinksTable.expiresAt, new Date()),
  )).for("update");
  if (!link) throw new HttpError(400, "Lien invalide ou expiré.");
  await tx.delete(emailLinksTable).where(eq(emailLinksTable.digest, key));
  return link;
}

function requestToken(request: Request) {
  const value = request.headers.get("cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
  return value && tokenPattern.test(value) ? value : null;
}

function sessionCookie(request: Request, token: string, maxAge: number) {
  const secure = new URL(process.env.FRONTEND_URL || request.url).protocol === "https:";
  return `${cookieName}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export async function currentAccount(request: Request) {
  const token = requestToken(request);
  if (!token) return null;
  const [account] = await getDb().select({
    id: usersTable.id, email: usersTable.email,
    preferredPosition: accountsTable.preferredPosition, sharePosition: accountsTable.sharePosition,
  }).from(sessionsTable).innerJoin(usersTable, eq(sessionsTable.userId, usersTable.id))
    .innerJoin(accountsTable, eq(accountsTable.userId, usersTable.id))
    .where(and(eq(sessionsTable.digest, digest(token)), gt(sessionsTable.expiresAt, new Date()))).limit(1);
  return account ? { ...account, admin: isAdminEmail(account.email) } : null;
}

export async function requireAccount(request: Request, admin = false) {
  const account = await currentAccount(request);
  if (!account) throw new HttpError(401, "Connexion requise.");
  if (admin && !account.admin) throw new HttpError(403, "Accès réservé à l’administration.");
  return account;
}

const rateBuckets = new Map<string, { started: number; count: number }>();
export function rateLimit(key: string, maximum: number, window = 15 * minute) {
  const now = Date.now();
  if (rateBuckets.size >= 4096) {
    for (const [id, bucket] of rateBuckets) if (now - bucket.started >= window) rateBuckets.delete(id);
    if (rateBuckets.size >= 4096) throw new HttpError(429, "Réessayez dans quelques minutes.");
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.started >= window) {
    rateBuckets.set(key, { started: now, count: 1 });
  } else if (++bucket.count > maximum) {
    throw new HttpError(429, "Réessayez dans quelques minutes.");
  }
}

export const getAccount = endpoint(async ({ request }) => {
  const account = await currentAccount(request);
  if (!account) return json({ account: null });
  if (new URL(request.url).searchParams.has("session")) return json({ account });
  const entries = await getDb().select({
    id: derbynamesTable.directoryId, derbyname: derbynamesTable.derbyname, type: derbynamesTable.derbyType,
    numRoster: derbynamesTable.numRoster, clubId: derbynamesTable.clubId, clubName: clubsTable.name,
  }).from(derbynamesTable).leftJoin(clubsTable, eq(clubsTable.id, derbynamesTable.clubId))
    .where(and(eq(derbynamesTable.userId, account.id), eq(derbynamesTable.emailConfirmed, true)))
    .orderBy(asc(derbynamesTable.derbyname), asc(derbynamesTable.directoryId));
  return json({ account, entries });
});

export const postAccount = writeEndpoint(async ({ request, clientAddress }) => {
  const input = await body(request);
  const db = getDb();
  switch (input.action) {
    case "request": {
      rateLimit("account:" + clientAddress, 30);
      const email = emailAddress(input.email);
      const token = await makeEmailLink(email, "login");
      if (token) {
        try {
          const destination = adminReturnPath(input.returnTo);
          const query = destination ? "?" + new URLSearchParams({ retour: destination }) : "";
          await sendMail(email, "Connexion à Derby Names", "Ouvrez ce lien pour accéder à votre compte :\n" + siteUrl("/connexion" + query + "#" + token));
        } catch (error) {
          await db.delete(emailLinksTable).where(eq(emailLinksTable.digest, digest(token)));
          throw error;
        }
      }
      return json({ ok: true });
    }
    case "confirm": {
      rateLimit("confirm:" + clientAddress, 60);
      const session = newToken();
      const owner = await db.transaction(async (tx) => {
        const link = await takeEmailLink(tx, input.token, "login");
        await tx.insert(usersTable).values({ email: link.email }).onDuplicateKeyUpdate({ set: { email: link.email } });
        const [user] = await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.email, link.email)).limit(1);
        await tx.insert(accountsTable).values({ userId: user.id }).onDuplicateKeyUpdate({ set: { userId: user.id } });
        await tx.update(derbynamesTable).set({ userId: user.id }).where(and(
          eq(derbynamesTable.email, link.email), eq(derbynamesTable.emailConfirmed, true),
        ));
        await tx.delete(sessionsTable).where(lt(sessionsTable.expiresAt, new Date()));
        const previous = requestToken(request);
        if (previous) await tx.delete(sessionsTable).where(eq(sessionsTable.digest, digest(previous)));
        await tx.insert(sessionsTable).values({ digest: digest(session), userId: user.id, expiresAt: new Date(Date.now() + 30 * day) });
        return user.id;
      });
      return json({ ok: true, owner }, 200, { "Set-Cookie": sessionCookie(request, session, 30 * 86_400) });
    }
    case "profile": {
      const account = await requireAccount(request);
      if (input.position !== null && !isPosition(input.position)) throw new HttpError(400, "Poste invalide.");
      await db.update(accountsTable).set({
        preferredPosition: input.position, sharePosition: Boolean(input.position) && input.sharePosition === true,
      }).where(eq(accountsTable.userId, account.id));
      return json({ ok: true });
    }
    case "entry": return json(await saveAccountEntry(await requireAccount(request), input));
    case "logout": {
      const token = requestToken(request);
      if (token) await db.delete(sessionsTable).where(eq(sessionsTable.digest, digest(token)));
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, "", 0) });
    }
    default:
      throw new HttpError(400, "Action inconnue.");
  }
});
