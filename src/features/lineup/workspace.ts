import { emptyState, preparationOf, type Line, type LineupPreparation } from "./model";

export type SavedPlayer = LineupPreparation["players"][number];
export type Draft = {
  id: string;
  title: string;
  date: string;
  playerIds: string[];
  lineups: Line[];
  lineNames: string[];
  step: number;
};
export type Workspace = { version: 2; players: SavedPlayer[]; drafts: Draft[] };
export type WorkspaceDocument = { revision: number; state: Workspace };
export const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
export const emptyWorkspace = (): Workspace => ({ version: 2, players: [], drafts: [] });
export function newDraft(title: string, date: string, id: string = crypto.randomUUID()): Draft {
  const { lineups, lineNames } = emptyState();
  return { id, title, date, playerIds: [], lineups, lineNames, step: 0 };
}

export function localDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function validMatchDate(date: unknown): date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date);
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === date;
}

export function draftPreparation(workspace: Workspace, draft: Draft): LineupPreparation {
  const ids = new Set(draft.playerIds);
  return preparationOf({ players: workspace.players.filter((player) => ids.has(player.id)), lineups: draft.lineups, lineNames: draft.lineNames });
}

export function workspaceOf(input: unknown, owner: number): Workspace {
  const source = input as Partial<Workspace> | null;
  if (source?.version !== 2) {
    const preparation = preparationOf(input ?? emptyState());
    if (!preparation.players.length) return emptyWorkspace();
    const id = "00000000-0000-4000-8000-" + owner.toString(16).padStart(12, "0");
    return {
      version: 2, players: preparation.players,
      drafts: [{ ...newDraft("Composition existante", "", id), playerIds: preparation.players.map(({ id }) => id),
        lineups: preparation.lineups, lineNames: preparation.lineNames, step: 3 }],
    };
  }
  if (!Array.isArray(source.drafts)) throw new Error("Liste de matchs Lineup invalide.");
  const players = preparationOf({ players: source.players, lineups: [] }).players;
  const ids = new Set<string>();
  const playerIds = new Set(players.map(({ id }) => id));
  const workspace = { version: 2 as const, players, drafts: [] as Draft[] };

  workspace.drafts = source.drafts.map((draft) => {
    if (!draft || typeof draft.id !== "string" || !uuidPattern.test(draft.id) || ids.has(draft.id) ||
        typeof draft.title !== "string" || !draft.title.trim() || draft.title.length > 120 ||
        (draft.date !== "" && !validMatchDate(draft.date)) || !Array.isArray(draft.playerIds) || !Array.isArray(draft.lineups)) {
      throw new Error("Brouillon de match invalide ou en double.");
    }
    ids.add(draft.id);
    const clean = {
      id: draft.id, title: draft.title.trim(), date: draft.date,
      playerIds: [...new Set(draft.playerIds.filter((id) => playerIds.has(id)))],
      lineups: draft.lineups,
      lineNames: draft.lineNames,
      step: Number.isInteger(draft.step) && draft.step >= 0 && draft.step <= 3 ? draft.step : 0,
    };
    const { lineups, lineNames } = draftPreparation(workspace, clean);
    return { ...clean, lineups, lineNames };
  });
  return workspace;
}

export function cleanWorkspace(workspace: Workspace, removed: Set<string>) {
  return workspaceOf({ ...workspace, players: workspace.players.filter(({ directoryId }) => !directoryId || !removed.has(directoryId)) }, 0);
}

export function importWorkspace(workspace: Workspace, input: unknown): Workspace {
  const imported = workspaceOf(input, 0);
  const known = new Map(workspace.players.map((player) => [player.directoryId ?? player.id, player.id]));
  const remap = new Map<string, string>();
  const additions: SavedPlayer[] = [];
  for (const player of imported.players) {
    const key = player.directoryId ?? player.id;
    const existing = known.get(key);
    const id = existing ?? crypto.randomUUID();
    remap.set(player.id, id);
    if (!existing) additions.push({ ...player, id });
  }
  const lookup = (id: string) => remap.get(id) ?? id;
  for (const player of additions) {
    player.compatibility = {
      preferred: player.compatibility.preferred.map(lookup), avoided: player.compatibility.avoided.map(lookup),
    };
  }
  const drafts = imported.drafts.map((draft) => ({
    ...draft, id: crypto.randomUUID(), title: draft.title === "Composition existante" ? "Composition importée" : draft.title,
    playerIds: draft.playerIds.map(lookup), lineups: draft.lineups.map((line) => Object.fromEntries(Object.entries(line).map(([role, id]) => [role, id ? lookup(id) : null])) as Line),
  }));
  return workspaceOf({ version: 2, players: [...workspace.players, ...additions], drafts: [...workspace.drafts, ...drafts] }, 0);
}
