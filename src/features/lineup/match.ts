import { normalizeState, roles, withoutPlayers, type Line, type LineupState, type LineupPreparation } from "./model";
import type { Position } from "../account/positions";

export type MatchIdentity = { id: string; title: string; date: string };
export type PlayerResult = {
  id: string;
  directoryId?: string;
  derbyName: string;
  rosterNumber: string;
  penalties: number;
  positions: Record<Position, number>;
};
export type MatchDetails = { title: string; date: string; jams: number; players: PlayerResult[] };
type BoxEntry = { id: string; role: Position | null; derbyName: string; rosterNumber: string };
type JamSelection = { index: number; bench: Partial<Record<string, Position>> };
export type LocalMatch = {
  id: string;
  state: LineupState;
  rotations: number;
  retiredPenalties: number;
  details?: MatchDetails;
  jam?: Line;
  lastJam?: Line;
  nextLine?: JamSelection;
  penaltyBox?: BoxEntry[];
};
export type MatchReport = { id: string; finishedAt: string; rotations: number; penalties: number; details?: MatchDetails | null };
export type MatchTotals = { matches: number; rotations: number; penalties: number };
const counts = () => Object.fromEntries(roles.map((role) => [role, 0])) as Record<Position, number>;

export function startMatch(preparation: LineupPreparation, identity?: MatchIdentity): LocalMatch {
  const state = normalizeState(preparation);
  const base = { id: identity?.id ?? crypto.randomUUID(), state, rotations: 0, retiredPenalties: 0 };
  if (!identity) return base;
  const first = state.lineups.findIndex((line) => Object.values(line).some(Boolean));
  return {
    ...base, state: { ...state, activeLineIndex: Math.max(first, 0) },
    details: {
      title: identity.title, date: identity.date, jams: 0,
      players: state.players.map(({ id, directoryId, derbyName, rosterNumber }) => (
        { id, directoryId, derbyName, rosterNumber, penalties: 0, positions: counts() }
      )),
    },
  };
}

export function updateMatch(match: LocalMatch, state: LineupState): LocalMatch {
  const stillPlaying = new Set(state.players.map((player) => player.id));
  const retiredPenalties = match.state.players.reduce((sum, player) =>
    sum + (stillPlaying.has(player.id) ? 0 : player.penaltyCount), match.retiredPenalties);
  const penalties = new Map(state.players.map((player) => [player.id, player.penaltyCount]));
  return {
    ...match, state, retiredPenalties,
    details: match.details && {
      ...match.details, players: match.details.players.map((player) => ({ ...player, penalties: penalties.get(player.id) ?? player.penalties })),
    },
    rotations: match.rotations + Number(match.state.activeLineIndex !== state.activeLineIndex),
  };
}

export const blockerSlots: Position[] = roles.filter((role) => role !== "jammer" && role !== "pivot");

function boxEntry(match: LocalMatch, { id, derbyName, rosterNumber }: LineupState["players"][number]): BoxEntry {
  const line = match.jam ?? match.lastJam ?? (!match.details ? match.state.lineups[match.state.activeLineIndex] : undefined);
  return { id, derbyName, rosterNumber, role: roles.find((role) => line?.[role] === id) ?? null };
}

export function penaltyBoxOf(match: LocalMatch): BoxEntry[] {
  return match.penaltyBox ?? match.state.players.filter((player) => player.inPenaltyBox).map((player) => boxEntry(match, player));
}

export function togglePenaltyBox(match: LocalMatch, id: string): LocalMatch {
  const box = penaltyBoxOf(match);
  const leaving = box.some((entry) => entry.id === id);
  const player = match.state.players.find((player) => player.id === id);
  if (!leaving && !player) return match;
  const penaltyBox = player && !leaving ? [...box, boxEntry(match, player)] : box.filter((entry) => entry.id !== id);
  const updated = {
    ...updateMatch(match, { ...match.state, players: match.state.players.map((player) =>
      player.id === id ? { ...player, inPenaltyBox: !leaving } : player) }),
    penaltyBox,
  };
  if (!leaving || !updated.nextLine?.bench[id]) return updated;
  const bench = { ...updated.nextLine.bench };
  delete bench[id];
  return { ...updated, nextLine: { ...updated.nextLine, bench } };
}

export function setPenaltyRole(match: LocalMatch, id: string, role: Position | null): LocalMatch {
  return { ...match, penaltyBox: penaltyBoxOf(match).map((entry) => entry.id === id ? { ...entry, role } : entry) };
}

export function removeMatchPlayer(match: LocalMatch, id: string): LocalMatch {
  return updateMatch({ ...match, penaltyBox: penaltyBoxOf(match) }, withoutPlayers(match.state, new Set([id])));
}

export function selectNextLine(match: LocalMatch, index: number): LocalMatch {
  if (!match.state.lineups[index] || match.nextLine?.index === index) return match;
  return { ...match, nextLine: { index, bench: {} } };
}

export function setBenchSlot(match: LocalMatch, id: string, slot: Position | null): LocalMatch {
  const { nextLine } = match;
  if (!nextLine || !penaltyBoxOf(match).some((entry) => entry.id === id && entry.role && blockerSlots.includes(entry.role))) return match;
  const bench = { ...nextLine.bench };
  if (slot && blockerSlots.includes(slot)) {
    for (const other of Object.keys(bench)) {
      if (bench[other] === slot) delete bench[other];
    }
    bench[id] = slot;
  } else delete bench[id];
  return { ...match, nextLine: { ...nextLine, bench } };
}

export function previewJam(match: LocalMatch) {
  const planned = match.nextLine && match.state.lineups[match.nextLine.index];
  if (!planned) return undefined;

  const box = penaltyBoxOf(match);
  const boxedIds = new Set(box.map(({ id }) => id));
  const participants = { ...planned };
  const reserved = new Map<Position, string>();
  for (const role of roles) {
    const id = participants[role];
    if (id && boxedIds.has(id)) participants[role] = null;
  }

  for (const { id, role } of box) {
    if ((role === "jammer" || role === "pivot") && !reserved.has(role)) reserved.set(role, id);
  }
  const blockers = box.filter((entry) => entry.role && blockerSlots.includes(entry.role));
  for (const { id } of blockers) {
    const chosen = match.nextLine?.bench[id];
    if (chosen && blockerSlots.includes(chosen) && !reserved.has(chosen)) reserved.set(chosen, id);
  }
  for (const { id, role } of blockers) {
    if ([...reserved.values()].includes(id)) continue;
    const available = blockerSlots.filter((slot) => !reserved.has(slot));
    const preferred = role && available.includes(role) ? role : undefined;
    const slot = available.find((slot) => planned[slot] === id) ?? preferred
      ?? available.find((candidate) => !participants[candidate]) ?? available[0];
    if (slot) reserved.set(slot, id);
  }

  const benched = new Map<Position, string>();
  const roster = new Set(match.state.players.map(({ id }) => id));
  const onTrack = roles.some((role) => !reserved.has(role) && participants[role]);
  for (const [role, id] of reserved) {
    const benchedId = participants[role];
    if (benchedId) benched.set(role, benchedId);
    participants[role] = roster.has(id) ? id : null;
  }

  const reason = box.some(({ role }) => !role) ? "Précisez le poste des personnes en penalty box."
    : reserved.size < box.length ? "Vérifiez les postes indiqués en penalty box."
      : !onTrack ? "Affectez au moins une personne disponible pour partir sur la piste." : "";
  return { participants, reserved, benched, reason };
}

function beginJam(match: LocalMatch, index: number, participants: Line): LocalMatch {
  const next = match.state.lineups.map((_, offset) => (index + offset + 1) % match.state.lineups.length)
    .find((candidate) => Object.values(match.state.lineups[candidate]).some(Boolean)) ?? index;
  return {
    ...updateMatch(match, { ...match.state, activeLineIndex: index }),
    penaltyBox: penaltyBoxOf(match), jam: participants, nextLine: { index: next, bench: {} },
  };
}

export function startJam(match: LocalMatch): LocalMatch {
  if (!match.details || match.jam || !match.nextLine) return match;
  const preview = previewJam(match);
  return preview && !preview.reason ? beginJam(match, match.nextLine.index, preview.participants) : match;
}

export function advanceJam(match: LocalMatch, completed: number): LocalMatch {
  if (!match.jam || match.details?.jams !== completed || !match.nextLine) return match;
  const preview = previewJam(match);
  return preview && !preview.reason ? beginJam(finishJam(match), match.nextLine.index, preview.participants) : match;
}

export function finishJam(match: LocalMatch): LocalMatch {
  const { jam, details } = match;
  if (!jam || !details) return match;
  return {
    ...match, jam: undefined, lastJam: jam, penaltyBox: penaltyBoxOf(match),
    details: {
      ...details, jams: details.jams + 1,
      players: details.players.map((player) => {
        const role = roles.find((role) => jam[role] === player.id);
        return role ? { ...player, positions: { ...player.positions, [role]: player.positions[role] + 1 } } : player;
      }),
    },
  };
}

export function finishMatch(match: LocalMatch): MatchReport {
  return {
    id: match.id, finishedAt: new Date().toISOString(), rotations: match.rotations,
    penalties: match.state.players.reduce((sum, player) => sum + player.penaltyCount, match.retiredPenalties),
    ...(match.details && { details: match.details }),
  };
}

export function isMatchCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1_000_000;
}

export function playerJams(player: PlayerResult) {
  return roles.reduce((total, role) => total + player.positions[role], 0);
}

export function playerStatistics(reports: MatchReport[], id: string) {
  let matches = 0;
  let penalties = 0;
  let trackedMatches = 0;
  let teamJams = 0;
  let jams = 0;
  const positions = counts();
  for (const { details } of reports) {
    const player = details?.players.find((player) => (player.directoryId ?? player.id) === id);
    if (!player || !details) continue;
    matches++;
    penalties += player.penalties;
    if (!details.jams) continue;
    trackedMatches++;
    teamJams += details.jams;
    jams += playerJams(player);
    for (const role of roles) positions[role] += player.positions[role];
  }
  return {
    matches, trackedMatches, jams, positions,
    penaltiesPerMatch: matches ? penalties / matches : null,
    jamsPerMatch: trackedMatches ? jams / trackedMatches : null,
    jamsPerTen: teamJams ? 10 * jams / teamJams : null,
  };
}
