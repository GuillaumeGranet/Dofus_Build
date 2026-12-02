// Calcul des caractéristiques en mode « stuff » : points investis, parchemins, équipement, panoplies.
// Aucune dépendance à l'affichage : ce module se teste seul.

import { FINAL_DAMAGE, HEAL_FINAL, WEAPON_POWER, type Passive } from "./bonus";
import {
  BASE_STAT_KEYS,
  BaseStatKey,
  Character,
  EquippedItem,
  Exo,
  ItemExo,
  SlotId,
  StatKey,
  characterLevel,
  parseNonNegativeInt,
} from "./character";

// --- Données importées (public/data/items.json, voir scripts/import-items.mjs) ---------------

export type ItemEffect = { c: number; min: number; max: number; sign: 1 | -1 } | { text: string };
export type Item = {
  id: number;
  name: string;
  level: number;
  typeId: number;
  setId: number | null;
  icon: string | null;
  criteria: string;
  effects: ItemEffect[];
  exchangeable?: boolean; // absent des imports d'avant le filtrage des doublons
  weapon?: WeaponData; // armes seulement (imports récents)
};

/** Données de frappe d'une arme (champs de l'API : apCost, minRange, range, criticalHitProbability, criticalHitBonus…). */
export type WeaponData = {
  ap: number;
  minRange: number;
  range: number;
  critChance: number; // criticalHitProbability de l'API
  critBonus: number; // criticalHitBonus : ajouté à chaque ligne en coup critique
  maxCastPerTurn: number;
  lines: { kind: "damage" | "steal" | "heal"; element: "neutre" | "terre" | "feu" | "eau" | "air"; min: number; max: number }[];
};
export type ItemSet = { id: number; name: string; items: number[]; bonuses: ItemEffect[][] };
/** Version liée d'un objet : champ exchangeable (imports récents), sinon l'effet « Lié au personnage / compte ». */
export function isBoundItem(item: Item): boolean {
  if (typeof item.exchangeable === "boolean") return !item.exchangeable;
  return item.effects.some((e) => "text" in e && /^li[ée] au (personnage|compte)/i.test(e.text));
}
export type CharacteristicInfo = { name: string; keyword: string; categoryId: number; order: number };
/** Rune de transcendance : une stat, une valeur fixe et un palier (poids de la rune : Ta 40 / Pata 60 / Rata 80). */
export type TransRune = { id: number; name: string; level: number; icon: string | null; c: number; value: number; tier: number };

export type ItemsData = {
  source: string | null;
  importedAt: string | null;
  slotTypes: Record<string, number[]>;
  characteristics: Record<string, CharacteristicInfo>;
  usedCharacteristics: number[];
  items: Item[];
  sets: ItemSet[];
  // Absents des imports faits avant la forgemagie des objets :
  runeWeights?: Record<string, number>; // poids de forgemagie par caractéristique (PA 100, Force 1, Vitalité 0,2…)
  transRunes?: TransRune[];
  futureRunes?: unknown[]; // dracorunes, fragments, runes astrales : pour plus tard
  passives?: Record<string, Passive>; // passifs d'objets par id d'objet (ex. Dofus Pourpre -> « Pourpre Profond »)
};

/** Index des objets, panoplies et runes par id (calculé une fois par jeu de données). */
export type ItemsIndex = {
  data: ItemsData;
  items: Map<number, Item>;
  sets: Map<number, ItemSet>;
  transRunes: Map<number, TransRune>;
  hiddenItems: Set<number>; // versions liées en double (même nom, même type qu'une version échangeable) : absentes de la recherche
};
/**
 * Un malus est stocké en valeur absolue avec sign = -1 (le moteur fait signe × valeur).
 * Les imports d'avant la correction recopiaient les valeurs négatives de l'API (-200 avec sign -1, soit +200) :
 * on les remet en positif, et la fourchette dans l'ordre.
 */
function normalizeEffect(effect: ItemEffect): ItemEffect {
  // Effet en texte avec un double signe moins (« --1 PA » : valeur négative dans un modèle « -#1 PA ») -> « -1 PA »
  if ("text" in effect) return effect.text.includes("--") ? { text: effect.text.replace(/--(?=\d)/g, "-") } : effect;
  if (effect.sign > 0) return effect;
  const a = Math.abs(effect.min);
  const b = Math.abs(effect.max);
  return { ...effect, min: Math.min(a, b), max: Math.max(a, b) };
}

/**
 * Doublons : l'API contient parfois, à côté d'un objet, une version liée au personnage du même nom
 * (ex. Dofus Vulbis niveau 100, non échangeable). Quand un nom existe en version échangeable et liée,
 * on masque la version liée. Des objets du même nom tous échangeables (ex. Patte d'Ecaflip) restent tous.
 */
function boundDuplicates(items: Item[]): Set<number> {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const key = `${item.typeId}|${item.name}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const hidden = new Set<number>();
  for (const group of groups.values()) {
    if (group.length < 2 || !group.some((i) => !isBoundItem(i))) continue;
    for (const item of group) if (isBoundItem(item)) hidden.add(item.id);
  }
  return hidden;
}

export function indexItems(raw: ItemsData): ItemsIndex {
  const data: ItemsData = {
    ...raw,
    items: raw.items.map((item) => ({ ...item, effects: item.effects.map(normalizeEffect) })),
    sets: raw.sets.map((set) => ({
      ...set,
      // L'import actuel stocke les objets complets de l'API dans items : on ne garde que leurs ids
      items: (set.items as unknown[]).map((entry) => (typeof entry === "number" ? entry : Number((entry as { id?: number })?.id))).filter(Number.isFinite),
      bonuses: set.bonuses.map((bonus) => bonus.map(normalizeEffect)),
    })),
  };
  return {
    data,
    items: new Map(data.items.map((item) => [item.id, item])),
    sets: new Map(data.sets.map((set) => [set.id, set])),
    transRunes: new Map((data.transRunes ?? []).map((rune) => [rune.id, rune])),
    hiddenItems: boundDuplicates(data.items),
  };
}

// --- Identifiants de caractéristiques (liste /characteristics de l'API) -------------------

export const CHAR = {
  PV: 0,
  PA: 1,
  FORCE: 10,
  VITALITE: 11,
  SAGESSE: 12,
  CHANCE: 13,
  AGILITE: 14,
  INTELLIGENCE: 15,
  DOMMAGES: 16,
  CRITIQUE: 18,
  PO: 19,
  PM: 23,
  PUISSANCE: 25,
  INVOCATION: 26,
  PROSPECTION: 48,
  SOINS: 49,
  DO_CRITIQUES: 86,
  DO_TERRE: 88,
  DO_FEU: 89,
  DO_EAU: 90,
  DO_AIR: 91,
  DO_NEUTRE: 92,
  PODS: 40,
  TACLE: 79,
  FUITE: 78,
  RETRAIT_PA: 82,
  ESQUIVE_PA: 27,
  RETRAIT_PM: 83,
  ESQUIVE_PM: 28,
  INITIATIVE: 44,
} as const;

/** Dommages des 5 éléments (Neutre, Terre, Feu, Eau, Air) : reçoivent les « Dommages » fixes. */
const ELEMENT_DAMAGE = [92, 88, 89, 90, 91];

export const BASE_STAT_CHAR: Record<BaseStatKey, number> = {
  vitalite: CHAR.VITALITE,
  sagesse: CHAR.SAGESSE,
  force: CHAR.FORCE,
  intelligence: CHAR.INTELLIGENCE,
  chance: CHAR.CHANCE,
  agilite: CHAR.AGILITE,
};

/** Stats utilisées par le calcul de dégâts -> caractéristique de l'API. */
const CALC_STAT_CHAR: Record<StatKey, number> = {
  force: CHAR.FORCE,
  intelligence: CHAR.INTELLIGENCE,
  chance: CHAR.CHANCE,
  agilite: CHAR.AGILITE,
  puissance: CHAR.PUISSANCE,
  dommages: CHAR.DOMMAGES,
  dommagesNeutre: CHAR.DO_NEUTRE,
  dommagesTerre: CHAR.DO_TERRE,
  dommagesFeu: CHAR.DO_FEU,
  dommagesEau: CHAR.DO_EAU,
  dommagesAir: CHAR.DO_AIR,
  dommagesCritiques: CHAR.DO_CRITIQUES,
  soins: CHAR.SOINS,
  dommagesFinaux: FINAL_DAMAGE,
  dommagesSorts: 123, // Sorts (%), catégorie dommages (les mêmes noms existent en résistances : 141, 124, 121)
  dommagesMelee: 125,
  dommagesDistance: 120,
  soinsFinaux: HEAL_FINAL, // « Soins finaux » (%)
  dommagesArmes: 122, // Armes (%), catégorie dommages
  puissanceArmes: WEAPON_POWER, // « Bonus de puissance pour les armes »
};


// --- Emplacements ------------------------------------------------------------------------

/** kind = clé de slotTypes dans items.json (types d'objets autorisés). */
export const SLOTS: { id: SlotId; label: string; kind: string }[] = [
  { id: "coiffe", label: "Coiffe", kind: "coiffe" },
  { id: "cape", label: "Cape", kind: "cape" },
  { id: "amulette", label: "Amulette", kind: "amulette" },
  { id: "arme", label: "Arme", kind: "arme" },
  { id: "anneau1", label: "Anneau 1", kind: "anneau" },
  { id: "anneau2", label: "Anneau 2", kind: "anneau" },
  { id: "ceinture", label: "Ceinture", kind: "ceinture" },
  { id: "bottes", label: "Bottes", kind: "bottes" },
  { id: "bouclier", label: "Bouclier", kind: "bouclier" },
  { id: "familier", label: "Familier / Monture", kind: "familier" },
  { id: "dofus1", label: "Dofus 1", kind: "dofus" },
  { id: "dofus2", label: "Dofus 2", kind: "dofus" },
  { id: "dofus3", label: "Dofus 3", kind: "dofus" },
  { id: "dofus4", label: "Dofus 4", kind: "dofus" },
  { id: "dofus5", label: "Dofus 5", kind: "dofus" },
  { id: "dofus6", label: "Dofus 6", kind: "dofus" },
];

// --- Points de caractéristiques ------------------------------------------------------------

/**
 * Coût d'un point dans une stat où l'on a déjà investi `invested` points.
 * Les parchemins ne comptent pas : seuls les points investis déterminent le palier.
 */
export function pointCost(stat: BaseStatKey, invested: number): number {
  if (stat === "vitalite") return 1;
  if (stat === "sagesse") return 3;
  // Force, Intelligence, Chance, Agilité : paliers de 100 sur la valeur investie.
  const reached = invested + 1; // valeur après ce point : le 100e point coûte 1, le 101e coûte 2
  if (reached <= 100) return 1;
  if (reached <= 200) return 2;
  if (reached <= 300) return 3;
  return 4;
}

/** Points dépensés pour investir `base` dans une stat (les parchemins n'interviennent pas). */
export function spentFor(stat: BaseStatKey, base: number): number {
  let total = 0;
  for (let k = 0; k < base; k++) total += pointCost(stat, k);
  return total;
}

/** Points disponibles : 5 par niveau à partir du niveau 2 (995 au niveau 200). */
export function availablePoints(level: number): number {
  return Math.max(0, (level - 1) * 5);
}

const num = (value: string) => parseNonNegativeInt(value) ?? 0;
const clampParchemin = (value: string) => Math.min(100, num(value));

// --- Forgemagie des objets : over, exo, transcendance ---------------------------------------
//
// Poids d'une valeur = valeur × poids de la stat. Règles :
//  - budget de l'objet : poids des overs + poids des exos <= 101 ;
//  - une ligne modifiée (over ou exo) ne dépasse pas 101 de poids au total ; une ligne de base non modifiée, si ;
//  - un malus peut être remonté jusqu'à 0, à poids divisé par 2 ;
//  - rune de transcendance : une par objet, ni exo ni over ; la ligne de la même stat ne dépasse pas 101 - palier
//    (elle est redescendue à la pose de la rune).

export const FORGE_LIMIT = 101;

/** Types d'objets sans forgemagie : Dofus, trophées, prysmaradites, familiers et montures. */
export const NON_FORGEABLE_TYPES = new Set<number>([23, 151, 217, 18, 121, 331, 332, 333]);
export const isForgeable = (item: Item) => !NON_FORGEABLE_TYPES.has(item.typeId);
const EPS = 1e-6; // tolérance pour les comparaisons de poids (nombres à virgule)

/** Plafonds « utilisables » : au-delà, la valeur réelle est affichée entre parenthèses. */
export const USABLE_CAPS: Record<number, number> = { [CHAR.PA]: 12, [CHAR.PM]: 6, [CHAR.PO]: 6, [CHAR.INVOCATION]: 6 };
/** Stats dont un seul exo compte sur tout le stuff (les autres exos du même type sont ignorés). */
export const SINGLE_EXO: Record<Exo, number> = { pa: CHAR.PA, pm: CHAR.PM, po: CHAR.PO };

export function statWeight(index: ItemsIndex, c: number): number | undefined {
  const weight = index.data.runeWeights?.[c];
  return typeof weight === "number" && weight > 0 ? weight : undefined;
}

export type ForgeLine = {
  index: number; // position de l'effet dans l'objet
  c: number;
  sign: 1 | -1;
  min: number;
  max: number;
  value: number; // jet retenu (valeur absolue pour un malus)
  over: number; // part au-delà du jet de base (ou malus remonté)
  overWeight: number;
  modified: boolean; // over sur la ligne (valeur à afficher en violet)
  transReduced: boolean; // ligne redescendue pour la rune de transcendance
};
export type ForgeState = {
  lines: ForgeLine[];
  exoWeight: number;
  totalWeight: number; // overs + exos (budget de 101)
  trans?: TransRune;
  transAllowed?: number; // valeur maximale de la ligne de la stat de la rune
  hasOverOrExo: boolean;
  errors: string[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Valeur maximale de la ligne d'une stat pour qu'une rune de ce palier soit légale (undefined = poids inconnu). */
export function transAllowedValue(index: ItemsIndex, rune: TransRune): number | undefined {
  const weight = statWeight(index, rune.c);
  return weight === undefined ? undefined : Math.floor((FORGE_LIMIT - rune.tier) / weight + EPS);
}

export function forgeState(index: ItemsIndex, item: Item, equipped: EquippedItem): ForgeState {
  const errors: string[] = [];
  const label = (c: number) => characteristicLabel(index, c);
  const trans = equipped.trans ? index.transRunes.get(equipped.trans.runeId) : undefined;
  const transAllowed = trans ? transAllowedValue(index, trans) : undefined;

  const lines: ForgeLine[] = [];
  item.effects.forEach((effect, i) => {
    if ("text" in effect) return;
    const weight = statWeight(index, effect.c);
    const value = equipped.rolls[i] ?? effect.max;
    let over = 0;
    let overWeight = 0;
    let transReduced = false;
    if (effect.sign > 0) {
      over = Math.max(0, value - effect.max);
      overWeight = over * (weight ?? 0);
      transReduced = !!trans && trans.c === effect.c && transAllowed !== undefined && value <= transAllowed && value < effect.max;
      // Jet sous le minimum : normal (forgemagie qui fait baisser une ligne), pas une erreur
      if (over > 0 && weight !== undefined && value * weight > FORGE_LIMIT + EPS) {
        errors.push(`${label(effect.c)} : une ligne modifiée ne peut pas dépasser ${FORGE_LIMIT} de poids (${round2(value * weight)}).`);
      }
    } else {
      // Malus : valeur absolue ; remonter vers 0 (en dessous du minimum de la fourchette) est un over à poids / 2.
      over = Math.max(0, effect.min - value);
      overWeight = (over * (weight ?? 0)) / 2;
      if (value > effect.max) errors.push(`${label(effect.c)} : malus au-delà de sa fourchette (${effect.max}).`);
    }
    if (over > 0 && weight === undefined) errors.push(`${label(effect.c)} : poids de forgemagie inconnu (relance l'import).`);
    lines.push({ index: i, c: effect.c, sign: effect.sign, min: effect.min, max: effect.max, value, over, overWeight, modified: over > 0, transReduced });
  });

  let exoWeight = 0;
  for (const exo of equipped.exos ?? []) {
    const weight = statWeight(index, exo.c);
    if (weight === undefined) {
      errors.push(`${label(exo.c)} : poids de forgemagie inconnu.`);
      continue;
    }
    if (exo.value <= 0) errors.push(`${label(exo.c)} : la valeur d'un exo doit être positive.`);
    if (lines.some((l) => l.c === exo.c)) errors.push(`${label(exo.c)} : stat déjà présente sur l'objet (modifie sa ligne).`);
    if (exo.value * weight > FORGE_LIMIT + EPS) {
      errors.push(`${label(exo.c)} : un exo ne peut pas dépasser ${FORGE_LIMIT} de poids (${round2(exo.value * weight)}).`);
    }
    exoWeight += exo.value * weight;
  }

  const totalWeight = lines.reduce((sum, l) => sum + l.overWeight, 0) + exoWeight;
  if (totalWeight > FORGE_LIMIT + EPS) errors.push(`Poids de forgemagie de l'objet : ${round2(totalWeight)} / ${FORGE_LIMIT}.`);

  const hasOverOrExo = lines.some((l) => l.over > 0) || (equipped.exos?.length ?? 0) > 0;

  if (trans) {
    if (hasOverOrExo) errors.push("Une rune de transcendance interdit tout exo et tout over sur l'objet.");
    const line = lines.find((l) => l.c === trans.c && l.sign > 0);
    if (line && transAllowed !== undefined && line.value > transAllowed) {
      errors.push(`${label(trans.c)} : ${line.value} dépasse le maximum de ${transAllowed} permis par la rune ${trans.name}.`);
    }
  }
  if (!isForgeable(item)) {
    // Objet sans forgemagie : les règles de poids n'ont pas de sens, seule la fourchette compte.
    const plain: string[] = [];
    for (const l of lines) {
      if (l.sign > 0 && l.value > l.max) plain.push(`${label(l.c)} : jet supérieur au maximum (${l.max}).`);
      if (l.sign < 0 && l.value > l.max) plain.push(`${label(l.c)} : malus au-delà de sa fourchette (${l.max}).`);
      if (l.sign < 0 && l.value < l.min) plain.push(`${label(l.c)} : malus en dessous de sa fourchette (${l.min}).`);
    }
    // Exo ou rune enregistrés avant l'interdiction : signalés au lieu d'être comptés en silence
    if ((equipped.exos?.length ?? 0) > 0 || equipped.trans) plain.push("Pas de forgemagie possible sur ce type d'objet.");
    return { lines, exoWeight, totalWeight, trans, transAllowed, hasOverOrExo, errors: plain };
  }
  return { lines, exoWeight, totalWeight, trans, transAllowed, hasOverOrExo, errors };
}

/** Stats proposées en exo : poids connu, absentes de l'objet et pas déjà en exo. */
export function exoCandidates(index: ItemsIndex, item: Item, equipped: EquippedItem): number[] {
  const present = new Set<number>([
    ...item.effects.flatMap((e) => ("c" in e ? [e.c] : [])),
    ...(equipped.exos ?? []).map((e) => e.c),
  ]);
  return Object.keys(index.data.runeWeights ?? {})
    .map(Number)
    .filter((c) => c > 0 && !present.has(c) && statWeight(index, c) !== undefined)
    .sort((a, b) => characteristicLabel(index, a).localeCompare(characteristicLabel(index, b), "fr"));
}

/** Erreurs si on ajoute cet exo (liste vide = l'exo est valide). */
export function checkExo(index: ItemsIndex, item: Item, equipped: EquippedItem, exo: ItemExo): string[] {
  if (equipped.trans) return ["Retire d'abord la rune de transcendance : elle interdit tout exo."];
  return forgeState(index, item, { ...equipped, exos: [...(equipped.exos ?? []), exo] }).errors;
}

/** Pose une rune de transcendance (en redescendant la ligne de la même stat si nécessaire), ou renvoie l'erreur. */
export function applyTrans(index: ItemsIndex, item: Item, equipped: EquippedItem, rune: TransRune): EquippedItem | string {
  const state = forgeState(index, item, { ...equipped, trans: null });
  if (state.hasOverOrExo) return "Retire d'abord les exos et les overs de l'objet : une rune de transcendance les interdit.";
  const allowed = transAllowedValue(index, rune);
  if (allowed === undefined) return "Poids de forgemagie inconnu pour cette stat : relance l'import des équipements.";
  const rolls = { ...equipped.rolls };
  let savedRoll: { index: number; value?: number } | undefined;
  const line = state.lines.find((l) => l.c === rune.c && l.sign > 0);
  if (line && line.value > allowed) {
    savedRoll = { index: line.index, ...(equipped.rolls[line.index] !== undefined ? { value: equipped.rolls[line.index] } : {}) };
    rolls[line.index] = allowed;
  }
  return { ...equipped, rolls, trans: { runeId: rune.id, ...(savedRoll ? { savedRoll } : {}) } };
}

/** Retire la rune de transcendance : la ligne de la même stat revient à son jet parfait (maximum). */
export function removeTrans(index: ItemsIndex, item: Item, equipped: EquippedItem): EquippedItem {
  const rolls = { ...equipped.rolls };
  const runeC = equipped.trans ? index.transRunes.get(equipped.trans.runeId)?.c : undefined;
  item.effects.forEach((effect, i) => {
    if ("c" in effect && effect.sign > 0 && (effect.c === runeC || i === equipped.trans?.savedRoll?.index)) delete rolls[i];
  });
  return { ...equipped, rolls, trans: null };
}

// --- Calcul complet -----------------------------------------------------------------------

export type ActiveSet = { set: ItemSet; count: number; bonus: ItemEffect[] };
export type StatsResult = {
  totals: Map<number, number>; // caractéristique -> total
  equipment: Map<number, number>; // part apportée par l'équipement (objets, panoplies, forgemagie)
  pointsAvailable: number;
  pointsSpent: number;
  spentByStat: Record<BaseStatKey, number>;
  activeSets: ActiveSet[];
  warnings: string[]; // avertissements généraux (ex. trop de points investis)
  // Avertissements d'un objet porté, par emplacement : introuvable, équipé deux fois, erreurs de forgemagie.
  // (Le niveau requis et les conditions d'équipement sont évalués à part : voir criteria.ts.)
  slotWarnings: Partial<Record<SlotId, string[]>>;
  exoHolders: Record<Exo, string[]>; // objets portant un exo PA / PM / PO (un seul compte)
  bonuses: Map<number, number>; // part apportée par les bonus actifs
  enemyDamageTaken: number; // part des dommages finaux venant des « dommages subis » des ennemis (en %)
};

/** Valeur retenue pour l'effet i d'un objet porté : jet choisi, sinon jet maximum. */
export function rollValue(equipped: EquippedItem, effect: ItemEffect, index: number): number {
  if ("text" in effect) return 0;
  return equipped.rolls[index] ?? effect.max;
}

/** extraBonuses : bonus actifs à ajouter aux totaux (voir bonus.ts, activeBoostValues). */
/** « Pourcentage de résistance aux dommages » : s'applique à chaque élément. */
export const RESIST_PERCENT_ALL = 101;
/** Résistances % Neutre, Terre, Feu, Eau, Air (caractéristiques 37, 33, 34, 35, 36 de l'API). */
export const ELEMENT_RESIST_PERCENT = [37, 33, 34, 35, 36];

export function computeStats(
  character: Character,
  index: ItemsIndex | null,
  extraBonuses: { c: number; value: number; enemyTaken?: boolean; percent?: boolean }[] = [],
): StatsResult {
  const level = characterLevel(character);
  const totals = new Map<number, number>();
  const equipment = new Map<number, number>();
  // « % de résistance aux dommages » (101, ex. Bellaura Ivoire) = ce % dans chaque élément : réparti sur les
  // 5 résistances % pour s'afficher et se cumuler avec elles, plutôt que dans une ligne à part.
  // « Dommages » fixes (16) : comme en jeu, ajoutés aux dommages de chaque élément (10 Dommages = +10 dans chacun).
  // Le calcul de dégâts additionne Dommages + Dommages de l'élément : le résultat ne change pas.
  const add = (map: Map<number, number>, c: number, value: number) => {
    const targets = c === RESIST_PERCENT_ALL ? ELEMENT_RESIST_PERCENT : c === CHAR.DOMMAGES ? ELEMENT_DAMAGE : [c];
    for (const target of targets) map.set(target, (map.get(target) ?? 0) + value);
  };
  const warnings: string[] = [];

  // Valeurs de base du perso : 6 PA (+1 au niveau 100), 3 PM, 1 invocation, 100 de prospection.
  add(totals, CHAR.PA, level >= 100 ? 7 : 6);
  add(totals, CHAR.PM, 3);
  add(totals, CHAR.INVOCATION, 1);
  add(totals, CHAR.PROSPECTION, 100);
  // Points de vie : 55 au niveau 1, +5 par niveau (1050 au niveau 200) ; la Vitalité est ajoutée à la fin.
  add(totals, CHAR.PV, 50 + 5 * level);


  // Points investis + parchemins
  const spentByStat = {} as Record<BaseStatKey, number>;
  let pointsSpent = 0;
  for (const stat of BASE_STAT_KEYS) {
    const base = num(character.base[stat]);
    const parchemin = clampParchemin(character.parchemins[stat]);
    spentByStat[stat] = spentFor(stat, base);
    pointsSpent += spentByStat[stat];
    add(totals, BASE_STAT_CHAR[stat], base + parchemin);
  }
  const pointsAvailable = availablePoints(level);
  if (pointsSpent > pointsAvailable) {
    warnings.push(`Trop de points investis : ${pointsSpent} pour ${pointsAvailable} disponibles au niveau ${level}.`);
  }

  // Équipement
  const activeSets: ActiveSet[] = [];
  const slotWarnings: Partial<Record<SlotId, string[]>> = {};
  const warnSlot = (slot: SlotId, message: string) => (slotWarnings[slot] ??= []).push(message);
  const exoHolders: Record<Exo, string[]> = { pa: [], pm: [], po: [] };
  const singleExoValue: Record<Exo, number> = { pa: 0, pm: 0, po: 0 };
  if (index) {
    const setItems = new Map<number, Set<number>>(); // panoplie -> objets distincts portés
    const seen = new Map<number, SlotId>();
    const slotLabel = (slot: SlotId) => SLOTS.find((s) => s.id === slot)?.label ?? slot;
    for (const [slot, equipped] of Object.entries(character.stuff) as [SlotId, EquippedItem][]) {
      const item = index.items.get(equipped.itemId);
      if (!item) {
        warnSlot(slot, `Objet introuvable (id ${equipped.itemId}) : relance l'import des équipements.`);
        continue;
      }
      const first = seen.get(item.id);
      if (first) {
        // Un même objet ne peut pas être porté deux fois : les deux emplacements sont signalés
        const message = `Objet équipé deux fois (${slotLabel(first)} et ${slotLabel(slot)})`;
        warnSlot(first, message);
        warnSlot(slot, message);
      } else {
        seen.set(item.id, slot);
      }
      item.effects.forEach((effect, i) => {
        if ("text" in effect) return;
        const value = effect.sign * rollValue(equipped, effect, i);
        add(totals, effect.c, value);
        add(equipment, effect.c, value);
      });
      // Forgemagie de l'objet : exos et rune de transcendance
      for (const exo of equipped.exos ?? []) {
        const single = (Object.entries(SINGLE_EXO) as [Exo, number][]).find(([, c]) => c === exo.c)?.[0];
        if (single) {
          // PA / PM / PO : un seul exo compte sur tout le stuff (ajouté après la boucle)
          exoHolders[single].push(item.name);
          singleExoValue[single] = Math.max(singleExoValue[single], exo.value);
        } else {
          add(totals, exo.c, exo.value);
          add(equipment, exo.c, exo.value);
        }
      }
      const rune = equipped.trans ? index.transRunes.get(equipped.trans.runeId) : undefined;
      if (rune) {
        add(totals, rune.c, rune.value);
        add(equipment, rune.c, rune.value);
      }
      if (equipped.exos?.length || equipped.trans || Object.keys(equipped.rolls).length) {
        for (const error of forgeState(index, item, equipped).errors) warnSlot(slot, error);
      }
      if (item.setId) {
        const items = setItems.get(item.setId) ?? new Set<number>();
        items.add(item.id); // un objet en double ne compte qu'une fois pour la panoplie
        setItems.set(item.setId, items);
      }
    }
    for (const [setId, items] of setItems) {
      const set = index.sets.get(setId);
      if (!set) continue;
      const count = items.size;
      // bonuses[n - 1] = bonus pour n objets portés (ex. panoplie de 3 : [1 objet, 2 objets, 3 objets],
      // le premier rang étant presque toujours vide)
      const bonus = set.bonuses[Math.min(count, set.bonuses.length) - 1] ?? [];
      activeSets.push({ set, count, bonus });
      for (const effect of bonus) {
        if ("text" in effect) continue;
        add(totals, effect.c, effect.sign * effect.max);
        add(equipment, effect.c, effect.sign * effect.max);
      }
    }
  }

  // Exos PA / PM / PO : un seul compte. Forgemagie globale de la fiche : ignorée si un objet porte cet exo.
  for (const exo of ["pa", "pm", "po"] as Exo[]) {
    const value = exoHolders[exo].length > 0 ? singleExoValue[exo] : character.forgemagie[exo] ? 1 : 0;
    if (value) {
      add(totals, SINGLE_EXO[exo], value);
      add(equipment, SINGLE_EXO[exo], value);
    }
  }

  // Bonus actifs (passifs, sorts, saisies) : ajoutés aux totaux, avant le calcul des PV (un bonus de Vitalité compte)
  const bonuses = new Map<number, number>();
  let enemyDamageTaken = 0;
  for (const bonus of extraBonuses) {
    if (bonus.percent) continue; // appliqués ensuite, sur le total
    add(totals, bonus.c, bonus.value);
    add(bonuses, bonus.c, bonus.value);
    if (bonus.enemyTaken) enemyDamageTaken += bonus.value;
  }
  // Bonus en % d'une stat (ex. +25 % de Vitalité) : sur le total déjà calculé (base, équipement, bonus fixes),
  // pourcentages additionnés, arrondi à l'inférieur (hypothèse)
  const percents = new Map<number, number>();
  for (const bonus of extraBonuses) if (bonus.percent) percents.set(bonus.c, (percents.get(bonus.c) ?? 0) + bonus.value);
  for (const [c, pct] of percents) {
    const extra = Math.floor(((totals.get(c) ?? 0) * pct) / 100);
    add(totals, c, extra);
    add(bonuses, c, extra);
  }

  // 1 point de Vitalité = 1 point de vie (Vitalité totale : base, parchemins, équipement, panoplies, bonus).
  add(totals, CHAR.PV, totals.get(CHAR.VITALITE) ?? 0);

  // Stats secondaires données par les caractéristiques totales (règles du jeu, fournies par l'utilisateur) :
  // 1 Force = +5 Pods (1000 de base) ; 10 Agilité = +1 Tacle et +1 Fuite ; 10 Chance = +1 Prospection ;
  // 10 Sagesse = +1 Esquive PA/PM et +1 Retrait PA/PM ; 1 point de Force, Intelligence, Chance ou Agilité = +1 Initiative.
  const stat = (c: number) => totals.get(c) ?? 0;
  const per10 = (c: number) => Math.trunc(stat(c) / 10);
  add(totals, CHAR.PODS, 1000 + 5 * stat(CHAR.FORCE));
  add(totals, CHAR.TACLE, per10(CHAR.AGILITE));
  add(totals, CHAR.FUITE, per10(CHAR.AGILITE));
  add(totals, CHAR.PROSPECTION, per10(CHAR.CHANCE));
  for (const c of [CHAR.ESQUIVE_PA, CHAR.ESQUIVE_PM, CHAR.RETRAIT_PA, CHAR.RETRAIT_PM]) add(totals, c, per10(CHAR.SAGESSE));
  add(totals, CHAR.INITIATIVE, stat(CHAR.FORCE) + stat(CHAR.INTELLIGENCE) + stat(CHAR.CHANCE) + stat(CHAR.AGILITE));

  return { totals, equipment, pointsAvailable, pointsSpent, spentByStat, activeSets, warnings, slotWarnings, exoHolders, bonuses, enemyDamageTaken };
}

/** Totaux -> stats de la page Calcul. Un total négatif (malus) compte pour 0, le calcul refusant le négatif. */
export function calcStats(result: StatsResult): { stats: Record<StatKey, string>; clamped: StatKey[] } {
  const stats = {} as Record<StatKey, string>;
  const clamped: StatKey[] = [];
  for (const [key, c] of Object.entries(CALC_STAT_CHAR) as [StatKey, number][]) {
    const total = result.totals.get(c) ?? 0;
    if (total < 0) clamped.push(key);
    stats[key] = String(Math.max(0, total));
  }
  return { stats, clamped };
}

// --- Affichage des caractéristiques --------------------------------------------------------

const ELEMENT_NAMES = new Set(["Terre", "Feu", "Eau", "Air", "Neutre"]);

/** Libellé lisible d'une caractéristique : « Terre » de la catégorie dommages devient « Dommages Terre », etc. */
export function characteristicLabel(index: ItemsIndex | null, c: number): string {
  const info = index?.data.characteristics[c];
  if (!info) return `Caractéristique ${c}`;
  if (info.categoryId === 4 && (ELEMENT_NAMES.has(info.name) || info.name === "Critiques" || info.name === "Poussée")) {
    return `Dommages ${info.name}`;
  }
  if (info.categoryId === 5) return `Résistance ${info.name}`;
  return info.name;
}

export const CATEGORY_LABELS: Record<number, string> = {
  2: "Caractéristiques principales",
  3: "Caractéristiques secondaires",
  4: "Dommages",
  5: "Résistances",
};
