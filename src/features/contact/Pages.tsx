import { A, useSearchParams } from "@solidjs/router";
import { createSignal, onMount, Show } from "solid-js";
import { api, downloadBlob, messageOf } from "../client";

import { contactLabels } from "./model";

function useFragment() {
  const [token, setToken] = createSignal("");
  onMount(() => {
    if (location.hash) {
      setToken(location.hash.slice(1));
      history.replaceState(history.state, "", location.pathname + location.search);
    }
  });
  return token;
}

export function ContactPage() {
  const token = useFragment();
  const [params] = useSearchParams();
  const [notice, setNotice] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [done, setDone] = createSignal(false);

  async function send(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const form = event.currentTarget as HTMLFormElement;
      const fields = Object.fromEntries(new FormData(form));
      const result = await api<{ verificationSent?: boolean }>("/api/contact", token()
        ? { action: "verify", token: token() }
        : { action: "send", ...fields });
      setNotice(token() ? "Votre adresse est vérifiée." : result.verificationSent
        ? "Demande reçue. Ouvrez le lien envoyé par e-mail pour vérifier votre adresse."
        : "Votre demande a bien été reçue.");
      setDone(true);
    } catch (error) { setNotice(messageOf(error)); }
    finally { setBusy(false); }
  }

  return <section class="mx-auto max-w-xl p-4">
    <h1 class="font-display text-xl font-bold">{token() ? "Vérifier ma demande" : "Contacter Derby Names"}</h1>
    <Show when={!done()}>
      <form class="mt-4 grid gap-3" onSubmit={send}>
        <Show when={!token()}>
          <label>Adresse e-mail <input class="block w-full border p-2" required name="email" type="email" autocomplete="email" maxlength={255} /></label>
          <label>Motif
            <select class="block w-full border p-2" name="category">
              <option value="general">{contactLabels.general}</option>
              <option value="modification" selected={params.motif === "modification"}>Demander une modification</option>
              <option value="access" selected={params.motif === "acces"}>Accéder à mes données</option>
              <option value="erasure" selected={params.motif === "effacement"}>Effacer mes données</option>
            </select>
          </label>
          <label>Objet <input class="block w-full border p-2" name="subject" required maxlength={200} /></label>
          <label>Message <textarea class="block w-full border p-2" name="message" rows={6} required maxlength={6000} /></label>
          <label hidden>Site web <input name="website" tabindex={-1} autocomplete="off" /></label>
          <p>Votre adresse est utilisée pour traiter votre demande. <A class="underline" href="/legal">Données personnelles et droits</A></p>
        </Show>
        <button class="btn" disabled={busy()}>{token() ? "Confirmer mon adresse" : "Envoyer la demande"}</button>
      </form>
    </Show>
    <p class="mt-3" role="status">{notice()}</p>
  </section>;
}

export function PrivacyDownloadPage() {
  const token = useFragment();
  const [message, setMessage] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  async function download() {
    setBusy(true);
    try {
      const response = await fetch("/api/contact", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "download", token: token() }),
      });
      if (!response.ok) throw new Error((await response.json()).error || "Téléchargement indisponible.");
      downloadBlob(await response.blob(), "mes-donnees-derbynames.zip");
      setMessage("Archive téléchargée.");
    } catch (error) { setMessage(messageOf(error)); }
    finally { setBusy(false); }
  }
  return <section class="mx-auto max-w-xl p-4">
    <h1 class="font-display text-xl font-bold">Mes données Derby Names</h1>
    <Show when={token()} fallback={<p>Ouvrez le lien reçu par e-mail.</p>}>
      <button class="btn mt-4" disabled={busy() || message() === "Archive téléchargée."} onClick={download}>Télécharger mon ZIP</button>
    </Show>
    <p role="status">{message()}</p>
  </section>;
}
