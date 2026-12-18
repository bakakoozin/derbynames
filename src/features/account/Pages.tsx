import { A, useNavigate, useSearchParams } from "@solidjs/router";
import { createResource, createSignal, For, onMount, Show } from "solid-js";
import { useConfirmation } from "~/ui/confirmation";
import { api, messageOf } from "../client";
import { positions } from "./positions";
import { clearLineupDevice, getLineupDevice } from "../lineup/device";

import { ClubSelector, type ClubSelection } from "~/components/clubs-selector";
import { adminReturnPath } from "./return-path";
import { refreshSession, type Account } from "./session";

type Entry = { id: string; derbyname: string; type: string; numRoster: string | null; clubId: string | null; clubName: string | null };
type AccountResult = { account: Account | null; entries: Entry[] };
const derbyTypes: Record<string, string> = { player: "Joueur·euse", referee: "Arbitre", coach: "Coach" };

export function LoginPage() {
  const [token, setToken] = createSignal("");
  const [email, setEmail] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const navigate = useNavigate();
  const confirm = useConfirmation();
  const [params] = useSearchParams();
  onMount(() => {
    const value = location.hash.slice(1);
    if (value) {
      setToken(value);
      history.replaceState(history.state, "", location.pathname + location.search);
    }
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      if (token()) {
        const device = await getLineupDevice().catch(() => undefined);
        const result = await api<{ owner: number }>("/api/account", { action: "confirm", token: token() });
        if (device && device.owner !== result.owner) {
          if ((device.pending || device.match || device.pendingReports?.length) && !(await confirm({
            title: "Changer de compte ?",
            message: "Changer de compte supprimera les données Lineup de l’autre compte enregistrées sur cet appareil.",
            action: "Changer de compte",
          }))) {
            await api("/api/account", { action: "logout" });
            setToken("");
            setNotice("Reconnectez-vous au compte qui a préparé cet appareil.");
            return;
          }
          await clearLineupDevice();
        }
        await refreshSession().catch(() => {});
        const destination = adminReturnPath(params.retour);
        if (destination) location.assign(destination);
        else navigate("/compte");
      } else {
        await api("/api/account", { action: "request", email: email(), returnTo: adminReturnPath(params.retour) });
        setNotice("Si l’envoi est disponible pour cette adresse, vous recevrez un lien de connexion.");
      }
    } catch (error) {
      setNotice(messageOf(error));
    } finally { setBusy(false); }
  }

  return <section class="mx-auto max-w-xl p-4">
    <h1 class="font-display text-xl font-bold">Se connecter ou créer un compte</h1>
    <form class="mt-4 grid gap-3" onSubmit={submit}>
      <Show when={!token()}>
        <label>Adresse e-mail <input class="block border p-2" required type="email" autocomplete="email" value={email()} onInput={(event) => setEmail(event.currentTarget.value)} /></label>
        <p>Un lien par e-mail permet d’accéder à votre compte.</p>
      </Show>
      <button class="btn" disabled={busy()}>{token() ? "Confirmer la connexion" : "Envoyer le lien"}</button>
    </form>
    <p class="mt-3" role="status">{notice()}</p>
  </section>;
}

function AccountEntry(props: { entry: Entry; saved: () => void }) {
  const [editing, setEditing] = createSignal(false);
  const [club, setClub] = createSignal<ClubSelection>();
  const [busy, setBusy] = createSignal(false);
  const [notice, setNotice] = createSignal("");

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const form = new FormData(event.currentTarget as HTMLFormElement);
    const selection = club();
    setBusy(true);
    setNotice("");
    try {
      await api("/api/account", {
        action: "entry", id: props.entry.id, name: form.get("name"), numRoster: form.get("roster"),
        ...(selection?.kind === "create" ? { newClub: selection.club } : { clubId: selection?.club.id }),
      });
      setEditing(false);
      props.saved();
    } catch (error) { setNotice(messageOf(error)); }
    finally { setBusy(false); }
  }

  return <article class="grid gap-3 border border-dn-300 p-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 class="font-display text-xl">{props.entry.derbyname}</h3>
        <p>{derbyTypes[props.entry.type] ?? props.entry.type}{props.entry.numRoster && " · #" + props.entry.numRoster}</p>
        <p>{props.entry.clubName || "Sans club"}</p>
      </div>
      <Show when={!editing()}><button class="btn" aria-label={"Modifier " + props.entry.derbyname} onClick={() => {
        setClub(undefined); setNotice(""); setEditing(true);
      }}>Modifier</button></Show>
    </div>
    <Show when={editing()}>
      <form class="grid gap-4 border-t border-dn-300 pt-4" onSubmit={submit}>
        <label class="grid gap-1">Derby name<input class="input" name="name" required maxLength={255} value={props.entry.derbyname} /></label>
        <label class="grid gap-1">Numéro de roster<input class="input max-w-36" name="roster" maxLength={4} value={props.entry.numRoster || ""} /></label>
        <fieldset><legend>Club ou section</legend><ClubSelector defaultValue={props.entry.clubId || "autre"} onChange={setClub} /></fieldset>
        <div class="flex flex-wrap gap-2">
          <button class="btn" disabled={busy()}>Enregistrer la fiche</button>
          <button type="button" class="btn" disabled={busy()} onClick={() => setEditing(false)}>Annuler</button>
        </div>
      </form>
    </Show>
    <p role="status" class="empty:hidden">{notice()}</p>
  </article>;
}

export function AccountPage() {
  const [mounted, setMounted] = createSignal(false);
  onMount(() => setMounted(true));
  const [result, { refetch }] = createResource(mounted, () => api<AccountResult>("/api/account").catch(() => null));
  const [notice, setNotice] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    const fields = new FormData(event.currentTarget as HTMLFormElement);
    try {
      await api("/api/account", { action: "profile", position: fields.get("position") || null, sharePosition: fields.has("share") });
      await refetch();
      setNotice("Préférences enregistrées.");
    } catch (error) { setNotice(messageOf(error)); }
    finally { setBusy(false); }
  }

  return <section class="mx-auto grid max-w-3xl gap-6 p-4 sm:p-8">
    <h1 class="font-display text-3xl font-bold">Mon compte</h1>
    <Show when={(!mounted() || result.loading) && !result.latest}><p role="status">Chargement du compte…</p></Show>
    <Show when={!result.loading && result() === null}><p>Impossible de charger le compte.</p></Show>
    <Show when={result.latest?.account} fallback={<Show when={result() && !result.loading}><A class="btn w-fit" href="/connexion">Se connecter</A></Show>}>
      {(account) => <>
        <dl><dt class="font-bold">Adresse de connexion</dt><dd class="break-all">{account().email}</dd></dl>
        <section class="grid gap-3">
          <h2 class="font-display text-xl font-bold">Mes fiches derby</h2>
          <For each={result.latest?.entries} fallback={<p>Aucune fiche confirmée associée à ce compte.</p>}>
            {(entry) => <AccountEntry entry={entry} saved={() => { setNotice("Fiche enregistrée."); void refetch(); }} />}
          </For>
        </section>
        <section class="grid gap-3">
          <h2 class="font-display text-xl font-bold">Préférences Lineup</h2>
          <form class="grid gap-3 border border-dn-300 p-4" onSubmit={submit}>
            <label class="grid gap-1">Poste préféré
              <select class="input w-full max-w-sm" name="position">
                <option value="" selected={!account().preferredPosition}>Aucun</option>
                <For each={Object.entries(positions)}>{([value, label]) => <option value={value} selected={account().preferredPosition === value}>{label}</option>}</For>
              </select>
            </label>
            <label class="flex items-center gap-2"><input name="share" type="checkbox" checked={account().sharePosition} /> Partager ce poste dans Lineup</label>
            <button class="btn w-fit" disabled={busy()}>Enregistrer les préférences</button>
          </form>
        </section>
      </>}
    </Show>
    <p role="status" class="empty:hidden">{notice()}</p>
  </section>;
}
