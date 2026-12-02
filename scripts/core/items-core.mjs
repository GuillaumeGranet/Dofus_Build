// Conversion des équipements, panoplies et runes de l'API DofusDB au format de l'app (public/data/items.json).
// Commun au script d'import complet (Node) et à la mise à jour dans l'app (navigateur) : aucune dépendance à Node.

import { ITEM_PASSIVE_EFFECT, spellPassive } from "../bonus-lib.mjs";
import { classifyDescription, renderEffectText } from "./effects.mjs";

// Types d'objets par emplacement (ids relevés dans /item-types).
export const SLOT_TYPES = {
  amulette: [1],
  arme: [2, 3, 4, 5, 6, 7, 8, 19, 20, 21, 22, 114, 271], // arc, baguette, bâton, dague, épée, marteau, pelle, hache, outil, pioche, faux, arme magique, lance
  anneau: [9],
  ceinture: [10],
  bottes: [11],
  coiffe: [16],
  cape: [17],
  bouclier: [82],
  familier: [18, 121, 331, 332, 333], // familier, montilier, dragodinde, muldo, volkorne
  dofus: [23, 151, 217], // dofus, trophée, prysmaradite
};
export const TYPE_IDS = [...new Set(Object.values(SLOT_TYPES).flat())];
export const TRANS_RUNE_TYPE = 211;
export const FUTURE_RUNE_TYPES = [341, 340, 233]; // dracorunes, fragments, runes astrales (règles à définir)
const TIER_WEIGHTS = [
  [/^Rune Rata\b/i, 80],
  [/^Rune Pata\b/i, 60],
  [/^Rune Ta\b/i, 40],
];

/** Caractéristiques de l'API -> { id: { name, keyword, categoryId, order } }. */
export function convertCharacteristics(rows) {
  const characteristics = {};
  for (const c of rows) {
    if (typeof c.id !== "number" || c.id < 0) continue;
    characteristics[c.id] = { name: c.name?.fr ?? c.keyword ?? `Caractéristique ${c.id}`, keyword: c.keyword ?? "", categoryId: c.categoryId ?? 1, order: c.order ?? 0 };
  }
  return characteristics;
}

/**
 * characteristics : celles de l'import (objet id -> fiche) ; runeWeights : poids de forgemagie, complétés au fil
 * des conversions (passer ceux du fichier existant pour une mise à jour partielle).
 */
export function createItemConverter({ api, characteristics, runeWeights = {} }) {
  const { get, getEffect } = api;
  const characteristicIds = new Set(Object.keys(characteristics).map(Number));
  const usedCharacteristics = new Set();
  const stats = { weapons: 0, passiveFailures: [] };

  /**
   * Effet d'objet ou de panoplie -> { c, min, max, sign } pour une caractéristique, ou { text } sinon.
   * from / to = jet minimum / maximum (to = 0 : valeur fixe). Le signe vient de la fiche de l'effet ("-" = malus).
   */
  async function toItemEffect(effect) {
    const def = await getEffect(effect.effectId);
    const min = effect.from ?? 0;
    const max = effect.to > 0 ? effect.to : min;
    const operator = def?.characteristicOperator ?? "";
    const c = effect.characteristic ?? def?.characteristic;
    if (operator === "+" && c > 0 && typeof def?.effectPowerRate === "number" && def.effectPowerRate > 0) {
      runeWeights[c] = Math.round(def.effectPowerRate * 10000) / 10000; // 0.20000000298 -> 0.2
    }
    if (characteristicIds.has(c) && c > 0 && (operator === "+" || operator === "-")) {
      usedCharacteristics.add(c);
      if (operator === "-") {
        // Malus : l'API donne des valeurs négatives (-200). On stocke la valeur absolue, le signe porte le sens.
        const a = Math.abs(effect.from ?? 0);
        const b = effect.to ? Math.abs(effect.to) : a;
        return { c, min: Math.min(a, b), max: Math.max(a, b), sign: -1 };
      }
      return { c, min, max, sign: 1 };
    }
    // Effet sans caractéristique (ou de type « vol ») : affiché en texte, non compté dans les stats.
    const template = def?.description?.fr ?? "";
    const text = template ? renderEffectText(template, { diceNum: min, diceSide: effect.to ?? 0, value: effect.value ?? 0 }).replace(/--(?=\d)/g, "-") : "";
    return text ? { text } : null;
  }

  async function convertEffects(effects) {
    const out = [];
    for (const effect of effects ?? []) {
      const converted = await toItemEffect(effect);
      if (converted) out.push(converted);
    }
    return out;
  }

  /** Données de frappe d'une arme (coût, portée, critique, lignes de dégâts / vols / soins), ou null. */
  async function weaponData(item) {
    if (typeof item.apCost !== "number" || item.apCost <= 0) return null;
    const lines = [];
    for (const effect of item.effects ?? []) {
      const def = await getEffect(effect.effectId);
      const kind = classifyDescription(def?.description?.fr ?? "");
      if (!kind || !["neutre", "terre", "feu", "eau", "air"].includes(kind.element)) continue;
      const min = Math.abs(effect.from ?? 0);
      const max = effect.to ? Math.abs(effect.to) : min;
      lines.push({ kind: kind.kind, element: kind.element, min: Math.min(min, max), max: Math.max(min, max) });
    }
    return {
      ap: item.apCost,
      minRange: item.minRange ?? 1,
      range: item.range ?? 1,
      critChance: item.criticalHitProbability ?? 0,
      critBonus: item.criticalHitBonus ?? 0,
      maxCastPerTurn: item.maxCastPerTurn ?? 1,
      lines,
    };
  }

  const passiveDeps = {
    get,
    getEffect,
    describe: (effect, def) => renderEffectText(def?.description?.fr ?? "", effect),
    skipText: (effect, def) => !!classifyDescription(def?.description?.fr ?? ""), // dégâts d'un sort passif
  };

  /** Objet de l'API -> { item, passive } au format de l'app (passive : sort passif de l'objet, ou null). */
  async function convertItem(item, fallbackTypeId) {
    const effects = await convertEffects(item.effects);
    let passive = null;
    // L'effet du passif est dans possibleEffects (pas dans effects) : sa valeur est l'id du sort, puis le grade
    const passiveEffect = (item.possibleEffects ?? []).find((e) => e.effectId === ITEM_PASSIVE_EFFECT);
    if (passiveEffect) {
      passive = await spellPassive(passiveEffect.diceNum, passiveEffect.diceSide, passiveDeps);
      if (!passive) stats.passiveFailures.push(`${item.name?.fr ?? item.id} : sort ${passiveEffect.diceNum} introuvable`);
    }
    const weapon = await weaponData(item);
    if (weapon) stats.weapons++;
    return {
      item: {
        id: item.id,
        name: item.name?.fr ?? `Objet ${item.id}`,
        level: item.level ?? 1,
        typeId: item.typeId ?? fallbackTypeId,
        setId: typeof item.itemSetId === "number" && item.itemSetId > 0 ? item.itemSetId : null,
        icon: item.iconId ? `items/${item.iconId}.png` : null,
        criteria: item.criterions || "",
        exchangeable: item.exchangeable !== false, // false : version liée, masquée si une version échangeable existe
        effects,
        ...(weapon ? { weapon } : {}),
      },
      passive,
    };
  }

  /** Panoplie : bonuses[n - 1] = bonus pour n objets portés. */
  async function convertSet(set) {
    const bonuses = [];
    for (const tier of set.effects ?? []) bonuses.push(await convertEffects(tier));
    // L'API donne la fiche complète de chaque objet de la panoplie : on ne garde que son id (les objets sont déjà
    // dans items ; garder les fiches multipliait la taille de items.json par 10).
    const items = (set.items ?? []).map((entry) => (typeof entry === "number" ? entry : Number(entry?.id))).filter(Number.isFinite);
    return { id: set.id, name: set.name?.fr ?? `Panoplie ${set.id}`, items, bonuses };
  }

  /** Rune de transcendance : une stat, une valeur fixe et un palier (Ta 40 / Pata 60 / Rata 80) tiré du nom. */
  async function convertTransRune(rune) {
    const name = rune.name?.fr ?? `Rune ${rune.id}`;
    const tier = TIER_WEIGHTS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
    let stat = null;
    for (const effect of rune.effects ?? []) {
      const converted = await toItemEffect(effect);
      if (converted && "c" in converted && converted.sign > 0) stat = converted; // effets 2825-2827 (sans stat) ignorés
    }
    if (!stat || !tier) return { anomaly: `${name} (${!stat ? "pas de stat" : "palier introuvable dans le nom"})` };
    return { rune: { id: rune.id, name, level: rune.level ?? 1, icon: rune.iconId ? `items/${rune.iconId}.png` : null, c: stat.c, value: stat.max, tier } };
  }

  const convertFutureRune = (rune, typeId) => ({
    id: rune.id,
    name: rune.name?.fr ?? `Objet ${rune.id}`,
    typeId,
    level: rune.level ?? 1,
    description: rune.description?.fr ?? "",
    effects: (rune.effects ?? []).map((e) => ({ effectId: e.effectId, from: e.from ?? 0, to: e.to ?? 0, characteristic: e.characteristic ?? 0 })),
  });

  return { convertItem, convertSet, convertTransRune, convertFutureRune, runeWeights, usedCharacteristics, stats };
}
