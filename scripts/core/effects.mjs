// Textes et classement des effets de l'API DofusDB (sans dépendance à Node).

export const ELEMENT_WORDS = { neutre: "neutre", terre: "terre", feu: "feu", eau: "eau", air: "air" };

/**
 * Renvoie { kind: "damage" | "steal" | "heal", element } ou null si l'effet n'est ni des dégâts ni des soins.
 * element : "neutre" | "terre" | "feu" | "eau" | "air" | "best" | "worst" | "random"
 */
export function classifyDescription(description) {
  // Les effets de dégâts ont la forme "#1{{~1~2 à }}#2 dommages Air" : un jet min-max puis le texte.
  // Exiger "#2 " évite de confondre avec les bonus de caractéristique ("+#1 Dommages Air").
  const match = description.normalize("NFC").match(/#2\s+(.+)$/);
  if (!match) return null;
  const text = match[1].trim().toLowerCase().replace(/[()]/g, "").trim();
  // « soins » (ex. « 17 à 20 soins Eau », « soins du meilleur élément ») : soins calculables.
  const kind = /^vol\b/.test(text) ? "steal" : /^dommages\b/.test(text) ? "damage" : /^soins\b/.test(text) ? "heal" : null;
  if (!kind) return null;

  if (/meilleur élément/.test(text)) return { kind, element: "best" };
  if (/pire élément/.test(text)) return { kind, element: "worst" };
  if (/élément aléatoire/.test(text)) return { kind, element: "random" };
  const el = text.match(/^(?:dommages|vol|soins)\s+(neutre|terre|feu|eau|air)$/);
  if (el) return { kind, element: ELEMENT_WORDS[el[1]] };
  return { kind: "unknown" };
}

export const unknownTemplateTokens = new Map(); // balise {{…}} non gérée -> exemple de description, pour le rapport

/**
 * Construit le texte d'un effet à partir du modèle de l'API, ex. "#1{{~1~2 à }}#2 PO".
 * #1 / #2 / #3 = diceNum / diceSide / value ; {{~1~2 X}} = X affiché si les paramètres 1 et 2 existent ;
 * {{~p…}}, {{~s}}, {{s}} = marque de pluriel. Les autres balises sont retirées et signalées dans le rapport.
 */
export function renderEffectText(template, effect) {
  const params = { 1: effect.diceNum, 2: effect.diceSide, 3: effect.value };
  const has = (n) => params[n] !== undefined && params[n] !== null && params[n] !== 0;
  const plural = Math.max(effect.diceNum || 0, effect.diceSide || 0, effect.value || 0) > 1;
  let text = template.normalize("NFC");
  text = text.replace(/\{\{((?:~\d)+)([^}]*)\}\}/g, (_, cond, content) =>
    cond.split("~").filter(Boolean).every((n) => has(Number(n))) ? content : "",
  );
  text = text.replace(/\{\{~p\d?([^}]*)\}\}/g, (_, suffix) => (plural ? suffix : ""));
  text = text.replace(/\{\{~?s\}\}/g, () => (plural ? "s" : ""));
  text = text.replace(/\{\{[^}]*\}\}/g, (token) => {
    if (!unknownTemplateTokens.has(token)) unknownTemplateTokens.set(token, template);
    return "";
  });
  text = text.replace(/#([123])/g, (_, n) => (has(Number(n)) ? String(params[n]) : ""));
  return text.replace(/\s+/g, " ").replace(/\s+([,.)])/g, "$1").trim();
}

/** Texte de description lisible : retire d'éventuelles balises HTML et les espaces superflus. */
export function cleanDescription(text) {
  if (typeof text !== "string") return "";
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const VOLATILE_KEYS = new Set(["_id", "createdAt", "updatedAt", "__v", "img"]);

/** JSON aux clés triées, sans les champs qui bougent sans changer le jeu (dates, identifiants internes, image). */
function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).filter((k) => !VOLATILE_KEYS.has(k)).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * Empreinte courte et stable d'une donnée brute de l'API (FNV-1a), sans ses dates : DofusDB peut changer la date
 * d'un sort sans rien changer au jeu, l'empreinte ne bouge alors pas.
 */
export function fingerprint(value) {
  const text = stableStringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}
