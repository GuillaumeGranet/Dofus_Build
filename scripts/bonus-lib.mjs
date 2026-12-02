// Bonus (« boosts ») contenus dans les sorts de l'API DofusDB, partagés par les deux scripts d'import :
//   - passifs d'objets : un objet porte l'effet 1175 dont la valeur est l'id d'un sort (ex. Dofus Pourpre -> sort 8395
//     « Pourpre Profond ») ; le grade utilisé est le second nombre de l'effet ;
//   - boosts des sorts de classe (ex. Feu Sacré : +70 Puissance) ;
//   - auras de lignée (ex. Bellaura Pourpre : +80 Puissance au lanceur et aux alliés).
//
// Un bonus = un effet de caractéristique (opérateur + ou -) d'un niveau de sort : stat, valeur, durée, cibles,
// déclencheur. Les dommages finaux sont la caractéristique 107 (effet 1171 « #1% Dommages finaux »).
// Les relais « lance le sort X » (effet 792, souvent sur déclencheur : ex. « D » = quand le porteur subit des dégâts)
// sont suivis, et le cumul maximum vient du niveau de sort où se trouve l'effet (maxStack, ex. 10 pour le Pourpre).

export const ITEM_PASSIVE_EFFECT = 1175; // objet -> sort passif (diceNum = id du sort, diceSide = grade)
// Relais « lance le sort #1 » (diceNum = id du sort, diceSide = grade), souvent sur déclencheur.
// Relevés dans les données : 792 (Dofus Pourpre), 1160 (Dofus Tacheté, Bellauras), 2160 (sorts de lignée).
const CAST_SPELL_EFFECTS = new Set([792, 1160, 2160]);
const MAX_DEPTH = 4; // profondeur maximale des chaînes de sorts suivies
const STATE_EFFECTS = new Set([950, 951]); // pose / retrait d'un état : pas un bonus en soi

/**
 * Cibles d'un effet, d'après son targetMask (liste séparée par des virgules).
 * Codes relevés dans les données : « c » / « C » = le lanceur, « a » / « g » = alliés, « A » = ennemis.
 * Les autres codes (b21, …) affinent la cible ; ils sont conservés bruts dans « mask ».
 */
export function targetsOf(mask) {
  const codes = String(mask ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const targets = new Set();
  for (const code of codes) {
    if (code === "c" || code === "C") targets.add("lanceur");
    else if (code === "a" || code === "g") targets.add("alliés");
    else if (code === "A") targets.add("ennemis");
  }
  return [...targets];
}

/** Bonus d'un effet de niveau de sort, ou null si l'effet ne modifie pas une caractéristique. */
export function toBoost(effect, def, level) {
  const c = def?.characteristic;
  const op = def?.characteristicOperator;
  if (!(c > 0) || (op !== "+" && op !== "-")) return null;
  const a = Math.abs(Number(effect.diceNum) || 0);
  const b = Number(effect.diceSide) > 0 ? Math.abs(Number(effect.diceSide)) : a;
  if (a === 0 && b === 0) return null;
  return {
    c,
    min: Math.min(a, b),
    max: Math.max(a, b),
    sign: op === "-" ? -1 : 1,
    duration: Number(effect.duration) || 0, // -1 = permanent (aura), 0 = instantané, > 0 = tours
    maxStack: Math.max(1, Number(level?.maxStack) || 1),
    targets: targetsOf(effect.targetMask),
    mask: effect.targetMask ?? "",
    trigger: effect.triggers ?? "",
    effectId: effect.effectId,
  };
}

/**
 * Effet hors caractéristique (bouclier, soins reçus, état…) : gardé en texte, pour que l'utilisateur choisisse.
 * Renvoie null si l'effet n'a pas de texte lisible (états masqués, effets techniques).
 */
/**
 * Effets sans caractéristique gardés : seulement ceux qui modifient des dégâts, c.-à-d. un multiplicateur
 * (« Dommages subis x110% ») ou un bonus de dégâts de base (« Chœur Cristallin : +6 dégâts de base »).
 * Le reste (taille d'aura, téléportation, attirance, bouclier, soins, pose d'aura…) n'est pas un bonus de stats
 * ou de dégâts : ignoré. Règle sur le texte du jeu plutôt qu'une liste d'ids d'effets, que je ne connais pas tous.
 */
export function isDamageModifierText(text) {
  const t = String(text).toLowerCase();
  // Bonus aux valeurs de base d'un sort (« Chœur Cristallin : +6 dégâts de base » / « +6 soins de base »)
  if (BASE_BONUS_TEXT.test(t)) return true;
  if (!/dommages|dégâts/.test(t)) return false;
  return /x\s*\d+\s*%/.test(t);
}
const BASE_BONUS_TEXT = /(dégâts|dommages|soins) de base/;

async function toTextBoost(effect, def, level, deps) {
  if (!deps.describe || effect.visibleInTooltip === false || STATE_EFFECTS.has(effect.effectId)) return null;
  if (deps.skipText?.(effect, def)) return null; // ex. lignes de dégâts d'un sort (calculées à part)
  const text = String((await deps.describe(effect, def)) ?? "")
    .replace(/--(?=\d)/g, "-")
    .trim();
  if (!/\p{L}/u.test(text)) return null; // pas de lettre : « 8395 », vide…
  if (!isDamageModifierText(text)) return null; // ni stat ni dégâts : inutile au calcul
  const a = Math.abs(Number(effect.diceNum) || 0);
  const b = Number(effect.diceSide) > 0 ? Math.abs(Number(effect.diceSide)) : a;
  return {
    c: 0, // pas de caractéristique : affiché, jamais ajouté aux stats
    text,
    // Bonus de base : le sort visé est la première valeur de l'effet (ex. 33225 = Chœur Cristallin)
    ...(BASE_BONUS_TEXT.test(text.toLowerCase()) ? { targetSpell: Number(effect.diceNum) || 0 } : {}),
    min: Math.min(a, b),
    max: Math.max(a, b),
    sign: 1,
    duration: Number(effect.duration) || 0,
    maxStack: Math.max(1, Number(level?.maxStack) || 1),
    targets: targetsOf(effect.targetMask),
    mask: effect.targetMask ?? "",
    trigger: effect.triggers ?? "",
    effectId: effect.effectId,
  };
}

/**
 * Bonus d'un niveau de sort, en suivant les relais « lance le sort X ».
 * deps = { get(path), getEffect(id), describe?(effect, def), skipText?(effect, def) } : fonctions du script appelant
 * (cache et pause entre requêtes compris) ; describe rend le texte d'un effet hors caractéristique (sans lui, ces
 * effets sont ignorés) ; skipText écarte des effets de ce texte (ex. les dégâts d'un sort).
 */
/**
 * L'effet n'a lieu que si un état est présent : code « e<id> » (sur la cible) ou « *e<id> » (sur le lanceur) dans
 * le targetMask. Ex. Bellauras : « A,e7299,*e7389 » = repousse un ennemi en état « Aubade 2/2 » quand le lanceur
 * est en « Aubade (lancer) » : c'est l'interaction avec le sort Aubade, pas un effet de l'aura.
 * « E<id> » (l'état est ABSENT) reste accepté : condition presque toujours remplie (ex. Dofus Tacheté g,E2215).
 */
export function requiresState(mask) {
  return String(mask ?? "")
    .split(",")
    .some((code) => /^\*?e\d+$/.test(code.trim()));
}

export async function collectLevelBoosts(level, deps, visited = new Set(), depth = 0) {
  const boosts = [];
  if (!level || depth > MAX_DEPTH) return boosts;
  for (const effect of [...(level.effects ?? [])]) {
    if (requiresState(effect.targetMask)) continue; // effet conditionnel (voir requiresState)
    const def = await deps.getEffect(effect.effectId);
    const boost = toBoost(effect, def, level);
    if (boost) {
      boosts.push(boost);
      continue;
    }
    if (CAST_SPELL_EFFECTS.has(effect.effectId)) {
      const sub = await spellLevelByGrade(effect.diceNum, effect.diceSide, deps, visited);
      if (sub) boosts.push(...(await collectLevelBoosts(sub, deps, visited, depth + 1)));
      continue;
    }
    const textBoost = await toTextBoost(effect, def, level, deps);
    if (textBoost) boosts.push(textBoost);
  }
  return boosts;
}

const spellCache = new Map();
async function getSpell(id, deps) {
  if (!spellCache.has(id)) spellCache.set(id, await deps.get(`/spells/${id}`).catch(() => null));
  return spellCache.get(id);
}

/** Niveau d'un sort pour un grade (1 par défaut) ; null si déjà visité (boucle) ou introuvable. */
async function spellLevelByGrade(spellId, grade, deps, visited) {
  const key = `${spellId}:${grade || 1}`;
  if (!spellId || visited.has(key)) return null;
  visited.add(key);
  const spell = await getSpell(spellId, deps);
  const levelIds = spell?.spellLevels ?? [];
  const levelId = levelIds[Math.max(0, (Number(grade) || 1) - 1)] ?? levelIds[levelIds.length - 1];
  return levelId ? deps.get(`/spell-levels/${levelId}`).catch(() => null) : null;
}

/**
 * Fusionne les bonus identiques (même stat, valeurs, sens et durée) :
 *  - trouvés à plusieurs étapes d'une chaîne (ex. Dofus Pourpre : +1 % de dommages finaux au grade 1 et au grade 2
 *    relancé) : on garde le plus grand cumul ;
 *  - appliqués à plusieurs cibles (ex. Bellaura Pourpre : +80 Puissance au lanceur, puis aux alliés) : cibles réunies.
 */
export function mergeBoosts(boosts) {
  const merged = new Map();
  for (const boost of boosts) {
    const key = [boost.c, boost.text ?? "", boost.min, boost.max, boost.sign, boost.duration].join("|");
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...boost, targets: [...boost.targets] });
      continue;
    }
    existing.maxStack = Math.max(existing.maxStack, boost.maxStack);
    for (const target of boost.targets) if (!existing.targets.includes(target)) existing.targets.push(target);
    if (boost.mask && !existing.mask.split(";").includes(boost.mask)) existing.mask = `${existing.mask};${boost.mask}`;
  }
  return [...merged.values()];
}

/** Description lisible (balises retirées). */
function clean(text) {
  return typeof text === "string"
    ? text.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/[ \t]+/g, " ").trim()
    : "";
}

/**
 * Passif d'un sort (objet ou lignée) : nom, description et bonus du grade demandé.
 * Renvoie null si le sort est introuvable.
 */
export async function spellPassive(spellId, grade, deps) {
  const spell = await getSpell(spellId, deps);
  if (!spell) return null;
  const visited = new Set();
  const level = await spellLevelByGrade(spellId, grade, deps, visited);
  return {
    spellId,
    name: spell.name?.fr ?? `Sort ${spellId}`,
    description: clean(spell.description?.fr),
    boosts: mergeBoosts(await collectLevelBoosts(level, deps, visited)),
  };
}
