// Import des classes et de leurs sorts depuis l'API DofusDB, commun aux scripts (Node) et à l'app (navigateur).
// Les entrées / sorties sont fournies par l'appelant :
//   io.readText(name) / io.writeText(name, text) : fichiers de données (ex. "spells/breed-21.json")
//   iconOf(spell) : chemin de l'icône du sort (le script la télécharge, l'app la laisse à la demande)
//
// Chaîne de données :
//   /breeds                     -> classes jouables : nom, ordre du jeu (sortIndex)
//   /spell-variants?breedId=X   -> sorts + ids de leurs niveaux (X = classe, 19 = sorts communs)
//   /spell-levels/{id}          -> effets normaux (effects) et critiques (criticalEffect)
//   /effects/{effectId}         -> description de l'effet, pour savoir si c'est des dégâts et de quel élément
//
// On classe les effets d'après leur description française plutôt qu'avec une liste d'identifiants écrite en dur.
//
// « Dernier patch » : breed-X.previous.json = version d'avant le dernier vrai changement. Un changement est repéré
// par l'empreinte des données brutes de l'API (sorts, niveaux, variantes), pas par leur date : DofusDB peut changer
// une date sans rien changer au jeu, et une évolution de l'app (nouveaux champs, sorts ajoutés) n'est pas un patch.

import { collectLevelBoosts, mergeBoosts, spellPassive } from "../bonus-lib.mjs";
import { API } from "./api.mjs";
import { classifyDescription, cleanDescription, fingerprint, renderEffectText } from "./effects.mjs";

export const COMMON_BREED = 19; // pseudo-classe de l'API qui regroupe les sorts communs à toutes les classes
// Passifs de classe absents des listes de sorts : l'API n'a pas de lien générique classe -> passifs, on les déclare.
// Bellaphone : les 6 auras de lignée (Bellaura Ébène, Ivoire…), dans les sorts du type « Auras Bellaphone » (4385).
const CLASS_PASSIVES = {
  21: { typeId: 4385, namePattern: /^Bellaura\s/ },
};

// Certains modèles citent un identifiant : « État #3 », « Invoque : #1 », « #1 : +#3 dégâts de base ».
const REFERENCE_PATTERNS = [
  { pattern: /^État\s*#(\d)/i, endpoint: "spell-states" },
  { pattern: /^Invoque\s*:\s*#(\d)/i, endpoint: "monsters" },
  { pattern: /^#(\d)\s*:/, endpoint: "spells" },
];

/** Fichier de sorts d'une classe (ou des sorts communs). */
export const spellFileName = (breedId) => (breedId === COMMON_BREED ? "commun" : `breed-${breedId}`);

export function createSpellImporter({ api, io, iconOf, breedIconOf = async () => null }) {
  const { get, fetchAll, getEffect } = api;
  const report = {
    zoneShapes: new Map(), // code de forme -> { count, example }
    unknownDamageEffects: new Map(), // effectId -> description
    unresolvedRefs: new Set(),
  };
  let currentSpellName = "";

  /** Zone brute d'un effet (forme = code de lettre Dofus, ex. 67 = "C"), interprétée ensuite par l'app. */
  function zoneOf(effect) {
    const zone = effect.zoneDescr;
    if (!zone || typeof zone.shape !== "number") return null;
    const stat = report.zoneShapes.get(zone.shape) ?? { count: 0, example: currentSpellName };
    stat.count++;
    report.zoneShapes.set(zone.shape, stat);
    return { shape: zone.shape, size: zone.param1 ?? 0, size2: zone.param2 ?? 0 };
  }

  const nameCache = new Map(); // "spell-states:7300" -> "Ouroboros" (ou null si introuvable)
  async function lookupName(endpoint, id) {
    const key = `${endpoint}:${id}`;
    if (!nameCache.has(key)) {
      let name = null;
      try {
        const data = await get(`/${endpoint}/${id}`);
        name = typeof data?.name?.fr === "string" && data.name.fr.trim() ? data.name.fr.trim() : null;
      } catch {
        // introuvable : l'identifiant restera affiché
      }
      nameCache.set(key, name);
      if (!name) report.unresolvedRefs.add(key);
    }
    return nameCache.get(key);
  }

  /** Remplace l'identifiant cité dans le modèle par le vrai nom, si on le trouve. */
  async function resolveReferences(template, effect) {
    const text = template.normalize("NFC");
    const params = { 1: effect.diceNum, 2: effect.diceSide, 3: effect.value };
    for (const { pattern, endpoint } of REFERENCE_PATTERNS) {
      const match = text.match(pattern);
      if (!match) continue;
      const id = params[match[1]];
      if (!id) return text;
      const name = await lookupName(endpoint, id);
      return name ? text.replace(`#${match[1]}`, name) : text;
    }
    return text;
  }

  /** damage : lignes de dégâts (calcul) ; entries : tous les effets visibles dans l'ordre du jeu. */
  async function processEffects(effects) {
    const damage = [];
    const entries = [];
    for (const effect of effects ?? []) {
      const data = await getEffect(effect.effectId);
      const description = data?.description?.fr ?? "";
      const classified = classifyDescription(description);
      if (classified && classified.kind !== "unknown") {
        const min = effect.diceNum;
        const max = effect.diceSide > 0 ? effect.diceSide : effect.diceNum; // diceSide = 0 : valeur fixe
        damage.push({
          kind: classified.kind,
          element: classified.element,
          min,
          max,
          duration: effect.duration ?? 0, // > 0 : effet sur plusieurs tours (poison...)
          chance: effect.random ?? 0, // > 0 : effet aléatoire (pourcentage)
          effectId: effect.effectId,
        });
        entries.push({ type: "damage", index: damage.length - 1, zone: zoneOf(effect) });
        continue;
      }
      if (classified?.kind === "unknown") report.unknownDamageEffects.set(effect.effectId, description);
      // Effets masqués dans l'infobulle du sort (indicateur DANS le niveau de sort) : pas affichés non plus.
      if (effect.visibleInTooltip === false) continue;
      const text = renderEffectText(await resolveReferences(description, effect), effect);
      if (!text) continue;
      entries.push({ type: "other", text, duration: effect.duration ?? 0, chance: effect.random ?? 0, effectId: effect.effectId, zone: zoneOf(effect) });
    }
    return { damage, entries };
  }

  async function levelEffects(level) {
    const normal = await processEffects(level.effects);
    const crit = await processEffects(level.criticalEffect);
    return { normal: normal.damage, crit: crit.damage, effects: normal.entries, critEffects: crit.entries };
  }

  const bonusDeps = {
    get,
    getEffect,
    describe: async (effect, def) => renderEffectText(await resolveReferences(def?.description?.fr ?? "", effect), effect),
    // Dégâts, vols de vie et soins du sort : calculés à part, ce ne sont pas des bonus
    skipText: (effect, def) => !!classifyDescription(def?.description?.fr ?? ""),
  };

  /** Un sort et tous ses niveaux, au format de l'app (avec les empreintes des données brutes). */
  async function buildSpell(spell, variant, group, extra = {}) {
    const name = spell.name?.fr ?? `Sort ${spell.id}`;
    currentSpellName = name;
    const levels = [];
    for (const levelId of spell.spellLevels ?? []) {
      const level = await get(`/spell-levels/${levelId}`);
      levels.push({
        id: level.id,
        updatedAt: level.updatedAt ?? null,
        hash: fingerprint(level), // empreinte des données brutes du niveau (repère un vrai changement)
        changed: false, // calculé après l'import : pastille jaune sur ce niveau dans l'app
        grade: level.grade,
        minPlayerLevel: level.minPlayerLevel,
        apCost: level.apCost,
        minRange: level.minRange,
        range: level.range,
        maxCastPerTurn: level.maxCastPerTurn,
        maxCastPerTarget: level.maxCastPerTarget,
        minCastInterval: level.minCastInterval,
        initialCooldown: level.initialCooldown,
        globalCooldown: level.globalCooldown,
        maxStack: level.maxStack,
        castInLine: level.castInLine,
        castInDiagonal: level.castInDiagonal,
        castTestLos: level.castTestLos,
        rangeCanBeBoosted: level.rangeCanBeBoosted,
        needFreeCell: level.needFreeCell,
        needTakenCell: level.needTakenCell,
        critChance: level.criticalHitProbability,
        ...(await levelEffects(level)),
        // Bonus du niveau (stats données au lanceur, aux alliés ou retirées aux ennemis), relais de sorts suivis
        boosts: mergeBoosts(await collectLevelBoosts(level, bonusDeps)),
        // Bonus en coup critique (ex. Maîtrise d'Arme : 300 Puissance des armes, 360 en critique)
        critBoosts: mergeBoosts(await collectLevelBoosts({ ...level, effects: level.criticalEffect ?? [] }, bonusDeps)),
      });
    }
    levels.sort((a, b) => a.grade - b.grade);
    const { spellLevels: _levels, ...spellOnly } = spell; // les niveaux ont leur propre empreinte
    const { spells: _spells, ...variantOnly } = variant;
    return {
      id: spell.id,
      variantId: variant.id,
      group,
      name,
      description: cleanDescription(spell.description?.fr),
      icon: await iconOf(spell),
      updatedAt: spell.updatedAt ?? null,
      variantUpdatedAt: variant.updatedAt ?? null,
      hash: fingerprint(spellOnly),
      variantHash: fingerprint({ ...variantOnly, spellIds: (variant.spells ?? []).map((s) => s.id) }),
      changed: false, // le sort lui-même (ses niveaux ont leur propre indicateur)
      variantChanged: false, // contour jaune sur la colonne sort + variante
      levels,
      ...extra,
    };
  }

  async function readJson(name) {
    const text = await io.readText(name);
    if (text === null || text === undefined) return null;
    try {
      return { text, data: JSON.parse(text) };
    } catch {
      return null;
    }
  }

  /** Empreintes d'une version ; null si absente ou d'un ancien format sans empreintes (rien n'est alors signalé). */
  function hashesOf(version) {
    if (!version) return null;
    const spells = new Map();
    const levels = new Map();
    const variants = new Map();
    for (const spell of version.spells ?? []) {
      if (spell.lineageAura) continue; // ajoutées par l'app (Bellauras) : jamais comptées comme un patch
      if (spell.hash) spells.set(spell.id, spell.hash);
      if (spell.variantHash) variants.set(spell.variantId, spell.variantHash);
      for (const level of spell.levels ?? []) if (level.hash) levels.set(level.id, level.hash);
    }
    return spells.size + levels.size > 0 ? { spells, levels, variants } : null;
  }

  /** Vrai si l'empreinte diffère de la référence (ou si l'élément est nouveau, quand la référence a des empreintes). */
  const differs = (reference, id, hash) => !!reference && !!hash && reference.get(id) !== hash;

  function markChanges(spells, reference) {
    const changes = { spells: [], levels: [], variants: new Set() };
    for (const spell of spells) {
      const ignore = !reference || spell.lineageAura;
      spell.changed = !ignore && differs(reference.spells, spell.id, spell.hash);
      spell.variantChanged = !ignore && differs(reference.variants, spell.variantId, spell.variantHash);
      for (const level of spell.levels) level.changed = !ignore && differs(reference.levels, level.id, level.hash);
      if (spell.changed || spell.levels.some((l) => l.changed)) changes.spells.push(spell.name);
      for (const l of spell.levels) if (l.changed) changes.levels.push(`${spell.name} (grade ${l.grade})`);
      if (spell.variantChanged) changes.variants.add(spell.variantId);
    }
    return changes;
  }
  const countChanges = (c) => c.spells.length + c.levels.length + c.variants.size;

  /**
   * Importe les sorts d'une classe (ou les sorts communs) dans son fichier. La version actuelle devient la version
   * précédente seulement si le contenu a vraiment changé.
   */
  async function importSpellFile({ breedId, group, label, onSpell }) {
    const fileName = spellFileName(breedId);
    const outName = `spells/${fileName}.json`;
    const previousName = `spells/${fileName}.previous.json`;
    const current = await readJson(outName);
    const previous = await readJson(previousName);
    const spells = [];
    const seen = new Set(); // évite les doublons si un sort apparaissait dans deux variantes
    for (const variant of await fetchAll(`/spell-variants?breedId=${breedId}&lang=fr`)) {
      for (const spell of variant.spells ?? []) {
        if (seen.has(spell.id)) continue;
        seen.add(spell.id);
        spells.push(await buildSpell(spell, variant, group));
        onSpell?.(spell);
      }
    }
    // Une classe sans aucun sort renvoyé par l'API : on ne remplace pas un fichier existant par un fichier vide.
    if (spells.length === 0 && current?.data?.spells?.length) return { label, fileName, spells, skipped: true };

    // Passifs de la classe (ex. Bellauras de la Bellaphone), ajoutés comme sorts « commun » liés à leur lignée
    const passives = [];
    let passiveError = null;
    const passiveConfig = CLASS_PASSIVES[breedId];
    if (passiveConfig) {
      try {
        for (const spell of await fetchAll(`/spells?typeId=${passiveConfig.typeId}&lang=fr`)) {
          if (!passiveConfig.namePattern.test(spell.name?.fr ?? "")) continue;
          const passive = await spellPassive(spell.id, 1, bonusDeps);
          if (passive) passives.push({ ...passive, icon: await iconOf(spell) });
          const full = { ...spell, ...(await get(`/spells/${spell.id}`).catch(() => ({}))) };
          spells.push(await buildSpell(full, { id: 0, updatedAt: full.updatedAt }, "commun", { lineageAura: true }));
        }
      } catch (error) {
        passiveError = error.message; // les sorts de la classe restent enregistrés
      }
    }

    const currentHashes = hashesOf(current?.data);
    const newPatch = !!currentHashes && countChanges(markChanges(spells, currentHashes)) > 0;
    // Nouveau patch : la version actuelle devient la précédente ; sinon on garde la précédente et ses pastilles.
    const reference = newPatch ? currentHashes : hashesOf(previous?.data);
    const changes = markChanges(spells, reference);
    if (newPatch) await io.writeText(previousName, current.text);
    const file = { source: API, breed: breedId, importedAt: new Date().toISOString(), spells, ...(passives.length ? { passives } : {}) };
    await io.writeText(outName, JSON.stringify(file));
    return { label, fileName, spells, passives, passiveError, reference, newPatch, changes, firstVersion: !currentHashes, skipped: false };
  }

  /** Classes jouables, dans l'ordre du jeu. */
  async function fetchBreeds() {
    const breeds = [];
    for (const breed of await fetchAll("/breeds?lang=fr")) {
      if (breed.id === COMMON_BREED) continue;
      breeds.push({
        id: breed.id,
        name: breed.shortName?.fr ?? `Classe ${breed.id}`,
        sortIndex: typeof breed.sortIndex === "number" ? breed.sortIndex : null,
        icon: await breedIconOf(breed),
      });
    }
    return breeds.sort((a, b) => (a.sortIndex ?? 999) - (b.sortIndex ?? 999) || a.id - b.id);
  }

  return { importSpellFile, fetchBreeds, report, nameCache };
}
