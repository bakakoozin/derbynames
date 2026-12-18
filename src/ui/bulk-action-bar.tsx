import type { JSX } from "solid-js";

export function BulkActionBar(props: { children: JSX.Element }) {
  return <div role="group" aria-label="Actions groupées"
    class="absolute inset-x-2 bottom-2 z-20 mx-auto grid max-h-[min(50%,18rem)] max-w-3xl gap-3 overflow-y-auto overscroll-contain border border-dn-500 bg-dn-100 p-3 shadow-md">
    {props.children}
  </div>;
}
