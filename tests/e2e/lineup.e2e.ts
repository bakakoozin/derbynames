import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { emptyWorkspace, newDraft } from "../../src/features/lineup/workspace";
import { makePlayer, preparationOf } from "../../src/features/lineup/model";
import type { MatchReport } from "../../src/features/lineup/match";

test.beforeEach(async ({ context }) => {
  const content = readFileSync("src/content/announcements.md", "utf8").replace(/<!--[\s\S]*?-->/g, "").trim();
  const hash = createHash("sha256").update(content).digest("hex");
  await context.addInitScript((value) => {
    localStorage.setItem("derbynames-announce-dismissed-sha256", value);
  }, hash);
  await context.route("**/api/feature-flags", (route) => route.fulfill({ json: {} }));
  await context.route("**/api/account?session", (route) => route.fulfill({ json: { account: null } }));
  await context.route("**/api/lineup/directory**", (route) => route.fulfill({ json: { clubs: [], players: [] } }));
  await context.route("**/api/lineup/results", (route) => route.fulfill({ json: { results: [], totals: { matches: 0, rotations: 0, penalties: 0 } } }));
});

async function addManual(page: Page, name: string) {
  await page.getByText("Ajouter manuellement", { exact: true }).click();
  await page.getByLabel("Derby name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Ajouter le joueur" }).click();
  await expect(page.getByText(name + " ajouté aux joueurs mémorisés.")).toBeVisible();
}

async function startDraft(page: Page, title: string) {
  await page.getByRole("button", { name: "Matchs", exact: true }).click();
  await page.getByRole("button", { name: "Créer un match" }).click();
  await page.getByLabel("Intitulé du match").fill(title);
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.getByRole("heading", { name: "Choisir l’effectif" })).toBeVisible();
}

for (const viewport of [{ width: 390, height: 844 }, { width: 820, height: 1180 }]) {
  test("prépare, simule et reprend un jam hors ligne à " + viewport.width + " px", async ({ context, page }) => {
    let offline = false;
    const directoryPlayer = { id: "00000000-0000-4000-8000-000000000016", derbyName: "Joueuse du club", rosterNumber: "16", clubId: "club-1", clubName: "Club test", position: null };
    await context.route("**/api/lineup/directory**", async (route) => {
      if (offline) { await route.abort("internetdisconnected"); return; }
      const query = new URL(route.request().url()).searchParams;
      await route.fulfill({ json: query.has("clubs") || query.has("q") ? { players: [directoryPlayer] } :
        { clubs: [{ id: "club-1", name: "Club test" }], players: [] } });
    });
    let remote = { state: emptyWorkspace(), revision: 0 };
    const reports = new Map<string, MatchReport>();
    await context.route("**/api/lineup/results", async (route) => {
      if (offline) { await route.abort("internetdisconnected"); return; }
      const input = route.request().postDataJSON();
      if (input) reports.set(input.id, input);
      await route.fulfill({ json: {
        id: input?.id,
        results: [...reports.values()],
        totals: [...reports.values()].reduce((sum, item) => ({
          matches: sum.matches + 1, rotations: sum.rotations + item.rotations, penalties: sum.penalties + item.penalties,
        }), { matches: 0, rotations: 0, penalties: 0 }),
      } });
    });
    await context.route(/\/api\/lineup(?:\?workspace=1)?$/, async (route) => {
      if (offline) { await route.abort("internetdisconnected"); return; }
      if (route.request().method() === "POST") {
        const input = route.request().postDataJSON();
        remote = { state: input.state, revision: remote.revision + 1 };
        await route.fulfill({ json: remote });
      } else await route.fulfill({ json: { ...remote, owner: 42 } });
    });
    await page.setViewportSize(viewport);
    await page.goto("/lineup");
    await expect(page.getByRole("heading", { name: "Matchs à préparer" })).toBeVisible();
    await page.getByRole("button", { name: "Joueurs", exact: true }).click();
    await addManual(page, "Jammer locale");
    await page.getByRole("button", { name: "Affinités de Jammer locale" }).click();
    await page.getByRole("combobox", { name: "Jammer", exact: true }).selectOption("specialist");
    await startDraft(page, "Match du samedi");
    await page.getByRole("button", { name: "Rechercher ou ajouter des joueurs" }).click();
    await page.getByRole("searchbox", { name: "Derby name ou numéro" }).fill("#16");
    await expect(page.getByRole("listitem").filter({ hasText: "Joueuse du club" }).getByText("Club test", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Ajouter Joueuse du club" }).click();
    await page.getByRole("button", { name: "Revenir à l’effectif" }).click();
    await expect(page.getByLabel("#16 Joueuse du club")).toBeChecked();
    await page.getByLabel("Jammer locale").check();
    await page.getByRole("button", { name: "Composer les lignes" }).click();
    await page.getByRole("combobox", { name: "Alpha Jammer" }).selectOption({ label: "Jammer locale" });
    await page.getByLabel("Nom de la ligne").fill("Comètes");
    await page.getByRole("button", { name: "Renommer", exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Comètes Jammer" })).toBeVisible();
    await page.getByRole("button", { name: "Bravo", exact: true }).click();
    await page.getByRole("combobox", { name: "Bravo Pivot" }).selectOption({ label: "#16 Joueuse du club · Club test" });
    await page.getByRole("button", { name: "Prévisualiser le match" }).click();
    await page.getByRole("button", { name: "Simuler le match" }).click();
    const lines = page.getByRole("group", { name: "Lignes", exact: true });
    const current = page.getByRole("region", { name: "Ligne en cours", exact: true });
    await expect(page.getByRole("button", { name: "Démarrer le jam" })).toBeDisabled();
    await lines.getByRole("button", { name: "Bravo Aucun jammer affecté" }).click();
    await page.getByRole("button", { name: "Démarrer le jam" }).click();
    await expect(current.getByText("Bravo", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Terminer le jam" }).click();
    await page.getByRole("button", { name: "Quitter la simulation" }).click();
    expect(reports.size).toBe(0);
    await startDraft(page, "Deuxième match");
    await expect(page.getByText("0 dans l’effectif")).toBeVisible();
    await page.getByRole("button", { name: "Matchs", exact: true }).click();
    await expect(page.getByRole("button", { name: "Ouvrir Deuxième match" })).toBeVisible();
    await page.getByText("Mode hors ligne et fichiers").click();
    await page.getByLabel("Clubs à précharger", { exact: false }).selectOption("club-1");
    await page.getByRole("button", { name: "Préparer hors ligne" }).click();
    await expect(page.getByText(/Prêt hors ligne/)).toBeVisible();
    await page.getByRole("button", { name: "Ouvrir Match du samedi" }).click();
    await page.getByRole("button", { name: "Lancer le match" }).click();
    await expect(current.getByRole("heading", { name: "En attente du premier jam" })).toBeVisible();
    await expect(page.getByText("0 jam terminé", { exact: true })).toBeVisible();
    await lines.getByRole("button", { name: "Comètes Jammer locale" }).click();
    await page.getByRole("button", { name: "Démarrer le jam" }).click();
    await expect(current.getByText("Comètes", { exact: true })).toBeVisible();
    await expect(lines.getByRole("button", { name: /Bravo/ })).toHaveAttribute("aria-pressed", "true");
    await lines.getByRole("button", { name: "Comètes Jammer locale" }).click();
    await current.getByRole("combobox", { name: "Fatigue de Jammer locale" }).selectOption("medium");
    await expect(current.getByRole("combobox", { name: "Fatigue de Jammer locale" })).toHaveValue("medium");
    offline = true;
    await context.setOffline(true);
    await page.close();

    const reopened = await context.newPage();
    await reopened.setViewportSize(viewport);
    await reopened.goto("/lineup", { waitUntil: "domcontentloaded" });
    await expect(reopened.getByText(/Hors ligne · Prêt hors ligne/)).toBeVisible();
    const live = reopened.getByRole("region", { name: "Ligne en cours", exact: true });
    await expect(live.getByText("Comètes", { exact: true })).toBeVisible();
    await expect(live.getByRole("combobox", { name: "Fatigue de Jammer locale" })).toHaveValue("medium");
    await expect(reopened.getByRole("group", { name: "Lignes", exact: true }).getByRole("button", { name: /Comètes/ }))
      .toHaveAttribute("aria-pressed", "true");
    await reopened.getByRole("button", { name: "Jam suivant", exact: true }).click({ clickCount: 2 });
    await expect(reopened.getByText("1 jam terminé")).toBeVisible();
    await live.getByRole("button", { name: "Ajouter une faute à Jammer locale" }).click();
    await expect(live.getByText("Fautes 1")).toBeVisible();
    await reopened.getByRole("button", { name: "Terminer le jam" }).click();
    await expect(reopened.getByText("2 jams terminés", { exact: true })).toBeVisible();
    await expect(live.getByRole("heading", { name: "Dernier jam terminé" })).toBeVisible();
    await reopened.getByRole("button", { name: "Terminer le match" }).click();
    const confirmation = reopened.getByRole("dialog", { name: "Terminer le match ?" });
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole("button", { name: "Terminer le match" }).click();
    await expect(reopened.getByText("Bilans en attente : 1")).toBeVisible();
    expect(reports.size).toBe(0);
    offline = false;
    await context.setOffline(false);
    await reopened.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(reopened.getByText("Bilans en attente : 1")).toHaveCount(0);
    await expect.poll(() => [...reports.values()].map(({ details, rotations, penalties }) =>
      ({ jams: details?.jams, rotations, penalties }))).toEqual([{ jams: 2, rotations: 0, penalties: 1 }]);
    await reopened.getByRole("combobox", { name: "Joueur", exact: true }).selectOption({ label: "Jammer locale" });
    await expect(reopened.getByText("1 match synchronisé · 0 rotation · 1 faute", { exact: true })).toBeVisible();
    await expect(reopened.getByText("100 % · 2 jams", { exact: true })).toBeVisible();
    expect(remote.state.players).toHaveLength(2);
    expect(remote.state.drafts.find(({ title }) => title === "Match du samedi")?.lineNames[0]).toBe("Comètes");
  });
}

test("préserve les deux versions de la préparation lors d’un conflit", async ({ context, page }) => {
  let conflicting = true;
  await context.route(/\/api\/lineup(?:\?workspace=1)?$/, async (route) => {
    const input = route.request().postDataJSON();
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { owner: 42, revision: 1, state: emptyWorkspace() } });
    } else if (conflicting) {
      conflicting = false;
      await route.fulfill({ status: 409, json: { revision: 2, state: emptyWorkspace(), error: "Conflit" } });
    } else {
      await route.fulfill({ json: { revision: 3, state: input.state } });
    }
  });
  await page.goto("/lineup");
  await page.getByRole("button", { name: "Joueurs", exact: true }).click();
  await addManual(page, "Fiche locale");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button", { name: "Exporter la version du serveur" })).toBeVisible();
  await page.getByRole("button", { name: "Garder ma version locale" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("Préparations synchronisées.")).toBeVisible();
  await expect(page.getByText("Fiche locale", { exact: true })).toBeVisible();
});

test("garde les menus synchronisés et indique les postes déjà attribués", async ({ context, page }) => {
  const jammer = makePlayer("Jammer A", "11");
  const pivot = makePlayer("Pivot B", "22");
  const blocker = makePlayer("Blocker C", "33");
  const initial = newDraft("Composition à reprendre", "2026-12-17");
  initial.step = 2;
  initial.playerIds = [jammer.id, pivot.id, blocker.id];
  initial.lineups[0].jammer = jammer.id;
  initial.lineups[0].pivot = pivot.id;
  initial.lineups[1].jammer = jammer.id;

  let state = {
    ...emptyWorkspace(),
    players: preparationOf({ players: [jammer, pivot, blocker], lineups: [] }).players,
    drafts: [initial],
  };
  let revision = 1;
  await context.route(/\/api\/lineup(?:\?workspace=1)?$/, async (route) => {
    if (route.request().method() === "POST") {
      state = route.request().postDataJSON().state;
      revision++;
    }
    await route.fulfill({ json: { state, revision, owner: 42 } });
  });

  await page.goto("/lineup");
  await page.getByRole("button", { name: "Ouvrir Composition à reprendre" }).click();
  const alphaJammer = page.getByRole("combobox", { name: "Alpha Jammer" });
  const alphaPivot = page.getByRole("combobox", { name: "Alpha Pivot" });
  const alphaBlocker = page.getByRole("combobox", { name: "Alpha Bloqueur·euse avant" });
  await expect(alphaJammer).toHaveValue(jammer.id);
  await expect(alphaPivot).toHaveValue(pivot.id);
  await expect(alphaBlocker).toHaveValue("");

  await alphaBlocker.selectOption(blocker.id);
  await expect.poll(() => state.drafts[0].lineups[0].blocker).toBe(blocker.id);
  await expect(alphaJammer).toHaveValue(jammer.id);
  await expect(alphaPivot).toHaveValue(pivot.id);
  await expect(alphaBlocker).toHaveValue(blocker.id);

  const alreadyAssigned = alphaBlocker.getByRole("option", { name: /Jammer A.*Alpha.*Jammer.*Bravo.*Jammer/ });
  await expect(alreadyAssigned).toBeEnabled();
  await alphaBlocker.selectOption(jammer.id);
  await expect.poll(() => state.drafts[0].lineups[0].jammer).toBeNull();
  await expect(alphaJammer).toHaveValue("");
  await expect(alphaPivot).toHaveValue(pivot.id);
  await expect(alphaBlocker).toHaveValue(jammer.id);

  const bravoTab = page.getByRole("button", { name: "Bravo", exact: true });
  const bravoButton = await bravoTab.elementHandle();
  await alphaBlocker.evaluate((select, tab) => {
    (select as HTMLSelectElement).value = "";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    (tab as HTMLButtonElement).click();
  }, bravoButton);
  await expect.poll(() => state.drafts[0].lineups[0].blocker).toBeNull();
  await expect(page.getByRole("combobox", { name: "Bravo Jammer" })).toHaveValue(jammer.id);
  await expect.poll(() => state.drafts[0].lineups[1].blocker).toBeNull();

  await page.getByRole("button", { name: "Effectif", exact: true }).click();
  await page.getByRole("button", { name: "Retirer Jammer A de l’effectif" }).click();
  await expect(page.getByLabel("#11 Jammer A")).not.toBeChecked();
  await expect.poll(() => state.drafts[0].lineups[1].jammer).toBeNull();
  expect(state.players.some(({ id }) => id === jammer.id)).toBe(true);
});

test("ajuste le prochain départ avec la box et garde le retrait et le nom du match sur l’appareil", async ({ context, page }) => {
  const [jammer, blocker, nextBlocker, nextInside, nextOutside] = ["Jammer A", "Bloqueuse A", "Bloqueuse B", "Intérieur B", "Extérieur B"]
    .map((name) => makePlayer(name, ""));
  const draft = newDraft("Match avec box", "2026-12-17");
  draft.step = 3;
  draft.playerIds = [jammer.id, blocker.id, nextBlocker.id, nextInside.id, nextOutside.id];
  draft.lineups[0] = { ...draft.lineups[0], jammer: jammer.id, blocker: blocker.id };
  draft.lineups[1] = { ...draft.lineups[1], jammer: jammer.id, blocker: nextBlocker.id, frontInside: nextInside.id, frontOutside: nextOutside.id };
  const state = { ...emptyWorkspace(), players: preparationOf({
    players: [jammer, blocker, nextBlocker, nextInside, nextOutside], lineups: [],
  }).players, drafts: [draft] };
  const uploads: unknown[] = [];
  await context.route(/\/api\/lineup(?:\?workspace=1)?$/, async (route) => {
    if (route.request().method() === "POST") uploads.push(route.request().postDataJSON());
    await route.fulfill({ json: { state, revision: 1, owner: 42 } });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/lineup");
  await page.getByRole("button", { name: "Ouvrir Match avec box" }).click();
  await page.getByRole("button", { name: "Lancer le match" }).click();
  await page.getByRole("button", { name: "Alpha Jammer A", exact: true }).click();
  await page.getByRole("button", { name: "Démarrer le jam" }).click();
  const live = page.getByRole("region", { name: "Ligne en cours", exact: true });
  const next = page.getByRole("region", { name: "Prochaine ligne", exact: true });
  const box = page.getByRole("region", { name: "Penalty box", exact: true });
  await live.getByRole("button", { name: "Entrée en box pour Bloqueuse A" }).click();
  await expect(box.getByRole("combobox", { name: "Poste en box de Bloqueuse A" })).toHaveValue("blocker");
  await expect(next.getByText("Au banc · Bloqueuse B")).toBeVisible();
  await next.getByRole("combobox", { name: "Poste laissé libre sur la piste pour Bloqueuse A" }).selectOption("frontInside");
  await expect(next.getByText("Au banc · Intérieur B")).toBeVisible();
  await expect(next.getByRole("strong").filter({ hasText: /^Bloqueuse B$/ })).toBeVisible();
  await next.getByText("Ajuster Bravo", { exact: true }).click();
  await next.getByLabel("Nom de la ligne").fill("Orages");
  await next.getByRole("button", { name: "Renommer", exact: true }).click();
  await expect(next.getByText("Orages", { exact: true })).toBeVisible();

  await page.getByText("Effectif (5)", { exact: true }).click();
  await page.getByRole("button", { name: "Retirer Bloqueuse A de l’effectif" }).click();
  await expect(page.getByText("Effectif (4)", { exact: true })).toBeVisible();
  await expect(live.getByText("Retiré de l’effectif")).toBeVisible();
  await expect(box.getByText("Bloqueuse A", { exact: true })).toBeVisible();
  await page.reload();
  await expect(next.getByText("Orages", { exact: true })).toBeVisible();
  await expect(next.getByText("Au banc · Intérieur B")).toBeVisible();
  await page.getByRole("button", { name: "Jam suivant", exact: true }).click();
  await expect(live.getByText("Orages", { exact: true })).toBeVisible();
  await expect(live.getByText("Bloqueuse B", { exact: true })).toBeVisible();
  await expect(live.getByText("Intérieur B", { exact: true })).toHaveCount(0);
  await box.getByRole("button", { name: "Libérer la place en box de Bloqueuse A" }).click();
  await expect(box.getByText("Aucune personne en box.")).toBeVisible();
  expect(uploads).toHaveLength(0);
});
