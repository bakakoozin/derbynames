import { createResource, createSignal, createUniqueId, For, onMount, Show } from "solid-js";
import { useConfirmation } from "~/ui/confirmation";
import { api, downloadBlob, messageOf } from "../client";

type Stats = { databaseBytes: number; assetBytes: number; previous: { bytes: number; date: string } | null };
type Preview = { bytes: number; createdAt: string; counts: Record<string, number>; assetBytes: number; approval: string };
const number = new Intl.NumberFormat("fr");
export function formatSize(size: number) {
  const kilobyte = 1024;
  if (size >= kilobyte ** 2) return number.format(Math.round(size / kilobyte ** 2 * 10) / 10) + " Mio";
  if (size >= kilobyte) return number.format(Math.round(size / kilobyte * 10) / 10) + " Kio";
  return number.format(size) + " o";
}

export default function BackupCard() {
  const archiveId = createUniqueId();
  const confirm = useConfirmation();
  const [notice, setNotice] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [file, setFile] = createSignal<File>();
  const [preview, setPreview] = createSignal<Preview>();
  const [mounted, setMounted] = createSignal(false);
  onMount(() => setMounted(true));
  const [stats, { refetch }] = createResource(mounted, () => api<Stats>("/api/admin/backup").catch((error) => {
    setNotice(messageOf(error)); return null;
  }));

  async function run(action: "export" | "preview" | "restore") {
    if (busy()) return;
    const archive = file();
    const approval = preview()?.approval;
    if (action === "restore" && (!archive || !approval || !(await confirm({
      title: "Restaurer cette archive ?",
      message: "Toutes les données seront remplacées après la création d’une sauvegarde préalable. Les sessions actives seront fermées.",
      items: [archive.name],
      action: "Restaurer",
    })))) return;
    if (action === "preview") setPreview(undefined);
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/admin/backup?action=" + action, {
        method: "POST",
        headers: {
          "Content-Type": "application/zip",
          ...(action === "restore" && approval ? { "X-Restore-Preview": approval } : {}),
        },
        body: action === "export" ? undefined : archive,
      });
      if (!response.ok) throw new Error((await response.json()).error || "Opération indisponible.");
      if (action === "export") {
        downloadBlob(await response.blob(), "derbynames-sauvegarde.zip");
        await refetch();
      } else if (action === "preview") {
        setPreview(await response.json());
      } else {
        location.assign("/connexion");
      }
    } catch (error) { setNotice(messageOf(error)); }
    finally { setBusy(false); }
  }

  return <div class="grid gap-5">
    <h1 class="font-display text-2xl font-bold">Sauvegardes</h1>
    <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-4">
      <section aria-labelledby="backup-export" class="flex min-w-0 flex-col gap-4 border border-dn-500/40 p-4 sm:p-5">
        <h2 id="backup-export" class="font-display text-xl font-bold">Exporter</h2>
        <Show when={stats()}>{(data) => <dl class="grid gap-2">
          <div class="flex flex-wrap justify-between gap-x-3">
            <dt>Base de données (estimation)</dt><dd>{formatSize(data().databaseBytes)}</dd>
          </div>
          <div class="flex flex-wrap justify-between gap-x-3">
            <dt>Fichiers applicatifs</dt><dd>{formatSize(data().assetBytes)}</dd>
          </div>
          <div class="flex flex-wrap justify-between gap-x-3">
            <dt>Dernière archive</dt><dd>{data().previous ? formatSize(data().previous!.bytes) + " · " + new Date(data().previous!.date).toLocaleString("fr-FR") : "Aucune"}</dd>
          </div>
        </dl>}</Show>
        <button class="btn mt-auto self-start px-3" disabled={busy()} onClick={() => void run("export")}>Exporter la sauvegarde</button>
      </section>

      <section aria-labelledby="backup-import" class="flex min-w-0 flex-col gap-4 border border-dn-500/40 p-4 sm:p-5">
        <h2 id="backup-import" class="font-display text-xl font-bold">Importer</h2>
        <div class="grid gap-2 border border-dashed border-dn-500/60 bg-dn-500/5 p-3">
          <input id={archiveId} class="peer sr-only" type="file" accept=".zip,application/zip" disabled={busy()}
            aria-describedby={archiveId + "-filename"}
            onChange={(event) => { setFile(event.currentTarget.files?.[0]); setPreview(undefined); setNotice(""); }} />
          <label for={archiveId} class="btn min-h-11 w-fit px-3 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-dn-600 peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
            Choisir une archive ZIP
          </label>
          <p id={archiveId + "-filename"} class="text-sm [overflow-wrap:anywhere]" aria-live="polite">
            {file()?.name ?? "Aucun fichier sélectionné"}
          </p>
        </div>
        <button class="btn self-start px-3" disabled={!file() || busy()} onClick={() => void run("preview")}>Prévisualiser la restauration</button>
        <Show when={preview()}>{(info) => <div class="grid gap-3 border border-dn-500/40 p-3">
          <p>Archive du {new Date(info().createdAt).toLocaleString("fr-FR")} · {formatSize(info().bytes)}</p>
          <dl class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 [overflow-wrap:anywhere]">
            <For each={Object.entries(info().counts)}>{([table, count]) => <><dt>{table}</dt><dd>{number.format(count)}</dd></>}</For>
          </dl>
          <p>La restauration remplace les données et ferme les sessions actives.</p>
          <button class="btn justify-self-start px-3" disabled={busy()} onClick={() => void run("restore")}>Restaurer cette archive</button>
        </div>}</Show>
      </section>
    </div>
    <p class="empty:hidden" role="status">{notice()}</p>
  </div>;
}
