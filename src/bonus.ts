// Bonus actifs : passifs d'objets, passifs de classe (ex. Bellauras) et bonus des sorts (ex. Feu Sacré : +70 Puissance).
// Les données viennent des imports (scripts/bonus-lib.mjs). Les bonus cochés sont enregistrés dans la fiche du perso
// et ajoutés à ses totaux, sauf ceux qui ne visent que les ennemis (listés, mais sans effet sur ses stats).

import type { Character } from "./character";
import type { ItemsIndex } from "./stuff";
import type { Spell, SpellLevel, SpellSet } from "./spells";

/** Un bonus importé : un effet de caractéristique d'un niveau de sort. */
export type Boost = {
  c: number; // caractéristique (107 = dommages finaux) ; 0 = effet hors stats, décrit par text
  text?: string; // effet hors stats (bouclier, soins reçus…) : affiché et activable, jamais ajouté aux stats
  targetSpell?: number; // bonus de base (« +6 dégâts de base ») : sort dont les bases augmentent
  min: number;
  max: number;
  sign: 1 | -1;
  duration: number; // -1 = permanent (aura), 0 = instantané, > 0 = tours
  maxStack: number; // cumul maximum (1 = non cumulable)
  targets: string[]; // "lanceur" | "alliés" | "ennemis" (vide = cible non précisée)
  mask: string;
  trigger: string; // déclencheur de l'API ("I" = immédiat, "D" = quand le porteur subit des dégâts, …)
  effectId: number;
};
/** Passif : un sort lié à un objet ou à la classe, avec sa description et ses bonus (éventuellement aucun). */
export type Passive = { spellId: number; name: string; description: string; boosts: Boost[]; icon?: string | null };

/** Bonus coché dans la fiche : un bonus importé (clé) ou un bonus saisi à la main. */
export type ActiveBonus =
  | { key: string; stacks: number; crit?: boolean } // crit : effet du coup critique (s'il diffère)
  | { key: string; custom: true; label: string; c: number; value: number };

/**
 * Soins finaux (%) : caractéristique 143 de l'API (« Multiplicateur de soins »). L'effet 2971 « #1% Soins finaux »
 * (ex. Portail, Errance) est rattaché par l'API à la stat Soins (49) : on le remet ici.
 */
export const HEAL_FINAL = 143;
const HEAL_FINAL_EFFECTS = new Set([2971]);
const toHealFinal = (boost: Boost): Boost => (HEAL_FINAL_EFFECTS.has(boost.effectId) ? { ...boost, c: HEAL_FINAL } : boost);

/** Caractéristique « Bonus de puissance pour les armes » (Maîtrise d'Arme : +100 / +200 / +300). */
export const WEAPON_POWER = 103;

export const FINAL_DAMAGE = 107; // caractéristique « Dommages finaux » (effet 1171 « #1% Dommages finaux »)

export type BonusGroup = "Équipement" | "Sorts de classe" | "Sorts communs";
export const BONUS_GROUPS: BonusGroup[] = ["Équipement", "Sorts de classe", "Sorts communs"];
// Les passifs de classe (Bellauras) se choisissent dans leur propre panneau de la fiche : voir lineageBoostValues.

/** Un bonus proposé dans la modale. */
export type BonusOption = {
  key: string; // item:<id objet>:<n> | passive:<id sort>:<n> | spell:<id sort>:<n>
  group: BonusGroup;
  sourceName: string; // objet ou sort d'origine
  passiveName?: string; // nom du sort passif (objets)
  description?: string;
  icon: string | null;
  boost: Boost;
  critBoost?: Boost; // même bonus en coup critique, s'il a une autre valeur (ex. Puissance du Iop : 300 / 350)
  affectsPlayer: boolean; // compté dans le calcul (stat du joueur, ou dommages subis ajoutés aux dommages finaux)
};

/** Le bonus s'ajoute-t-il aux stats du joueur ? Non s'il ne vise que les ennemis, ou s'il n'a pas de caractéristique. */
export const affectsPlayer = (boost: Boost) =>
  boost.c > 0 && (boost.targets.length === 0 || boost.targets.some((t) => t !== "ennemis"));

/**
 * « Dommages subis x110% » (sur les ennemis) : renvoie le % en plus (+10), sinon null. Simplification choisie :
 * ce % est ajouté aux dommages finaux du joueur (le détail reste visible dans l'infobulle des dommages finaux).
 */
export function enemyDamageTaken(boost: Boost): number | null {
  const match = boost.c === 0 ? /dommages subis\s*x\s*(\d+)\s*%/i.exec(boost.text ?? "") : null;
  return match ? Number(match[1]) - 100 : null;
}

/**
 * Bonus aux valeurs de base d'un sort : « Chœur Cristallin : +6 dégâts de base » (dégâts et vols de vie) ou
 * « +6 soins de base » (soins). Le sort visé : targetSpell (imports récents), sinon la première valeur de l'effet,
 * que l'API met à l'id du sort. null si ce n'est pas un tel bonus.
 */
export function baseBonusOf(boost: Boost): { spellId: number; amount: number; kind: "damage" | "heal" } | null {
  if (boost.c !== 0) return null;
  const match = /([+-]?\d+)\s*(dégâts|dommages|soins) de base/i.exec(boost.text ?? "");
  if (!match) return null;
  return {
    spellId: boost.targetSpell ?? boost.min,
    amount: Number(match[1]),
    kind: match[2].toLowerCase() === "soins" ? "heal" : "damage",
  };
}

/** Compté dans le calcul : stat du joueur, dommages subis par l'ennemi (dommages finaux) ou bonus de base d'un sort. */
export const countsInCalc = (boost: Boost) =>
  affectsPlayer(boost) || enemyDamageTaken(boost) !== null || baseBonusOf(boost) !== null;

/** Caractéristique dont on affiche l'icône : dommages finaux pour « dommages subis ». */
export const boostIconChar = (boost: Boost) => (enemyDamageTaken(boost) !== null ? FINAL_DAMAGE : boost.c);

/**
 * Valeur ajoutée aux totaux ; enemyTaken : part « dommages subis par l'ennemi » des dommages finaux ;
 * percent : value est un pourcentage de la stat (ex. +25 % de Vitalité), appliqué une fois les autres bonus comptés.
 */
export type BoostValue = { c: number; value: number; enemyTaken?: boolean; percent?: boolean };

/**
 * Bonus de Vitalité en % : l'API les rattache à la Vitalité (11) alors que le texte du jeu dit « 25% Vitalité ».
 * Effets relevés dans les données : 1078 (« #1% Vitalité », ex. Pacte de Sang), 1033 (« -#1% Vitalité », Dernier
 * Souffle) ; la caractéristique 130 « Vitalité % » (ex. Poinçon) est le même cas.
 */
const PERCENT_VITALITY_EFFECTS = new Set([1078, 1033]);
export const isPercentBoost = (boost: Boost) =>
  boost.c === 130 || (boost.c === 11 && PERCENT_VITALITY_EFFECTS.has(boost.effectId));

/** Valeur d'un bonus pour un nombre de cumuls, ou null s'il ne compte pas dans le calcul. */
export function boostValue(boost: Boost, stacks = 1): BoostValue | null {
  const taken = enemyDamageTaken(boost);
  if (taken !== null) return { c: FINAL_DAMAGE, value: taken * stacks, enemyTaken: true };
  if (!affectsPlayer(boost)) return null;
  if (isPercentBoost(boost)) return { c: 11, value: boost.sign * boost.max * stacks, percent: true };
  return { c: boost.c, value: boost.sign * boost.max * stacks };
}

/** Grade d'un sort au niveau du perso : le plus haut accessible, sinon le premier. */
export function levelForPlayer(spell: Spell, playerLevel: number): SpellLevel | undefined {
  const available = spell.levels.filter((l) => l.minPlayerLevel <= playerLevel);
  return available[available.length - 1] ?? spell.levels[0];
}

/** Tous les bonus proposés pour ce perso : objets équipés, passifs de sa classe, sorts de sa classe et communs. */
export function bonusOptions(
  character: Character,
  index: ItemsIndex | null,
  spellSet: SpellSet | null,
  playerLevel: number,
): BonusOption[] {
  const options: BonusOption[] = [];
  // Passifs des objets portés (un objet porté deux fois ne compte qu'une fois)
  const seenItems = new Set<number>();
  for (const equipped of Object.values(character.stuff)) {
    if (!equipped || seenItems.has(equipped.itemId)) continue;
    seenItems.add(equipped.itemId);
    const item = index?.items.get(equipped.itemId);
    const passive = index?.data.passives?.[equipped.itemId];
    if (!item || !passive) continue;
    passive.boosts.forEach((boost, n) =>
      options.push({
        key: `item:${item.id}:${n}`,
        group: "Équipement",
        sourceName: item.name,
        passiveName: passive.name,
        description: passive.description,
        icon: item.icon,
        boost,
        affectsPlayer: countsInCalc(boost),
      }),
    );
  }
  // Bonus des sorts, au grade du perso (les Bellauras, sorts de passif, ont leur panneau ; la Puissance des
  // armes de Maîtrise d'Arme s'active dans l'onglet Arme de la page Calcul : voir weaponMastery)
  for (const spell of spellSet?.latest.spells ?? []) {
    if (spell.lineageAura) continue;
    const level = levelForPlayer(spell, playerLevel);
    // Cumul max absent de l'API (-1 ou 0) mais écrit dans la description (« cumulable 10 fois », ex. Portail)
    const written = level && (level.maxStack ?? 1) <= 0 ? describedMaxStack(spell.description) : null;
    const adjust = (b: Boost): Boost => {
      const healed = toHealFinal(b);
      return written ? { ...healed, maxStack: written } : healed;
    };
    (level?.boosts ?? []).forEach((raw, n) => {
      if (raw.c === WEAPON_POWER) return;
      const boost = adjust(raw);
      const crit = level ? critCounterpart(level, raw) : undefined;
      options.push({
        key: `spell:${spell.id}:${n}`,
        group: (spell.group ?? "classe") === "commun" ? "Sorts communs" : "Sorts de classe",
        sourceName: spell.name,
        icon: spell.icon ?? null,
        boost,
        critBoost: crit ? adjust(crit) : undefined,
        affectsPlayer: countsInCalc(boost),
      });
    });
  }
  // Bonus qui ne visent que les ennemis sans rien changer au calcul (ex. -Portée, -PA) : masqués. Restent ceux qui
  // comptent : stats du joueur, dommages subis par l'ennemi (dommages finaux), bonus de base d'un sort.
  return options.filter((o) => o.affectsPlayer);
}

/** « cumulable 10 fois » dans la description d'un sort -> 10 ; une seule mention, sinon null (ambigu). */
function describedMaxStack(description: string | undefined): number | null {
  const found = [...(description ?? "").matchAll(/cumulable\s+(\d+)\s+fois/gi)].map((m) => Number(m[1]));
  return found.length === 1 && found[0] > 1 ? found[0] : null;
}

/**
 * Le même bonus en coup critique, seulement s'il a une autre valeur : critBoosts (imports récents, même caractéristique
 * et même effet), sinon relu dans le texte de l'effet critique de même effectId (« 350 Puissance »).
 */
function critCounterpart(level: SpellLevel, boost: Boost): Boost | undefined {
  const fromImport = level.critBoosts?.find(
    (b) => b.c === boost.c && b.effectId === boost.effectId && (boost.c > 0 || b.targetSpell === boost.targetSpell),
  );
  let crit = fromImport;
  if (!crit && boost.c > 0) {
    const entry = level.critEffects?.find((e) => e.type === "other" && e.effectId === boost.effectId);
    const match = entry?.type === "other" ? /\d+/.exec(entry.text) : null;
    if (match) crit = { ...boost, min: Number(match[0]), max: Number(match[0]) };
  }
  if (!crit) return undefined;
  const differs = crit.max !== boost.max || crit.min !== boost.min || (crit.text ?? "") !== (boost.text ?? "");
  return differs ? crit : undefined;
}

/** Bonus réellement appliqué : l'effet critique si on l'a choisi et qu'il existe. */
export const chosenBoost = (option: BonusOption, bonus: ActiveBonus | undefined) =>
  bonus && !("custom" in bonus) && bonus.crit && option.critBoost ? option.critBoost : option.boost;

const clampStacks = (stacks: number, maxStack: number) => Math.min(Math.max(1, Math.floor(stacks) || 1), Math.max(1, maxStack));

/**
 * Valeurs des bonus actifs à ajouter aux totaux du perso : jet max × cumuls × signe.
 * Les bonus qui ne visent que les ennemis et les bonus dont la source n'est plus disponible (objet retiré…) sont ignorés.
 */
export function activeBoostValues(options: BonusOption[], active: ActiveBonus[]): BoostValue[] {
  const byKey = new Map(options.map((o) => [o.key, o]));
  const values: BoostValue[] = [];
  for (const bonus of active) {
    if ("custom" in bonus) {
      if (bonus.value) values.push({ c: bonus.c, value: bonus.value });
      continue;
    }
    const option = byKey.get(bonus.key);
    const value = option ? boostValue(chosenBoost(option, bonus), clampStacks(bonus.stacks, option.boost.maxStack)) : null;
    if (value) values.push(value);
  }
  return values;
}

/** Nombre de cumuls d'un bonus actif (1 à son max). */
export { clampStacks };

/** Bonus de la Bellaura choisie (passif de classe, une seule à la fois) à ajouter aux totaux. */
export function lineageBoostValues(passives: Passive[] | undefined, lineage: number | null): BoostValue[] {
  const passive = lineage ? passives?.find((p) => p.spellId === lineage) : undefined;
  return (passive?.boosts ?? []).map((b) => boostValue(b)).filter((v): v is BoostValue => v !== null);
}

/**
 * Sort qui donne de la Puissance aux armes (Maîtrise d'Arme), au grade du perso : repéré par son bonus de
 * caractéristique 103 plutôt que par son nom. null si aucun sort importé ne le donne.
 */
export function weaponMastery(
  spellSet: SpellSet | null,
  playerLevel: number,
): { name: string; icon: string | null; value: number; critValue: number | null; minLevel: number } | null {
  for (const spell of spellSet?.latest.spells ?? []) {
    if (!spell.levels.some((l) => l.boosts?.some((b) => b.c === WEAPON_POWER))) continue;
    const level = levelForPlayer(spell, playerLevel);
    const boost = level?.boosts?.find((b) => b.c === WEAPON_POWER);
    if (!level || !boost) continue;
    // Valeur en coup critique : critBoosts (imports récents), sinon relue dans le texte de l'effet critique de même
    // effectId (« 360 Puissance Armes »).
    const critBoost = level.critBoosts?.find((b) => b.c === WEAPON_POWER);
    const critEntry = level.critEffects?.find((e) => e.type === "other" && e.effectId === boost.effectId);
    const critText = critEntry?.type === "other" ? critEntry.text : undefined;
    const critMatch = critText ? /-?\d+/.exec(critText) : null;
    const critValue = critBoost ? critBoost.sign * critBoost.max : critMatch ? Number(critMatch[0]) : null;
    return { name: spell.name, icon: spell.icon ?? null, value: boost.sign * boost.max, critValue, minLevel: level.minPlayerLevel };
  }
  return null;
}

/**
 * Bonus de base actifs pour un sort : somme des bonus cochés (valeur × cumuls), séparés en dégâts (lignes de dégâts
 * et de vol de vie) et soins (lignes de soin), avec leur détail pour l'affichage.
 */
export function baseBonusFor(
  options: BonusOption[],
  active: ActiveBonus[],
  spellId: number,
): { damage: number; heal: number; details: string[] } {
  const byKey = new Map(options.map((o) => [o.key, o]));
  const result = { damage: 0, heal: 0, details: [] as string[] };
  for (const bonus of active) {
    if ("custom" in bonus) continue;
    const option = byKey.get(bonus.key);
    const base = option ? baseBonusOf(chosenBoost(option, bonus)) : null;
    if (!option || !base || base.spellId !== spellId) continue;
    const stacks = clampStacks(bonus.stacks, option.boost.maxStack);
    result[base.kind] += base.amount * stacks;
    result.details.push(`${base.amount > 0 ? "+" : ""}${base.amount} ${base.kind === "heal" ? "soins" : "dégâts"} de base${stacks > 1 ? ` ×${stacks}` : ""}`);
  }
  return result;
}

