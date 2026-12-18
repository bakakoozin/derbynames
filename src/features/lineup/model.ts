import { isPosition, positions, type Position } from "../account/positions";

export const roles = Object.keys(positions) as Position[];
export const shortRoles: Record<Position, string> = { jammer: "JAM", pivot: "PIV", blocker: "FRT", frontInside: "INT", frontOutside: "EXT" };
export const lineNames = ["Alpha", "Bravo", "Charlie"];
export const lineNameLimit = 40;
export const fatigueLabels = { low: "En forme", medium: "Fatigué·e", high: "À reposer" } as const;
export const affinityLabels = { normal: "Possible", preferred: "Préféré", specialist: "Spécialiste" } as const;
type Fatigue = keyof typeof fatigueLabels;
type Affinity = keyof typeof affinityLabels;

export type Player = {
  id: string;
  directoryId?: string;
  clubLabel?: string;
  derbyName: string;
  rosterNumber: string;
  fatigue: Fatigue;
  inPenaltyBox: boolean;
  penaltyCount: number;
  positionAffinity: Record<Position, Affinity>;
  compatibility: { preferred: string[]; avoided: string[] };
};
export type DirectoryPlayer = { id: string; derbyName: string; rosterNumber: string; clubId: string | null; clubName?: string | null; parentClubName?: string | null; position: Position | null };
export type Line = Record<Position, string | null>;
export type LineupState = {
  version: 1;
  players: Player[];
  lineups: Line[];
  lineNames: string[];
  activeLineIndex: number;
  selectedLineIndex: number;
  selectedSlot: Position;
};
export type LineupPreparation = {
  version: 1;
  players: Omit<Player, "fatigue" | "inPenaltyBox" | "penaltyCount">[];
  lineups: Line[];
  lineNames: string[];
};
export type LineupDocument = { revision: number; state: LineupPreparation };

const object = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const field = (value: unknown, maximum: number) => typeof value === "string" ? value.trim().slice(0, maximum) : "";
const makeRoleRecord = <T>(value: (role: Position) => T) => Object.fromEntries(roles.map((role) => [role, value(role)])) as Record<Position, T>;
const lineIndex = (value: unknown, fallback: number) => Number.isInteger(value) && Number(value) >= 0 && Number(value) < 3 ? Number(value) : fallback;
const belongs = (value: unknown, values: object): value is string => typeof value === "string" && Object.hasOwn(values, value);
const affiliations = (value: unknown, id: string, ids: Set<string>) => Array.isArray(value)
  ? [...new Set<string>(value.filter((item) => typeof item === "string" && item !== id && ids.has(item)))]
  : [];

export const emptyLine = () => makeRoleRecord(() => null);
export const emptyState = (): LineupState => ({
  version: 1, players: [], lineups: lineNames.map(emptyLine), lineNames: [...lineNames],
  activeLineIndex: 0, selectedLineIndex: 1, selectedSlot: "jammer",
});

export function normalizeState(input: unknown): LineupState {
  const source = object(input);
  if (!Array.isArray(source.players) || source.players.length > 200 ||
      (!Array.isArray(source.lineups) && !source.lineup) || (source.version !== undefined && source.version !== 1)) {
    throw new Error("Composition Lineup invalide ou version non prise en charge.");
  }
  const ids = new Set<string>();
  const directoryIds = new Set<string>();
  const players = source.players.map((raw): Player => {
    const player = object(raw);
    const id = field(player.id, 100);
    const derbyName = field(player.derbyName, 255);
    const directoryId = field(player.directoryId, 36) || undefined;
    if (!id || !derbyName || ids.has(id) || (directoryId && directoryIds.has(directoryId))) {
      throw new Error("La composition contient une fiche vide ou en double.");
    }
    ids.add(id);
    if (directoryId) directoryIds.add(directoryId);
    const affinity = object(player.positionAffinity);
    return {
      id, directoryId, clubLabel: field(player.clubLabel, 520) || undefined, derbyName, rosterNumber: field(player.rosterNumber ?? player.number, 50),
      fatigue: belongs(player.fatigue, fatigueLabels) ? player.fatigue as Fatigue : "low",
      inPenaltyBox: player.inPenaltyBox === true, penaltyCount: Math.max(0, Math.min(99, Math.trunc(Number(player.penaltyCount) || 0))),
      positionAffinity: makeRoleRecord((role) => {
        const value = affinity[role];
        if (belongs(value, affinityLabels)) return value as Affinity;
        if (typeof value === "number" && value >= 3) return "specialist";
        return typeof value === "number" && value >= 2 ? "preferred" : "normal";
      }),
      compatibility: { preferred: [], avoided: [] },
    };
  });

  players.forEach((player, index) => {
    const preferences = object(object((source.players as unknown[])[index]).compatibility);
    const avoided = affiliations(preferences.avoided, player.id, ids);
    player.compatibility = {
      preferred: affiliations(preferences.preferred, player.id, ids).filter((id) => !avoided.includes(id)), avoided,
    };
  });

  const previous = Array.isArray(source.lineups) ? source.lineups : [source.lineup];
  const names = Array.isArray(source.lineNames) ? source.lineNames : [];
  return {
    version: 1, players,
    lineNames: lineNames.map((name, index) => field(names[index], lineNameLimit) || name),
    lineups: lineNames.map((_, index) => {
      const row = object(previous[index]);
      const assigned = new Set<string>();
      return makeRoleRecord((role) => {
        const id = row[role];
        if (typeof id !== "string" || !ids.has(id) || assigned.has(id)) return null;
        assigned.add(id);
        return id;
      });
    }),
    activeLineIndex: lineIndex(source.activeLineIndex, 0), selectedLineIndex: lineIndex(source.selectedLineIndex, 1),
    selectedSlot: isPosition(source.selectedSlot) ? source.selectedSlot : "jammer",
  };
}

export function makePlayer(name: string, roster: string, directory?: DirectoryPlayer): Player {
  return {
    id: crypto.randomUUID(), directoryId: directory?.id,
    clubLabel: [directory?.parentClubName, directory?.clubName].filter(Boolean).join(" › ") || undefined,
    derbyName: name.trim(), rosterNumber: roster.trim(),
    fatigue: "low", inPenaltyBox: false, penaltyCount: 0,
    positionAffinity: makeRoleRecord((role) => directory?.position === role ? "preferred" : "normal"),
    compatibility: { preferred: [], avoided: [] },
  };
}

export function assign(state: LineupState, index: number, role: Position, id: string | null): LineupState {
  return { ...state, lineups: state.lineups.map((line, cursor) => index === cursor
    ? makeRoleRecord((slot) => slot === role ? id : line[slot] === id ? null : line[slot]) : line) };
}

export function withoutPlayers(state: LineupState, remove: Set<string>): LineupState {
  return {
    ...state,
    players: state.players.filter((player) => !remove.has(player.id)).map((player) => ({
      ...player, compatibility: {
        preferred: player.compatibility.preferred.filter((id) => !remove.has(id)),
        avoided: player.compatibility.avoided.filter((id) => !remove.has(id)),
      },
    })),
    lineups: state.lineups.map((line) => makeRoleRecord((role) => {
      const id = line[role];
      return id && remove.has(id) ? null : id;
    })),
  };
}

export function suggestions(state: LineupState, role: Position, lineIndex: number) {
  const affinity = { normal: 3, preferred: 6, specialist: 9 };
  const fatigue = { low: 4, medium: 1, high: -4 };
  const assigned = state.players.filter((player) => Object.values(state.lineups[lineIndex]).includes(player.id));
  return state.players.filter((player) => !player.inPenaltyBox && !assigned.includes(player)).map((player) => {
    const compatibility = assigned.reduce((score, teammate) => {
      if (player.compatibility.avoided.includes(teammate.id) || teammate.compatibility.avoided.includes(player.id)) return score - 5;
      if (player.compatibility.preferred.includes(teammate.id) || teammate.compatibility.preferred.includes(player.id)) return score + 3;
      return score;
    }, 0);
    return { player, score: affinity[player.positionAffinity[role]] + fatigue[player.fatigue] + compatibility - Math.max(player.penaltyCount - 3, 0) * 2 };
  }).sort((a, b) => b.score - a.score).slice(0, 4);
}

export function rotation(state: LineupState) {
  return [0, 1, 2].map((offset) => (state.activeLineIndex + offset) % 3);
}

/** Only the reusable roster, affinities and planned lines belong to the shared preparation. */
export function preparationOf(input: unknown): LineupPreparation {
  const { players, lineups, lineNames } = normalizeState(input);
  return {
    version: 1,
    players: players.map(({ fatigue: _fatigue, inPenaltyBox: _inPenaltyBox, penaltyCount: _penaltyCount, ...player }) => player),
    lineups, lineNames,
  };
}
