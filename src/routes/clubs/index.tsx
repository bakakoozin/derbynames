import { For, Show, createSignal, createEffect } from "solid-js";
import { A, useSearchParams } from "@solidjs/router";
import { session } from "~/features/account/session";
import { DirectoryActions, editHref } from "~/features/admin/Directory";
import { Search } from "~/components/search";
import { Loader } from "~/ui/loader";

type Club = {
  id: string;
  name: string;
  parentClubId?: string | null;
  website?: string | null;
  department?: string | null;
  logoUrl?: string | null;
};

function buildOrderedClubs(list: Club[]): Array<Club & { isChild: boolean }> {
  const parents = list.filter((c) => !c.parentClubId);
  const children = list.filter((c) => !!c.parentClubId);
  const result: Array<Club & { isChild: boolean }> = [];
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
}

function departmentsFromClubs(list: Club[]): string[] {
  const depts = new Set<string>();
  for (const c of list) {
    const d = c.department?.trim();
    if (d) depts.add(d);
  }
  return [...depts].sort((a, b) => a.localeCompare(b));
}

export default function ClubsPage() {
  const [clubs, setClubs] = createSignal<Club[]>([]);
  const [loading, setLoading] = createSignal(true);
  const [params, setParams] = useSearchParams();
  const [refresh, setRefresh] = createSignal(0);
  const filterDept = () => String(params.dept || "all");
  const searchValue = () => String(params.q || "");
  const isAdmin = () => session()?.admin === true;

  createEffect(() => {
    refresh();
    setLoading(true);
    fetch("/api/rpc", {
      method: "POST",
      body: JSON.stringify({
        method: "clubs.list",
        params: {},
      }),
    })
      .then((res) => res.json())
      .then((rpc: { result?: Club[]; error?: string }) => {
        if (!Array.isArray(rpc.result)) {
          throw new Error(rpc.error || "Erreur de chargement");
        }
        setClubs(rpc.result);
        setLoading(false);
      })
      .catch((error) => {
        console.error("Error loading clubs:", error);
        setLoading(false);
      });
  });

  const departments = (): string[] => departmentsFromClubs(clubs());

  const filteredClubs = (): Array<Club & { isChild: boolean }> => {
    let all = clubs();
    if (!all || all.length === 0) return [];

    const dept = filterDept();
    if (dept && dept !== "all") {
      all = all.filter((club) => (club.department?.trim() || "") === dept);
    }

    const search = searchValue().toLowerCase();
    if (search) {
      all = all.filter(
        (club) =>
          club.name.toLowerCase().includes(search) ||
          club.id.toLowerCase().includes(search) ||
          (club.department && club.department.toLowerCase().includes(search)),
      );
    }

    return buildOrderedClubs(all);
  };

  return (
    <div class="grid h-full grid-rows-[auto_1fr] items-center">
      <div class="w-full flex flex-wrap justify-between items-end gap-2 p-3">
        <h1 class="text-dn-600 h-full flex items-center gap-1 m-0">
          Liste des
          <span class="font-bold"> CLUBS DE ROLLER DERBY</span>
        </h1>
        <div class="flex flex-wrap items-end gap-2">
          <label class="flex flex-col gap-1 text-xs text-dn-500">
            Département
            <select
              class="input cursor-pointer text-sm min-w-[8rem]"
              value={filterDept()}
              onChange={(e) => setParams({ dept: e.currentTarget.value }, { replace: true, scroll: false })}
            >
              <option value="all">Tous</option>
              <For each={departments()}>
                {(d) => (
                  <option value={d}>{d}</option>
                )}
              </For>
            </select>
          </label>
          <Search value={searchValue()} onChange={(q) => setParams({ q }, { replace: true, scroll: false })} />
        </div>
      </div>

      <div class="h-full">
        <DirectoryActions kind="clubs" ids={loading() ? [] : filteredClubs().map((club) => club.id)}
          refresh={() => setRefresh((value) => value + 1)}>
          {({ selected, toggle, from }) => <Show when={!loading()} fallback={
            <div class="flex h-full items-center justify-center"><Loader /></div>
          }><div class="flex flex-col gap-2">
            <For each={filteredClubs()}>
              {(club) => (
                <div
                  class={`flex gap-3 items-center flex-wrap p-2 odd:bg-[rgba(0,0,0,0.05)] ${
                    club.isChild ? "border-l-2 border-dn-500/40 ml-4 pl-3" : ""
                  }`}
                >
                  <Show when={isAdmin()}>
                    <input type="checkbox" aria-label={"Sélectionner " + club.name} checked={selected().includes(club.id)}
                      onChange={() => toggle(club.id)} />
                  </Show>
                  <div class="bg-dn-500 text-dn-100 flex min-h-[3rem] min-w-[3rem] shrink-0 items-center justify-center px-2 py-3 text-center font-display text-xs tabular-nums md:text-sm">
                    {club.department?.trim() || "—"}
                  </div>
                  <div class="flex-1 flex flex-col gap-1 min-w-[8rem]">
                    <div class="font-display text-dn-600 flex items-center gap-2">
                      {club.isChild && (
                        <span class="text-xs text-dn-400">↳</span>
                      )}
                      <A class="underline underline-offset-2" href={`/clubs/${encodeURIComponent(club.id)}`}>{club.name}</A>
                    </div>
                    <div class="text-xs text-dn-500 flex flex-wrap gap-2">
                      {club.department && (
                        <span>Dép. {club.department}</span>
                      )}
                      {club.website && (
                        <a
                          href={club.website.startsWith("http") ? club.website : `https://${club.website}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          class="underline"
                        >
                          Site
                        </a>
                      )}
                    </div>
                  </div>
                  <Show when={isAdmin()}>
                    <A class="btn shrink-0" aria-label={"Modifier " + club.name} href={editHref("clubs", club.id, from())}>Modifier</A>
                  </Show>
                </div>
              )}
            </For>

            {filteredClubs().length === 0 && !loading() && (
              <div class="flex justify-center h-full items-center">
                <div class="bg-dn-500 text-dn-100 p-3 text-lg">
                  Aucun club ne correspond à votre recherche
                </div>
              </div>
            )}
          </div></Show>}
        </DirectoryActions>
      </div>
    </div>
  );
}
