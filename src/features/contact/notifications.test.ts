import assert from "node:assert/strict";
import test from "node:test";
import { adminReturnPath } from "../account/return-path";
import { siteUrl } from "../mail/server";
import { notifyDiscord } from "./notifications";

const webhook = "https://discord.com/api/webhooks/123/fake-token";
const id = "088c5b39-fdf5-4db8-ae7e-064a24ec85fc";

test("le webhook envoie le motif et un lien vers la demande sans aucune mention", async (t) => {
  const calls: Request[] = [];
  t.mock.method(globalThis, "fetch", async (input: URL, init: RequestInit) => {
    calls.push(new Request(input, init));
    return new Response(null, { status: 204 });
  });
  const contact = { id, category: "modification" as const, email: "private@example.test", message: "@everyone" };
  await notifyDiscord(contact, webhook);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, webhook + "?wait=true");
  assert.equal(calls[0].redirect, "error");
  assert.deepEqual(await calls[0].json(), {
    embeds: [{
      title: "Derby Names · Demande de modification", description: "Nouveau message",
      url: siteUrl("/admin/contact/" + id),
    }],
    allowed_mentions: { parse: [] },
  });
});

test("l’échec d’une notification n’empêche pas d’accepter une demande", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Hors ligne"); });
  await assert.doesNotReject(notifyDiscord({ id, category: "access" }, webhook));
});

test("le retour après connexion reste sur une page d’administration locale", () => {
  const path = "/admin/contact/" + id;
  assert.equal(adminReturnPath(path), path);
  assert.equal(adminReturnPath("https://example.test/admin/contact/" + id), null);
  assert.equal(adminReturnPath("//example.test/admin/contact/" + id), null);
  assert.equal(adminReturnPath("/admin/../contact/"), null);
});
