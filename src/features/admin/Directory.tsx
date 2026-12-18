import { A, useLocation, useNavigate } from "@solidjs/router";
import { createEffect, createMemo, createResource, createSignal, For, on, onMount, Show, type Accessor, type JSX } from "solid-js";
import { BulkActionBar } from "~/ui/bulk-action-bar";
import { useConfirmation } from "~/ui/confirmation";
import { api, messageOf } from "../client";
import { session } from "../account/session";

type Kind = "entries" | "clubs";
type Club = { id: string; name: string };
type Row = {
  id?: string; directoryId?: string; name: string; derbyname?: string; derbyType?: string; email?: string;
  emailConfirmed?: boolean; clubId?: string; parentClubId?: string; department?: string; numRoster?: string;
  website?: string; facebookUrl?: string; instagramUrl?: string; twitterUrl?: string; logoUrl?: string;
};
const urlFields = { website: "Site web", facebookUrl: "Facebook", instagramUrl: "Instagram", twitterUrl: "X / Twitter", logoUrl: "Logo" } as const;

export function editHref(kind: Kind, id: string, from: string) {
  return `/admin/${kind === "clubs" ? "clubs" : "derbynames"}/${encodeURIComponent(id)}?retour=${encodeURIComponent(from)}`;
}

export function DirectoryEdit(props: { kind: Kind; id?: string; create?: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [notice, setNotice] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [mounted, setMounted] = createSignal(false);
  onMount(() => setMounted(true));
  const [row] = createResource(() => mounted() && (props.create ? "create" : props.id), (id) =>
    id === "create" ? Promise.resolve<Row>({ name: "" }) :
      api<{ row: Row }>("/api/admin/directory?" + new URLSearchParams({ kind: props.kind, id })).then((result) => result.row)
        .catch((error) => { setNotice(messageOf(error)); return null; }));
  const [clubs] = createResource(() => Boolean(row()), () => api<Club[]>("/api/clubs").catch(() => []));
  const isClub = () => props.kind === "clubs";
  const back = () => {
    const path = new URLSearchParams(location.search).get("retour") || "";
    const expected = isClub() ? "/clubs" : "/";
    if (/^\/clubs\/[^/?#\\]+(?:\?.*)?$/.test(path)) return path;
    if (/^\/admin\/contact\/(?:[0-9a-f-]{36}|utilisateurs\/[1-9]\d*)$/.test(path)) return path;
    return path === expected || path.startsWith(expected + "?") ? path : expected;
  };

  const backLabel = () => back().startsWith("/admin/contact/") ? "Retour aux échanges" :
    back().startsWith("/clubs/") ? "Retour au club ou à la section" : "Retour à la liste";

  async function save(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/api/admin/directory", {
        ...Object.fromEntries(new FormData(event.currentTarget as HTMLFormElement)),
        action: isClub() ? "save-club" : "save-entry", id: props.id,
      });
      navigate(back());
    } catch (error) { setNotice(messageOf(error)); }
    finally { setBusy(false); }
  }

  return <section class="mx-auto grid max-w-3xl gap-4 p-4 sm:p-8">
    <A href={back()} class="w-fit underline">{backLabel()}</A>
    <h1 class="font-display text-2xl font-bold">{props.create ? "Ajouter un club ou une section" : isClub() ? "Modifier le club ou la section" : "Modifier la fiche derby"}</h1>
    <p role="status" class="empty:hidden">{notice()}</p>
    <Show when={!mounted() || row.loading}><p>Chargement…</p></Show>
    <Show when={props.create ? session()?.admin && row() : row()} keyed>
      {(entry) => <form class="grid gap-4" onSubmit={save}>
        <label class="grid gap-1">Nom<input class="input" name="name" value={entry.name} required maxLength={255} /></label>
        <Show when={isClub()} fallback={<>
          <p>{entry.email} · {entry.derbyType} · {entry.emailConfirmed ? "Confirmé" : "En attente"}</p>
          <label class="grid gap-1">Derby name<input class="input" name="derbyname" value={entry.derbyname} required maxLength={255} /></label>
          <label class="grid gap-1">Numéro de roster<input class="input" name="numRoster" value={entry.numRoster || ""} maxLength={50} /></label>
        </>}>
          <label class="grid gap-1">Département<input class="input" name="department" value={entry.department || ""} maxLength={8} /></label>
          <For each={Object.entries(urlFields)}>{([key, label]) =>
            <label class="grid gap-1">{label}<input class="input" type="url" name={key} value={entry[key as keyof typeof urlFields] || ""} maxLength={500} /></label>}
          </For>
        </Show>
        <label class="grid gap-1">{isClub() ? "Club parent" : "Club ou section"}
          <select class="input min-w-0" name={isClub() ? "parentClubId" : "clubId"} disabled={clubs.loading}>
            <option value="">Aucun</option>
            <For each={clubs()?.filter((club) => club.id !== entry.id && club.id !== "autre")}>
              {(club) => <option value={club.id} selected={club.id === (entry.parentClubId || entry.clubId)}>{club.name}</option>}
            </For>
          </select>
        </label>
        <button class="btn w-fit" disabled={busy() || clubs.loading}>Enregistrer</button>
      </form>}
    </Show>
  </section>;
}

export function DirectoryActions(props: {
  kind: Kind;
  ids: string[];
  paginated?: boolean;
  clubs?: Club[];
  refresh: () => void;
  children: (controls: { selected: Accessor<string[]>; toggle: (id: string) => void; from: () => string }) => JSX.Element;
}) {
  const location = useLocation();
  const confirm = useConfirmation();
  const [selected, setSelection] = createSignal<string[]>([]);
  const [destination, setDestination] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const from = () => location.pathname + location.search;
  const selectionScope = createMemo(() => {
    const filters = new URLSearchParams(location.search);
    filters.delete("page");
    return filters.toString();
  });
  createEffect(on(selectionScope, () => setSelection([]), { defer: true }));

  function toggle(id: string) {
    if (busy()) return;
    setSelection((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  async function apply(remove: boolean) {
    const ids = selected();
    if (!ids.length || busy()) return;
    const clubId = destination();
    const count = ids.length + (ids.length === 1 ? " élément sélectionné" : " éléments sélectionnés");
    const clubName = props.clubs?.find(({ id }) => id === clubId)?.name;
    if (!(await confirm({
      title: remove ? "Supprimer la sélection ?" : "Réaffecter la sélection ?",
      message: remove ? count : count + (clubName ? " vers " + clubName : " sans club de rattachement"),
      action: remove ? "Supprimer" : "Réaffecter",
    }))) return;
    const action = remove ? props.kind === "clubs" ? "delete-clubs" : "delete-entries" : "move-entries";
    setBusy(true);
    try {
      await api("/api/admin/directory", { action, ids, clubId });
      setSelection([]);
      setNotice("Modifications enregistrées.");
      props.refresh();
    } catch (error) { setNotice(messageOf(error)); }
    finally { setBusy(false); }
  }

  return <div class="relative h-full">
    <div class="absolute inset-0 flex flex-col overflow-y-auto p-2"
      classList={{ "pb-[min(50dvh,19rem)]": Boolean(session()?.admin) }}>
      <Show when={session()?.admin}>
        <div role="group" aria-label="Actions sur la liste" class="my-2 flex flex-wrap items-center gap-2 border border-dn-300 p-3">
          <Show when={props.kind === "clubs"}>
            <A class="btn" href={editHref("clubs", "nouveau", from())}>Ajouter un club ou une section</A>
          </Show>
          <button type="button" class="btn" disabled={busy() || !props.ids.length}
            onClick={() => setSelection((current) => [...new Set([...current, ...props.ids])])}>
            {props.paginated ? "Sélectionner cette page" : "Tout sélectionner"}
          </button>
        </div>
        <p role="status" class="empty:hidden">{notice()}</p>
      </Show>
      {props.children({ selected, toggle, from })}
    </div>
    <Show when={session()?.admin && selected().length}>
      <BulkActionBar>
        <div class="flex flex-wrap items-center gap-2">
          <span>{selected().length} {selected().length === 1 ? "sélectionné" : "sélectionnés"}</span>
          <button type="button" class="btn" disabled={busy()} onClick={() => setSelection([])}>Désélectionner</button>
          <Show when={props.kind === "entries"}>
            <label class="flex min-w-0 max-w-full flex-wrap items-center gap-2">Nouveau club ou section
              <select class="input min-h-11 min-w-0 max-w-full" value={destination()} onChange={(event) => setDestination(event.currentTarget.value)}>
                <option value="">Aucun</option>
                <For each={props.clubs}>{(club) => <option value={club.id}>{club.name}</option>}</For>
              </select>
            </label>
            <button type="button" class="btn" disabled={busy()} onClick={() => void apply(false)}>Réaffecter</button>
          </Show>
          <button type="button" class="btn" disabled={busy()} onClick={() => void apply(true)}>Supprimer</button>
        </div>
      </BulkActionBar>
    </Show>
  </div>;
}
