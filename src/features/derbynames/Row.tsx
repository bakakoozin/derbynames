import { createUniqueId, Show, type JSX } from "solid-js";

export type DerbynameRowEntry = {
  derbyname: string;
  derbyType: string;
  numRoster: string | null;
  clubName?: string | null;
  parentClubName?: string | null;
};

const typeLabels: Record<string, string> = { player: "Joueur·euse", referee: "Arbitre", coach: "Coach" };

function RefereeJerseyIcon(props: { decorative?: boolean }) {
  const id = createUniqueId();
  const shirtPath = "M12 2.5C11 3.5 9.5 4.2 8.5 4.6L3 6.5L4.5 10.5L7 9.5L7 21L17 21L17 9.5L19.5 10.5L21 6.5L15.5 4.6C14.5 4.2 13 3.5 12 2.5Z";
  return (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" class="mx-auto size-6" role="img" aria-label="Arbitre" aria-hidden={props.decorative || undefined}>
      <defs>
        <clipPath id={id}><path d={shirtPath} /></clipPath>
      </defs>
      <rect x="0" y="0" width="24" height="24" fill="currentColor" clip-path={`url(#${id})`} opacity="0.25" />
      <rect x="7" y="0" width="3" height="24" fill="currentColor" clip-path={`url(#${id})`} />
      <rect x="14" y="0" width="3" height="24" fill="currentColor" clip-path={`url(#${id})`} />
      <path d={shirtPath} stroke="currentColor" stroke-width="1" stroke-linejoin="round" />
    </svg>
  );
}

export function DerbynameRow(props: {
  entry: DerbynameRowEntry;
  showType?: boolean;
  selection?: JSX.Element;
  action?: JSX.Element;
}) {
  return <li class="p-2 odd:bg-[rgba(0,0,0,0.05)] flex gap-3 items-center">
    {props.selection}
    <div class="bg-dn-500 text-dn-100 p-2 w-14 shrink-0 text-center flex items-center justify-center sm:w-24 sm:p-3">
      <Show when={props.entry.derbyType === "referee"} fallback={<span>{props.entry.numRoster}</span>}>
        <RefereeJerseyIcon decorative={props.showType} />
      </Show>
    </div>
    <div class="flex min-w-0 flex-1 flex-wrap justify-between items-center gap-1">
      <div class="font-display text-dn-600 min-w-0 truncate text-left">
        {props.entry.derbyname}
      </div>
      <Show when={props.showType || props.entry.clubName}>
        <div class="text-sm text-dn-500 italic text-right">
          <Show when={props.showType} fallback={<>
            <Show when={props.entry.parentClubName}>
              {props.entry.parentClubName} <span class="text-xs">›</span>{" "}
            </Show>
            {props.entry.clubName}
          </>}>
            {typeLabels[props.entry.derbyType] ?? props.entry.derbyType}
            <Show when={props.entry.derbyType === "referee" && props.entry.numRoster}>
              {" · #" + props.entry.numRoster}
            </Show>
          </Show>
        </div>
      </Show>
    </div>
    {props.action}
  </li>;
}
