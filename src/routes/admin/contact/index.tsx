import { useSearchParams } from "@solidjs/router";
import { Show } from "solid-js";
import Inbox from "~/features/contact/Inbox";
import { contactBoxes, type ContactBox } from "~/features/contact/model";

export default function ContactAdministration() {
  const [params] = useSearchParams();
  const box = () => typeof params.boite === "string" && Object.hasOwn(contactBoxes, params.boite)
    ? params.boite as ContactBox : "messages";
  return <Show when={box()} keyed>{(value) => <Inbox box={value} />}</Show>;
}
