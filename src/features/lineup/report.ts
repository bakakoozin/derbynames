import { roles } from "./model";
import { isMatchCount, playerJams, type MatchDetails, type PlayerResult } from "./match";
import { uuidPattern, validMatchDate } from "./workspace";

function invalid(): never { throw new Error("Détails de match invalides."); }

export function reportDetails(raw: unknown, penalties: number): MatchDetails | null {
  if (raw == null) return null;
  const input = raw as MatchDetails;
  if (typeof input.title !== "string" || !input.title.trim() || input.title.length > 120 ||
      (input.date !== "" && !validMatchDate(input.date)) || !isMatchCount(input.jams) ||
      !Array.isArray(input.players) || input.players.length > 200) return invalid();

  const ids = new Set<string>();
  const directoryIds = new Set<string>();
  const players = input.players.map((player): PlayerResult => {
    if (!player || typeof player.id !== "string" || !player.id || player.id.length > 100 || ids.has(player.id) ||
        (player.directoryId !== undefined && (typeof player.directoryId !== "string" || !uuidPattern.test(player.directoryId) || directoryIds.has(player.directoryId))) ||
        typeof player.derbyName !== "string" || !player.derbyName.trim() || player.derbyName.length > 255 ||
        typeof player.rosterNumber !== "string" || player.rosterNumber.length > 50 || !isMatchCount(player.penalties) ||
        !player.positions || roles.some((role) => !isMatchCount(player.positions[role])) || playerJams(player) > input.jams) return invalid();
    ids.add(player.id);
    if (player.directoryId) directoryIds.add(player.directoryId);
    return {
      id: player.id, ...(player.directoryId && { directoryId: player.directoryId }),
      derbyName: player.derbyName.trim(), rosterNumber: player.rosterNumber, penalties: player.penalties,
      positions: Object.fromEntries(roles.map((role) => [role, player.positions[role]])) as PlayerResult["positions"],
    };
  });
  if (players.reduce((total, player) => total + player.penalties, 0) > penalties ||
      roles.some((role) => players.reduce((total, player) => total + player.positions[role], 0) > input.jams)) return invalid();
  return { title: input.title.trim(), date: input.date, jams: input.jams, players };
}
