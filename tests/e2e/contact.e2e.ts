import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext } from "@playwright/test";

const id = "088c5b39-fdf5-4db8-ae7e-064a24ec85fc";
const previousId = "10226239-103f-498b-a8c0-b437964b59fc";
const date = "2026-12-17T14:00:00Z";
const contact = {
  id, email: "joueur@derbynames.test", subject: "Mettre à jour la fiche", category: "modification",
  status: "new", verifiedAt: null, createdAt: date, message: "Mon numéro de roster a changé.", userId: 12,
};
const earlier = { ...contact, id: previousId, subject: "Question envoyée avant", category: "general" };

async function mockContactSession(context: BrowserContext) {
  const announcement = readFileSync("src/content/announcements.md", "utf8").replace(/<!--[\s\S]*?-->/g, "").trim();
  const hash = createHash("sha256").update(announcement).digest("hex");
  await context.addInitScript((value) => {
    if (location.protocol === "http:" || location.protocol === "https:") {
      localStorage.setItem("derbynames-announce-dismissed-sha256", value);
    }
  }, hash);
  await context.route("**/api/feature-flags", (route) => route.fulfill({ json: {} }));
  await context.route("**/api/clubs", (route) => route.fulfill({ json: [] }));
  await context.route("**/api/derbynames**", (route) => route.fulfill({ json: [] }));
  await context.route("**/api/account?session", (route) => route.fulfill({ json: { account: { id: 1, admin: true } } }));
}

test("sépare les boîtes et permet de consulter puis répondre depuis une demande", async ({ context, page }) => {
  await mockContactSession(context);
  const user = { id: 12, email: contact.email, hasAccount: true };
  const entries = [{ id: "derby-12", derbyname: "Derby du joueur" }];
  const replies = [{ id: "première-réponse", message: "Merci pour votre demande.", createdAt: date, status: "sent" }];
  await context.route("**/api/admin/contact**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (route.request().method() === "POST") {
      const input = route.request().postDataJSON();
      expect(input.action).toBe("reply");
      expect(input.ids).toEqual([id]);
      replies.push({ id: input.operation, message: input.message, status: "sent", createdAt: date });
      return route.fulfill({ json: { results: [{ id, ok: true }] } });
    }
    if (params.get("id") === id) return route.fulfill({ json: { row: contact, user, entries, replies, previous: [earlier] } });
    if (params.get("user") === "12") return route.fulfill({ json: { user, entries, rows: [contact, earlier], next: false } });
    const box = params.get("box");
    return route.fulfill({ json: {
      rows: box === "messages" ? [earlier] : box === "modifications" ? [contact] : [],
      next: false,
    } });
  });

  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  await nav.getByRole("link", { name: "Boîte de réception", exact: true }).click();
  await expect(page.getByRole("link", { name: earlier.subject })).toBeVisible();
  await expect(page.getByRole("link", { name: contact.subject })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  const checkbox = page.getByRole("checkbox", { name: "Sélectionner " + earlier.subject });
  await expect(checkbox).toBeVisible();
  const rowTop = (await checkbox.boundingBox())?.y;
  await checkbox.check();
  const bulkActions = page.getByRole("group", { name: "Actions groupées" });
  await expect(bulkActions).toHaveCSS("position", "absolute");
  expect((await checkbox.boundingBox())?.y).toBe(rowTop);
  await bulkActions.getByRole("button", { name: "Désélectionner" }).click();
  await expect(bulkActions).toHaveCount(0);
  expect((await checkbox.boundingBox())?.y).toBe(rowTop);
  await page.setViewportSize({ width: 1280, height: 720 });
  await nav.getByRole("link", { name: "Demandes RGPD", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Demandes RGPD" })).toBeVisible();
  await expect(page.getByRole("link", { name: earlier.subject })).toHaveCount(0);

  await nav.getByRole("link", { name: "Demandes de modification", exact: true }).click();
  await expect(page.getByRole("link", { name: contact.email })).toHaveAttribute("href", "/admin/contact/utilisateurs/12");
  await page.getByRole("link", { name: contact.subject }).click();
  await expect(page).toHaveURL(new RegExp("/admin/contact/" + id + "$"));
  await expect(page.getByText(contact.message)).toBeVisible();
  await expect(page.getByText(replies[0].message)).toBeVisible();
  await expect(page.getByRole("link", { name: earlier.subject })).toBeVisible();
  await expect(page.getByRole("link", { name: entries[0].derbyname })).toBeVisible();
  await page.getByRole("textbox", { name: "Répondre par e-mail" }).fill("Le numéro a été mis à jour.");
  await page.getByRole("button", { name: "Envoyer la réponse" }).click();
  const confirmation = page.getByRole("dialog", { name: "Envoyer la réponse par e-mail ?" });
  await expect(confirmation.getByText(contact.subject + " · " + contact.email)).toBeVisible();
  await confirmation.getByRole("button", { name: "Envoyer la réponse" }).click();
  await expect(page.getByText("Le numéro a été mis à jour.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Répondre par e-mail" })).toHaveValue("");
  await page.getByRole("link", { name: "Voir l’utilisateur associé" }).click();
  await expect(page.getByRole("heading", { name: "Compte Derby Names" })).toBeVisible();
  await expect(page.getByRole("link", { name: earlier.subject })).toBeVisible();
});

test("une demande ouverte sans session conserve son lien lors de la connexion", async ({ request }) => {
  const path = "/admin/contact/" + id;
  const response = await request.get(path, { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  expect(new URL(response.headers().location, response.url()).searchParams.get("retour")).toBe(path);
});

test("traite toute la sélection même répartie sur plusieurs pages", async ({ context, page }) => {
  await mockContactSession(context);
  const rows = Array.from({ length: 52 }, (_, index) => ({ ...earlier, id: "message-" + index, subject: "Message " + index }));
  const requests: string[][] = [];
  await context.route("**/api/admin/contact**", (route) => {
    if (route.request().method() === "POST") {
      const input = route.request().postDataJSON();
      expect(input.action).toBe("status");
      expect(input.status).toBe("done");
      requests.push(input.ids);
      return route.fulfill({ json: { results: input.ids.map((id: string) => ({ id, ok: true })) } });
    }
    const first = new URL(route.request().url()).searchParams.get("page") === "0";
    return route.fulfill({ json: { rows: first ? rows.slice(0, 50) : rows.slice(50), next: first } });
  });

  await page.goto("/");
  await page.getByRole("link", { name: "Boîte de réception", exact: true }).click();
  await page.getByRole("checkbox", { name: "Sélectionner Message 0", exact: true }).check();
  const selectPage = page.getByRole("button", { name: "Sélectionner cette page" });
  const buttonBox = (await selectPage.boundingBox())!;
  const filterBox = (await page.getByRole("combobox", { name: "Statut" }).boundingBox())!;
  expect(buttonBox.y + buttonBox.height / 2).toBeCloseTo(filterBox.y + filterBox.height / 2);
  await selectPage.click();
  await expect(page.getByRole("checkbox", { name: "Sélectionner Message 20", exact: true })).toBeChecked();
  const bulkActions = page.getByRole("group", { name: "Actions groupées" });
  await expect(bulkActions.getByText("50 sélectionnées")).toBeVisible();
  await page.getByRole("button", { name: "Suivant", exact: true }).click();
  await expect(page.getByRole("link", { name: "Message 51", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sélectionner cette page" }).click();
  await expect(bulkActions.getByText("52 sélectionnées")).toBeVisible();
  await bulkActions.getByRole("button", { name: "Traité", exact: true }).click();
  await expect.poll(() => requests.flat()).toEqual(rows.map(({ id }) => id));
  expect(requests.map((batch) => batch.length)).toEqual([20, 20, 12]);
});
