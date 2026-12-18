import { For, Show, createSignal, createEffect, onCleanup } from "solid-js";
import { A, useSearchParams } from "@solidjs/router";
import { session } from "~/features/account/session";
import { DirectoryActions, editHref } from "~/features/admin/Directory";
import { DerbynameRow, type DerbynameRowEntry } from "~/features/derbynames/Row";
import { Search } from "~/components/search";
import { Loader } from "~/ui/loader";

type Derbyname = DerbynameRowEntry & {
  directoryId: string;
  clubId: string | null;
  department: string | null;
};

type ClubOpt = { id: string; name: string; parentClubId?: string | null; department?: string | null };

export default function Home() {
  const [derbyNames, setDerbyNames] = createSignal<Derbyname[]>([]);
  const [loading, setLoading] = createSignal(true);
  const [clubs, setClubs] = createSignal<ClubOpt[]>([]);
  const [params, setParams] = useSearchParams();
  const [refresh, setRefresh] = createSignal(0);
  const [nextPending, setNextPending] = createSignal(false);
  const [error, setError] = createSignal("");
  const filterClubId = () => String(params.club || "all");
  const filterDept = () => String(params.dept || "all");
  const searchValue = () => String(params.q || "");
  const isAdmin = () => session()?.admin === true;
  const pending = () => isAdmin() && params.statut === "attente";
  const page = () => Math.max(0, Number(params.page) || 0);
  function changeFilters(values: Record<string, string | undefined>) {
    setParams({ ...values, page: undefined }, { replace: true, scroll: false });
  }

  createEffect(() => {
    fetch("/api/clubs")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((list: ClubOpt[]) => {
        setClubs(list.filter((c) => c.id !== "autre"));
      })
      .catch(() => setClubs([]));
  });

  createEffect(() => {
    refresh();
    setLoading(true);
    setError("");
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    const query = new URLSearchParams();
    const cid = filterClubId();
    const dept = filterDept();
    const hasChildren = clubs().some((c) => c.parentClubId === cid);
    const isPending = pending();
    if (isPending) {
      query.set("status", "pending");
      query.set("q", searchValue());
      query.set("page", String(page()));
    } else {
      if (cid !== "all" && !hasChildren) query.set("clubId", cid);
      if (dept !== "all") query.set("department", dept);
    }
    const endpoint = isPending ? "/api/admin/directory" : "/api/derbynames";
    fetch(endpoint + "?" + query, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("Impossible de charger les fiches.");
        const data = await res.json();
        if (controller.signal.aborted) return;
        setNextPending(isPending && data.next === true);
        setDerbyNames(isPending ? data.rows : data);
        setLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setDerbyNames([]);
        setError("Impossible de charger les fiches.");
        setLoading(false);
      });
  });

  const departments = (): string[] => {
    const depts = new Set<string>();
    for (const c of clubs()) {
      const d = c.department?.trim();
      if (d) depts.add(d);
    }
    (derbyNames() ?? []).forEach((d) => {
      const x = d.department?.trim();
      if (x) depts.add(x);
    });
    return [...depts].sort((a, b) => a.localeCompare(b));
  };

  const filteredNames = (): Derbyname[] => {
    let names = derbyNames();
    if (pending()) return names;
    if (!names || names.length === 0) return [];

    // filtre club hiérarchique côté client (parent + ses collectifs)
    const cid = filterClubId();
    if (cid && cid !== "all") {
      const childIds = clubs()
        .filter((c) => c.parentClubId === cid)
        .map((c) => c.id);
      if (childIds.length > 0) {
        const allowed = new Set([cid, ...childIds]);
        names = names.filter((d) => d.clubId != null && allowed.has(d.clubId));
      }
    }

    const search = searchValue().toLowerCase();
    if (!search) return names;
    return names.filter(
      (dName: Derbyname) =>
        dName.derbyname.toLowerCase().includes(search) ||
        (dName.numRoster?.toLowerCase().includes(search) ?? false) ||
        (dName.clubName && dName.clubName.toLowerCase().includes(search)),
    );
  };

  // liste clubs ordonnée (parents puis leurs enfants indentés) pour le select
  const orderedClubsForFilter = (): Array<ClubOpt & { isChild: boolean }> => {
    const all = clubs();
    const parents = all.filter((c) => !c.parentClubId);
    const children = all.filter((c) => !!c.parentClubId);
    const result: Array<ClubOpt & { isChild: boolean }> = [];
    for (const p of parents) {
      result.push({ ...p, isChild: false });
      for (const ch of children.filter((c) => c.parentClubId === p.id)) {
        result.push({ ...ch, isChild: true });
      }
    }
    for (const ch of children) {
      if (!result.find((r) => r.id === ch.id)) result.push({ ...ch, isChild: true });
    }
    return result;
  };

  return (
    <div class="grid h-full grid-rows-[auto_1fr] items-center">
      <div class="w-full flex flex-wrap justify-between items-center gap-2 p-3">
        <h1 class="text-dn-600 h-full flex items-center gap-1 line-clamp-0 m-0">
          Liste des <span class=" font-bold"> DERBY NAMES</span>
        </h1>
        <div class="flex flex-wrap gap-2 items-end">
          <label class="flex flex-col gap-1 text-xs text-dn-500">
            Club
            <select
              class="input cursor-pointer text-sm min-w-[10rem]"
              value={filterClubId()}
              onChange={(e) => changeFilters({ club: e.currentTarget.value })}
              disabled={pending()}
            >
              <option value="all">Tous</option>
              <For each={orderedClubsForFilter()}>
                {(c) => (
                  <option value={c.id}>
                    {c.isChild
                      ? `↳ ${c.name}`
                      : c.department?.trim()
                        ? `${c.department} — ${c.name}`
                        : c.name}
                  </option>
                )}
              </For>
            </select>
          </label>
          <label class="flex flex-col gap-1 text-xs text-dn-500">
            Département
            <select
              class="input cursor-pointer text-sm min-w-[8rem]"
              value={filterDept()}
              onChange={(e) => changeFilters({ dept: e.currentTarget.value })}
              disabled={pending()}
            >
              <option value="all">Tous</option>
              <For each={departments()}>
                {(d) => (
                  <option value={d}>
                    {d}
                  </option>
                )}
              </For>
            </select>
          </label>
          <Show when={isAdmin()}>
            <label class="grid gap-1 text-xs">Statut
              <select class="input" value={pending() ? "attente" : "confirme"} onChange={(event) => changeFilters({ statut: event.currentTarget.value })}>
                <option value="confirme">Confirmées</option><option value="attente">En attente</option>
              </select>
            </label>
          </Show>
          <Search value={searchValue()} onChange={(q) => changeFilters({ q })} />
        </div>
      </div>
      <div class="h-full">
        <DirectoryActions kind="entries" clubs={orderedClubsForFilter()} paginated={pending() && (page() > 0 || nextPending())}
          ids={loading() ? [] : filteredNames().map((entry) => entry.directoryId)} refresh={() => setRefresh((value) => value + 1)}>
          {({ selected, toggle, from }) => <Show when={!loading()} fallback={
            <div class="flex h-full items-center justify-center"><Loader /></div>
          }><div class="flex flex-col gap-2">
            <p role="status" class="empty:hidden">{error()}</p>
            <ul class="flex flex-col gap-2">
              <For each={filteredNames()}>{(entry) => <DerbynameRow entry={entry}
                selection={<Show when={isAdmin() && entry.directoryId}>
                  <input type="checkbox" aria-label={"Sélectionner " + entry.derbyname} checked={selected().includes(entry.directoryId)}
                    onChange={() => toggle(entry.directoryId)} />
                </Show>}
                action={<Show when={isAdmin() && entry.directoryId}>
                  <A class="btn shrink-0" aria-label={"Modifier " + entry.derbyname} href={editHref("entries", entry.directoryId, from())}>Modifier</A>
                </Show>}
              />}</For>
            </ul>
            <Show when={pending()}>
              <div class="flex gap-2">
                <button class="btn" disabled={!page()} onClick={() => setParams({ page: page() - 1 })}>Précédent</button>
                <button class="btn" disabled={!nextPending()} onClick={() => setParams({ page: page() + 1 })}>Suivant</button>
              </div>
            </Show>
            {filteredNames().length === 0 && !loading() && (
              <div class="flex justify-center h-full items-center">
                <div class="bg-dn-500 text-dn-100 p-3 text-lg">
                  Aucun derby name ne correspond à votre recherche
                </div>
              </div>
            )}
          </div></Show>}
        </DirectoryActions>
      </div>
    </div>
  );
}
