import { A } from "@solidjs/router";
import { createMemo, createResource, createSignal, For, onMount, Show } from "solid-js";
import { BulkActionBar } from "~/ui/bulk-action-bar";
import { api, messageOf } from "../client";
import { ContactDrafts, ContactFeedback, useContactActions } from "./ContactActions";
import { contactBoxes, contactLabels, contactPath, contactUserPath, isPrivacyCategory, statusLabels, type ContactBox, type RequestRow } from "./model";

type InboxData = { rows: (RequestRow & { userId: number | null })[]; next: boolean };

export default function Inbox(props: { box: ContactBox }) {
  const [filter, setFilter] = createSignal("");
  const [page, setPage] = createSignal(0);
  const [selection, setSelection] = createSignal<RequestRow[]>([]);
  const [loadError, setLoadError] = createSignal("");
  const [reply, setReply] = createSignal("");
  let replyOperation: string | undefined;
  const [mounted, setMounted] = createSignal(false);
  onMount(() => setMounted(true));
  const [data, { refetch }] = createResource(
    () => mounted() && new URLSearchParams({ box: props.box, status: filter(), page: String(page()) }).toString(),
    async (query) => {
      setLoadError("");
      try { return await api<InboxData>("/api/admin/contact?" + query); }
      catch (error) { setLoadError(messageOf(error)); return null; }
    },
  );

  const selectedIds = createMemo(() => new Set(selection().map(({ id }) => id)));
  const selected = () => [...selectedIds()];
  const findRow = (id: string) => data.latest?.rows.find((row) => row.id === id) ?? selection().find((row) => row.id === id);
  const label = (id: string) => findRow(id)?.subject ?? id;
  const actions = useContactActions((id) => {
    const row = findRow(id);
    return row ? row.subject + " · " + row.email : id;
  }, async (action, items) => {
    if (action === "delete" || action === "erase" || action === "reply" || (action === "status" && filter())) {
      const completed = new Set(items.filter(({ ok }) => ok).map(({ id }) => id));
      setSelection((previous) => previous.filter(({ id }) => !completed.has(id)));
    }
    await refetch();
  });

  function selectVisible(rows: RequestRow[]) {
    setSelection((previous) => [...new Map([...previous, ...rows].map((row) => [row.id, row])).values()]);
  }

  return <div class="relative mx-auto h-full max-w-5xl">
    <section class="absolute inset-0 grid content-start gap-4 overflow-y-auto p-4 pb-[min(50dvh,19rem)] sm:px-8 sm:pt-8">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="font-display text-2xl font-bold">{contactBoxes[props.box].label}</h1>
        <div class="flex flex-wrap items-center gap-2">
          <label class="flex items-center gap-2">Statut
            <select class="input min-h-11" value={filter()} disabled={actions.busy()} onChange={(event) => {
              setSelection([]);
              setPage(0);
              setFilter(event.currentTarget.value);
            }}><option value="">Tous</option><For each={Object.entries(statusLabels)}>{([value, text]) => <option value={value}>{text}</option>}</For></select>
          </label>
          <Show when={data.latest?.rows.length}>
            <button type="button" class="btn min-h-11" disabled={data.loading || actions.busy()}
              onClick={() => selectVisible(data.latest?.rows ?? [])}>
              {page() > 0 || data.latest?.next ? "Sélectionner cette page" : "Tout sélectionner"}
            </button>
          </Show>
        </div>
      </div>
      <Show when={data.loading && !data.latest}><p role="status">Chargement…</p></Show>
      <Show when={loadError()}><p role="status">{loadError()}</p></Show>
      <Show when={data.latest}>{(listing) => <>
        <ul class="divide-y border border-dn-300">
          <For each={listing().rows} fallback={<li class="p-3">Aucune demande.</li>}>{(row) => <li class="flex items-start gap-3 p-3">
            <input type="checkbox" class="mt-1" aria-label={"Sélectionner " + row.subject} checked={selectedIds().has(row.id)}
              disabled={actions.busy() || data.loading}
              onChange={(event) => {
                if (event.currentTarget.checked) selectVisible([row]);
                else setSelection((previous) => previous.filter(({ id }) => id !== row.id));
              }} />
            <div class="min-w-0 flex-1">
              <A class="font-bold underline [overflow-wrap:anywhere]" href={contactPath(row.id)}>{row.subject}</A>
              <p class="text-sm">{contactLabels[row.category]} · {statusLabels[row.status]} · {new Date(row.createdAt).toLocaleString("fr-FR")}</p>
              <p class="break-all text-sm">
                <Show when={row.userId} fallback={row.email}>
                  {(userId) => <A class="underline" href={contactUserPath(userId())}>{row.email}</A>}
                </Show>
                {isPrivacyCategory(row.category) && (row.verifiedAt ? " · Adresse vérifiée" : " · Vérification requise")}
              </p>
            </div>
          </li>}</For>
        </ul>
        <Show when={page() > 0 || listing().next}>
          <div class="flex gap-2">
            <button class="btn" disabled={!page() || data.loading || actions.busy()} onClick={() => setPage((value) => value - 1)}>Précédent</button>
            <button class="btn" disabled={!listing().next || data.loading || actions.busy()} onClick={() => setPage((value) => value + 1)}>Suivant</button>
          </div>
        </Show>
      </>}</Show>
      <ContactDrafts drafts={actions.drafts} busy={actions.busy()} label={label}
        onEdit={(id, field, value) => actions.setDrafts((previous) => ({ ...previous, [id]: { ...previous[id], [field]: value } }))}
        onSend={(ids) => void actions.run("send-export", ids)} />
      <ContactFeedback notice={actions.notice()} results={actions.results()} label={label} />
    </section>
    <Show when={selection().length}>
      <BulkActionBar>
        <div class="flex flex-wrap items-center gap-2">
          <span>{selection().length} {selection().length === 1 ? "sélectionnée" : "sélectionnées"}</span>
          <button type="button" class="btn" disabled={actions.busy()} onClick={() => setSelection([])}>Désélectionner</button>
        </div>
        <div class="flex flex-wrap gap-2">
          <For each={Object.entries(statusLabels)}>{([status, text]) => <button class="btn" disabled={actions.busy()}
            onClick={() => void actions.run("status", selected(), { status })}>{text}</button>}</For>
          <Show when={props.box === "rgpd"}>
            <button class="btn" disabled={actions.busy()} onClick={() => void actions.run("verify-again", selected())}>Renvoyer le lien de vérification</button>
            <button class="btn" disabled={actions.busy()} onClick={() => void actions.run("prepare", selected())}>Préparer les réponses RGPD</button>
            <button class="btn" disabled={actions.busy()} onClick={() => void actions.run("erase", selected())}>Effacer les données (RGPD)</button>
          </Show>
          <button class="btn" disabled={actions.busy()} onClick={() => void actions.run("delete", selected())}>Supprimer les demandes</button>
        </div>
        <form class="grid gap-2" onSubmit={async (event) => {
          event.preventDefault();
          replyOperation ??= crypto.randomUUID();
          if (await actions.run("reply", selected(), { message: reply() }, replyOperation)) {
            replyOperation = undefined;
            setReply("");
          }
        }}>
          <label class="grid gap-1">Réponse aux demandes sélectionnées <textarea class="input w-full" required maxlength={6000} rows={3}
            disabled={actions.busy()} value={reply()} onInput={(event) => { replyOperation = undefined; setReply(event.currentTarget.value); }} /></label>
          <button class="btn w-fit" disabled={actions.busy()}>Envoyer la réponse</button>
        </form>
      </BulkActionBar>
    </Show>
  </div>;
}
