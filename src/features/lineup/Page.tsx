import { A } from "@solidjs/router";
import { createMemo, createSignal, For, Match, Show, Switch } from "solid-js";
import { useConfirmation } from "~/ui/confirmation";
import { api, downloadBlob, messageOf } from "../client";
import { useLineup } from "./controller";
import DraftEditor, { MatchInfo } from "./Draft";
import { Track } from "./Track";
import { startMatch } from "./match";
import { makePlayer, preparationOf, type DirectoryPlayer } from "./model";
import Players from "./Players";
import Results, { reportTitle } from "./Results";
import { draftPreparation, emptyWorkspace, importWorkspace, newDraft, type Draft, type Workspace } from "./workspace";

type View = "initial" | "matches" | "new" | "draft" | "players" | "results" | "track";

export default function LineupPage() {
  const lineup = useLineup();
  const confirm = useConfirmation();
  const { device, online, notice, setNotice } = lineup;
  const [view, setView] = createSignal<View>("initial");
  const [draftId, setDraftId] = createSignal("");
  const [fromDraft, setFromDraft] = createSignal(false);
  const [playerId, setPlayerId] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [selectedClubs, setSelectedClubs] = createSignal<string[]>([]);
  const workspace = () => device()?.state ?? emptyWorkspace();
  const reports = createMemo(() => {
    const saved = device()?.results ?? [];
    const known = new Set(saved.map(({ id }) => id));
    return [...(device()?.pendingReports ?? []).filter(({ id }) => !known.has(id)), ...saved]
      .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
  });
  const finished = createMemo(() => new Set(reports().map(({ id }) => id)));
  const drafts = createMemo(() => workspace().drafts.filter(({ id }) => !finished().has(id)));
  const draft = createMemo(() => drafts().find(({ id }) => id === draftId()));
  const activeView = () => view() === "initial" ? device()?.match ? "track" : "matches" : view();
  const pendingIds = () => new Set((device()?.pendingReports ?? []).map(({ id }) => id));

  function go(next: View) {
    setView(next);
    if (next !== "players") setFromDraft(false);
  }

  function showStats(id: string) {
    setPlayerId(id);
    go("results");
  }

  function editDraft(edit: (draft: Draft, workspace: Workspace) => Draft) {
    const id = draftId();
    void lineup.editWorkspace((current) => ({
      ...current, drafts: current.drafts.map((item) => item.id === id ? edit(item, current) : item),
    })).catch(() => {});
  }

  async function createDraft(title: string, date: string) {
    if (busy()) return;
    setBusy(true);
    try {
      const match = { ...newDraft(title, date), step: 1 };
      await lineup.editWorkspace((current) => ({ ...current, drafts: [...current.drafts, match] }));
      setDraftId(match.id);
      go("draft");
    } catch { /* The storage error is shown in the page status. */ }
    finally { setBusy(false); }
  }

  async function removeDraft(item: Draft) {
    if (!(await confirm({
      title: "Supprimer le brouillon ?",
      message: item.title,
      action: "Supprimer",
    }))) return;
    void lineup.editWorkspace((current) => ({ ...current, drafts: current.drafts.filter(({ id }) => id !== item.id) })).catch(() => {});
  }

  function addPlayer(name: string, roster: string, directory?: DirectoryPlayer) {
    if (!name.trim()) return Promise.reject(new Error("Indiquez un derby name."));
    const attachTo = fromDraft() ? draftId() : "";
    return lineup.editWorkspace((current) => {
      const existing = directory && current.players.find(({ directoryId }) => directoryId === directory.id);
      const player = existing || preparationOf({ players: [makePlayer(name, roster, directory)], lineups: [] }).players[0];
      return {
        ...current, players: existing ? current.players : [...current.players, player],
        drafts: current.drafts.map((item) => item.id === attachTo ? { ...item, playerIds: [...item.playerIds, player.id] } : item),
      };
    });
  }

  function begin() {
    const id = draftId();
    void lineup.editMatch((match, current) => {
      const selected = current.drafts.find((item) => item.id === id);
      if (match || !selected || finished().has(id)) return match;
      const preparation = draftPreparation(current, selected);
      if (!preparation.lineups.some((line) => Object.values(line).some(Boolean))) return undefined;
      return startMatch(preparation, selected);
    }).then(() => { if (device()?.match) go("track"); }).catch(() => {});
  }

  async function finish() {
    const matchId = device()?.match?.id;
    if (!matchId || !(await confirm({
      title: "Terminer le match ?",
      message: "Le bilan sera enregistré dans Lineup.",
      action: "Terminer le match",
    })) || device()?.match?.id !== matchId) return;
    void lineup.finish().then(() => go("results")).catch(() => {});
  }

  async function prepare(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      if (!online()) throw new Error("Connectez-vous avant de préparer cet appareil.");
      const picked = selectedClubs();
      if (picked.length > 10) throw new Error("Sélectionnez dix clubs ou sections au maximum.");
      const query = new URLSearchParams(picked.map((id) => ["clubs", id]));
      const catalog = picked.length ? (await api<{ players: DirectoryPlayer[] }>("/api/lineup/directory?" + query)).players : [];
      await lineup.prepareShell(catalog);
      setNotice("");
    } catch (error) { setNotice(messageOf(error)); }
    finally { setBusy(false); }
  }

  async function importFile(file?: File) {
    if (!file) return;
    try {
      if (file.size > 128 * 1024) throw new Error("Fichier Lineup trop volumineux.");
      const imported: unknown = JSON.parse(await file.text());
      await lineup.editWorkspace((current) => importWorkspace(current, imported));
      setNotice("Composition importée dans les brouillons.");
    } catch (error) { setNotice(messageOf(error)); }
  }

  function exportFile(value: unknown, name: string) {
    downloadBlob(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }), name);
  }

  return <section class="mx-auto grid max-w-6xl gap-5 p-4 sm:p-8">
    <div class="grid gap-3">
      <h1 class="font-display text-3xl font-bold">Lineup</h1>
      <Show when={device() && !lineup.signIn()}>
        <nav aria-label="Navigation Lineup" class="flex flex-wrap gap-2">
          <button type="button" class="btn" aria-current={["matches", "new", "draft"].includes(activeView()) ? "page" : undefined} onClick={() => go("matches")}>Matchs</button>
          <button type="button" class="btn" aria-current={activeView() === "players" ? "page" : undefined} onClick={() => { go("players"); setFromDraft(false); }}>Joueurs</button>
          <button type="button" class="btn" aria-current={activeView() === "results" ? "page" : undefined} onClick={() => go("results")}>Bilans et statistiques</button>
          <Show when={device()?.match}>
            <button type="button" class="btn" aria-current={activeView() === "track" ? "page" : undefined} onClick={() => go("track")}>Match en cours</button>
          </Show>
        </nav>
        <div class="flex flex-wrap items-baseline gap-3 text-sm">
          <span>{online() ? "En ligne" : "Hors ligne"} · {device()?.prepared ? "Prêt hors ligne" : "Appareil à préparer"}</span>
          <span role="status" class="empty:hidden">{device()?.pending ? "Modifications locales" : lineup.savedNotice()}</span>
          <Show when={device()?.pendingReports?.length}>
            <span role="status">Bilans en attente : {device()?.pendingReports?.length}</span>
          </Show>
          <button type="button" class="underline" disabled={!online()} onClick={() => void lineup.connect()}>Synchroniser</button>
        </div>
      </Show>
      <p class="empty:hidden" role="status">{notice()}</p>
      <Show when={lineup.signIn()}><A class="btn w-fit" href="/connexion">Se connecter</A></Show>
      <Show when={!lineup.ready() && !device()}><p role="status">Chargement de Lineup…</p></Show>
    </div>

    <Show when={device() && !lineup.signIn()}>
      <Show when={device()?.conflict}>
        {(conflict) => <section class="grid gap-3 border border-dn-500 p-4" aria-label="Conflit de synchronisation" role="alert">
          <p>Les préparations ont aussi changé sur un autre appareil. Choisissez la version à conserver.</p>
          <div class="flex flex-wrap gap-2">
            <button class="btn" onClick={() => lineup.resolveConflict(true)}>Garder ma version locale</button>
            <button class="btn" onClick={() => lineup.resolveConflict(false)}>Reprendre la version du serveur</button>
            <button class="btn" onClick={() => exportFile(conflict().state, "lineup-serveur.json")}>Exporter la version du serveur</button>
          </div>
        </section>}
      </Show>
      <For each={(device()?.pendingReports ?? []).filter(({ id }) => device()?.conflictingReports?.includes(id))}>
        {(report) => <section class="grid gap-3 border border-dn-500 p-4" role="alert">
          <p>Un bilan différent de « {reportTitle(report)} » est déjà synchronisé.</p>
          <div class="flex flex-wrap gap-2">
            <button class="btn" onClick={() => exportFile(report, "bilan-lineup-local.json")}>Exporter le bilan local</button>
            <button class="btn" onClick={async () => {
              if (await confirm({
                title: "Utiliser le bilan synchronisé ?",
                message: "La copie locale de « " + reportTitle(report) + " » sera supprimée.",
                action: "Utiliser le bilan synchronisé",
              })) await lineup.resolveReport(report.id).catch(() => {});
            }}>Utiliser le bilan synchronisé</button>
          </div>
        </section>}
      </For>
      <Switch>
        <Match when={activeView() === "matches"}>
          <div class="grid gap-5">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h2 class="font-display text-2xl">Matchs à préparer</h2>
              <button type="button" class="btn" onClick={() => go("new")}>Créer un match</button>
            </div>
            <Show when={device()?.match}>
              <button type="button" class="btn w-fit" onClick={() => go("track")}>Reprendre le match en cours</button>
            </Show>
            <ul class="divide-y divide-dn-300 border-y border-dn-300">
              <For each={drafts()} fallback={<li class="py-3">Aucun match à préparer.</li>}>
                {(item) => <li class="flex flex-wrap items-center gap-3 py-3">
                  <div class="mr-auto">
                    <strong>{item.title}</strong>
                    <p class="text-sm">{item.date && item.date + " · "}{item.playerIds.length} dans l’effectif</p>
                  </div>
                  <button type="button" class="btn" aria-label={"Ouvrir " + item.title} onClick={() => { setDraftId(item.id); go("draft"); }}>Ouvrir</button>
                  <button type="button" class="underline" aria-label={"Supprimer " + item.title}
                    disabled={device()?.match?.id === item.id} onClick={() => void removeDraft(item)}>Supprimer</button>
                </li>}
              </For>
            </ul>
            <details class="grid gap-3 border border-dn-300 p-4">
              <summary class="cursor-pointer font-bold">Mode hors ligne et fichiers</summary>
              <form class="my-4 grid max-w-lg gap-2" onSubmit={prepare}>
                <label class="grid gap-1">Clubs à précharger (facultatif, dix maximum)
                  <select class="input max-w-full" multiple size={5}
                    onChange={(event) => setSelectedClubs(Array.from(event.currentTarget.selectedOptions, ({ value }) => value))}>
                    <For each={lineup.clubs()}>{(club) => <option value={club.id} selected={selectedClubs().includes(club.id)}>{club.name}</option>}</For>
                  </select>
                </label>
                <button class="btn w-fit" disabled={busy() || !online()}>Préparer hors ligne</button>
              </form>
              <div class="flex flex-wrap items-end gap-3">
                <button class="btn" onClick={() => exportFile({ ...workspace(), drafts: drafts() }, "lineup.json")}>Exporter mes préparations</button>
                <label class="grid max-w-full gap-1">Importer une composition
                  <input class="max-w-full" type="file" accept=".json,application/json" onChange={(event) => {
                    void importFile(event.currentTarget.files?.[0]); event.currentTarget.value = "";
                  }} />
                </label>
              </div>
            </details>
          </div>
        </Match>
        <Match when={activeView() === "new"}>
          <h2 class="font-display text-2xl">Créer un match</h2>
          <MatchInfo busy={busy()} onSave={(title, date) => void createDraft(title, date)} />
        </Match>
        <Match when={activeView() === "draft"}>
          <Show when={draft()} fallback={<p>Ce match ne figure plus dans les brouillons.</p>}>
            {(item) => <DraftEditor draft={item()} workspace={workspace()} running={Boolean(device()?.match)} edit={editDraft}
              onPlayers={() => { setFromDraft(true); go("players"); }} onStart={begin} />}
          </Show>
        </Match>
        <Match when={activeView() === "players"}>
          <Players players={workspace().players} clubs={lineup.clubs()} catalog={device()?.catalog ?? []}
            online={online()} add={addPlayer} onStats={showStats} onBack={fromDraft() ? () => go("draft") : undefined}
            update={(id, edit) => lineup.editWorkspace((current) => ({
              ...current, players: current.players.map((player) => player.id === id ? edit(player) : player),
            }))} />
        </Match>
        <Match when={activeView() === "track"}>
          <Show when={device()?.match} fallback={<p>Aucun match en cours.</p>}>
            {(match) => <Track match={match()} onChange={(edit) => lineup.editMatch((current) => current && edit(current)).catch(() => {})}
              onFinish={finish} />}
          </Show>
        </Match>
        <Match when={activeView() === "results"}>
          <Results reports={reports()} totals={device()?.totals} players={workspace().players} playerId={playerId()}
            pendingIds={pendingIds()} onPlayer={setPlayerId} />
        </Match>
      </Switch>
    </Show>
  </section>;
}
