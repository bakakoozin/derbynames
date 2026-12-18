import { A } from "@solidjs/router";
import { createResource, createSignal, onMount, Show } from "solid-js";
import { api, messageOf } from "../client";
import { ContactHistory, DerbyEntries } from "./Detail";
import { contactUserPath, type ContactProfile, type RequestRow } from "./model";

type ProfileHistory = ContactProfile & { rows: RequestRow[]; next: boolean };

export default function UserHistory(props: { id: number }) {
  const [mounted, setMounted] = createSignal(false);
  const [error, setError] = createSignal("");
  const [page, setPage] = createSignal(0);
  onMount(() => setMounted(true));
  const [data] = createResource(
    () => mounted() && new URLSearchParams({ user: String(props.id), page: String(page()) }).toString(),
    async (query) => {
      setError("");
      try { return await api<ProfileHistory>("/api/admin/contact?" + query); }
      catch (error) { setError(messageOf(error)); return null; }
    },
  );
  return <section class="grid gap-4">
    <A href="/admin/contact" class="w-fit underline">Retour à la boîte de réception</A>
    <Show when={data.loading && !data.latest}><p role="status">Chargement…</p></Show>
    <Show when={error()}><p role="status">{error()}</p></Show>
    <Show when={data.latest}>{(profile) => <>
      <h1 class="font-display text-3xl font-bold">{profile().user?.hasAccount ? "Compte Derby Names" : "Utilisateur Derby Names"}</h1>
      <p class="break-all">{profile().user?.email}</p>
      <DerbyEntries entries={profile().entries} from={contactUserPath(props.id)} />
      <h2 class="font-display text-xl font-bold">Historique des échanges</h2>
      <ContactHistory rows={profile().rows} />
      <Show when={page() > 0 || profile().next}>
        <div class="flex gap-2">
          <button class="btn" disabled={!page() || data.loading} onClick={() => setPage(page() - 1)}>Précédent</button>
          <button class="btn" disabled={!profile().next || data.loading} onClick={() => setPage(page() + 1)}>Suivant</button>
        </div>
      </Show>
    </>}</Show>
  </section>;
}
