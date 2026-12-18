import { A, useNavigate } from "@solidjs/router";
import { createResource, createSignal, For, onMount, Show } from "solid-js";
import { editHref } from "../admin/Directory";
import { api, messageOf } from "../client";
import { ContactDrafts, ContactFeedback, useContactActions } from "./ContactActions";
import {
  contactBox, contactBoxes, contactLabels, contactPath, contactUserPath, isPrivacyCategory, statusLabels,
  type ContactDetail, type RequestRow,
} from "./model";

export function ContactHistory(props: { rows: RequestRow[] }) {
  return <ul class="divide-y border border-dn-300">
    <For each={props.rows} fallback={<li class="p-3">Aucun échange précédent.</li>}>{(row) => <li class="p-3">
      <A href={contactPath(row.id)} class="font-bold underline [overflow-wrap:anywhere]">{row.subject}</A>
      <p class="text-sm">{contactLabels[row.category]} · {statusLabels[row.status]} · {new Date(row.createdAt).toLocaleString("fr-FR")}</p>
    </li>}</For>
  </ul>;
}

export function DerbyEntries(props: { entries: ContactDetail["entries"]; from: string }) {
  return <Show when={props.entries.length}>
    <ul class="grid gap-1">
      <For each={props.entries}>{(entry) => <li>
        <A class="underline [overflow-wrap:anywhere]" href={editHref("entries", entry.id, props.from)}>{entry.derbyname}</A>
      </li>}</For>
    </ul>
  </Show>;
}

export default function Detail(props: { id: string }) {
  const navigate = useNavigate();
  const [mounted, setMounted] = createSignal(false);
  const [loadError, setLoadError] = createSignal("");
  const [reply, setReply] = createSignal("");
  let replyOperation: string | undefined;
  onMount(() => setMounted(true));
  const [data, { refetch }] = createResource(() => mounted() && props.id, async (id) => {
    setLoadError("");
    try { return await api<ContactDetail>("/api/admin/contact?" + new URLSearchParams({ id })); }
    catch (error) { setLoadError(messageOf(error)); return null; }
  });
  const label = () => data.latest?.row.subject ?? "";
  const back = () => contactBoxes[contactBox(data.latest?.row.category ?? "general")];
  const actions = useContactActions(() => label() + " · " + (data.latest?.row.email ?? ""), async (action) => {
    if (action !== "delete" && action !== "erase") await refetch();
  });

  async function remove(action: "delete" | "erase") {
    const destination = back().href;
    if (await actions.run(action, [props.id])) navigate(destination);
  }

  return <section class="grid gap-5">
    <A href={back().href} class="w-fit underline">{back().label}</A>
    <Show when={data.loading && !data.latest}><p role="status">Chargement…</p></Show>
    <Show when={loadError()}><p role="status">{loadError()}</p></Show>
    <Show when={data.latest}>{(detail) => <>
      <header class="grid gap-2">
        <h1 class="font-display text-3xl font-bold [overflow-wrap:anywhere]">{detail().row.subject}</h1>
        <p>{contactLabels[detail().row.category]} · {new Date(detail().row.createdAt).toLocaleString("fr-FR")}</p>
        <div class="flex flex-wrap items-center gap-3">
          <label class="flex items-center gap-2">Statut
            <select class="input" value={detail().row.status} disabled={actions.busy()} onChange={(event) =>
              void actions.run("status", [props.id], { status: event.currentTarget.value })}>
              <For each={Object.entries(statusLabels)}>{([value, text]) => <option value={value}>{text}</option>}</For>
            </select>
          </label>
          <Show when={isPrivacyCategory(detail().row.category)} fallback={
            <label class="flex items-center gap-2">Classer dans
              <select class="input" value={detail().row.category} disabled={actions.busy()} onChange={(event) =>
                void actions.run("category", [props.id], { category: event.currentTarget.value })}>
                <option value="general">{contactBoxes.messages.label}</option>
                <option value="modification">{contactBoxes.modifications.label}</option>
              </select>
            </label>
          }>
            <span>{detail().row.verifiedAt ? "Adresse vérifiée" : "Vérification requise"}</span>
          </Show>
        </div>
      </header>

      <div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div class="grid min-w-0 gap-4">
          <section aria-label="Conversation" class="grid gap-3">
            <article class="grid gap-2 border border-dn-300 p-4">
              <h2 class="font-display text-xl font-bold">Message reçu</h2>
              <p class="whitespace-pre-wrap [overflow-wrap:anywhere]">{detail().row.message}</p>
            </article>
            <For each={detail().replies}>{(reply) => <article class="grid gap-2 border border-dn-300 bg-dn-500/5 p-4">
              <h2 class="font-display text-xl font-bold">{reply.status === "sent" ? "Réponse envoyée" : "Envoi non confirmé"}</h2>
              <p class="text-sm">{new Date(reply.createdAt).toLocaleString("fr-FR")}</p>
              <p class="whitespace-pre-wrap [overflow-wrap:anywhere]">{reply.message}</p>
            </article>}</For>
          </section>

          <form class="grid gap-2" onSubmit={async (event) => {
            event.preventDefault();
            replyOperation ??= crypto.randomUUID();
            if (await actions.run("reply", [props.id], { message: reply() }, replyOperation)) {
              replyOperation = undefined;
              setReply("");
            }
          }}>
            <label class="grid gap-1 font-bold">Répondre par e-mail
              <textarea class="input w-full font-normal" required maxLength={6000} rows={5} value={reply()} disabled={actions.busy()}
                onInput={(event) => { replyOperation = undefined; setReply(event.currentTarget.value); }} />
            </label>
            <button class="btn w-fit px-3" disabled={actions.busy() || !reply().trim()}>Envoyer la réponse</button>
          </form>

          <Show when={isPrivacyCategory(detail().row.category)}>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="btn px-3" disabled={actions.busy()} onClick={() => void actions.run("verify-again", [props.id])}>Renvoyer le lien de vérification</button>
              <Show when={detail().row.verifiedAt && detail().row.category === "access"}>
                <button type="button" class="btn px-3" disabled={actions.busy()} onClick={() => void actions.run("prepare", [props.id])}>Préparer la copie des données</button>
              </Show>
              <Show when={detail().row.verifiedAt && detail().row.category === "erasure"}>
                <button type="button" class="btn px-3" disabled={actions.busy()} onClick={() => void remove("erase")}>Effacer les données (RGPD)</button>
              </Show>
            </div>
          </Show>

          <ContactDrafts drafts={actions.drafts} busy={actions.busy()} label={label}
            onEdit={(id, field, value) => actions.setDrafts((previous) => ({ ...previous, [id]: { ...previous[id], [field]: value } }))}
            onSend={(ids) => void actions.run("send-export", ids)} />
          <ContactFeedback notice={actions.notice()} results={actions.results()} />
        </div>

        <aside class="grid min-w-0 gap-4">
          <section class="grid gap-2 border border-dn-300 p-4">
            <h2 class="font-display text-xl font-bold">Expéditeur</h2>
            <p class="break-all">{detail().row.email}</p>
            <Show when={detail().user}>{(user) =>
              <A class="w-fit underline" href={contactUserPath(user().id)}>Voir l’utilisateur associé</A>
            }</Show>
            <DerbyEntries entries={detail().entries} from={contactPath(props.id)} />
          </section>
          <section class="grid gap-2">
            <h2 class="font-display text-xl font-bold">Échanges précédents</h2>
            <ContactHistory rows={detail().previous} />
          </section>
          <button type="button" class="w-fit underline" disabled={actions.busy()} onClick={() => void remove("delete")}>Supprimer la demande</button>
        </aside>
      </div>
    </>}</Show>
  </section>;
}
