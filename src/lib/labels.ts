type Tone = "neutral" | "ok" | "warn" | "bad" | "accent";

export const PO_STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: "Brouillon", tone: "neutral" },
  SUBMITTED: { label: "En attente de livraison", tone: "accent" },
  PARTIALLY_RECEIVED: { label: "Reçue en partie", tone: "warn" },
  RECEIVED: { label: "Reçue", tone: "ok" },
  CANCELLED: { label: "Annulée", tone: "neutral" },
};

export const WASTE_REASON: Record<string, string> = {
  EXPIRED: "Périmé", PREPARATION: "Préparation", SPOILED: "Abîmé", OVERPRODUCTION: "Invendu", BROKEN: "Cassé", LOST: "Perdu", OTHER: "Autre",
};
