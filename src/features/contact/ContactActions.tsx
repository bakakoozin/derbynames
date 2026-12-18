import { createSignal, For, Show, type Accessor } from "solid-js";
import { useConfirmation } from "~/ui/confirmation";
import { api, messageOf } from "../client";
import { contactRequestBatchSize } from "./model";

type Draft = { approval: string; content: string; email: string; message: string };
type Result = { id: string; ok: boolean; message?: string; draft?: Draft };
type Action = "status" | "category" | "delete" | "erase" | "verify-again" | "reply" | "prepare" | "send-export";

const confirmations: Partial<Record<Action, { title: string; action: string }>> = {
  delete: { title: "Supprimer ces messages ?", action: "Supprimer" },
  erase: { title: "Effacer définitivement les données liées aux adresses vérifiées ?", action: "Effacer les données" },
  reply: { title: "Envoyer la réponse par e-mail ?", action: "Envoyer la réponse" },
  "send-export": { title: "Envoyer les archives relues à leurs destinataires ?", action: "Envoyer les archives" },
};

export function useContactActions(describe: (id: string) => string, refresh: (action: Action, items: Result[]) => Promise<unknown>) {
  const confirm = useConfirmation();
  const [notice, setNotice] = createSignal("");
  const [results, setResults] = createSignal<Result[]>([]);
  const [drafts, setDrafts] = createSignal<Record<string, Draft>>({});
  const [busy, setBusy] = createSignal(false);

  async function run(action: Action, ids: string[], fields: Record<string, unknown> = {}, operation?: string) {
    if (!ids.length || busy()) return false;
    const confirmation = confirmations[action];
    if (confirmation && !(await confirm({
      ...confirmation,
      message: ids.length + (ids.length === 1 ? " demande sélectionnée" : " demandes sélectionnées"),
      items: ids.map(describe),
    }))) return false;
    setBusy(true);
    setNotice("");
    setResults([]);
    try {
      const requestId = operation ?? crypto.randomUUID();
      const items: Result[] = [];
      const sendingExports = action === "send-export";
      const batchSize = sendingExports ? 1 : contactRequestBatchSize;
      for (let offset = 0; offset < ids.length; offset += batchSize) {
        const batch = ids.slice(offset, offset + batchSize);
        const payload = sendingExports ? { drafts: { [batch[0]]: drafts()[batch[0]] } } : fields;
        try {
          const response = await api<{ results: Result[] }>("/api/admin/contact", {
            action, operation: requestId, ids: batch, ...payload,
          });
          items.push(...response.results);
        } catch (error) {
          items.push(...batch.map((id) => ({ id, ok: false, message: messageOf(error) })));
        }
      }
      if (sendingExports) {
        const sent = new Set(items.filter(({ ok }) => ok).map(({ id }) => id));
        setDrafts((existing) => Object.fromEntries(Object.entries(existing).filter(([id]) => !sent.has(id))));
      }
      if (action === "prepare") setDrafts(Object.fromEntries(items.flatMap((item) => item.draft ? [[item.id, item.draft]] : [])));
      setResults(items);
      if (action !== "prepare") await refresh(action, items);
      return items.length > 0 && items.every((item) => item.ok);
    } catch (error) { setNotice(messageOf(error)); return false; }
    finally { setBusy(false); }
  }

  return { notice, results, busy, drafts, setDrafts, run };
}

export function ContactFeedback(props: { notice: string; results: Result[]; label?: (id: string) => string }) {
  return <div aria-live="polite" class="empty:hidden">
    <Show when={props.notice}><p>{props.notice}</p></Show>
    <Show when={props.results.length}>
      <ul><For each={props.results}>{(item) => <li>
        {props.label && props.label(item.id) + " · "}{item.ok ? "Action terminée" : item.message}
      </li>}</For></ul>
    </Show>
  </div>;
}

export function ContactDrafts(props: {
  drafts: Accessor<Record<string, Draft>>;
  busy: boolean;
  onEdit: (id: string, field: "message" | "content", value: string) => void;
  onSend: (ids: string[]) => void;
  label: (id: string) => string;
}) {
  const ids = () => Object.keys(props.drafts());
  return <Show when={ids().length}>
    <section class="grid gap-3 border border-dn-300 p-4">
      <h2 class="font-display text-xl font-bold">Brouillons RGPD à relire</h2>
      <p>Relisez chaque archive et retirez les données de tiers éventuellement présentes dans les messages.</p>
      <For each={ids()}>{(id) => {
        const draft = () => props.drafts()[id];
        return <details class="grid gap-2 border border-dn-300 p-3" open={ids().length === 1}>
          <summary class="cursor-pointer break-words">{props.label(id)} · {draft().email}</summary>
          <label class="my-2 grid gap-1">Message <textarea class="input w-full" value={draft().message}
            onInput={(event) => props.onEdit(id, "message", event.currentTarget.value)} /></label>
          <label class="my-2 grid gap-1">Données du ZIP (JSON) <textarea class="input w-full font-mono" rows={10} value={draft().content}
            onInput={(event) => props.onEdit(id, "content", event.currentTarget.value)} /></label>
          <button type="button" class="btn w-fit" disabled={props.busy} onClick={() => props.onSend([id])}>Envoyer ce brouillon</button>
        </details>;
      }}</For>
      <Show when={ids().length > 1}>
        <button type="button" class="btn w-fit" disabled={props.busy} onClick={() => props.onSend(ids())}>Envoyer les brouillons relus</button>
      </Show>
    </section>
  </Show>;
}
