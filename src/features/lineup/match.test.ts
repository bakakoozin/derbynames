import assert from "node:assert/strict";
import test from "node:test";
import { assign, emptyState, makePlayer, preparationOf, withoutPlayers } from "./model";
import {
  advanceJam, finishJam, finishMatch, playerStatistics, previewJam, removeMatchPlayer, selectNextLine,
  setBenchSlot, setPenaltyRole, startJam, startMatch, togglePenaltyBox, updateMatch,
} from "./match";

test("la préparation garde les affectations et exclut tout état du match", () => {
  const player = { ...makePlayer("Jammer", "19"), fatigue: "high" as const, inPenaltyBox: true, penaltyCount: 3 };
  const state = assign({ ...emptyState(), players: [player], activeLineIndex: 2, selectedLineIndex: 2 }, 1, "jammer", player.id);
  const preparation = preparationOf(state);
  assert.equal(preparation.lineups[1].jammer, player.id);
  assert.equal(Object.hasOwn(preparation, "activeLineIndex"), false);
  assert.equal(Object.hasOwn(preparation.players[0], "fatigue"), false);
  assert.equal(Object.hasOwn(preparation.players[0], "inPenaltyBox"), false);
  assert.equal(Object.hasOwn(preparation.players[0], "penaltyCount"), false);
  const match = startMatch(preparation);
  assert.equal(match.state.activeLineIndex, 0);
  assert.equal(match.state.players[0].penaltyCount, 0);
  assert.equal(match.state.players[0].inPenaltyBox, false);
  assert.equal(match.state.players[0].fatigue, "low");
});

test("le bilan totalise les rotations et conserve les fautes d’une fiche retirée", () => {
  const player = makePlayer("Jammer", "19");
  const preparation = preparationOf({ ...emptyState(), players: [player] });
  let match = startMatch(preparation);
  match = updateMatch(match, { ...match.state, players: [{ ...player, penaltyCount: 2 }] });
  match = updateMatch(match, { ...match.state, activeLineIndex: 1 });
  match = updateMatch(match, withoutPlayers(match.state, new Set([player.id])));
  assert.deepEqual({ ...finishMatch(match), finishedAt: undefined }, {
    id: match.id, rotations: 1, penalties: 2, finishedAt: undefined,
  });
  assert.equal(preparation.players.length, 1);
});

test("chaque jam compte la ligne figée au départ, même sans rotation", () => {
  const jammer = makePlayer("Jammer", "19");
  const pivot = makePlayer("Pivot", "42");
  let state = { ...emptyState(), players: [jammer, pivot] };
  state = assign(state, 0, "jammer", jammer.id);
  state = assign(state, 0, "pivot", pivot.id);
  let match = startMatch(preparationOf(state), { id: crypto.randomUUID(), title: "Test", date: "2026-12-17" });
  assert.equal(startJam(match), match);
  match = startJam(selectNextLine(match, 0));
  match = updateMatch(match, assign(match.state, 0, "pivot", null));
  match = finishJam(match);
  match = finishJam(match);
  match = finishJam(startJam(match));
  const result = finishMatch(match);
  assert.equal(result.rotations, 0);
  assert.equal(result.details?.jams, 2);
  assert.equal(result.details?.players[0].positions.jammer, 2);
  assert.equal(result.details?.players[1].positions.pivot, 1);
});

test("enchaîne une seule fois les deux jams et prépare la prochaine ligne non vide", () => {
  const jammer = makePlayer("A", "19");
  const pivot = makePlayer("B", "42");
  let state = { ...emptyState(), players: [jammer, pivot] };
  state = assign(state, 0, "jammer", jammer.id);
  state = assign(state, 2, "pivot", pivot.id);
  let match = startMatch(preparationOf(state), { id: crypto.randomUUID(), title: "Test", date: "2026-12-17" });
  match = startJam(selectNextLine(match, 2));
  assert.equal(match.state.activeLineIndex, 2);
  assert.equal(match.nextLine?.index, 0);
  assert.equal(advanceJam(selectNextLine(match, 1), 0).details?.jams, 0);
  match = advanceJam(match, 0);
  assert.equal(match.details?.jams, 1);
  assert.equal(match.state.activeLineIndex, 0);
  assert.equal(match.jam?.jammer, jammer.id);
  assert.equal(advanceJam(match, 0), match);
  const result = finishMatch(finishJam(match));
  assert.equal(result.details?.jams, 2);
  assert.equal(result.details?.players[0].positions.jammer, 1);
  assert.equal(result.details?.players[1].positions.pivot, 1);
});

test("réserve les places en box et permet de changer de bloqueur au banc pour un jam", () => {
  const players = Array.from({ length: 10 }, (_, index) => makePlayer("Derby " + index, String(index)));
  const [jammer, pivot, blocker, inside, outside, nextJammer, nextPivot, nextBlocker, nextInside, nextOutside] = players;
  const state = { ...emptyState(), players };
  state.lineups[0] = { jammer: jammer.id, pivot: pivot.id, blocker: blocker.id, frontInside: inside.id, frontOutside: outside.id };
  state.lineups[1] = { jammer: nextJammer.id, pivot: nextPivot.id, blocker: nextBlocker.id, frontInside: nextInside.id, frontOutside: nextOutside.id };
  let match = startMatch(preparationOf(state), { id: crypto.randomUUID(), title: "Test", date: "2026-12-17" });
  match = startJam(selectNextLine(match, 0));
  for (const { id } of [jammer, pivot, blocker, outside]) match = togglePenaltyBox(match, id);
  assert.deepEqual(Object.fromEntries(previewJam(match)!.benched), {
    jammer: nextJammer.id, pivot: nextPivot.id, blocker: nextBlocker.id, frontOutside: nextOutside.id,
  });
  match = setBenchSlot(match, blocker.id, "frontInside");
  const preview = previewJam(match)!;
  assert.equal(preview.benched.get("frontInside"), nextInside.id);
  assert.equal(preview.participants.blocker, nextBlocker.id);
  assert.equal(preview.participants.frontInside, blocker.id);
  assert.equal(preview.participants.frontOutside, outside.id);
  match = updateMatch(match, { ...match.state, players: match.state.players.map((player) =>
    player.id === pivot.id ? { ...player, penaltyCount: 6 } : player) });
  match = removeMatchPlayer(match, pivot.id);
  assert.equal(previewJam(match)?.reserved.get("pivot"), pivot.id);
  assert.equal(previewJam(match)?.participants.pivot, null);
  match = advanceJam(match, 0);
  assert.deepEqual(match.nextLine?.bench, {});
  match = togglePenaltyBox(match, pivot.id);
  assert.equal(previewJam(match)?.reserved.has("pivot"), false);
  const result = finishMatch(finishJam(match));
  assert.equal(result.penalties, 6);
  assert.equal(result.details?.players.find(({ id }) => id === pivot.id)?.positions.pivot, 1);
  assert.equal(result.details?.players.find(({ id }) => id === nextInside.id)?.positions.frontInside, 0);
  assert.equal(result.details?.players.find(({ id }) => id === nextBlocker.id)?.positions.blocker, 1);
});

test("signale une box au poste inconnu avant de démarrer et utilise la place déjà libre", () => {
  const jammer = makePlayer("J", "19");
  const blocker = makePlayer("B", "42");
  const reserve = makePlayer("R", "12");
  const state = { ...emptyState(), players: [jammer, blocker, reserve] };
  state.lineups[0] = { ...state.lineups[0], jammer: jammer.id, blocker: blocker.id, frontInside: reserve.id };
  let match = startMatch(preparationOf(state), { id: crypto.randomUUID(), title: "Test", date: "2026-12-17" });
  match = selectNextLine(togglePenaltyBox(match, reserve.id), 0);
  assert.match(previewJam(match)!.reason, /Précisez le poste/);
  assert.equal(startJam(match), match);
  match = setPenaltyRole(match, reserve.id, "blocker");
  assert.equal(previewJam(match)?.reserved.get("frontInside"), reserve.id);
  assert.equal(previewJam(match)?.benched.size, 0);
  assert.equal(startJam(match).jam?.blocker, blocker.id);
});

test("les moyennes utilisent le nombre de jams des matchs où le joueur était sélectionné", () => {
  const player = makePlayer("Jammer", "19");
  const state = assign({ ...emptyState(), players: [player] }, 0, "jammer", player.id);
  function report(total: number, played: number, penalties: number) {
    const match = startMatch(preparationOf(state), { id: crypto.randomUUID(), title: "Test", date: "2026-12-17" });
    const details = match.details!;
    return { ...finishMatch(match), penalties, details: {
      ...details, jams: total, players: [{ ...details.players[0], penalties, positions: { ...details.players[0].positions, jammer: played } }],
    } };
  }
  const stats = playerStatistics([report(10, 5, 1), report(30, 6, 3), report(0, 0, 2)], player.id);
  assert.equal(stats.matches, 3);
  assert.equal(stats.trackedMatches, 2);
  assert.equal(stats.penaltiesPerMatch, 2);
  assert.equal(stats.jamsPerMatch, 5.5);
  assert.equal(stats.jamsPerTen, 2.75);
  assert.equal(stats.positions.jammer, 11);
});
