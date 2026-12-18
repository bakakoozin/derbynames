import { createSignal, createUniqueId } from "solid-js";
import { session } from "~/features/account/session";
import { Fieldset } from "~/ui/fieldset";

export function DerbynameEmailField(props: { label?: string }) {
  const id = createUniqueId();
  const [enteredEmail, setEnteredEmail] = createSignal<string>();

  return (
    <Fieldset label={props.label ?? "Email"} name={id}>
      <input
        class="input"
        type="email"
        id={id}
        name="email"
        autocomplete="email"
        required
        value={enteredEmail() ?? session()?.email ?? ""}
        onInput={(event) => setEnteredEmail(event.currentTarget.value)}
      />
    </Fieldset>
  );
}
