import { siteUrl } from "../mail/server";
import { contactLabels, contactPath, isPrivacyCategory, type ContactCategory } from "./model";

export async function notifyDiscord(
  contact: { id: string; category: ContactCategory },
  configured = process.env.DISCORD_CONTACT_WEBHOOK,
) {
  if (!configured) return;
  try {
    const url = new URL(configured);
    if (url.origin !== "https://discord.com" || url.username || url.password || url.search || url.hash ||
        !/^\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+$/.test(url.pathname)) {
      console.warn("Webhook Discord mal configuré.");
      return;
    }
    url.searchParams.set("wait", "true");
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(3_000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        embeds: [{
          title: "Derby Names · " + contactLabels[contact.category],
          description: isPrivacyCategory(contact.category) ? "Nouvelle demande · Adresse à vérifier" : "Nouveau message",
          url: siteUrl(contactPath(contact.id)),
        }],
        allowed_mentions: { parse: [] },
      }),
    });
    if (!response.ok) console.warn("Notification Discord refusée", response.status, contact.id);
    await response.body?.cancel();
  } catch { console.warn("Notification Discord indisponible.", contact.id); }
}
