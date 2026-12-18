import { createMiddleware } from "@solidjs/start/middleware";
import { currentAccount } from "./features/account/server";

export default createMiddleware({
  onRequest: async ({ request }) => {
    const url = new URL(request.url);
    if (!/^\/admin(?:\/|$)/.test(url.pathname)) return;
    const account = await currentAccount(request);
    if (!account) {
      const query = new URLSearchParams({ retour: url.pathname + url.search });
      return new Response(null, { status: 303, headers: { Location: "/connexion?" + query, "Cache-Control": "no-store" } });
    }
    if (!account.admin) return new Response("Accès réservé à l’administration.", { status: 403, headers: { "Cache-Control": "no-store" } });
  },
});
