import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const account = { id: 8, admin: true, email: "admin@derbynames.test", preferredPosition: null, sharePosition: false };
const clubs = [
  { id: "club-test", name: "Club test", parentClubId: null, department: "75" },
  { id: "section-test", name: "Section test", parentClubId: "club-test", department: "75" },
];
const directoryId = "00000000-0000-4000-8000-000000000033";

test.beforeEach(async ({ context }) => {
  const content = readFileSync("src/content/announcements.md", "utf8").replace(/<!--[\s\S]*?-->/g, "").trim();
  const hash = createHash("sha256").update(content).digest("hex");
  await context.addInitScript((value) => {
    if (location.protocol === "http:" || location.protocol === "https:") {
      localStorage.setItem("derbynames-announce-dismissed-sha256", value);
    }
  }, hash);
  await context.route("**/api/feature-flags", (route) => route.fulfill({ json: {} }));
  await context.route("**/api/clubs", (route) => route.fulfill({ json: clubs }));
  await context.route("**/api/rpc", (route) => route.fulfill({ json: { result: clubs } }));
});

test("modifie une fiche depuis Mon compte et retrouve les actions dans le menu", async ({ context, page }) => {
  let derbyname = "Mon derby name";
  await context.route("**/api/account**", async (route) => {
    const input = route.request().postDataJSON();
    if (input?.action === "entry") {
      expect(input.id).toBe(directoryId);
      expect(input.email).toBeUndefined();
      derbyname = input.name;
      await route.fulfill({ json: { ok: true } });
    } else await route.fulfill({ json: {
      account, entries: [{ id: directoryId, derbyname, type: "player", numRoster: "33", clubId: "section-test", clubName: "Section test" }],
    } });
  });
  await page.goto("/compte");
  await expect(page.getByText(account.email)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Navigation principale" }).getByRole("link", { name: "Sauvegardes" })).toBeVisible();
  await page.getByRole("button", { name: "Modifier Mon derby name" }).click();
  await page.getByRole("textbox", { name: "Derby name", exact: true }).fill("Derby modifié");
  await page.getByRole("button", { name: "Enregistrer la fiche" }).click();
  await expect(page.getByRole("heading", { name: "Derby modifié" })).toBeVisible();
  await expect(page.getByText("Fiche enregistrée.")).toBeVisible();
});

test("ouvre un club ou une section depuis la liste publique", async ({ context, page }) => {
  await context.route("**/api/account?session", (route) => route.fulfill({ json: { account: null } }));
  await context.route("**/api/derbynames?**", (route) => {
    const ids = new URL(route.request().url()).searchParams.getAll("clubId");
    const members = [
      { directoryId, derbyname: "Membre direct", derbyType: "referee", numRoster: null, clubId: "club-test" },
      { directoryId: "club-member", derbyname: "Membre de la section", derbyType: "player", numRoster: "12", clubId: "section-test" },
    ];
    return route.fulfill({ json: members.filter((member) => ids.includes(member.clubId)) });
  });
  await page.goto("/clubs");
  await page.getByRole("link", { name: "Club test", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Club test", exact: true })).toBeVisible();
  await expect(page.getByText("Membre direct")).toBeVisible();
  await expect(page.getByText("Arbitre", { exact: true })).toBeVisible();
  await expect(page.getByText("12", { exact: true })).toBeVisible();
  await expect(page.getByText("Membre de la section")).toBeVisible();
  await page.getByRole("link", { name: "Section test", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Section test", exact: true })).toBeVisible();
  await expect(page.getByText("Membre de la section")).toBeVisible();
  await expect(page.getByText("Membre direct")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Modifier / })).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});

test("préremplit les formulaires derby avec l’e-mail du compte et respecte une saisie en cours", async ({ context, page }) => {
  let loadSession!: () => void;
  const waiting = new Promise<void>((resolve) => { loadSession = resolve; });
  await context.route("**/api/account?session", async (route) => {
    await waiting;
    await route.fulfill({ json: { account } });
  });
  const sessionStarted = page.waitForRequest("**/api/account?session");
  await page.goto("/actions");
  await sessionStarted;
  await page.getByRole("button", { name: "Nouveau derby name — joueur·euse" }).click();
  const dialog = page.getByRole("dialog");
  const email = dialog.getByRole("textbox", { name: /^Email/ });
  await expect(email).toHaveValue("");
  await email.fill("autre@derbynames.test");
  loadSession();
  await expect(page.getByRole("navigation", { name: "Navigation principale" }).getByRole("link", { name: "Sauvegardes" })).toBeVisible();
  await expect(email).toHaveValue("autre@derbynames.test");
  await dialog.getByRole("button", { name: "Fermer" }).click();

  for (const action of [
    "Nouveau derby name — joueur·euse", "Nouveau derby name — arbitre",
    "Changer de derby name — joueur·euse", "Changer de derby name — arbitre", "Changer de club / collectif",
  ]) {
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(email).toHaveValue(account.email);
    await expect(email).toBeEditable();
    await dialog.getByRole("button", { name: "Fermer" }).click();
  }
});

test("laisse le champ e-mail vide pour une personne déconnectée", async ({ context, page }) => {
  await context.route("**/api/account?session", (route) => route.fulfill({ json: { account: null } }));
  const sessionStarted = page.waitForRequest("**/api/account?session");
  await page.goto("/actions");
  await sessionStarted;
  await page.getByRole("button", { name: "Nouveau derby name — arbitre" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox", { name: /^Email/ })).toHaveValue("");
});

test("affiche les actions admin dans les listes publiques et sur la fiche du club", async ({ context, page }) => {
  const member = {
    directoryId, derbyname: "Membre direct", derbyType: "player", numRoster: "33",
    clubId: "club-test", clubName: "Club test", department: "75",
  };
  await context.route("**/api/account?session", (route) => route.fulfill({ json: { account } }));
  const additional = Array.from({ length: 50 }, (_, index) => ({
    ...member, directoryId: "joueur-" + index, derbyname: "Joueur " + index,
  }));
  await context.route("**/api/derbynames?**", (route) => route.fulfill({
    json: new URL(route.request().url()).searchParams.has("clubId") ? [member] : [member, ...additional],
  }));
  let updatedIds: string[] = [];
  await context.route("**/api/admin/directory**", (route) => {
    if (route.request().method() === "POST") {
      const input = route.request().postDataJSON();
      expect(input.action).toBe("move-entries");
      updatedIds = input.ids;
      return route.fulfill({ json: { affected: updatedIds.length } });
    }
    return route.fulfill({ json: {
      rows: [{ ...member, directoryId: "pending-derbyname", derbyname: "Fiche en attente" }], next: false,
    } });
  });

  await page.goto("/");
  const navigation = page.getByRole("navigation", { name: "Navigation principale" });
  await expect(navigation.getByRole("link", { name: "Sauvegardes" })).toBeVisible();
  await expect(navigation.getByRole("link", { name: /Gérer les derby names|Gérer les clubs/ })).toHaveCount(0);
  await expect(navigation.getByRole("link", { name: "LISTE DERBY NAMES" })).toHaveAttribute("href", "/");
  const checkbox = page.getByRole("checkbox", { name: "Sélectionner Membre direct" });
  await expect(checkbox).toBeVisible();
  const rosterBadge = () => page.getByRole("listitem").filter({ hasText: "Membre direct" }).getByText("33", { exact: true });
  const directoryBadgeStyle = await rosterBadge().evaluate((number) => getComputedStyle(number.parentElement!).backgroundColor);
  await expect(checkbox).toHaveCSS("appearance", "none");
  await checkbox.focus();
  const rowTop = (await checkbox.boundingBox())?.y;
  await checkbox.press("Space");
  await expect(checkbox).toBeChecked();
  await expect(checkbox).toHaveCSS("background-color", "rgb(86, 89, 82)");
  const bulkActions = page.getByRole("group", { name: "Actions groupées" });
  await expect(bulkActions).toHaveCSS("position", "absolute");
  await expect(bulkActions.getByRole("button", { name: "Réaffecter", exact: true })).toBeEnabled();
  expect((await checkbox.boundingBox())?.y).toBe(rowTop);
  await bulkActions.getByRole("button", { name: "Désélectionner" }).click();
  await expect(bulkActions).toHaveCount(0);
  expect((await checkbox.boundingBox())?.y).toBe(rowTop);
  await page.getByRole("button", { name: "Tout sélectionner", exact: true }).click();
  await expect(bulkActions.getByText("51 sélectionnés")).toBeVisible();
  const move = bulkActions.getByRole("button", { name: "Réaffecter", exact: true });
  const confirmation = page.getByRole("dialog", { name: "Réaffecter la sélection ?" });
  await move.click();
  await expect(confirmation).toBeVisible();
  await expect(confirmation.getByText("51 éléments sélectionnés sans club de rattachement")).toBeVisible();
  await expect(confirmation.getByRole("button", { name: "Annuler" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirmation).toBeHidden();
  await expect(move).toBeFocused();
  expect(updatedIds).toHaveLength(0);
  await move.click();
  await confirmation.getByRole("button", { name: "Réaffecter", exact: true }).click();
  await expect.poll(() => updatedIds.length).toBe(51);
  await expect(bulkActions).toHaveCount(0);
  await page.getByRole("combobox", { name: "Statut" }).selectOption("attente");
  await expect(page.getByRole("link", { name: "Modifier Fiche en attente" })).toBeVisible();

  await navigation.getByRole("link", { name: "CLUBS DE ROLLER DERBY" }).click();
  await expect(page).toHaveURL(/\/clubs$/);
  await expect(page.getByRole("link", { name: "Ajouter un club ou une section" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Sélectionner Club test" })).toBeVisible();
  await page.getByRole("link", { name: "Club test", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Club test" })).toBeVisible();
  await expect(rosterBadge()).toBeVisible();
  expect(await rosterBadge().evaluate((number) => getComputedStyle(number.parentElement!).backgroundColor)).toBe(directoryBadgeStyle);
  await expect(page.getByRole("link", { name: "Modifier Club test" })).toHaveAttribute("href", /retour=%2Fclubs%2Fclub-test$/);
  await expect(page.getByRole("link", { name: "Modifier Membre direct" })).toHaveAttribute("href", /retour=%2Fclubs%2Fclub-test$/);
});
