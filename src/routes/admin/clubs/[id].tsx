import { useParams } from "@solidjs/router";
import { DirectoryEdit } from "~/features/admin/Directory";

export default function ClubEdition() {
  const params = useParams();
  return <DirectoryEdit kind="clubs" id={params.id === "nouveau" ? undefined : params.id} create={params.id === "nouveau"} />;
}
