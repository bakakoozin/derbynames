import { A, useLocation, useParams } from "@solidjs/router";
import { createResource, For, Show } from "solid-js";
import { session } from "~/features/account/session";
import { editHref } from "~/features/admin/Directory";
import { DerbynameRow, type DerbynameRowEntry } from "~/features/derbynames/Row";
import { api, messageOf } from "~/features/client";

type Club = { id: string; name: string; parentClubId: string | null };
type Member = DerbynameRowEntry & { directoryId: string; clubId: string };

export default function ClubPage() {
  const params = useParams();
  const location = useLocation();
  const from = () => location.pathname + location.search;
  const [result] = createResource(() => params.id, async (id) => {
    try {
      const clubs = await api<Club[]>("/api/clubs");
      const club = clubs.find((item) => item.id === id && id !== "autre");
      if (!club) return { error: "Club ou section introuvable." };
      const sections: Club[] = [];
      if (!club.parentClubId) {
        const seen = new Set([id]);
        const children = new Map<string, Club[]>();
        for (const section of clubs) {
          if (!section.parentClubId) continue;
          const siblings = children.get(section.parentClubId) ?? [];
          siblings.push(section);
          children.set(section.parentClubId, siblings);
        }
        const descendants = [club];
        for (const item of descendants) {
          for (const section of children.get(item.id) ?? []) {
            if (seen.has(section.id)) continue;
            seen.add(section.id);
            sections.push(section);
            descendants.push(section);
          }
        }
      }
      const groups = [club, ...sections].map((club) => ({ club, members: [] as Member[] }));
      const byId = new Map(groups.map((group) => [group.club.id, group]));
      const query = new URLSearchParams(groups.map(({ club }) => ["clubId", club.id]));
      const members = await api<Member[]>("/api/derbynames?" + query);
      for (const member of members) byId.get(member.clubId)?.members.push(member);
      return { club, groups, parent: clubs.find((item) => item.id === club.parentClubId) };
    } catch (error) { return { error: messageOf(error) }; }
  });
  return <section class="mx-auto grid max-w-3xl gap-5 p-4 sm:p-8">
    <A href="/clubs" class="w-fit underline">Retour aux clubs et sections</A>
    <Show when={result.loading}><p role="status">Chargement…</p></Show>
    <Show when={result()?.error}><h1 class="font-display text-xl">{result()?.error}</h1></Show>
    <Show when={result()?.club}>
      {(club) => <>
        <div>
          <Show when={result()?.parent}>{(parent) => <A class="underline" href={`/clubs/${encodeURIComponent(parent().id)}`}>{parent().name}</A>}</Show>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h1 class="font-display text-3xl font-bold">{club().name}</h1>
            <Show when={session()?.admin}>
              <A class="btn shrink-0" aria-label={"Modifier " + club().name}
                href={editHref("clubs", club().id, from())}>Modifier</A>
            </Show>
          </div>
        </div>
        <For each={result()?.groups}>{(group) => <section class="grid gap-2">
          <h2 class="font-display text-xl font-bold">{group.club.id === club().id ? "Membres" :
            <A class="underline" href={`/clubs/${encodeURIComponent(group.club.id)}`}>{group.club.name}</A>}</h2>
          <Show when={group.members.length} fallback={<p>Aucun membre dans l’annuaire.</p>}>
            <ul class="flex flex-col gap-2">
              <For each={group.members}>{(member) => <DerbynameRow entry={member} showType
                action={<Show when={session()?.admin && member.directoryId}>
                  <A class="btn shrink-0" aria-label={"Modifier " + member.derbyname}
                    href={editHref("entries", member.directoryId, from())}>Modifier</A>
                </Show>}
              />}</For>
            </ul>
          </Show>
        </section>}</For>
      </>}
    </Show>
  </section>;
}
