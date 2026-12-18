import { createEffect, createMemo, createSignal, For, Index, Show } from "solid-js";
import { positions, type Position } from "../account/positions";
import { assign, emptyLine, lineNameLimit, lineNames, roles, suggestions, type Line, type LineupState, type Player } from "./model";

export function playerLabel(player: Pick<Player, "rosterNumber" | "derbyName">) {
  return [player.rosterNumber && "#" + player.rosterNumber, player.derbyName].filter(Boolean).join(" ");
}

export function LineSummary(props: { line: Line; state: LineupState }) {
  return <dl class="grid gap-1">
    <For each={roles}>{(role) => {
      const player = () => props.state.players.find(({ id }) => props.line[role] === id);
      return <div class="grid grid-cols-[minmax(7rem,1fr)_2fr] items-baseline gap-2 py-1">
        <dt class="text-sm">{positions[role]}</dt>
        <dd class="min-w-0 break-words font-bold">
          {player() ? playerLabel(player()!) : "Libre"}
          <Show when={player()?.inPenaltyBox}><span class="ml-1 text-sm font-normal">· Penalty box</span></Show>
        </dd>
      </div>;
    }}</For>
  </dl>;
}

export function LineEditor(props: {
  state: LineupState;
  index: number;
  onChange: (edit: (state: LineupState) => LineupState) => void;
}) {
  const [picked, setPicked] = createSignal<Position>();
  const [name, setName] = createSignal(props.state.lineNames[props.index]);
  const editedLine = createMemo(() => ({ index: props.index, name: props.state.lineNames[props.index] }), undefined, {
    equals: (previous, next) => previous.index === next.index && previous.name === next.name,
  });
  createEffect(() => setName(editedLine().name));
  const playersById = createMemo(() => new Map(props.state.players.map((player) => [player.id, player])));
  const assignments = createMemo(() => {
    const byPlayer = new Map<string, { index: number; role: Position }[]>();
    props.state.lineups.forEach((line, index) => {
      for (const role of roles) {
        const id = line[role];
        if (!id) continue;
        const previous = byPlayer.get(id) ?? [];
        previous.push({ index, role });
        byPlayer.set(id, previous);
      }
    });
    return byPlayer;
  });

  function assignedElsewhere(id: string, role: Position) {
    const others = assignments().get(id)?.filter((assignment) =>
      assignment.index !== props.index || assignment.role !== role);
    if (!others?.length) return "";
    const locations = others.map((assignment) => {
      const location = props.state.lineNames[assignment.index] + " — " + positions[assignment.role];
      return assignment.index === props.index ? location + " (déplacer)" : location;
    });
    return "Déjà affecté (" + locations.join(", ") + ")";
  }

  function changeAssignment(role: Position, id: string | null) {
    const index = props.index;
    props.onChange((state) => assign(state, index, role, id));
  }

  return <div class="grid gap-3">
    <form class="flex flex-wrap items-end gap-2" onSubmit={(event) => {
      event.preventDefault();
      const index = props.index;
      const value = name().trim() || lineNames[index];
      setName(value);
      props.onChange((state) => ({ ...state, lineNames: state.lineNames.map((label, cursor) => cursor === index ? value : label) }));
    }}>
      <label class="grid min-w-0 flex-1 gap-1 font-bold">Nom de la ligne
        <input class="input min-w-0 bg-white" maxLength={lineNameLimit} value={name()}
          onInput={(event) => setName(event.currentTarget.value)} />
      </label>
      <button type="submit" class="btn min-h-11">Renommer</button>
    </form>
    <For each={roles}>{(role) => {
      const assigned = () => props.state.lineups[props.index][role];
      return <div class="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-1">
        <label class="col-span-2 font-bold" for={`line-${props.index}-${role}`}>{positions[role]}</label>
        <select class="input min-w-0 bg-white" id={`line-${props.index}-${role}`}
          aria-label={`${props.state.lineNames[props.index]} ${positions[role]}`}
          onChange={(event) => changeAssignment(role, event.currentTarget.value || null)}>
          <option value="" selected={!assigned()}>Libre</option>
          <For each={[...playersById().keys()]}>{(id) => {
            const label = () => {
              const player = playersById().get(id);
              if (!player) return "";
              return [playerLabel(player), assignedElsewhere(id, role), player.clubLabel, player.inPenaltyBox && "Penalty box"]
                .filter(Boolean).join(" · ");
            };
            return <option value={id} selected={assigned() === id} disabled={playersById().get(id)?.inPenaltyBox}>{label()}</option>;
          }}</For>
        </select>
        <button type="button" class="w-fit underline" aria-expanded={picked() === role}
          aria-label={"Suggestions " + positions[role]}
          onClick={() => setPicked(picked() === role ? undefined : role)}>Suggestions</button>
        <Show when={picked() === role}>
          <div class="col-span-2 flex flex-wrap gap-2 pt-1">
            <For each={suggestions(props.state, role, props.index)} fallback={<p>Aucun joueur disponible pour ce poste.</p>}>
              {({ player }) => <button type="button" class="btn" onClick={() => {
                changeAssignment(role, player.id);
                setPicked(undefined);
              }}>{playerLabel(player)}</button>}
            </For>
          </div>
        </Show>
      </div>;
    }}</For>
    <button type="button" class="w-fit underline" onClick={() => {
      const index = props.index;
      props.onChange((state) => ({ ...state, lineups: state.lineups.map((line, cursor) => cursor === index ? emptyLine() : line) }));
    }}>Vider {props.state.lineNames[props.index]}</button>
  </div>;
}

export function LineTabs(props: { names: string[]; selected: number; onSelect: (index: number) => void }) {
  return <div role="group" aria-label="Choisir la ligne" class="flex flex-wrap gap-2">
    <Index each={props.names}>{(name, index) =>
      <button type="button" class="btn aria-pressed:border-dn-500 aria-pressed:bg-dn-100 aria-pressed:text-dn-600"
        aria-pressed={props.selected === index} onClick={() => props.onSelect(index)}>{name()}</button>}
    </Index>
  </div>;
}
