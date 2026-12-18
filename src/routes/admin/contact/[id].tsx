import { useParams } from "@solidjs/router";
import { Show } from "solid-js";
import Detail from "~/features/contact/Detail";

export default function ContactDetailsPage() {
  const params = useParams();
  return <section class="mx-auto max-w-6xl p-4 sm:p-8">
    <Show when={params.id} keyed>{(id) => <Detail id={id} />}</Show>
  </section>;
}
