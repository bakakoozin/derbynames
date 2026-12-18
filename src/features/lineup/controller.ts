import { createSignal, onCleanup, onMount } from "solid-js";
import { ApiError, api, messageOf } from "../client";
import { getLineupDevice, listenToDeviceClear, prepareLineupShell, saveLineupDevice, shellVersion, type DeviceState } from "./device";
import { finishMatch, type LocalMatch, type MatchReport, type MatchTotals } from "./match";
import type { DirectoryPlayer } from "./model";
import { workspaceOf, type Workspace, type WorkspaceDocument } from "./workspace";

export type DirectoryClub = { id: string; name: string; parentClubId?: string | null };
type Results = { results: MatchReport[]; totals: MatchTotals };

export function useLineup() {
  const [device, setDevice] = createSignal<DeviceState>();
  const [notice, setNotice] = createSignal("");
  const [ready, setReady] = createSignal(false);
  const [signIn, setSignIn] = createSignal(false);
  const [online, setOnline] = createSignal(true);
  const [clubs, setClubs] = createSignal<DirectoryClub[]>([]);
  const [savedNotice, setSavedNotice] = createSignal("");
  let mutations = Promise.resolve();
  let syncing = false;
  let sendingReports = false;
  let retry = false;
  let closed = false;

  function queue(task: () => Promise<void>) {
    const current = mutations.then(async () => { if (!closed) await task(); });
    mutations = current.catch((error) => { setNotice(messageOf(error)); });
    return current;
  }

  async function persist(value: DeviceState) {
    await saveLineupDevice(value);
    if (!closed) setDevice(value);
  }

  function editWorkspace(edit: (workspace: Workspace) => Workspace) {
    const change = queue(async () => {
      const current = device();
      if (!current) return;
      const state = workspaceOf(edit(current.state), current.owner);
      if (new Blob([JSON.stringify(state)]).size > 124 * 1024) {
        throw new Error("Les préparations occupent trop de place. Exportez-les puis supprimez les brouillons inutilisés.");
      }
      await persist({ ...current, state, pending: crypto.randomUUID() });
    });
    void change.then(() => synchronize()).catch(() => {});
    return change;
  }

  function editMatch(edit: (match: LocalMatch | undefined, workspace: Workspace) => LocalMatch | undefined) {
    return queue(async () => {
      const current = device();
      if (!current) return;
      const match = edit(current.match, current.state);
      if (match !== current.match) await persist({ ...current, match });
    });
  }

  async function synchronize() {
    if (syncing) { retry = true; return; }
    if (!online() || signIn() || closed) return;
    syncing = true;
    try {
      let sent: DeviceState | undefined;
      await queue(async () => {
        const current = device();
        if (!current?.pending || current.conflict) return;
        sent = current.inFlight ? current : {
          ...current, inFlight: { mutationId: current.pending, state: current.state },
        };
        if (sent !== current) await persist(sent);
      });
      if (!sent?.inFlight) return;
      const { inFlight, owner, revision } = sent;
      const remote = await api<WorkspaceDocument>("/api/lineup", { kind: "workspace", owner, revision, ...inFlight });
      await queue(async () => {
        const current = device();
        if (!current || current.owner !== owner || current.inFlight?.mutationId !== inFlight.mutationId) return;
        const stillPending = current.pending !== inFlight.mutationId;
        await persist({
          ...current, revision: remote.revision, inFlight: undefined,
          pending: stillPending ? current.pending : null, state: stillPending ? current.state : workspaceOf(remote.state, owner),
        });
        setSavedNotice(stillPending ? "" : "Préparations synchronisées.");
        retry ||= stillPending;
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && Number.isInteger(error.data.revision)) {
        await queue(async () => {
          const current = device();
          if (current) await persist({ ...current, conflict: { revision: Number(error.data.revision), state: workspaceOf(error.data.state, current.owner) } });
        }).catch(() => {});
      } else {
        if (error instanceof ApiError && error.status === 401) setSignIn(true);
        setNotice("Les modifications sont enregistrées sur l’appareil. " + messageOf(error));
      }
    } finally {
      syncing = false;
      if (retry) { retry = false; void synchronize(); }
    }
  }

  async function refreshResults() {
    if (sendingReports || closed || !online() || signIn()) return;
    sendingReports = true;
    try {
      const owner = device()?.owner;
      if (owner === undefined) return;
      const response = await api<Results>("/api/lineup/results");
      await queue(async () => {
        const latest = device();
        if (latest?.owner === owner) await persist({ ...latest, results: response.results, totals: response.totals });
      });
      while (online() && !closed) {
        const latest = device();
        const report = latest?.pendingReports?.find(({ id }) => !latest.conflictingReports?.includes(id));
        if (!latest || latest.owner !== owner || !report) break;
        try {
          const saved = await api<Results & { id: string }>("/api/lineup/results", { owner, ...report });
          if (saved.id !== report.id) throw new Error("Bilan non confirmé.");
          await queue(async () => {
            const current = device();
            if (current?.owner === owner) await persist({
              ...current, results: saved.results, totals: saved.totals,
              pendingReports: current.pendingReports?.filter(({ id }) => id !== report.id),
            });
          });
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 409 || !Array.isArray(error.data.results)) throw error;
          await queue(async () => {
            const current = device();
            if (current?.owner === owner) await persist({
              ...current, results: error.data.results as MatchReport[], totals: error.data.totals as MatchTotals,
              conflictingReports: [...(current.conflictingReports ?? []), report.id],
            });
          });
        }
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setSignIn(true);
      else if (device()?.pendingReports?.length) setNotice("Le bilan reste enregistré sur cet appareil. " + messageOf(error));
    } finally { sendingReports = false; }
  }

  function finish() {
    return queue(async () => {
      const current = device();
      if (!current?.match || current.match.jam) return;
      await persist({
        ...current, match: undefined,
        pendingReports: [...(current.pendingReports ?? []), finishMatch(current.match)],
      });
    }).then(() => { void refreshResults(); });
  }

  function resolveReport(id: string) {
    return queue(async () => {
      const current = device();
      if (!current?.conflictingReports?.includes(id)) return;
      await persist({
        ...current, conflictingReports: current.conflictingReports.filter((item) => item !== id),
        pendingReports: current.pendingReports?.filter((item) => item.id !== id),
      });
    });
  }

  async function loadClubs() {
    try {
      const directory = await api<{ clubs: DirectoryClub[] }>("/api/lineup/directory");
      if (!closed) setClubs(directory.clubs);
    } catch { /* The local catalog still works. */ }
  }

  async function connect() {
    if (!navigator.onLine) { setOnline(false); return; }
    setOnline(true);
    try {
      const remote = await api<WorkspaceDocument & { owner: number }>("/api/lineup?workspace=1");
      await queue(async () => {
        let local = device() ?? await getLineupDevice();
        if (local && local.owner !== remote.owner) {
          if (local.pending || local.match || local.pendingReports?.length) {
            setNotice("Des données Lineup d’un autre compte restent sur cet appareil. Reconnectez-vous à ce compte pour les retrouver.");
            setSignIn(true);
            return;
          }
          local = undefined;
        }
        setSignIn(false);
        if (!local?.pending) {
          await persist({
            prepared: false, catalog: [], ...local, ...remote, state: workspaceOf(remote.state, remote.owner), pending: null,
          });
        } else if (local.revision !== remote.revision && !local.inFlight) {
          await persist({ ...local, conflict: { revision: remote.revision, state: workspaceOf(remote.state, remote.owner) } });
        } else setDevice(local);
      });
      if (signIn()) return;
      setNotice("");
      void synchronize();
      void refreshResults();
      void loadClubs();
      const current = device();
      if (!signIn() && current?.prepared && current.shellVersion !== shellVersion) {
        void prepareShell(current.catalog).catch(() => {});
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSignIn(true);
        await queue(async () => {
          const local = device() ?? await getLineupDevice();
          if (local?.prepared) await persist({ ...local, prepared: false });
        }).catch(() => {});
      } else {
        setOnline(false);
        if (!device()?.prepared) setNotice("Impossible de joindre Derby Names. " + messageOf(error));
      }
    }
  }

  async function prepareShell(catalog: DirectoryPlayer[]) {
    await prepareLineupShell();
    await queue(async () => {
      const current = device();
      if (current) await persist({ ...current, catalog, prepared: true, shellVersion });
    });
  }

  function resolveConflict(keepLocal: boolean) {
    void queue(async () => {
      const current = device();
      if (!current?.conflict) return;
      const saved = current.conflict;
      await persist({
        ...current, state: keepLocal ? current.state : saved.state, revision: saved.revision,
        conflict: undefined, inFlight: undefined, pending: keepLocal ? crypto.randomUUID() : null,
      });
    }).then(() => { void synchronize(); }).catch(() => {});
  }

  onMount(() => {
    let releaseEditing: () => void = () => {};
    const unlisten = listenToDeviceClear(() => {
      setDevice(undefined);
      closed = true;
      setSignIn(true);
    });
    const onOnline = () => { void connect(); };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const start = async () => {
      const local = await getLineupDevice().catch(() => undefined);
      if (closed) return;
      if (local?.prepared) setDevice(local);
      if (!navigator.onLine && !local?.prepared) setNotice("Préparez Lineup en ligne sur cet appareil avant de l’utiliser sans réseau.");
      await connect();
      setReady(true);
    };
    if (navigator.locks) {
      void navigator.locks.request("derbynames-lineup-editor", { ifAvailable: true }, async (lock) => {
        if (!lock) {
          setNotice("Lineup est déjà ouvert dans un autre onglet.");
          setReady(true);
          return;
        }
        const held = new Promise<void>((resolve) => { releaseEditing = resolve; });
        await start();
        await held;
      });
    } else void start();
    onCleanup(() => {
      closed = true;
      releaseEditing();
      unlisten();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    });
  });

  return {
    device, notice, setNotice, ready, signIn, online, clubs, savedNotice, editWorkspace, editMatch, finish,
    resolveReport, connect, prepareShell, resolveConflict,
  };
}
