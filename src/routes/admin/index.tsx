import { Navigate, useSearchParams } from "@solidjs/router";

export default function Administration() {
  const [params] = useSearchParams();
  return <Navigate href={params.vue === "sauvegardes" ? "/admin/sauvegardes" : params.vue === "contact" ? "/admin/contact" : "/"} />;
}
