import { createContext, createEffect, createSignal, createUniqueId, For, on, onCleanup, Show, useContext, type ParentProps } from "solid-js";
import { useLocation } from "@solidjs/router";

type Confirmation = {
  title: string;
  message?: string;
  items?: string[];
  action: string;
};
type PendingConfirmation = Confirmation & { resolve: (accepted: boolean) => void };

const ConfirmationContext = createContext<(confirmation: Confirmation) => Promise<boolean>>();

export function useConfirmation() {
  const confirm = useContext(ConfirmationContext);
  if (!confirm) throw new Error("La modale de confirmation n’est pas disponible.");
  return confirm;
}

export function ConfirmationProvider(props: ParentProps) {
  const location = useLocation();
  const id = createUniqueId();
  const [pending, setPending] = createSignal<PendingConfirmation>();
  let dialog: HTMLDialogElement | undefined;

  function confirm(confirmation: Confirmation): Promise<boolean> {
    if (pending() || !dialog?.isConnected) return Promise.resolve(false);
    return new Promise((resolve) => setPending({ ...confirmation, resolve }));
  }

  function close(accepted: boolean) {
    const confirmation = pending();
    if (!confirmation) return;
    if (dialog?.open) dialog.close();
    setPending(undefined);
    confirmation.resolve(accepted);
  }

  createEffect(() => {
    if (pending() && dialog && !dialog.open) dialog.showModal();
  });
  createEffect(on(() => location.pathname + location.search, () => close(false), { defer: true }));
  onCleanup(() => close(false));

  return <ConfirmationContext.Provider value={confirm}>
    {props.children}
    <dialog
      ref={dialog}
      aria-labelledby={id + "-title"}
      aria-describedby={pending()?.message ? id + "-message" : undefined}
      class="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto border border-dn-500 bg-dn-100 p-0 text-dn-600 shadow-lg backdrop:bg-dn-blur"
      onCancel={(event) => {
        event.preventDefault();
        close(false);
      }}
    >
      <Show when={pending()} keyed>{(confirmation) => <div class="grid gap-4 p-5 sm:p-6">
        <h2 id={id + "-title"} class="font-display text-xl font-bold">{confirmation.title}</h2>
        <Show when={confirmation.message}>
          <p id={id + "-message"} class="[overflow-wrap:anywhere]">{confirmation.message}</p>
        </Show>
        <Show when={confirmation.items?.length}>
          <ul class="max-h-48 list-disc space-y-1 overflow-y-auto border border-dn-300 py-2 pl-7 pr-3 text-sm [overflow-wrap:anywhere]">
            <For each={confirmation.items}>{(item) => <li>{item}</li>}</For>
          </ul>
        </Show>
        <div class="flex flex-wrap justify-end gap-2">
          <button type="button" class="btn-cancel min-h-11 px-3" autofocus onClick={() => close(false)}>Annuler</button>
          <button type="button" class="btn min-h-11 px-3" onClick={() => close(true)}>{confirmation.action}</button>
        </div>
      </div>}</Show>
    </dialog>
  </ConfirmationContext.Provider>;
}
