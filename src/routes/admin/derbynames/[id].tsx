import { useParams } from "@solidjs/router";
import { DirectoryEdit } from "~/features/admin/Directory";

export default function DerbynameEdition() {
  const params = useParams();
  return <DirectoryEdit kind="entries" id={params.id} />;
}
