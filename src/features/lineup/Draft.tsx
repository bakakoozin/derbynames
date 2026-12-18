import { createEffect, createMemo, createSignal, For, Index, Match, Show, Switch } from "solid-js";
import { startMatch, type LocalMatch } from "./match";
import { LineEditor, LineSummary, LineTabs, playerLabel } from "./MatchPanel";
import { normalizeState } from "./model";
import { Track } from "./Track";
import { matchesPlayer } from "./Players";
import { draftPreparation, localDate, validMatchDate, type Draft, type Workspace } from "./workspace";

const steps = ["Infos du match", "Effectif", "Lignes", "Aperçu"];

export function MatchInfo(props: {
  title?: string;
  date?: string;
  busy?: boolean;
  onSave: (title: string, date: string) => void;
}) {
  const [notice, setNotice] = createSignal("");
  return <form class="grid max-w-lg gap-4" onSubmit={(event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get("title")).trim();
    const date = String(fields.get("date"));
    if (!title || !validMatchDate(date)) { setNotice("Renseignez un intitulé et une date valides."); return; }
    setNotice("");
    props.onSave(title, date);
  }}>
    <label class="grid gap-1">Intitulé du match<input class="input" name="title" value={props.title ?? ""} maxLength={120} required /></label>
    <label class="grid gap-1">Date<input class="input w-fit" type="date" name="date" value={props.date || localDate()} required /></label>
    <button class="btn w-fit" disabled={props.busy}>Continuer</button>
    <p role="status" class="empty:hidden">{notice()}</p>
  </form>;
}

export default function DraftEditor(props: {
  draft: Draft;
  workspace: Workspace;
  running: boolean;
  edit: (edit: (draft: Draft, workspace: Workspace) => Draft) => void;
  onPlayers: () => void;
  onStart: () => void;
}) {
  const [filter, setFilter] = createSignal("");
  const [line, setLine] = createSignal(0);
  const [simulation, setSimulation] = createSignal<LocalMatch>();
  const selected = () => new Set(props.draft.playerIds);
  const preparation = createMemo(() => draftPreparation(props.workspace, props.draft));
  const state = createMemo(() => normalizeState(preparation()));
  const canLaunch = () => state().lineups.some((line) => Object.values(line).some(Boolean));
  const step = () => props.draft.step;
  const go = (step: number) => props.edit((draft) => ({ ...draft, step }));
  let heading: HTMLHeadingElement | undefined;
  createEffect((previous: number | undefined) => {
    const current = step();
    if (previous !== undefined && current !== previous) heading?.focus();
    return current;
  });

  function simulate() {
    setSimulation(startMatch(preparation(), props.draft));
  }

  function removePlayer(id: string) {
    props.edit((draft) => ({ ...draft, playerIds: draft.playerIds.filter((playerId) => playerId !== id) }));
  }

  return <div class="grid gap-5">
    <div>
      <h2 ref={heading} tabIndex={-1} class="font-display text-2xl font-bold">{props.draft.title}</h2>
      <Show when={props.draft.date}><p><time datetime={props.draft.date}>{props.draft.date}</time></p></Show>
    </div>
    <ol aria-label="Étapes de préparation" class="flex flex-wrap gap-2">
      <For each={steps}>{(label, index) => <li>
        <Show when={step() !== index()} fallback={<span aria-current="step" class="inline-block border-b-2 border-dn-500 px-2 py-1 font-bold">{label}</span>}>
          <button type="button" class="px-2 py-1 underline disabled:opacity-50" disabled={index() > step()}
            onClick={() => { setSimulation(undefined); go(index()); }}>{label}</button>
        </Show>
      </li>}</For>
    </ol>
    <Switch>
      <Match when={step() === 0}>
        <MatchInfo title={props.draft.title} date={props.draft.date}
          onSave={(title, date) => props.edit((draft) => ({ ...draft, title, date, step: 1 }))} />
      </Match>
      <Match when={step() === 1}>
        <section class="grid gap-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-xl">Choisir l’effectif</h3>
            <button type="button" class="btn" onClick={props.onPlayers}>Rechercher ou ajouter des joueurs</button>
          </div>
          <Show when={props.workspace.players.length}>
            <label class="grid max-w-sm gap-1">Filtrer les joueurs mémorisés
              <input class="input" type="search" value={filter()} onInput={(event) => setFilter(event.currentTarget.value)} />
            </label>
          </Show>
          <ul class="divide-y divide-dn-300 border-y border-dn-300">
            <For each={props.workspace.players.filter((player) => matchesPlayer(player, filter()))}
              fallback={<li class="py-3">Aucun joueur trouvé dans votre liste.</li>}>
              {(player) => <li class="flex items-center justify-between gap-2">
                <label class="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 p-2">
                  <input type="checkbox" checked={selected().has(player.id)}
                    onChange={(event) => {
                      if (event.currentTarget.checked) {
                        props.edit((draft) => ({ ...draft, playerIds: [...draft.playerIds, player.id] }));
                      } else removePlayer(player.id);
                    }} />
                  <span class="min-w-0 break-words">{playerLabel(player)}<Show when={player.clubLabel}><small class="block">{player.clubLabel}</small></Show></span>
                </label>
                <Show when={selected().has(player.id)}>
                  <button type="button" class="btn min-h-11" aria-label={"Retirer " + player.derbyName + " de l’effectif"}
                    onClick={() => removePlayer(player.id)}>Retirer</button>
                </Show>
              </li>}
            </For>
          </ul>
          <div class="flex flex-wrap items-center gap-3">
            <button type="button" class="btn" disabled={!selected().size} onClick={() => go(2)}>Composer les lignes</button>
            <span>{selected().size} dans l’effectif</span>
          </div>
        </section>
      </Match>
      <Match when={step() === 2}>
        <section class="grid max-w-3xl gap-4">
          <h3 class="font-display text-xl">Composer les lignes</h3>
          <LineTabs names={state().lineNames} selected={line()} onSelect={setLine} />
          <div class="border border-dn-300 p-4">
            <LineEditor state={state()} index={line()} onChange={(edit) => props.edit((draft, workspace) => {
              const { lineups, lineNames } = edit(normalizeState(draftPreparation(workspace, draft)));
              return { ...draft, lineups, lineNames };
            })} />
          </div>
          <button type="button" class="btn w-fit" onClick={() => go(3)}>Prévisualiser le match</button>
        </section>
      </Match>
      <Match when={step() === 3}>
        <Show when={simulation()} fallback={<section class="grid gap-4">
          <h3 class="font-display text-xl">Aperçu du match</h3>
          <div class="grid gap-3 lg:grid-cols-3">
            <Index each={state().lineNames}>{(name, index) => <article class="min-w-0 border border-dn-300 p-4">
              <h4 class="mb-2 break-words font-display text-lg">{name()}</h4>
              <LineSummary line={state().lineups[index]} state={state()} />
            </article>}</Index>
          </div>
          <details class="border border-dn-300 p-3">
            <summary class="cursor-pointer">Effectif ({state().players.length})</summary>
            <ul class="mt-2 divide-y divide-dn-300">
              <For each={props.draft.playerIds}>{(id) => {
                const player = () => props.workspace.players.find((player) => player.id === id);
                return <Show when={player()}>{(entry) => <li class="flex items-center justify-between gap-2 py-1">
                  <span class="min-w-0 break-words">{playerLabel(entry())}</span>
                  <button type="button" class="btn min-h-11" aria-label={"Retirer " + entry().derbyName + " de l’effectif"}
                    onClick={() => removePlayer(id)}>Retirer</button>
                </li>}</Show>;
              }}</For>
            </ul>
          </details>
          <Show when={!canLaunch()}><p>Affectez au moins un joueur à une ligne pour lancer le match.</p></Show>
          <Show when={props.running}><p>Un match est en cours sur cet appareil.</p></Show>
          <div class="flex flex-wrap gap-3">
            <button type="button" class="btn" disabled={!canLaunch()} onClick={simulate}>Simuler le match</button>
            <button type="button" class="btn" disabled={!canLaunch() || props.running} onClick={props.onStart}>Lancer le match</button>
          </div>
        </section>}>
          {(match) => <section class="grid gap-4 border border-dn-300 p-4">
            <div class="flex flex-wrap items-center gap-3">
              <h3 class="mr-auto font-display text-xl">Simulation</h3>
              <button type="button" class="btn" onClick={() => { setSimulation(undefined); queueMicrotask(simulate); }}>Réinitialiser</button>
              <button type="button" class="btn" onClick={() => setSimulation(undefined)}>Quitter la simulation</button>
            </div>
            <Track match={match()} onChange={(edit) => { setSimulation((current) => current && edit(current)); }} />
          </section>}
        </Show>
      </Match>
    </Switch>
  </div>;
}
