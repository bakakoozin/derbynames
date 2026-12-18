import { createMemo, createSignal, For, Show } from "solid-js";
import { positions } from "../account/positions";
import { formatCount } from "./format";
import { playerJams, playerStatistics, type MatchReport, type MatchTotals } from "./match";
import { roles } from "./model";
import { playerLabel } from "./MatchPanel";
import type { SavedPlayer } from "./workspace";

const average = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const rate = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 });
const number = (value: number | null) => value === null ? "—" : average.format(value);

export function reportTitle(report: MatchReport) {
  return report.details?.title || "Match du " + new Date(report.finishedAt).toLocaleDateString("fr-FR");
}

export default function Results(props: {
  reports: MatchReport[];
  totals?: MatchTotals;
  players: SavedPlayer[];
  playerId: string;
  onPlayer: (id: string) => void;
  pendingIds: Set<string>;
}) {
  const [open, setOpen] = createSignal("");
  const playerOptions = createMemo(() => {
    const players = new Map<string, Pick<SavedPlayer, "derbyName" | "rosterNumber" | "clubLabel">>();
    for (const report of props.reports) {
      for (const player of report.details?.players ?? []) {
        const id = player.directoryId ?? player.id;
        if (!players.has(id)) players.set(id, player);
      }
    }
    for (const player of props.players) players.set(player.directoryId ?? player.id, player);
    return [...players].sort((a, b) => a[1].derbyName.localeCompare(b[1].derbyName, "fr"));
  });
  const stats = createMemo(() => playerStatistics(props.reports, props.playerId));
  return <div class="grid gap-6">
    <section class="grid gap-3">
      <h2 class="font-display text-2xl">Bilans</h2>
      <Show when={props.totals}>
        {(totals) => <p>{formatCount(totals().matches, "match synchronisé", "matchs synchronisés")}
          {" · "}{formatCount(totals().rotations, "rotation")} · {formatCount(totals().penalties, "faute")}</p>}
      </Show>
      <ul class="divide-y divide-dn-300 border-y border-dn-300">
        <For each={props.reports} fallback={<li class="py-3">Aucun match terminé.</li>}>
          {(report) => <li class="grid gap-2 py-3">
            <button type="button" class="w-fit text-left font-bold underline" aria-expanded={open() === report.id}
              onClick={() => setOpen(open() === report.id ? "" : report.id)}>{reportTitle(report)}</button>
            <span class="text-sm">{report.details?.date || new Date(report.finishedAt).toLocaleDateString("fr-FR")}
              {report.details && " · " + formatCount(report.details.jams, "jam")} · {formatCount(report.penalties, "faute")}
              {props.pendingIds.has(report.id) && " · Synchronisation en attente"}</span>
            <Show when={open() === report.id}>
              <dl class="flex flex-wrap gap-4"><div><dt>Rotations</dt><dd>{report.rotations}</dd></div></dl>
              <Show when={report.details} fallback={<p>Ce bilan contient les totaux d’équipe.</p>}>
                {(details) => <ul class="grid gap-2 border border-dn-300 p-3">
                  <For each={details().players}>{(player) => <li class="flex flex-wrap items-baseline justify-between gap-2">
                    <button class="underline" onClick={() => props.onPlayer(player.directoryId ?? player.id)}>{playerLabel(player)}</button>
                    <span>{formatCount(playerJams(player), "jam")} · {formatCount(player.penalties, "faute")}</span>
                  </li>}</For>
                </ul>}
              </Show>
            </Show>
          </li>}
        </For>
      </ul>
    </section>
    <section class="grid gap-3" aria-labelledby="player-statistics">
      <h2 id="player-statistics" class="font-display text-2xl">Statistiques individuelles</h2>
      <Show when={playerOptions().length} fallback={<p>Les statistiques apparaissent après la saisie des matchs.</p>}>
        <label class="grid max-w-md gap-1">Joueur
          <select class="input" value={props.playerId} onChange={(event) => props.onPlayer(event.currentTarget.value)}>
            <option value="">Choisir un joueur</option>
            <For each={playerOptions()}>{([id, player]) => <option value={id}>{playerLabel(player)}{player.clubLabel && " · " + player.clubLabel}</option>}</For>
          </select>
        </label>
      </Show>
      <Show when={props.playerId}>
        <Show when={stats().matches} fallback={<p>Ce joueur n’a pas encore de bilan.</p>}>
          <dl class="grid gap-3 sm:grid-cols-3">
            <div class="border border-dn-300 p-3"><dt>Fautes moyennes par match</dt><dd class="font-display text-2xl">{number(stats().penaltiesPerMatch)}</dd><dd>{formatCount(stats().matches, "match")}</dd></div>
            <div class="border border-dn-300 p-3"><dt>Jams moyens par match</dt><dd class="font-display text-2xl">{number(stats().jamsPerMatch)}</dd><dd>{formatCount(stats().trackedMatches, "match avec jams", "matchs avec jams")}</dd></div>
            <div class="border border-dn-300 p-3"><dt>Jams joués pour 10 jams d’équipe</dt><dd class="font-display text-2xl">{number(stats().jamsPerTen)}</dd><dd>{formatCount(stats().trackedMatches, "match avec jams", "matchs avec jams")}</dd></div>
          </dl>
          <Show when={stats().jams}>
            <h3 class="font-display text-xl">Répartition des postes</h3>
            <dl class="grid max-w-lg gap-2">
              <For each={roles}>{(role) => <div class="flex items-center justify-between gap-3">
                <dt>{positions[role]}</dt>
                <dd>{rate.format(stats().positions[role] / stats().jams)} · {formatCount(stats().positions[role], "jam")}</dd>
              </div>}</For>
            </dl>
          </Show>
        </Show>
      </Show>
    </section>
  </div>;
}
