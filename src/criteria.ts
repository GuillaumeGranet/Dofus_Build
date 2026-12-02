// Conditions d'équipement des objets (champ « criterions » de l'API DofusDB, ex. "CP<12|CM<6").
//
// Grammaire : conditions reliées par & (et) et | (ou), avec parenthèses. Une condition = code de 2 lettres,
// opérateur (< > = ! ~) et valeur. Dans les données, & et | ne sont jamais mélangés sans parenthèses.
//
// Codes traduits et vérifiés par l'app :
//   CP = PA, CM = PM (ex. Pelle du Professeur Xa : "CP<12|CM<6", soit PA < 12 ou PM < 6) ;
//   pk = bonus de panoplies (trophées de 3e génération : "pk<2", soit « Bonus de panoplies < 2 ») ;
//   CS / CI / CC / CA / CV / CW = Force / Intelligence / Chance / Agilité / Vitalité / Sagesse
//     (déduit des données, ex. Amulette Ementaire "CS>199&CI>199&CC>199&CA>199" ; non documenté par l'API).
// Les autres codes (quêtes, métiers, alignement…) sont affichés tels quels et jamais considérés comme non remplis.

import { CHAR } from "./stuff";

export type CriterionNode =
  | { kind: "cond"; code: string; op: string; value: string; raw: string }
  | { kind: "and" | "or"; items: CriterionNode[] };

type KnownCode = { label: string; c?: number };
const KNOWN_CODES: Record<string, KnownCode> = {
  CP: { label: "PA", c: CHAR.PA },
  CM: { label: "PM", c: CHAR.PM },
  CS: { label: "Force", c: CHAR.FORCE },
  CI: { label: "Intelligence", c: CHAR.INTELLIGENCE },
  CC: { label: "Chance", c: CHAR.CHANCE },
  CA: { label: "Agilité", c: CHAR.AGILITE },
  CV: { label: "Vitalité", c: CHAR.VITALITE },
  CW: { label: "Sagesse", c: CHAR.SAGESSE },
  pk: { label: "Bonus de panoplies" }, // valeur fournie à part (pas une caractéristique)
};
const OPERATORS: Record<string, string> = { "<": "<", ">": ">", "=": "=", "!": "≠" };

// --- Analyse ------------------------------------------------------------------------------

/** Arbre de la condition, ou null si le texte est vide ou illisible. */
export function parseCriteria(text: string): CriterionNode | null {
  const source = text.trim();
  if (!source) return null;
  let pos = 0;

  function parseOr(): CriterionNode {
    const items = [parseAnd()];
    while (source[pos] === "|") {
      pos++;
      items.push(parseAnd());
    }
    return items.length === 1 ? items[0] : { kind: "or", items };
  }
  function parseAnd(): CriterionNode {
    const items = [parseFactor()];
    while (source[pos] === "&") {
      pos++;
      items.push(parseFactor());
    }
    return items.length === 1 ? items[0] : { kind: "and", items };
  }
  function parseFactor(): CriterionNode {
    if (source[pos] === "(") {
      pos++;
      const node = parseOr();
      if (source[pos] !== ")") throw new Error("parenthèse non fermée");
      pos++;
      return node;
    }
    const match = /^([A-Za-z]{2})([<>=!~])([^&|()]*)/.exec(source.slice(pos));
    if (!match) throw new Error(`condition illisible à la position ${pos}`);
    pos += match[0].length;
    return { kind: "cond", code: match[1], op: match[2], value: match[3], raw: match[0] };
  }

  try {
    const node = parseOr();
    return pos === source.length ? node : null;
  } catch {
    return null;
  }
}

// --- Texte ------------------------------------------------------------------------------

function describeCondition(node: Extract<CriterionNode, { kind: "cond" }>): string {
  const known = KNOWN_CODES[node.code];
  const op = OPERATORS[node.op];
  return known && op ? `${known.label} ${op} ${node.value}` : node.raw;
}

/** Condition en français : « PA < 12 ou PM < 6 ». Les codes non gérés restent bruts. */
export function describeCriteria(node: CriterionNode, nested = false): string {
  if (node.kind === "cond") return describeCondition(node);
  const text = node.items.map((item) => describeCriteria(item, true)).join(node.kind === "and" ? " et " : " ou ");
  return nested ? `(${text})` : text;
}

/**
 * Partie affichable d'une condition : sans les codes non gérés (quête, métier…), qui ne sont pas affichés.
 * « et » : on retire les morceaux inconnus. « ou » : une branche inconnue pourrait suffire à elle seule,
 * afficher les autres branches serait trompeur, donc tout le « ou » est retiré. null = rien à afficher.
 */
export function knownPart(node: CriterionNode): CriterionNode | null {
  if (node.kind === "cond") return hasUnknownCodes(node) ? null : node;
  const parts = node.items.map(knownPart);
  if (node.kind === "or") return parts.every((p) => p !== null) ? node : null;
  const kept = parts.filter((p): p is CriterionNode => p !== null);
  if (kept.length === 0) return null;
  return kept.length === 1 ? kept[0] : { kind: "and", items: kept };
}

/** Les conditions de l'arbre ne sont-elles pas toutes traduites (quête, métier…) ? */
export function hasUnknownCodes(node: CriterionNode): boolean {
  if (node.kind === "cond") return !(KNOWN_CODES[node.code] && OPERATORS[node.op] && /^-?\d+$/.test(node.value));
  return node.items.some(hasUnknownCodes);
}

// --- Évaluation ---------------------------------------------------------------------------

export type CriteriaContext = {
  totals: Map<number, number>; // totaux réels du perso (équipement et exos compris)
  setBonuses: number; // nombre de bonus de panoplie actifs
};
/** true = remplie, false = non remplie, null = impossible à vérifier (code non géré). */
export type CriteriaResult = { ok: boolean | null; failures: string[] };

function actualValue(code: string, ctx: CriteriaContext): number | undefined {
  if (code === "pk") return ctx.setBonuses;
  const c = KNOWN_CODES[code]?.c;
  return c === undefined ? undefined : ctx.totals.get(c) ?? 0;
}

export function evaluateCriteria(node: CriterionNode, ctx: CriteriaContext): CriteriaResult {
  if (node.kind === "cond") {
    const actual = actualValue(node.code, ctx);
    const target = Number(node.value);
    if (actual === undefined || !/^-?\d+$/.test(node.value) || !OPERATORS[node.op]) return { ok: null, failures: [] };
    const ok =
      node.op === "<" ? actual < target : node.op === ">" ? actual > target : node.op === "=" ? actual === target : actual !== target;
    return { ok, failures: ok ? [] : [`${describeCondition(node)} (actuel : ${actual})`] };
  }
  const results = node.items.map((item) => evaluateCriteria(item, ctx));
  if (node.kind === "and") {
    const failed = results.filter((r) => r.ok === false);
    if (failed.length) return { ok: false, failures: failed.flatMap((r) => r.failures) };
    return { ok: results.some((r) => r.ok === null) ? null : true, failures: [] };
  }
  // ou : une seule branche remplie suffit ; non rempli seulement si toutes les branches échouent
  if (results.some((r) => r.ok === true)) return { ok: true, failures: [] };
  if (results.every((r) => r.ok === false)) return { ok: false, failures: [results.flatMap((r) => r.failures).join(" ou ")] };
  return { ok: null, failures: [] };
}

/** Problèmes d'équipement d'un objet : niveau requis + conditions non remplies (liste vide = tout va bien). */
export function itemProblems(
  item: { level: number; criteria: string },
  characterLevel: number,
  ctx: CriteriaContext,
): string[] {
  const problems: string[] = [];
  if (item.level > characterLevel) problems.push(`Niveau ${item.level} requis (perso niveau ${characterLevel})`);
  const node = parseCriteria(item.criteria);
  if (node) problems.push(...evaluateCriteria(node, ctx).failures);
  return problems;
}
