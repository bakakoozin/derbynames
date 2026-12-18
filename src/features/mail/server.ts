import { HttpError } from "../http";

export function siteUrl(path: string) {
  return new URL(path, process.env.FRONTEND_URL || "http://localhost:3000").toString();
}

export async function sendMail(email: string, subject: string, text: string) {
  const sender = process.env.EMAIL_FROM || "noreply@derbynames.ovh";
  const mailpit = process.env.NODE_ENV !== "production" && process.env.MAILPIT_URL;
  const url = mailpit ? new URL("/api/v1/send", mailpit).href : process.env.EMAIL_API_URL;
  if (!url || (!mailpit && !process.env.EMAIL_API_KEY)) throw new HttpError(503, "Envoi d’e-mail indisponible.");
  const response = await fetch(url, {
    method: "POST",
    headers: mailpit ? { "content-type": "application/json" } : {
      "content-type": "application/json", "api-key": process.env.EMAIL_API_KEY!,
    },
    body: JSON.stringify(mailpit ? {
      From: { Email: sender, Name: "Derby Names" }, To: [{ Email: email }], Subject: subject, Text: text,
    } : {
      sender: { email: sender, name: "Derby Names" }, to: [{ email }], subject, textContent: text,
    }),
    signal: AbortSignal.timeout(8_000),
  }).catch(() => { throw new HttpError(502, "Envoi d’e-mail non confirmé."); });
  if (!response.ok) throw new HttpError(502, "Le service d’e-mail a refusé la demande.");
}
