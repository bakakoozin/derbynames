import { createMemo, createSignal, For, Index, Show } from "solid-js";
import { isPosition, positions, type Position } from "../account/positions";
import { formatCount } from "./format";
import {
  advanceJam, blockerSlots, finishJam, penaltyBoxOf, previewJam, removeMatchPlayer, selectNextLine,
  setBenchSlot, setPenaltyRole, startJam, togglePenaltyBox, updateMatch, type LocalMatch,
} from "./match";
import { LineEditor, playerLabel } from "./MatchPanel";
import { fatigueLabels, normalizeState, roles, type Player } from "./model";

const tones = {
  low: "bg-green-100 text-green-900",
  medium: "bg-amber-100 text-amber-950",
  high: "bg-red-100 text-red-900",
};
const smallButton = "btn min-h-11 min-w-11 justify-center px-2 disabled:cursor-not-allowed disabled:opacity-50";
const jamButton = "btn min-h-11 px-2 disabled:cursor-not-allowed disabled:opacity-50";

function PlayerControls(props: {
  player: Player;
  onPlayer: (edit: (player: Player) => Player) => void;
  onBox: () => void;
}) {
  const foulTone = () => props.player.penaltyCount >= 6 ? "high" : props.player.penaltyCount >= 4 ? "medium" : "low";
  return <div class="flex flex-wrap items-center gap-1.5">
    <span class={"rounded px-2 py-1 text-sm font-bold " + tones[foulTone()]}>Fautes {props.player.penaltyCount}</span>
    <button type="button" class={smallButton} aria-label={"Ajouter une faute à " + props.player.derbyName}
      disabled={props.player.penaltyCount >= 99} onClick={() => props.onPlayer((player) => ({
        ...player, penaltyCount: Math.min(player.penaltyCount + 1, 99),
      }))}>+1</button>
    <button type="button" class={smallButton} aria-label={"Retirer une faute à " + props.player.derbyName}
      disabled={props.player.penaltyCount <= 0} onClick={() => props.onPlayer((player) => ({
        ...player, penaltyCount: Math.max(player.penaltyCount - 1, 0),
      }))}>−1</button>
    <select class={"input min-h-11 max-w-full px-2 text-sm " + tones[props.player.fatigue]}
      aria-label={"Fatigue de " + props.player.derbyName} value={props.player.fatigue}
      onChange={(event) => {
        const fatigue = event.currentTarget.value as Player["fatigue"];
        props.onPlayer((player) => ({ ...player, fatigue }));
      }}>
      <For each={Object.entries(fatigueLabels)}>{([value, label]) => <option value={value}>{label}</option>}</For>
    </select>
    <button type="button" class={smallButton} aria-label={
      (props.player.inPenaltyBox ? "Sortie de box pour " : "Entrée en box pour ") + props.player.derbyName
    } onClick={props.onBox}>{props.player.inPenaltyBox ? "Sortie box" : "Entrée box"}</button>
  </div>;
}

export function Track(props: {
  match: LocalMatch;
  onChange: (edit: (match: LocalMatch) => LocalMatch) => void | Promise<void>;
  onFinish?: () => void;
}) {
  const [savingJam, setSavingJam] = createSignal(false);
  const state = () => props.match.state;
  const details = () => props.match.details;
  const selected = () => props.match.nextLine?.index;
  const active = () => state().activeLineIndex;
  const current = () => props.match.jam ?? props.match.lastJam ?? (!details() ? state().lineups[active()] : undefined);
  const box = createMemo(() => new Map(penaltyBoxOf(props.match).map((entry) => [entry.id, entry])));
  const roster = createMemo(() => new Map(state().players.map((player) => [player.id, player])));
  const preview = createMemo(() => previewJam(props.match));
  let boxHeading: HTMLHeadingElement | undefined;
  let lineHeading: HTMLHeadingElement | undefined;

  function nameOf(id: string) {
    const player = roster().get(id) ?? details()?.players.find((player) => player.id === id) ?? box().get(id);
    return player ? playerLabel(player) : "Joueur retiré";
  }

  function editPlayer(id: string, edit: (player: Player) => Player) {
    void props.onChange((match) => updateMatch(match, {
      ...match.state, players: match.state.players.map((player) => player.id === id ? edit(player) : player),
    }));
  }

  function toggleBox(id: string) {
    void props.onChange((match) => togglePenaltyBox(match, id));
  }

  async function changeJam(action: "start" | "finish" | "next") {
    const completed = details()?.jams;
    const index = selected();
    if (savingJam() || completed === undefined) return;
    setSavingJam(true);
    try {
      await props.onChange((match) => {
        if (match.details?.jams !== completed) return match;
        if (action === "finish") return finishJam(match);
        if (match.nextLine?.index !== index) return match;
        return action === "next" ? advanceJam(match, completed) : startJam(match);
      });
    } finally {
      setSavingJam(false);
    }
  }

  return <div class="grid min-w-0 gap-4">
    <h2 class="break-words font-display text-2xl font-bold">{details()?.title || "Match en cours"}</h2>

    <Show when={details()}>
      <div class="sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 border-y border-dn-300 bg-dn-100 py-2">
        <span role="status" class="min-w-0 basis-full break-words text-sm lg:mr-auto lg:basis-auto">
          <Show when={props.match.jam}>
            <strong>Jam en cours · {state().lineNames[active()]}</strong>
            <span> · </span>
          </Show>
          {formatCount(details()?.jams ?? 0, "jam terminé", "jams terminés")}
        </span>
        <Show when={props.match.jam} fallback={
          <button type="button" class={jamButton} disabled={savingJam() || !preview() || Boolean(preview()?.reason)}
            onClick={() => void changeJam("start")}>Démarrer le jam</button>
        }>
          <button type="button" class={jamButton + " bg-dn-600 text-white"} disabled={savingJam() || !preview() || Boolean(preview()?.reason)}
            onClick={() => void changeJam("next")}>Jam suivant</button>
          <button type="button" class={jamButton} disabled={savingJam()}
            onClick={() => void changeJam("finish")}>Terminer le jam</button>
        </Show>
        <div class="flex min-w-0 flex-wrap gap-x-3 text-sm">
          <Show when={selected() !== undefined}>
            <button type="button" class="min-h-8 max-w-full break-words text-left underline" onClick={() => lineHeading?.focus()}>
              Suivante · {state().lineNames[selected()!]}
            </button>
          </Show>
          <button type="button" class="min-h-8 underline" onClick={() => boxHeading?.focus()}>Box ({box().size})</button>
        </div>
      </div>
    </Show>

    <section aria-label="Choisir la prochaine ligne" class="grid gap-2">
      <h3 class="font-display text-lg">{current() ? "Choisir la prochaine ligne" : "Choisir la ligne de départ"}</h3>
      <div role="group" aria-label="Lignes" class="grid grid-cols-3 gap-2">
        <Index each={state().lineups}>{(line, index) => {
          const jammer = () => line().jammer;
          return <button type="button"
            class="grid min-h-14 min-w-0 content-start gap-0.5 border border-dn-400 bg-white p-2 text-left aria-pressed:border-dn-600 aria-pressed:bg-dn-600 aria-pressed:text-white"
            aria-pressed={selected() === index} onClick={() => void props.onChange((match) => selectNextLine(match, index))}>
            <strong class="break-words">{state().lineNames[index]}</strong>
            <span class="break-words text-xs">{jammer() ? nameOf(jammer()!) : "Aucun jammer affecté"}</span>
          </button>;
        }}</Index>
      </div>
      <Show when={preview()?.reason}><p role="status" class="text-sm text-red-900">{preview()?.reason}</p></Show>
    </section>

    <section aria-label="Penalty box" class="grid gap-1 border border-amber-400 bg-amber-50 px-3 py-2">
      <h3 ref={boxHeading} tabIndex={-1} class="scroll-mt-40 font-display text-lg">Penalty box <span class="text-sm">({box().size})</span></h3>
      <Show when={!box().size}><p class="text-sm">Aucune personne en box.</p></Show>
      <ul class="divide-y divide-amber-300 empty:hidden">
        <For each={[...box().keys()]}>{(id) => <li class="flex flex-wrap items-center gap-2 py-2">
          <strong class="mr-auto min-w-0 break-words">{nameOf(id)}</strong>
          <select class="input min-h-11 max-w-full bg-white" aria-label={"Poste en box de " + nameOf(id)}
            value={box().get(id)?.role ?? ""} onChange={(event) => {
              const value = event.currentTarget.value;
              void props.onChange((match) => setPenaltyRole(match, id, isPosition(value) ? value : null));
            }}>
            <option value="">Choisir le poste</option>
            <For each={roles}>{(role) => <option value={role}>{positions[role]}</option>}</For>
          </select>
          <button type="button" class={smallButton} aria-label={"Libérer la place en box de " + nameOf(id)}
            onClick={() => toggleBox(id)}>Sortie box</button>
        </li>}</For>
      </ul>
    </section>

    <div class="grid min-w-0 gap-4 md:grid-cols-2">
      <section aria-label="Ligne en cours"
        class={"grid min-w-0 content-start gap-2 border p-3 " + (props.match.jam
          ? "border-l-4 border-green-800 bg-green-50" : "border-dn-300")}>
        <h3 class="font-display text-xl">{props.match.jam ? "Jam en cours" : current() ? details() ? "Dernier jam terminé" : "Sur la piste" : "En attente du premier jam"}</h3>
        <Show when={current()}>
          <p class="break-words font-bold">{state().lineNames[active()]}</p>
          <dl class="divide-y divide-dn-300">
            <For each={roles}>{(role) => {
              const id = () => current()?.[role];
              const player = () => roster().get(id() ?? "");
              return <div class="grid gap-1 py-2">
                <dt class="text-sm">{positions[role]}</dt>
                <dd class="min-w-0">
                  <div class="flex flex-wrap items-baseline gap-x-2">
                    <strong class="min-w-0 break-words">{id() ? nameOf(id()!) : "Libre"}</strong>
                    <Show when={id() && box().has(id()!)}><span class="text-sm text-amber-950">En box</span></Show>
                    <Show when={id() && !player()}><span class="text-sm">Retiré de l’effectif</span></Show>
                  </div>
                  <Show when={player()}>{(entry) => <PlayerControls player={entry()}
                    onPlayer={(edit) => editPlayer(entry().id, edit)} onBox={() => toggleBox(entry().id)} />}</Show>
                </dd>
              </div>;
            }}</For>
          </dl>
        </Show>
      </section>

      <section aria-label="Prochaine ligne" class="grid min-w-0 content-start gap-2 border border-dn-300 bg-white p-3">
        <h3 ref={lineHeading} tabIndex={-1} class="scroll-mt-40 font-display text-xl">Prochaine ligne</h3>
        <Show when={selected() !== undefined && preview()} fallback={<p class="text-sm">Choisissez une ligne pour voir son départ.</p>}>
          {(next) => <>
            <p class="break-words font-bold">{state().lineNames[selected()!]}</p>
            <dl class="divide-y divide-dn-300">
              <For each={roles}>{(role) => {
                const reservation = () => next().reserved.get(role);
                const id = () => next().participants[role];
                const benched = () => next().benched.get(role);
                return <div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-2 py-1.5">
                  <dt class="text-sm">{positions[role]}</dt>
                  <dd class="min-w-0 break-words">
                    <Show when={reservation()} fallback={<strong>{id() ? nameOf(id()!) : "Libre"}</strong>}>
                      {(boxed) => <>
                        <strong class="text-amber-950">{nameOf(boxed())} · En box</strong>
                        <Show when={benched()}>{(player) => <span class="block text-sm">Au banc · {nameOf(player())}</span>}</Show>
                      </>}
                    </Show>
                  </dd>
                </div>;
              }}</For>
            </dl>
            <For each={[...box().keys()].filter((id) => {
              const role = box().get(id)?.role;
              return role && blockerSlots.includes(role);
            })}>{(id) => <label class="grid gap-1 text-sm">
              Poste laissé libre sur la piste pour {nameOf(id)}
              <select class="input min-h-11 min-w-0 bg-white" value={props.match.nextLine?.bench[id] ?? ""}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  void props.onChange((match) => setBenchSlot(match, id, isPosition(value) ? value : null));
                }}>
                <option value="">Automatique</option>
                <For each={blockerSlots}>{(role) => {
                  const candidate = () => state().lineups[selected()!][role];
                  return <option value={role}>{positions[role]}{candidate() && !box().has(candidate()!) ? " · " + nameOf(candidate()!) : ""}</option>;
                }}</For>
              </select>
            </label>}</For>
            <Show when={!details()}>
              <button type="button" class="btn w-fit" disabled={selected() === active()}
                onClick={() => void props.onChange((match) => match.nextLine
                  ? updateMatch(match, { ...match.state, activeLineIndex: match.nextLine.index }) : match)}>Envoyer sur la piste</button>
            </Show>
            <details class="min-w-0 border-t border-dn-300 pt-2">
              <summary class="cursor-pointer">Ajuster {state().lineNames[selected()!]}</summary>
              <div class="pt-3">
                <LineEditor state={state()} index={selected()!} onChange={(edit) => {
                  void props.onChange((match) => updateMatch(match, normalizeState(edit(match.state))));
                }} />
              </div>
            </details>
          </>}
        </Show>
      </section>
    </div>

    <details class="border border-dn-300 p-3">
      <summary class="cursor-pointer font-bold">Effectif ({state().players.length})</summary>
      <ul class="mt-2 divide-y divide-dn-300">
        <For each={[...roster().keys()]}>{(id) => {
          const player = () => roster().get(id);
          return <Show when={player()}>{(entry) => <li class="flex flex-wrap items-center gap-2 py-2">
            <div class="mr-auto grid min-w-0 gap-1">
              <strong class="break-words">{playerLabel(entry())}</strong>
              <PlayerControls player={entry()} onPlayer={(edit) => editPlayer(id, edit)} onBox={() => toggleBox(id)} />
            </div>
            <button type="button" class={smallButton} aria-label={"Retirer " + entry().derbyName + " de l’effectif"}
              onClick={() => void props.onChange((match) => removeMatchPlayer(match, id))}>Retirer</button>
          </li>}</Show>;
        }}</For>
      </ul>
    </details>

    <Show when={props.onFinish}>
      <div>
        <button type="button" class="btn" disabled={Boolean(props.match.jam) || savingJam()} onClick={() => props.onFinish?.()}>Terminer le match</button>
        <Show when={props.match.jam}><p class="mt-2 text-sm">Terminez le jam en cours pour clôturer le match.</p></Show>
      </div>
    </Show>
  </div>;
}
