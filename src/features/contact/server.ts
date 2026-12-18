import { randomUUID, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import { getDb } from "~/db";
import { accountsTable, contactRepliesTable, contactsTable, derbynamesTable, privacyExportsTable, usersTable } from "~/db/schema";
import { digest, emailAddress, makeEmailLink, newToken, rateLimit, requireAccount, takeEmailLink } from "../account/server";
import { audit } from "../admin/directory";
import { makeZip, zipResponse } from "../backup/zip";
import { body, endpoint, HttpError, json, listOfIds, requireSameOrigin, textField, withWrite, writeEndpoint } from "../http";
import { sendMail, siteUrl } from "../mail/server";
import { notifyDiscord } from "./notifications";
import { contactBoxes, contactIdPattern, contactLabels, contactRequestBatchSize, isPrivacyCategory, statusLabels, type ContactBox, type ContactCategory } from "./model";
import { collectSubject, eraseSubject, privacySignature } from "./privacy";

const categories = Object.keys(contactLabels) as ContactCategory[];
const statuses = Object.keys(statusLabels) as (keyof typeof statusLabels)[];
const day = 86_400_000;

async function sendVerification(email: string, token: string) {
  return sendMail(email, "Vérifiez votre demande Derby Names",
    "Confirmez votre adresse pour permettre le traitement de votre demande :\n" + siteUrl("/contact#" + token));
}

async function verifiedLink(id: string, email: string) {
  const token = await makeEmailLink(email, "privacy", id);
  if (!token) throw new HttpError(429, "Trop de liens de vérification ont été demandés.");
  await sendVerification(email, token);
}

const useContactLink = async (input: Record<string, unknown>, clientAddress: string) => {
  const db = getDb();
  if (input.action === "verify") {
    rateLimit("privacy-verify:" + clientAddress, 30);
    await db.transaction(async (tx) => {
      const link = await takeEmailLink(tx, input.token, "privacy");
      if (!link.subject) throw new HttpError(404, "Demande introuvable.");
      const [contact] = await tx.select({ id: contactsTable.id }).from(contactsTable).where(and(
        eq(contactsTable.id, link.subject), eq(contactsTable.email, link.email),
      )).for("update");
      if (!contact) throw new HttpError(404, "Demande introuvable.");
      await tx.update(contactsTable).set({ verifiedAt: new Date() }).where(eq(contactsTable.id, contact.id));
    });
    return json({ ok: true });
  }
  if (input.action === "download") {
    if (typeof input.token !== "string" || !/^[\w-]{43}$/.test(input.token)) throw new HttpError(404, "Téléchargement indisponible.");
    const key = digest(input.token);
    const archive = await db.transaction(async (tx) => {
      const [row] = await tx.select().from(privacyExportsTable).where(and(
        eq(privacyExportsTable.digest, key), gt(privacyExportsTable.expiresAt, new Date()),
      )).for("update");
      if (!row) throw new HttpError(404, "Téléchargement indisponible ou expiré.");
      await tx.delete(privacyExportsTable).where(eq(privacyExportsTable.digest, key));
      return row.archive;
    });
    return zipResponse(Buffer.from(archive, "base64"), "mes-donnees-derbynames.zip");
  }
  throw new HttpError(400, "Action inconnue.");
};

export const postContact = endpoint(async ({ request, clientAddress = "unknown" }) => {
  requireSameOrigin(request);
  const input = await body(request);
  if (input.action !== "send") return withWrite(() => useContactLink(input, clientAddress));
  if (input.website) return json({ ok: true }, 201);
  rateLimit("contact:" + clientAddress, 20);
  const category = categories.find((item) => item === input.category);
  if (!category) throw new HttpError(400, "Motif invalide.");
  const email = emailAddress(input.email);
  const subject = textField(input.subject, "Objet", 200);
  const message = textField(input.message, "Message", 6000);
  const id = randomUUID();
  const token = await withWrite(async () => {
    const db = getDb();
    const [recent] = await db.select({ count: sql<number>`count(*)` }).from(contactsTable).where(and(
      eq(contactsTable.email, email), gt(contactsTable.createdAt, new Date(Date.now() - day)),
    ));
    if (Number(recent.count) >= 5) throw new HttpError(429, "Trop de demandes pour cette adresse aujourd’hui.");
    await db.insert(contactsTable).values({ id, email, category, subject, message });
    return isPrivacyCategory(category) ? makeEmailLink(email, "privacy", id).catch(() => null) : null;
  });
  const [verificationSent] = await Promise.all([
    token ? sendVerification(email, token).then(() => true, () => false) : false,
    notifyDiscord({ id, category }),
  ]);
  return json({ ok: true, verificationSent }, 201);
});

const contactSummary = {
  id: contactsTable.id, email: contactsTable.email, subject: contactsTable.subject, category: contactsTable.category,
  status: contactsTable.status, verifiedAt: contactsTable.verifiedAt, createdAt: contactsTable.createdAt,
};

async function contactProfile(email: string) {
  const db = getDb();
  const [users, entries] = await Promise.all([
    db.select({ id: usersTable.id, email: usersTable.email, accountId: accountsTable.userId })
      .from(usersTable).leftJoin(accountsTable, eq(accountsTable.userId, usersTable.id)).where(eq(usersTable.email, email)).limit(1),
    db.select({ id: derbynamesTable.directoryId, derbyname: derbynamesTable.derbyname }).from(derbynamesTable)
      .where(and(eq(derbynamesTable.email, email), eq(derbynamesTable.emailConfirmed, true))).orderBy(asc(derbynamesTable.derbyname)),
  ]);
  const [user] = users;
  return { user: user ? { id: user.id, email: user.email, hasAccount: user.accountId !== null } : null, entries };
}

export const getInbox = endpoint(async ({ request }) => {
  await requireAccount(request, true);
  const query = new URL(request.url).searchParams;
  const db = getDb();
  const id = query.get("id");
  const userId = query.get("user");
  const page = Math.max(0, Math.min(20_000, parseInt(query.get("page") || "0", 10) || 0));

  if (id !== null) {
    if (!contactIdPattern.test(id)) throw new HttpError(404, "Demande introuvable.");
    const [row] = await db.select().from(contactsTable).where(eq(contactsTable.id, id)).limit(1);
    if (!row) throw new HttpError(404, "Demande introuvable.");
    const [profile, replies, previous] = await Promise.all([
      contactProfile(row.email),
      db.select({ id: contactRepliesTable.id, message: contactRepliesTable.message,
        status: contactRepliesTable.status, createdAt: contactRepliesTable.createdAt }).from(contactRepliesTable)
        .where(eq(contactRepliesTable.contactId, id)).orderBy(asc(contactRepliesTable.createdAt), asc(contactRepliesTable.id)),
      db.select(contactSummary).from(contactsTable).where(and(eq(contactsTable.email, row.email), ne(contactsTable.id, id)))
        .orderBy(desc(contactsTable.createdAt), desc(contactsTable.id)),
    ]);
    return json({ row, ...profile, replies, previous });
  }

  if (userId !== null) {
    if (!/^[1-9]\d{0,9}$/.test(userId)) throw new HttpError(404, "Utilisateur introuvable.");
    const [user] = await db.select({ email: usersTable.email }).from(usersTable).where(eq(usersTable.id, Number(userId))).limit(1);
    if (!user) throw new HttpError(404, "Utilisateur introuvable.");
    const [profile, rows] = await Promise.all([
      contactProfile(user.email),
      db.select(contactSummary).from(contactsTable).where(eq(contactsTable.email, user.email))
        .orderBy(desc(contactsTable.createdAt), desc(contactsTable.id)).limit(51).offset(page * 50),
    ]);
    return json({ ...profile, rows: rows.slice(0, 50), next: rows.length > 50 });
  }

  const status = statuses.find((item) => item === query.get("status"));
  const condition = status ? eq(contactsTable.status, status) : undefined;
  const box = query.get("box");
  if (box !== null) {
    if (!Object.hasOwn(contactBoxes, box)) throw new HttpError(400, "Boîte inconnue.");
    const rows = await db.select({ ...contactSummary, userId: usersTable.id }).from(contactsTable)
      .leftJoin(usersTable, eq(usersTable.email, contactsTable.email))
      .where(and(condition, inArray(contactsTable.category, contactBoxes[box as ContactBox].categories)))
      .orderBy(desc(contactsTable.createdAt), desc(contactsTable.id)).limit(51).offset(page * 50);
    return json({ rows: rows.slice(0, 50), next: rows.length > 50 });
  }

  const rows = await db.select().from(contactsTable).where(condition)
    .orderBy(desc(contactsTable.createdAt), desc(contactsTable.id)).limit(51).offset(page * 50);
  const ids = rows.slice(0, 50).map(({ id }) => id);
  const replies = ids.length ? await db.select().from(contactRepliesTable)
    .where(inArray(contactRepliesTable.contactId, ids)).orderBy(desc(contactRepliesTable.createdAt)) : [];
  return json({ rows: rows.slice(0, 50), next: rows.length > 50, replies });
});

function signedDraft(id: string, actorId: number, time: string) {
  return privacySignature(`privacy:${id}:${actorId}:${time}`);
}

function validateDraft(id: string, actorId: number, approval: unknown) {
  const parts = typeof approval === "string" && /^(\d{13})\.([0-9a-f]{64})$/.exec(approval);
  if (!parts || Date.now() - Number(parts[1]) > 60 * 60_000 || Number(parts[1]) > Date.now() ||
    !timingSafeEqual(Buffer.from(parts[2], "hex"), Buffer.from(signedDraft(id, actorId, parts[1]), "hex"))) {
    throw new HttpError(409, "Préparez et relisez le brouillon avant l’envoi.");
  }
}

export const postInbox = writeEndpoint(async ({ request }) => {
  const actor = await requireAccount(request, true);
  const input = await body(request);
  const ids = listOfIds(input.ids, contactRequestBatchSize);
  const action = textField(input.action, "Action", 40);
  if (!["status", "category", "delete", "reply", "verify-again", "prepare", "send-export", "erase"].includes(action)) {
    throw new HttpError(400, "Action inconnue.");
  }
  const status = statuses.find((item) => item === input.status);
  if (action === "status" && !status) throw new HttpError(400, "Statut invalide.");
  const category = categories.find((item) => item === input.category);
  if (action === "category" && category !== "general" && category !== "modification") {
    throw new HttpError(400, "Motif de classement invalide.");
  }
  const operation = action === "reply" || action === "send-export" ? textField(input.operation, "Identifiant d’envoi", 36) : "";
  if (operation && !/^[a-f0-9-]{36}$/.test(operation)) throw new HttpError(400, "Identifiant d’envoi invalide.");
  const db = getDb();
  if (action === "send-export") await db.delete(privacyExportsTable).where(lt(privacyExportsTable.expiresAt, new Date()));
  const results: { id: string; ok: boolean; message?: string; draft?: unknown }[] = [];
  for (const id of ids) {
    try {
      const [contact] = await db.select().from(contactsTable).where(eq(contactsTable.id, id)).limit(1);
      if (!contact) throw new HttpError(404, "Demande introuvable.");
      if (action === "status") {
        await db.update(contactsTable).set({ status }).where(eq(contactsTable.id, id));
      } else if (action === "category") {
        if (isPrivacyCategory(contact.category)) throw new HttpError(409, "Une demande RGPD conserve son motif d’origine.");
        await db.update(contactsTable).set({ category }).where(eq(contactsTable.id, id));
      } else if (action === "delete") {
        await db.transaction(async (tx) => {
          await tx.delete(contactRepliesTable).where(eq(contactRepliesTable.contactId, id));
          await tx.delete(privacyExportsTable).where(eq(privacyExportsTable.contactId, id));
          await tx.delete(contactsTable).where(eq(contactsTable.id, id));
        });
      } else if (action === "verify-again") {
        if (!isPrivacyCategory(contact.category)) throw new HttpError(400, "Cette demande ne nécessite pas de vérification.");
        await verifiedLink(id, contact.email);
      } else if (action === "erase") {
        if (contact.category !== "erasure" || !contact.verifiedAt) throw new HttpError(409, "Une demande d’effacement vérifiée est requise.");
        if (contact.email === actor.email) throw new HttpError(409, "Un autre administrateur doit traiter cette demande.");
        await db.transaction(async (tx) => { await eraseSubject(tx, contact.email); });
      } else if (action === "prepare") {
        if (contact.category !== "access" || !contact.verifiedAt) throw new HttpError(409, "Une demande d’accès vérifiée est requise.");
        const time = String(Date.now());
        results.push({ id, ok: true, draft: {
          approval: time + "." + signedDraft(id, actor.id, time),
          email: contact.email,
          content: JSON.stringify(await collectSubject(db, contact.email), null, 2),
          message: "Bonjour, voici la copie des données préparée suite à votre demande. Le lien expire après 24 heures et permet un téléchargement.",
        } });
        continue;
      } else {
        const replyId = digest(operation + ":" + id).slice(0, 36);
        const [previous] = await db.select({ status: contactRepliesTable.status }).from(contactRepliesTable)
          .where(eq(contactRepliesTable.id, replyId)).limit(1);
        if (previous?.status === "sent") { results.push({ id, ok: true }); continue; }
        if (previous) throw new HttpError(409, "Envoi précédent non confirmé. Vérifiez son statut avant de relancer.");
        let message = textField(input.message, "Réponse", 6000, action === "send-export");
        let archive: string | null = null;
        let token: string | null = null;
        if (action === "send-export") {
          if (contact.category !== "access" || !contact.verifiedAt) throw new HttpError(409, "Une demande d’accès vérifiée est requise.");
          const drafts = input.drafts as Record<string, { approval?: unknown; content?: unknown; message?: unknown }> | undefined;
          const draft = drafts && Object.hasOwn(drafts, id) ? drafts[id] : undefined;
          validateDraft(id, actor.id, draft?.approval);
          message = textField(draft?.message, "Réponse", 6000);
          const content = textField(draft?.content, "Données", 100_000);
          let parsed: { email?: unknown };
          try { parsed = JSON.parse(content); }
          catch { throw new HttpError(400, "Les données relues doivent rester au format JSON."); }
          if (parsed?.email !== contact.email) throw new HttpError(409, "Le brouillon ne correspond pas au destinataire.");
          token = newToken();
          archive = makeZip("mes-donnees.json", Buffer.from(content)).toString("base64");
        }
        await db.transaction(async (tx) => {
          await tx.insert(contactRepliesTable).values({ id: replyId, contactId: id, actorId: actor.id, message, status: "sending" });
          if (token && archive) await tx.insert(privacyExportsTable).values({
            digest: digest(token), contactId: id, archive, expiresAt: new Date(Date.now() + day),
          });
        });
        try {
          const content = token ? message + "\n\n" + siteUrl("/contact/mes-donnees#" + token) : message;
          await sendMail(contact.email, "Derby Names — " + contact.subject, content);
          await db.update(contactRepliesTable).set({ status: "sent" }).where(eq(contactRepliesTable.id, replyId));
        } catch (error) {
          await db.update(contactRepliesTable).set({ status: "unconfirmed" }).where(eq(contactRepliesTable.id, replyId));
          throw error;
        }
      }
      results.push({ id, ok: true });
    } catch (error) {
      results.push({ id, ok: false, message: error instanceof HttpError ? error.message : "L’opération a échoué." });
    }
  }
  if (action !== "prepare") await db.transaction(async (tx) => {
    await audit(tx, actor.id, "contact-" + action, results.filter((result) => result.ok).length);
  });
  return json({ results });
});
