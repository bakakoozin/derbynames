import { normalizeState, preparationOf, type DirectoryPlayer, type LineupPreparation } from "./model";
import { workspaceOf, type Workspace, type WorkspaceDocument } from "./workspace";
import { startMatch, type LocalMatch, type MatchReport, type MatchTotals } from "./match";

type PendingUpload = { mutationId: string; state: Workspace };
export type DeviceState = WorkspaceDocument & {
  owner: number;
  match?: LocalMatch;
  pendingReports?: MatchReport[];
  totals?: MatchTotals;
  results?: MatchReport[];
  conflictingReports?: string[];
  pending: string | null;
  inFlight?: PendingUpload;
  prepared: boolean;
  shellVersion?: number;
  catalog: DirectoryPlayer[];
  conflict?: WorkspaceDocument;
};

const dbName = "derbynames-lineup";
const storeName = "device";
const key = "lineup";
export const shellVersion = 4;
const shellCache = `derbynames-lineup-v${shellVersion}`;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Stockage local indisponible."));
  });
}

async function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const request = operation(tx.objectStore(storeName));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(new Error("Impossible d’enregistrer sur cet appareil."));
    });
  } finally { db.close(); }
}

export function getLineupDevice(): Promise<DeviceState | undefined> {
  type LegacyDevice = Omit<DeviceState, "state" | "inFlight" | "conflict"> & {
    state: Workspace | LineupPreparation;
    inFlight?: { mutationId: string; state: Workspace | LineupPreparation };
    conflict?: { revision: number; state: Workspace | LineupPreparation };
  };
  return transaction<LegacyDevice | undefined>("readonly", (store) => store.get(key)).then((stored) => {
    if (!stored) return undefined;
    const legacy = stored.state.version === 2 ? undefined : normalizeState(stored.state);
    const hasMatchState = legacy && (legacy.activeLineIndex !== 0 || legacy.players.some((player) =>
      player.inPenaltyBox || player.penaltyCount || player.fatigue !== "low"));
    return {
      ...stored, state: workspaceOf(stored.state, stored.owner),
      match: stored.match ? { ...stored.match, state: normalizeState(stored.match.state) }
        : legacy && hasMatchState ? { ...startMatch(preparationOf(legacy)), state: legacy } : undefined,
      inFlight: stored.inFlight?.state.version === 2
        ? { ...stored.inFlight, state: stored.inFlight.state } : undefined,
      conflict: stored.conflict && { ...stored.conflict, state: workspaceOf(stored.conflict.state, stored.owner) },
    };
  });
}

export function saveLineupDevice(value: DeviceState) {
  return transaction("readwrite", (store) => store.put(value, key));
}

export async function clearLineupDevice() {
  if ("indexedDB" in window) await transaction("readwrite", (store) => store.delete(key));
  if ("caches" in window) await Promise.all([shellCache, "derbynames-lineup-v3", "derbynames-lineup-v2"].map((cache) => caches.delete(cache)));
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(dbName);
    channel.postMessage("cleared");
    channel.close();
  }
}

export async function hasPendingLineup() {
  return Boolean(await getLineupDevice().then((value) => value?.pending || value?.match || value?.pendingReports?.length).catch(() => false));
}

export function listenToDeviceClear(callback: () => void) {
  if (!("BroadcastChannel" in window)) return () => {};
  const channel = new BroadcastChannel(dbName);
  channel.onmessage = (event) => { if (event.data === "cleared") callback(); };
  return () => channel.close();
}

export async function prepareLineupShell() {
  if (!("serviceWorker" in navigator) || !("caches" in window)) throw new Error("Le mode hors ligne est indisponible dans ce navigateur.");
  if (!navigator.serviceWorker.controller) {
    await Promise.race([
      new Promise<void>((resolve) => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true })),
      new Promise<void>((resolve) => setTimeout(resolve, 4000)),
    ]);
  }
  if (!navigator.serviceWorker.controller) throw new Error("Rechargez la page pour activer le mode hors ligne.");
  const cache = await caches.open(shellCache);
  const assets = [...document.querySelectorAll<HTMLScriptElement>("script[src]")].map((element) => element.src);
  assets.push(...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"], link[rel="modulepreload"]'), (element) => element.href));
  for (const resource of performance.getEntriesByType("resource") as PerformanceResourceTiming[]) {
    if (["script", "link", "css"].includes(resource.initiatorType)) assets.push(resource.name);
  }
  const allowed = [...new Set(assets)].filter((value) => {
    const url = new URL(value, location.origin);
    return url.origin === location.origin && /^\/(?:_build|assets|@|src|node_modules|_server)\b/.test(url.pathname);
  });
  if (!allowed.length) throw new Error("Les ressources de Lineup n’ont pas été trouvées.");
  await cache.addAll(["/lineup", ...allowed]);
  await navigator.storage?.persist?.().catch(() => false);
}
