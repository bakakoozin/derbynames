import { createSignal } from "solid-js";

export const [searchValue, setSearchValue] = createSignal("");

export function Search(props: { value?: string; onChange?: (value: string) => void } = {}) {

  function handleChange(e: Event) {
    const target = e.target as HTMLInputElement;
    const newValue = target.value;
    (props.onChange ?? setSearchValue)(newValue);
  }

  return (
    <label class="flex flex-col gap-1 text-xs text-dn-500" for="derby-name-search">
      Recherche
      <input
        class="input text-sm min-w-[10rem]"
        type="search"
        id="derby-name-search"
        name="derby-name-search"
        placeholder="Filtrer la liste…"
        autofocus
        value={props.value ?? searchValue()}
        onInput={handleChange}
      />
    </label>
  );
}
