import assert from "node:assert/strict";
import test from "node:test";
import { assign, emptyState, makePlayer, normalizeState, rotation, suggestions, withoutPlayers } from "./model";
import { draftPreparation, emptyWorkspace, importWorkspace, newDraft, workspaceOf } from "./workspace";

test("importe une ancienne composition et convertit ses affinités numériques", () => {
  const state = normalizeState({
    players: [{ id: "p1", derbyName: "  Derby  ", number: "01", positionAffinity: { jammer: 3 } }],
    lineup: { jammer: "p1", pivot: "p1", blocker: "missing" },
  });
  assert.equal(state.players[0].rosterNumber, "01");
  assert.equal(state.players[0].positionAffinity.jammer, "specialist");
  assert.equal(state.lineups[0].jammer, "p1");
  assert.equal(state.lineups[0].pivot, null);
  assert.equal(state.lineups[0].blocker, null);
  assert.equal(state.lineups.length, 3);
  assert.deepEqual(state.lineNames, ["Alpha", "Bravo", "Charlie"]);
});

test("conserve les noms des lignes lors de la préparation et de l’import", () => {
  const { lineNames: _oldNames, ...oldDraft } = newDraft("Match", "2026-12-17");
  const workspace = workspaceOf({ ...emptyWorkspace(), drafts: [oldDraft] }, 42);
  assert.deepEqual(workspace.drafts[0].lineNames, ["Alpha", "Bravo", "Charlie"]);

  const value = { ...workspace, drafts: [{ ...workspace.drafts[0], lineNames: ["  Comètes  ", " ", "Orages"] }] };
  const imported = importWorkspace(emptyWorkspace(), value);
  assert.deepEqual(draftPreparation(imported, imported.drafts[0]).lineNames, ["Comètes", "Bravo", "Orages"]);
});

test("écarte les joueurs déjà affectés ou en PB et utilise les préférences", () => {
  const state = emptyState();
  const pivot = makePlayer("Pivot", "1");
  const preferred = makePlayer("Preferred", "2");
  const tired = { ...makePlayer("Tired", "3"), fatigue: "high" as const };
  const inPB = { ...makePlayer("PB", "4"), inPenaltyBox: true };
  preferred.compatibility.preferred.push(pivot.id);
  state.players.push(pivot, preferred, tired, inPB);
  const onTrack = assign(state, 1, "pivot", pivot.id);
  assert.deepEqual(suggestions(onTrack, "jammer", 1).map(({ player }) => player.id), [preferred.id, tired.id]);
  assert.deepEqual(rotation({ ...onTrack, activeLineIndex: 2 }), [2, 0, 1]);
  const removed = withoutPlayers(onTrack, new Set([pivot.id]));
  assert.equal(removed.lineups[1].pivot, null);
  assert.deepEqual(removed.players[0].compatibility.preferred, []);
});

test("rejette un import portant des identifiants en double", () => {
  const player = makePlayer("Derby", "");
  assert.throws(() => normalizeState({ ...emptyState(), players: [player, player] }), /double/);
});
