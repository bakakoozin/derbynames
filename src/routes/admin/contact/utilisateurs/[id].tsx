import { useParams } from "@solidjs/router";
import { Show } from "solid-js";
import UserHistory from "~/features/contact/UserHistory";

export default function ContactUserPage() {
  const params = useParams();
  return <section class="mx-auto max-w-4xl p-4 sm:p-8">
    <Show when={params.id} keyed>{(id) => <UserHistory id={Number(id)} />}</Show>
  </section>;
}
