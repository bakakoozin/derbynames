export const contactLabels = {
  general: "Question", modification: "Demande de modification", access: "Accès aux données", erasure: "Effacement des données",
} as const;
export type ContactCategory = keyof typeof contactLabels;
export const statusLabels = { new: "Nouveau", in_progress: "En cours", done: "Traité" } as const;

export const contactBoxes = {
  messages: { label: "Boîte de réception", href: "/admin/contact?boite=messages", categories: ["general"] },
  modifications: { label: "Demandes de modification", href: "/admin/contact?boite=modifications", categories: ["modification"] },
  rgpd: { label: "Demandes RGPD", href: "/admin/contact?boite=rgpd", categories: ["access", "erasure"] },
} as const;
export type ContactBox = keyof typeof contactBoxes;

export function contactBox(category: ContactCategory): ContactBox {
  if (category === "modification") return "modifications";
  return isPrivacyCategory(category) ? "rgpd" : "messages";
}

export function isPrivacyCategory(category: string) {
  return category === "access" || category === "erasure";
}

export const contactIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const contactPath = (id: string) => "/admin/contact/" + encodeURIComponent(id);
export const contactUserPath = (id: number) => "/admin/contact/utilisateurs/" + id;

export type RequestRow = {
  id: string;
  email: string;
  subject: string;
  category: ContactCategory;
  status: keyof typeof statusLabels;
  verifiedAt: string | null;
  createdAt: string;
};

export type ContactReply = { id: string; message: string; status: string; createdAt: string };
export type ContactProfile = {
  user: { id: number; email: string; hasAccount: boolean } | null;
  entries: { id: string; derbyname: string }[];
};
export type ContactDetail = ContactProfile & {
  row: RequestRow & { message: string };
  replies: ContactReply[];
  previous: RequestRow[];
};
export const contactRequestBatchSize = 20;

