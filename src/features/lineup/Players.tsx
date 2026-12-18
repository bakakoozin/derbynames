import { createMemo, createResource, createSignal, For, Show } from "solid-js";
import { useDebounce } from "~/hooks/debounce.hook";
import { positions } from "../account/positions";
import { api, messageOf } from "../client";
import type { DirectoryClub } from "./controller";
import { playerLabel } from "./MatchPanel";
import { affinityLabels, roles, type DirectoryPlayer } from "./model";
import type { SavedPlayer } from "./workspace";

function normalized(value: string) {
  return value.trim().normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function matchesPlayer(player: Pick<SavedPlayer, "derbyName" | "rosterNumber">, query: string) {
  const keyword = normalized(query);
  return normalized(player.derbyName).includes(keyword) || normalized(player.rosterNumber).includes(keyword.replace(/^#(?=.)/, ""));
}

function Affinities(props: {
  player: SavedPlayer;
  players: SavedPlayer[];
  update: (edit: (player: SavedPlayer) => SavedPlayer) => Promise<void>;
}) {
  const [partnerSearch, setPartnerSearch] = createSignal("");
  const [notice, setNotice] = createSignal("");

  function change(edit: (player: SavedPlayer) => SavedPlayer) {
    void props.update(edit).catch((error) => setNotice(messageOf(error)));
  }

  return <div class="grid gap-4">
    <form class="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const derbyName = String(fields.get("name")).trim();
      if (!derbyName) { setNotice("Indiquez un derby name."); return; }
      change((player) => ({ ...player, derbyName, rosterNumber: String(fields.get("roster")).trim() }));
    }}>
      <label class="grid gap-1">Derby name<input class="input min-w-0" name="name" required maxLength={255} value={props.player.derbyName} /></label>
      <label class="grid gap-1">Roster<input class="input w-24" name="roster" maxLength={50} value={props.player.rosterNumber} /></label>
      <button class="btn">Enregistrer</button>
    </form>
    <fieldset class="grid gap-2">
      <legend class="mb-2 font-bold">Affinités par poste</legend>
      <For each={roles}>{(role) => <label class="grid grid-cols-2 items-center gap-2">{positions[role]}
        <select class="input" value={props.player.positionAffinity[role]} onChange={(event) => {
          const value = event.currentTarget.value as SavedPlayer["positionAffinity"][typeof role];
          change((player) => ({ ...player, positionAffinity: { ...player.positionAffinity, [role]: value } }));
        }}>
          <For each={Object.entries(affinityLabels)}>{([value, label]) => <option value={value}>{label}</option>}</For>
        </select>
      </label>}</For>
    </fieldset>
    <details>
      <summary class="cursor-pointer font-bold">Compatibilités avec les autres joueurs</summary>
      <label class="my-2 grid gap-1">Filtrer les joueurs mémorisés
        <input class="input" type="search" value={partnerSearch()} onInput={(event) => setPartnerSearch(event.currentTarget.value)} />
      </label>
      <ul class="grid max-h-80 gap-2 overflow-auto">
        <For each={props.players.filter((player) => player.id !== props.player.id && matchesPlayer(player, partnerSearch()))}
          fallback={<li>Aucun autre joueur trouvé.</li>}>
          {(teammate) => <li><label class="grid grid-cols-2 items-center gap-2">{playerLabel(teammate)}
            <select class="input" value={props.player.compatibility.preferred.includes(teammate.id) ? "preferred" : props.player.compatibility.avoided.includes(teammate.id) ? "avoided" : ""}
              onChange={(event) => {
                const value = event.currentTarget.value;
                change((player) => ({
                  ...player, compatibility: {
                    preferred: [...player.compatibility.preferred.filter((id) => id !== teammate.id), ...(value === "preferred" ? [teammate.id] : [])],
                    avoided: [...player.compatibility.avoided.filter((id) => id !== teammate.id), ...(value === "avoided" ? [teammate.id] : [])],
                  },
                }));
              }}>
              <option value="">Neutre</option><option value="preferred">Avec</option><option value="avoided">Éviter</option>
            </select>
          </label></li>}
        </For>
      </ul>
    </details>
    <p role="status" class="empty:hidden">{notice()}</p>
  </div>;
}

export default function Players(props: {
  players: SavedPlayer[];
  clubs: DirectoryClub[];
  catalog: DirectoryPlayer[];
  online: boolean;
  add: (name: string, roster: string, player?: DirectoryPlayer) => Promise<void>;
  update: (id: string, edit: (player: SavedPlayer) => SavedPlayer) => Promise<void>;
  onStats: (id: string) => void;
  onBack?: () => void;
}) {
  const [search, setSearch] = createSignal("");
  const [club, setClub] = createSignal("");
  const [page, setPage] = createSignal(0);
  const [libraryFilter, setLibraryFilter] = createSignal("");
  const [editing, setEditing] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [notice, setNotice] = createSignal("");
  const debounced = useDebounce(search, 250);
  const clubOptions = createMemo(() => {
    const labels = new Map(props.clubs.map((entry) => [entry.id, entry.name]));
    return props.clubs.length ? props.clubs.map((entry) => ({
      id: entry.id, name: [entry.parentClubId && labels.get(entry.parentClubId), entry.name].filter(Boolean).join(" › "),
    })) : [...new Map(props.catalog.flatMap((entry) => entry.clubId
      ? [[entry.clubId, { id: entry.clubId, name: entry.clubName || entry.clubId }] as const] : [])).values()];
  });
  const criteria = createMemo(() => ({ q: debounced().trim(), club: club(), page: page() }));
  const [results] = createResource(
    () => props.online && (criteria().q || criteria().club) ? criteria() : false,
    async (filter) => {
      try {
        return await api<{ players: DirectoryPlayer[]; next?: boolean }>("/api/lineup/directory?" +
          new URLSearchParams({ q: filter.q, club: filter.club, page: String(filter.page) }));
      } catch (error) { return { players: [], error: messageOf(error), next: false }; }
    },
  );
  const query = () => search().trim() || club();
  const cachedResults = createMemo(() => props.catalog.filter((player) =>
    (!club() || player.clubId === club()) && matchesPlayer(player, search())));
  const found = () => props.online ? (results()?.players ?? []) : cachedResults().slice(page() * 40, (page() + 1) * 40);
  const hasNext = () => props.online ? results()?.next : cachedResults().length > (page() + 1) * 40;
  const saved = () => new Set(props.players.map((player) => player.directoryId).filter(Boolean));
  const selected = () => props.players.find((player) => player.id === editing());

  async function add(name: string, roster: string, player?: DirectoryPlayer) {
    setBusy(true);
    setNotice("");
    try {
      await props.add(name, roster, player);
      setNotice(name + " ajouté aux joueurs mémorisés.");
      return true;
    } catch (error) { setNotice(messageOf(error)); return false; }
    finally { setBusy(false); }
  }

  return <div class="grid gap-5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="font-display text-2xl">Joueurs</h2>
      <Show when={props.onBack}><button class="btn" onClick={() => props.onBack?.()}>Revenir à l’effectif</button></Show>
    </div>
    <section class="grid gap-3 border border-dn-300 p-4">
      <h3 class="font-display text-xl">{props.online ? "Rechercher dans l’annuaire" : "Rechercher dans les clubs préchargés"}</h3>
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="grid gap-1">Derby name ou numéro
          <input type="search" class="input min-w-0" value={search()} maxLength={100}
            onInput={(event) => { setPage(0); setSearch(event.currentTarget.value); }} />
        </label>
        <label class="grid gap-1">Club ou section
          <select class="input min-w-0" value={club()} onChange={(event) => { setPage(0); setClub(event.currentTarget.value); }}>
            <option value="">Tous</option>
            <For each={clubOptions()}>{(entry) => <option value={entry.id}>{entry.name}</option>}</For>
          </select>
        </label>
      </div>
      <Show when={query()}>
        <Show when={!props.online || (!results.loading && search().trim() === criteria().q)} fallback={<p role="status">Recherche…</p>}>
          <Show when={props.online && (results() as { error?: string } | undefined)?.error} fallback={
            <ul class="divide-y divide-dn-300">
              <For each={found()} fallback={<li>Aucun joueur trouvé.</li>}>
                {(player) => <li class="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div><strong>{playerLabel(player)}</strong>
                    <p class="text-sm">{[player.parentClubName, player.clubName].filter(Boolean).join(" › ") || "Sans club"}</p>
                  </div>
                  <button type="button" class="btn" disabled={busy() || saved().has(player.id)}
                    aria-label={(saved().has(player.id) ? "Mémorisé : " : "Ajouter ") + player.derbyName}
                    onClick={() => void add(player.derbyName, player.rosterNumber, player)}>
                    {saved().has(player.id) ? "Mémorisé" : "Ajouter"}
                  </button>
                </li>}
              </For>
            </ul>
          }>{(error) => <p role="status">{error()}</p>}</Show>
          <Show when={page() > 0 || hasNext()}>
            <div class="flex gap-2">
              <button type="button" class="btn" disabled={!page()} onClick={() => setPage((value) => value - 1)}>Précédent</button>
              <button type="button" class="btn" disabled={!hasNext()} onClick={() => setPage((value) => value + 1)}>Suivant</button>
            </div>
          </Show>
        </Show>
      </Show>
      <details>
        <summary class="cursor-pointer underline">Ajouter manuellement</summary>
        <form class="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end" onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = new FormData(form);
          if (await add(String(fields.get("name")), String(fields.get("roster")))) form.reset();
        }}>
          <label class="grid gap-1">Derby name<input class="input min-w-0" name="name" maxLength={255} required /></label>
          <label class="grid gap-1">Roster<input class="input w-24" name="roster" maxLength={50} /></label>
          <button class="btn" disabled={busy()}>Ajouter le joueur</button>
        </form>
      </details>
      <p role="status" class="empty:hidden">{notice()}</p>
    </section>
    <section class="grid gap-3">
      <h3 class="font-display text-xl">Joueurs mémorisés</h3>
      <Show when={props.players.length}>
        <label class="grid w-fit gap-1">Filtrer ma liste
          <input class="input" type="search" value={libraryFilter()} onInput={(event) => setLibraryFilter(event.currentTarget.value)} />
        </label>
      </Show>
      <ul class="divide-y divide-dn-300">
        <For each={props.players.filter((player) => matchesPlayer(player, libraryFilter()))} fallback={<li>Aucun joueur dans cette liste.</li>}>
          {(player) => <li class="grid gap-3 py-3">
            <div class="flex flex-wrap items-center gap-3">
              <div class="mr-auto"><strong>{playerLabel(player)}</strong><Show when={player.clubLabel}><p class="text-sm">{player.clubLabel}</p></Show></div>
              <button type="button" class="btn" aria-label={"Affinités de " + player.derbyName} aria-expanded={editing() === player.id}
                onClick={() => setEditing(editing() === player.id ? "" : player.id)}>Affinités</button>
              <button type="button" class="underline" aria-label={"Statistiques de " + player.derbyName}
                onClick={() => props.onStats(player.directoryId ?? player.id)}>Statistiques</button>
            </div>
            <Show when={selected()?.id === player.id}>
              <Affinities player={selected()!} players={props.players} update={(edit) => props.update(player.id, edit)} />
            </Show>
          </li>}
        </For>
      </ul>
    </section>
  </div>;
}
