import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { makeZip, readZip } from "../../src/features/backup/zip";
import { emptyState, roles, makePlayer } from "../../src/features/lineup/model";

const local = process.env.INTEGRATION_BASE_URL || "http://localhost:3000";
const mailpit = process.env.INTEGRATION_MAIL_URL || "http://localhost:8025";
const marker = randomUUID().slice(0, 8);

function request(path: string, input?: unknown, cookie?: string) {
  return fetch(local + path, {
    method: input === undefined ? "GET" : "POST", redirect: "manual",
    headers: {
      ...(input === undefined ? {} : { origin: local, "content-type": "application/json" }),
      ...(cookie ? { cookie } : {}),
    },
    body: input === undefined ? undefined : JSON.stringify(input),
  });
}

async function parse(response: Response, status = 200) {
  const type = response.headers.get("content-type");
  assert.ok(type?.includes("application/json"), response.url + " returned " + response.status + " " + type);
  const value = await response.json();
  assert.equal(response.status, status, response.url + " " + JSON.stringify(value));
  return value;
}

async function mailLink(email: string, fragment: string, subject?: string, ignored = new Set<string>()) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const searched = await fetch(mailpit + "/api/v1/search?query=" + encodeURIComponent("to:" + email));
    assert.ok(searched.ok, "Mailpit doit répondre");
    const { messages } = await searched.json() as { messages: { ID: string }[] };
    for (const mail of messages) {
      const response = await fetch(mailpit + "/api/v1/message/" + mail.ID);
      const message = await response.json() as { Text?: string; Subject?: string };
      if (subject && message.Subject !== subject) continue;
      const url = message.Text?.split(/\s/).find((text) => text.startsWith(local + fragment));
      if (url && !ignored.has(url)) return new URL(url);
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("Lien absent dans Mailpit : " + fragment);
}

const previousLoginLinks = new Set<string>();

async function login(email: string) {
  await parse(await request("/api/account", { action: "request", email }));
  const token = (await mailLink(email, "/connexion#", undefined, previousLoginLinks)).hash.slice(1);
  previousLoginLinks.add(local + "/connexion#" + token);
  const response = await request("/api/account", { action: "confirm", token });
  const result = await parse(response);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie?.startsWith("dn_session="));
  assert.equal((await request("/api/account", { action: "confirm", token })).status, 400);
  return { cookie: cookie!, owner: result.owner };
}

test("Compose : annuaire public, comptes, sauvegarde, RGPD et conflit Lineup", { timeout: 125_000 }, async () => {
  const emailA = "skater-a-" + marker + "@derbynames.test";
  const emailB = "skater-b-" + marker + "@derbynames.test";
  const derbyname = "Homonyme " + marker;
  const confirmedLinks = new Map<string, string>();
  for (const email of [emailA, emailB]) {
    const submitted = await request("/api/derbynames", { name: derbyname, numRoster: "42", email, type: "player", club: { id: "autre" } });
    await parse(submitted);
    const link = await mailLink(email, "/validate/");
    confirmedLinks.set(email, link.href);
    await parse(await request("/api/validate/" + link.pathname.split("/").at(-1)));
  }
  const memberA = await login(emailA);
  await parse(await request("/api/account", { action: "profile", position: "jammer", sharePosition: true }, memberA.cookie));
  const memberData = await parse(await request("/api/account", undefined, memberA.cookie));
  assert.equal(memberData.entries[0].derbyname, derbyname);
  assert.equal((await request("/api/admin/directory", undefined, memberA.cookie)).status, 403);
  const admin = await login("admin@derbynames.test");

  const root = await parse(await request("/api/admin/directory", { action: "save-club", name: "Club " + marker }, admin.cookie));
  const section = await parse(await request("/api/admin/directory", { action: "save-club", name: "Section " + marker, parentClubId: root.id }, admin.cookie));
  const listings = "/api/admin/directory?q=" + encodeURIComponent(marker);
  let entries = (await parse(await request(listings, undefined, admin.cookie))).rows;
  assert.equal(entries.length, 2);
  const id = entries.find((entry: { email: string }) => entry.email === emailA).directoryId;
  await parse(await request("/api/admin/directory", { action: "move-entries", ids: [id], clubId: section.id }, admin.cookie));
  entries = (await parse(await request(listings, undefined, admin.cookie))).rows;
  assert.equal(entries.find((entry: { email: string }) => entry.email === emailA).clubId, section.id);
  assert.notEqual(entries.find((entry: { email: string }) => entry.email === emailB).clubId, section.id);

  const lookup = await parse(await request("/api/lineup/directory?q=" + marker, undefined, memberA.cookie));
  assert.equal(lookup.players.find((player: { id: string }) => player.id === id).position, "jammer");
  assert.ok(lookup.players.every((player: object) => !("email" in player)));
  const current = await parse(await request("/api/lineup", undefined, memberA.cookie));
  const player = { ...makePlayer(derbyname, "42"), fatigue: "high", inPenaltyBox: true, penaltyCount: 2 };
  const preparation = { ...emptyState(), players: [player], activeLineIndex: 2, selectedLineIndex: 2 };
  preparation.lineups[0].jammer = player.id;
  const input = { kind: "preparation", owner: memberA.owner, revision: current.revision, mutationId: randomUUID(), state: preparation };
  assert.equal((await request("/api/lineup", { ...input, kind: undefined }, memberA.cookie)).status, 400);
  const saved = await parse(await request("/api/lineup", input, memberA.cookie));
  assert.equal((await parse(await request("/api/lineup", input, memberA.cookie))).revision, saved.revision);
  const conflict = await parse(await request("/api/lineup", { ...input, mutationId: randomUUID() }, memberA.cookie), 409);
  assert.equal(conflict.state.lineups[0].jammer, player.id);
  assert.equal(Object.hasOwn(conflict.state, "activeLineIndex"), false);
  assert.equal(Object.hasOwn(conflict.state.players[0], "penaltyCount"), false);
  const result = { owner: memberA.owner, id: randomUUID(), finishedAt: new Date().toISOString(), rotations: 4, penalties: 2 };
  for (let attempt = 0; attempt < 2; attempt++) {
    const savedResult = await parse(await request("/api/lineup/results", result, memberA.cookie));
    assert.deepEqual(savedResult.totals, { matches: 1, rotations: 4, penalties: 2 });
  }
  const memberB = await login(emailB);
  const idB = entries.find((entry: { email: string }) => entry.email === emailB).directoryId;
  assert.equal((await request("/api/account", { action: "entry", id, name: "Autre", numRoster: "42" }, memberB.cookie)).status, 404);
  assert.equal((await request("/api/account", { action: "entry", id, name: derbyname, numRoster: "12345" }, memberA.cookie)).status, 400);
  const pendingName = "Renommage en attente " + marker;
  await parse(await request("/api/derbynames", { name: pendingName, numRoster: "42", email: emailA, type: "player" }));
  const pendingLink = await mailLink(emailA, "/validate/", undefined, new Set([confirmedLinks.get(emailA)!]));
  const renamed = "Renommage direct " + marker;
  await parse(await request("/api/account", { action: "entry", id, name: renamed, numRoster: "43", email: emailB }, memberA.cookie));
  assert.equal((await request("/api/validate/" + pendingLink.pathname.split("/").at(-1))).status, 404);
  const edited = await parse(await request("/api/account", undefined, memberA.cookie));
  assert.deepEqual(edited.entries[0], { id, derbyname: renamed, type: "player", numRoster: "43", clubId: section.id, clubName: "Section " + marker });
  assert.equal(edited.account.email, emailA);
  const clubRoster = await parse(await request("/api/derbynames?" + new URLSearchParams([["clubId", root.id], ["clubId", section.id]])));
  assert.equal(clubRoster.find((entry: { directoryId: string }) => entry.directoryId === id).derbyname, renamed);
  assert.ok(clubRoster.every((entry: object) => !("email" in entry)));

  const workspace = await parse(await request("/api/lineup?workspace=1", undefined, memberA.cookie));
  assert.equal(workspace.state.drafts[0].lineups[0].jammer, player.id);
  const drafted = await parse(await request("/api/lineup", {
    kind: "workspace", owner: memberA.owner, revision: workspace.revision, mutationId: randomUUID(), state: workspace.state,
  }, memberA.cookie));
  const tracked = {
    ...result, id: drafted.state.drafts[0].id, details: {
      title: "Match " + marker, date: "2026-12-17", jams: 6,
      players: [{ id: randomUUID(), directoryId: idB, derbyName: derbyname, rosterNumber: "42", penalties: 2,
        positions: Object.fromEntries(roles.map((role) => [role, role === "jammer" ? 6 : 0])) }],
    },
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const savedResult = await parse(await request("/api/lineup/results", tracked, memberA.cookie));
    assert.deepEqual(savedResult.totals, { matches: 2, rotations: 8, penalties: 4 });
  }
  assert.equal((await request("/api/lineup/results", { ...tracked, rotations: 5 }, memberA.cookie)).status, 409);
  assert.equal((await parse(await request("/api/lineup?workspace=1", undefined, memberA.cookie))).state.drafts.length, 0);
  const otherTotals = await parse(await request("/api/lineup/results", undefined, memberB.cookie));
  assert.deepEqual(otherTotals.totals, { matches: 0, rotations: 0, penalties: 0 });
  assert.equal((await request("/api/lineup/results", { ...result, id: randomUUID() }, memberB.cookie)).status, 400);

  const messageSubject = "Question " + marker;
  const modificationSubject = "Modification " + marker;
  for (const [category, subject] of [["general", messageSubject], ["modification", modificationSubject]]) {
    const saved = await parse(await request("/api/contact", {
      action: "send", email: emailA, category, subject, message: "Message de test",
    }), 201);
    assert.equal(saved.verificationSent, false);
  }
  const questions = await parse(await request("/api/admin/contact?box=messages", undefined, admin.cookie));
  const modifications = await parse(await request("/api/admin/contact?box=modifications", undefined, admin.cookie));
  assert.ok(questions.rows.every((row: { category: string }) => row.category === "general"));
  assert.ok(modifications.rows.every((row: { category: string }) => row.category === "modification"));
  const modification = modifications.rows.find((row: { subject: string }) => row.subject === modificationSubject);
  assert.equal(modification.userId, memberA.owner);
  const contactRoute = "/admin/contact/" + modification.id;
  const contactApi = "/api/admin/contact?id=" + modification.id;
  const redirect = await request(contactRoute);
  assert.equal(redirect.status, 303);
  assert.equal(new URL(redirect.headers.get("location")!, local).searchParams.get("retour"), contactRoute);
  assert.equal((await request(contactApi, undefined, memberB.cookie)).status, 403);
  const detail = await parse(await request(contactApi, undefined, admin.cookie));
  assert.equal(detail.user.id, memberA.owner);
  assert.equal(detail.entries[0].id, id);
  assert.ok(detail.previous.some((row: { subject: string }) => row.subject === messageSubject));
  const profile = await parse(await request("/api/admin/contact?user=" + memberA.owner, undefined, admin.cookie));
  assert.ok(profile.rows.some((row: { id: string }) => row.id === modification.id));

  const responseText = "Réponse à la demande " + marker;
  const replyInput = { action: "reply", operation: randomUUID(), ids: [modification.id], message: responseText };
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await parse(await request("/api/admin/contact", replyInput, admin.cookie));
    assert.deepEqual(response.results, [{ id: modification.id, ok: true }]);
  }
  const updatedDetail = await parse(await request(contactApi, undefined, admin.cookie));
  assert.equal(updatedDetail.replies.length, 1);
  assert.equal(updatedDetail.replies[0].message, responseText);
  assert.equal(updatedDetail.replies[0].status, "sent");
  const receivedReplies = await fetch(mailpit + "/api/v1/search?query=" + encodeURIComponent("to:" + emailA));
  assert.ok(receivedReplies.ok);
  const { messages } = await receivedReplies.json() as { messages: { Subject: string }[] };
  assert.equal(messages.filter(({ Subject }) => Subject === "Derby Names — " + modificationSubject).length, 1);

  const question = questions.rows.find((row: { subject: string }) => row.subject === messageSubject);
  const moved = await parse(await request("/api/admin/contact", { action: "category", ids: [question.id], category: "modification" }, admin.cookie));
  assert.deepEqual(moved.results, [{ id: question.id, ok: true }]);
  const afterMove = await parse(await request("/api/admin/contact?box=modifications", undefined, admin.cookie));
  assert.ok(afterMove.rows.some((row: { id: string }) => row.id === question.id));

  await parse(await request("/api/account", { action: "request", email: "admin@derbynames.test", returnTo: contactRoute }));
  const returnedLogin = await mailLink("admin@derbynames.test", "/connexion?retour=");
  assert.equal(returnedLogin.searchParams.get("retour"), contactRoute);
  const returnedSession = await request("/api/account", { action: "confirm", token: returnedLogin.hash.slice(1) });
  await parse(returnedSession);
  const contactPage = await request(contactRoute, undefined, returnedSession.headers.get("set-cookie")?.split(";")[0]);
  assert.equal(contactPage.status, 200);

  for (const email of [emailA, emailB]) {
    await parse(await request("/api/contact", { action: "send", email, category: "access", subject: marker, message: "Accès à mes données" }), 201);
    const token = (await mailLink(email, "/contact#")).hash.slice(1);
    await parse(await request("/api/contact", { action: "verify", token }));
  }
  const inbox = await parse(await request("/api/admin/contact?box=rgpd", undefined, admin.cookie));
  assert.ok(inbox.rows.every((row: { category: string }) => ["access", "erasure"].includes(row.category)));
  const cases = inbox.rows.filter((row: { subject: string }) => row.subject === marker);
  assert.equal(cases.length, 2);
  const ids = cases.map((row: { id: string }) => row.id);
  const privacyMove = await parse(await request("/api/admin/contact", { action: "category", ids: [ids[0]], category: "general" }, admin.cookie));
  assert.equal(privacyMove.results[0].ok, false);
  const prepared = await parse(await request("/api/admin/contact", { action: "prepare", ids }, admin.cookie));
  assert.ok(prepared.results.every((item: { ok: boolean }) => item.ok), JSON.stringify(prepared));
  const drafts = Object.fromEntries(prepared.results.map((item: { id: string; draft: object }) => [item.id, item.draft]));
  const sent = await parse(await request("/api/admin/contact", { action: "send-export", ids, drafts, operation: randomUUID() }, admin.cookie));
  assert.ok(sent.results.every((item: { ok: boolean }) => item.ok), JSON.stringify(sent));
  for (const [email, other] of [[emailA, emailB], [emailB, emailA]]) {
    const token = (await mailLink(email, "/contact/mes-donnees#")).hash.slice(1);
    const downloaded = await request("/api/contact", { action: "download", token });
    assert.equal(downloaded.status, 200);
    const content = readZip(Buffer.from(await downloaded.arrayBuffer()), "mes-donnees.json").toString();
    assert.equal(JSON.parse(content).email, email);
    assert.ok(!content.includes(other));
    assert.equal((await request("/api/contact", { action: "download", token })).status, 404);
  }

  const backup = (action: string, content?: Buffer, preview?: string) => fetch(local + "/api/admin/backup?action=" + action, {
    method: "POST",
    headers: {
      origin: local, cookie: admin.cookie, "content-type": "application/zip",
      ...(preview ? { "x-restore-preview": preview } : {}),
    },
    body: content && new Uint8Array(content),
  });
  const exported = await backup("export");
  assert.equal(exported.status, 200, exported.ok ? undefined : await exported.text());
  const zip = Buffer.from(await exported.arrayBuffer());
  assert.equal(Number(exported.headers.get("content-length")), zip.length);
  assert.equal((await backup("preview", Buffer.from("archive invalide"))).status, 400);
  const preview = await parse(await backup("preview", zip));
  assert.equal(preview.bytes, zip.length);
  assert.ok(preview.counts.lineup_results >= 1);
  const priorArchive = JSON.parse(readZip(zip, "derbynames.json").toString());
  priorArchive.manifest.version = 2;
  for (const row of priorArchive.data.lineup_results) delete row.details;
  priorArchive.manifest.sha256 = createHash("sha256").update(JSON.stringify(priorArchive.data)).digest("hex");
  const v2Preview = await parse(await backup("preview", makeZip("derbynames.json", Buffer.from(JSON.stringify(priorArchive)))));
  assert.equal(v2Preview.counts.lineup_results, preview.counts.lineup_results);
  priorArchive.manifest.version = 1;
  delete priorArchive.manifest.counts.lineup_results;
  delete priorArchive.data.lineup_results;
  priorArchive.manifest.sha256 = createHash("sha256").update(JSON.stringify(priorArchive.data)).digest("hex");
  const legacyPreview = await parse(await backup("preview", makeZip("derbynames.json", Buffer.from(JSON.stringify(priorArchive)))));
  assert.equal(legacyPreview.counts.lineup_results, 0);
  const created = await parse(await request("/api/admin/directory", { action: "save-club", name: "À restaurer " + marker }, admin.cookie));
  await parse(await request("/api/contact", {
    action: "send", email: emailB, category: "erasure", subject: "Effacement " + marker, message: "Effacement",
  }), 201);
  const erasureToken = (await mailLink(emailB, "/contact#", "Vérifiez votre demande Derby Names")).hash.slice(1);
  await parse(await request("/api/contact", { action: "verify", token: erasureToken }));
  const casesForErasure = await parse(await request("/api/admin/contact", undefined, admin.cookie));
  const eraseId = casesForErasure.rows.find((row: { subject: string }) => row.subject === "Effacement " + marker).id;
  const erased = await parse(await request("/api/admin/contact", { action: "erase", ids: [eraseId] }, admin.cookie));
  assert.ok(erased.results[0].ok, JSON.stringify(erased));
  const restored = await backup("restore", zip, preview.approval);
  const restoredBody = await parse(restored);
  assert.equal(restoredBody.signedOut, true);
  assert.equal((await request("/api/admin/directory", undefined, admin.cookie)).status, 401);
  const publicEntries = await parse(await request("/api/derbynames"));
  assert.ok(!publicEntries.some((entry: { derbyname: string }) => entry.derbyname === derbyname));
  assert.ok(publicEntries.some((entry: { derbyname: string }) => entry.derbyname === renamed));
  const restoredMember = await login(emailA);
  const restoredResults = await parse(await request("/api/lineup/results", undefined, restoredMember.cookie));
  assert.equal(restoredResults.results.find((item: { id: string }) => item.id === tracked.id).details.players.length, 0);
  const clubs = await parse(await request("/api/clubs"));
  assert.ok(clubs.some((club: { id: string }) => club.id === section.id));
  assert.ok(!clubs.some((club: { id: string }) => club.id === created.id));
});
