// Sorts importés (voir scripts/import-spells.mjs) : liste des classes chargée au démarrage,
// sorts d'une classe chargés à la demande (un fichier par classe + les sorts communs).
import { readDataFile } from "./dataStore";
import { ELEMENTS, ElementId } from "./character";
import type { Boost, Passive } from "./bonus";

/** Élément déterminé au combat : meilleur, pire ou aléatoire. L'utilisateur le choisit dans l'app. */
export type VariableElement = "best" | "worst" | "random";
export type LineElement = ElementId | VariableElement;

export type DamageLine = {
  kind: "damage" | "steal" | "heal"; // steal = vol de vie ; heal = soins (formule des soins)
  element: LineElement;
  min: number;
  max: number;
  duration: number; // > 0 : effet sur plusieurs tours
  chance: number; // > 0 : effet aléatoire (pourcentage)
  effectId: number;
};

/** Un effet dans l'ordre du jeu : soit une ligne de dégâts (index dans normal/crit), soit un autre effet en texte. */
/** Zone d'un effet telle que donnée par l'API : forme = code de lettre Dofus (ex. 67 = "C"), taille = param1. */
export type EffectZone = { shape: number; size: number; size2: number };

export type EffectEntry =
  | { type: "damage"; index: number; zone?: EffectZone | null }
  | { type: "other"; text: string; duration: number; chance: number; effectId: number; zone?: EffectZone | null };

export type SpellLevel = {
  id: number;
  grade: number;
  minPlayerLevel: number;
  apCost: number;
  minRange?: number; // absents des imports faits avant l'ajout de la portée
  range?: number;
  critChance: number;
  // Conditions de lancer (absentes des imports faits avant cet ajout ; 0 = pas de limite)
  maxCastPerTurn?: number;
  maxCastPerTarget?: number;
  minCastInterval?: number;
  initialCooldown?: number;
  globalCooldown?: number;
  maxStack?: number;
  castInLine?: boolean;
  castInDiagonal?: boolean;
  castTestLos?: boolean;
  rangeCanBeBoosted?: boolean;
  needFreeCell?: boolean;
  needTakenCell?: boolean;
  normal: DamageLine[];
  crit: DamageLine[];
  updatedAt?: string | null; // date de mise à jour dans l'API
  changed?: boolean; // modifié depuis l'import précédent (pastille jaune)
  effects?: EffectEntry[]; // tous les effets visibles (absents des imports faits avant cet ajout)
  critEffects?: EffectEntry[];
  boosts?: Boost[]; // bonus du niveau (stats données ou retirées), absents des imports d'avant les bonus actifs
  critBoosts?: Boost[]; // bonus du niveau en coup critique (imports récents)
};

export type SpellGroup = "classe" | "commun";

export type Spell = {
  id: number;
  variantId: number;
  group?: SpellGroup; // absent dans les imports faits avant l'ajout des sorts communs
  name: string;
  description?: string; // absente des imports faits avant l'ajout des descriptions
  icon?: string | null; // chemin relatif à public/ (ex. "spells/sort_13847.png"), null si non téléchargée
  updatedAt?: string | null; // date de mise à jour du sort dans l'API
  variantUpdatedAt?: string | null; // date de mise à jour du couple sort + variante
  changed?: boolean; // le sort lui-même a changé depuis l'import précédent
  variantChanged?: boolean; // le couple sort + variante a changé depuis l'import précédent
  lineageAura?: boolean; // Bellaura (passif de lignée) : affichée au-dessus de son sort de lignée
  levels: SpellLevel[];
};

export const SPELL_GROUP_LABELS: Record<SpellGroup, string> = {
  classe: "Sorts de classe",
  commun: "Sorts communs",
};

/** Minuscules sans accents : "Zéphyr" -> "zephyr", pour une recherche tolérante. */
export function normalizeSearch(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export type SpellFile = {
  source: string | null;
  breed: number;
  importedAt: string | null;
  icons?: Record<string, string | null>; // icônes du site par nom (ex. "feu", "puissance"), chemins relatifs à public/
  spells: Spell[];
  passives?: Passive[]; // passifs de la classe (ex. Bellauras de la Bellaphone)
};

// --- Classes ---------------------------------------------------------------------

export type Breed = { id: number; name: string; sortIndex: number | null; icon: string | null };
type BreedCatalog = {
  source: string | null;
  importedAt: string | null;
  icons?: Record<string, string | null>; // icônes du site par nom (ex. "feu", "puissance"), chemins relatifs à public/
  breeds: Breed[];
};
// Catalogue des classes (breeds.json) : petit fichier lu au lancement (loadCatalog, avant l'affichage de l'app).
let BREED_CATALOG: BreedCatalog = { source: null, importedAt: null, icons: {}, breeds: [] };
/** Classes dans l'ordre du jeu (sortIndex), puis par id si l'ordre est inconnu. */
export let BREEDS: Breed[] = [];

export async function loadCatalog(): Promise<void> {
  BREED_CATALOG = (await readDataFile<BreedCatalog>("breeds.json")) ?? BREED_CATALOG;
  BREEDS = [...BREED_CATALOG.breeds].sort((a, b) => (a.sortIndex ?? 999) - (b.sortIndex ?? 999) || a.id - b.id);
}
export const DEFAULT_BREED = 21; // seule classe connue avant l'import de toutes les classes
export const breedName = (id: number) => BREEDS.find((b) => b.id === id)?.name ?? `Classe ${id}`;

/** Chemin local d'une icône du site (téléchargée par l'import), ou undefined si absente. */
export function gameIconPath(name: string): string | undefined {
  return BREED_CATALOG.icons?.[name] ?? undefined;
}

// --- Sorts d'une classe, chargés à la demande -------------------------------------
// Fichier absent (classe pas encore importée) : null.
function loadSpellFile(name: string): Promise<SpellFile | null> {
  return readDataFile<SpellFile>(`spells/${name}.json`);
}

/** Sorts affichés pour une classe : les siens puis les sorts communs, en version actuelle et précédente. */
export type SpellSet = {
  breed: number;
  latest: SpellFile;
  previous: SpellFile;
  classImported: boolean; // false : seuls les sorts communs sont disponibles pour cette classe
};

// Sorts communs réservés à une classe, repérés par le numéro de leur icône :
// sort_15710 à sort_15715 = lignées Bellaphone (affichées seulement pour la Bellaphone).
const CLASS_ONLY_COMMON: { breed: number; minIcon: number; maxIcon: number }[] = [{ breed: 21, minIcon: 15710, maxIcon: 15715 }];

function iconNumber(icon: string | null | undefined): number | null {
  const match = icon?.match(/sort_(\d+)/);
  return match ? Number(match[1]) : null;
}
function commonSpellAllowed(spell: Spell, breed: number): boolean {
  const n = iconNumber(spell.icon);
  const rule = n === null ? undefined : CLASS_ONLY_COMMON.find((r) => n >= r.minIcon && n <= r.maxIcon);
  return !rule || rule.breed === breed;
}

// Une Bellaura et son sort de lignée : icône du sort = icône de la Bellaura + 7 (relevé dans l'API, ex. Bellaura
// Pourpre 15706 -> Creuset Écarlate 15713, Bellaura Ivoire 15707 -> Tour d'Ivoire 15714).
export const LINEAGE_ICON_OFFSET = 7;
export const spellIconNumber = (spell: Spell) => iconNumber(spell.icon);

function mergeFiles(breed: number, own: SpellFile | null, common: SpellFile | null): SpellFile {
  const seen = new Set<number>();
  const commonSpells = (common?.spells ?? []).filter((s) => commonSpellAllowed(s, breed));
  const ownSpells = own?.spells ?? [];
  // Bellauras rangées dans le bloc de leur sort de lignée (même variante), et placées après les sorts communs :
  // le bloc garde ainsi sa place dans la liste.
  const auras = ownSpells
    .filter((s) => s.lineageAura)
    .map((aura) => {
      const n = iconNumber(aura.icon);
      const linked = n === null ? undefined : commonSpells.find((s) => iconNumber(s.icon) === n + LINEAGE_ICON_OFFSET);
      return linked ? { ...aura, variantId: linked.variantId } : aura;
    });
  const spells = [...ownSpells.filter((s) => !s.lineageAura), ...commonSpells, ...auras].filter(
    (s) => !seen.has(s.id) && !!seen.add(s.id),
  );
  return {
    source: own?.source ?? common?.source ?? null,
    breed,
    importedAt: own?.importedAt ?? common?.importedAt ?? null,
    spells,
    ...(own?.passives ? { passives: own.passives } : {}),
  };
}

const spellSets = new Map<number, Promise<SpellSet>>(); // une seule lecture par classe (jusqu'à une mise à jour)
/** Après une mise à jour des données : les sorts seront relus. */
export function forgetSpellSets() {
  spellSets.clear();
}
export function loadSpellSet(breed: number): Promise<SpellSet> {
  let pending = spellSets.get(breed);
  if (!pending) {
    pending = Promise.all([
      loadSpellFile(`breed-${breed}`),
      loadSpellFile(`breed-${breed}.previous`),
      loadSpellFile("commun"),
      loadSpellFile("commun.previous"),
    ]).then(([own, ownPrevious, common, commonPrevious]) => ({
      breed,
      latest: mergeFiles(breed, own, common),
      previous: mergeFiles(breed, ownPrevious, commonPrevious),
      classImported: (own?.spells.length ?? 0) > 0,
    }));
    pending.catch(() => spellSets.delete(breed)); // échec : on retentera au prochain choix de cette classe
    spellSets.set(breed, pending);
  }
  return pending;
}

export const VARIABLE_ELEMENT_LABELS: Record<VariableElement, string> = {
  best: "meilleur élément",
  worst: "pire élément",
  random: "élément aléatoire",
};

export function isVariableElement(element: LineElement): element is VariableElement {
  return element === "best" || element === "worst" || element === "random";
}

export function hasDamage(spell: Spell): boolean {
  return spell.levels.some((l) => l.normal.length > 0 || l.crit.length > 0);
}

/** Emoji par élément, comme sur la fiche perso. */
export const ELEMENT_ICONS: Record<LineElement, string> = {
  neutre: "☯️",
  terre: "🌱",
  feu: "🔥",
  eau: "💧",
  air: "🌪️",
  best: "✨",
  worst: "✨",
  random: "🎲",
};

const ELEMENT_LABELS = Object.fromEntries(ELEMENTS.map((e) => [e.id, e.label])) as Record<ElementId, string>;

/** Texte d'une ligne d'effet, à la manière du jeu : « 13 à 15 dommages Air ». */
export function describeLine(line: DamageLine): string {
  const range = line.min === line.max ? `${line.min}` : `${line.min} à ${line.max}`;
  const target = isVariableElement(line.element) ? `du ${VARIABLE_ELEMENT_LABELS[line.element]}` : ELEMENT_LABELS[line.element];
  let text =
    line.kind === "steal" ? `${range} (vol ${target})` : line.kind === "heal" ? `${range} soins ${target}` : `${range} dommages ${target}`;
  // La durée n'est pas dans le texte : elle est affichée à part, avec l'icône des tours.
  if (line.chance > 0) text += ` (${line.chance} % de chances)`;
  return text;
}

// Icône d'un effet non-dégât, déduite de son texte (l'ordre compte : la première règle qui correspond gagne).
// Fait dans l'app plutôt qu'à l'import : on peut corriger une icône sans relancer l'import.
const EFFECT_ICON_RULES: [RegExp, string][] = [
  // Références à un état ou à un sort : « État Ouroboros », « Chœur Cristallin : +5 dégâts de base »,
  // « Enlève les effets du sort » (et les anciennes versions avec un numéro : « État 7302 », « 33225 : … »)
  [/^état\b|^\d+ :|: \+\d+ (dégâts|soins) de base|effets du sort/i, "dmgSort"],
  [/durée des effets/i, "tours"],
  [/^invoque/i, "invocation"], // « Invoque : 8434 »
  [/seuil/i, "seuil"], // avant « soin » : « Seuil : 10 PV »
  [/vitalité/i, "pv"],
  // Dégâts non calculés d'un élément (ex. « Dommages Terre : 100% PV du lanceur ») : icône de l'élément
  [/^dommages neutre/i, "neutre"],
  [/^dommages terre/i, "terre"],
  [/^dommages feu/i, "feu"],
  [/^dommages eau/i, "eau"],
  [/^dommages air/i, "air"],
  // Bonus de caractéristique (« 100 Force ») : mêmes icônes que dans la fiche perso
  [/^[-+]?\d+ force$/i, "terre"],
  [/^[-+]?\d+ intelligence$/i, "feu"],
  [/^[-+]?\d+ chance$/i, "eau"],
  [/^[-+]?\d+ agilité$/i, "air"],
  [/dommages critiques/i, "dommagesCritiques"],
  [/téléport|échange de positions/i, "teleporter"],
  [/aura/i, "piege"], // taille de l'aura (Bellaura)
  [/bouclier/i, "bouclier"],
  [/soin|soigne|points de vie|\bPV\b/i, "soin"],
  [/érosion/i, "erosion"],
  [/renvoi/i, "renvoi"],
  [/fuite/i, "fuite"],
  [/résistance/i, "resMultiElement"],
  [/poussée|repousse|^avance de/i, "dmgPoussee"], // « Avance de N cases » : icône de poussée
  [/attir|^recule de/i, "attirer"], // « Recule de N cases » : icône d'attirance
  [/critique/i, "critique"],
  [/puissance/i, "puissance"],
  [/\bPA\b/, "pa"],
  [/\bPM\b|suit le lanceur/i, "pm"], // « Suit le lanceur » : la cible suit les déplacements (PM) du lanceur
  [/\bPO\b|portée/i, "po"],
  [/dommages/i, "dommages"],
];

export function effectIconName(text: string): string | undefined {
  const plain = text.replace(SPRITE_TAG, " ").replace(/\s+/g, " ").trim(); // sans les balises d'icône
  return EFFECT_ICON_RULES.find(([rule]) => rule.test(plain))?.[1];
}

/** Balise d'icône du jeu présente dans certains textes d'effets, ex. <sprite name="PV">. */
const SPRITE_TAG = /<sprite name="([^"]+)">/g;
// Nom de sprite du jeu -> nom de notre icône (par défaut : le même nom).
const SPRITE_ICONS: Record<string, string> = { PV: "pv", erosion: "erosion" };

/** Découpe un texte d'effet en morceaux de texte et icônes (pour remplacer les balises <sprite>). */
export function splitSprites(text: string): ({ text: string } | { icon: string })[] {
  const parts: ({ text: string } | { icon: string })[] = [];
  let last = 0;
  for (const match of text.matchAll(SPRITE_TAG)) {
    if (match.index! > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ icon: SPRITE_ICONS[match[1]] ?? match[1] });
    last = match.index! + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/**
 * Montant réel d'un bouclier exprimé en % du niveau, ex. « Bouclier : 75% du niveau » -> 150 pour un perso 200.
 * Renvoie le texte à afficher entre parenthèses ("150" ou "100 à 150"), ou null si la ligne n'est pas un tel bouclier.
 * Arrondi à l'entier inférieur (hypothèse, comme pour les dégâts).
 */
export function shieldAmount(text: string, playerLevel: number): string | null {
  if (!/bouclier/i.test(text)) return null;
  const match = text.match(/(\d+)(?:\s*à\s*(\d+))?\s*%\s*du niveau/i);
  if (!match) return null;
  const amount = (percent: string) => Math.floor((playerLevel * Number(percent)) / 100);
  return match[2] ? `${amount(match[1])} à ${amount(match[2])}` : String(amount(match[1]));
}

const turns = (n: number) => `${n} tour${n > 1 ? "s" : ""}`;

/** Lignes d'information de lancer, affichées seulement quand elles s'appliquent (à la manière de DofusDB). */
export function castInfos(level: SpellLevel): { label: string; value?: string }[] {
  const infos: { label: string; value?: string }[] = [];
  const positive = (n: number | undefined): n is number => typeof n === "number" && n > 0;
  if (positive(level.maxCastPerTarget)) infos.push({ label: "Limitation par tour par cible", value: String(level.maxCastPerTarget) });
  if (positive(level.maxStack)) infos.push({ label: "Cumul max. des effets", value: String(level.maxStack) });
  if (positive(level.maxCastPerTurn)) infos.push({ label: "Utilisations par tour", value: String(level.maxCastPerTurn) });
  if (positive(level.minCastInterval)) infos.push({ label: "Délai de relance", value: turns(level.minCastInterval) });
  if (positive(level.initialCooldown)) infos.push({ label: "Délai initial", value: turns(level.initialCooldown) });
  if (positive(level.globalCooldown)) infos.push({ label: "Délai global", value: turns(level.globalCooldown) });
  if (level.castTestLos === false) infos.push({ label: "Ne nécessite pas de ligne de vue" });
  if (level.castInLine) infos.push({ label: "Lancer en ligne" });
  if (level.castInDiagonal) infos.push({ label: "Lancer en diagonale" });
  if (level.rangeCanBeBoosted === false && positive(level.range)) infos.push({ label: "Portée non modifiable" });
  if (level.needFreeCell) infos.push({ label: "Nécessite une case libre" });
  if (level.needTakenCell) infos.push({ label: "Nécessite une case occupée" });
  return infos;
}

// Forme de zone -> icône. Les codes sont ceux des lettres de forme de Dofus (de mémoire, à confirmer avec le
// rapport d'import qui liste les formes rencontrées). Corriger ici ne demande pas de relancer l'import.
// noSize : zone sans taille fixe (on n'affiche pas de chiffre). symbol : caractère affiché à la place d'une icône.
const ZONE_SHAPES: Record<string, { icon?: string; symbol?: string; label: string; noSize?: boolean }> = {
  P: { icon: "zone_monocible", label: "Monocible" },
  C: { icon: "zone_cercle", label: "Cercle" },
  U: { icon: "zone_demiCercle", label: "Demi-cercle" },
  L: { icon: "zone_lignePerpendiculaire", label: "Ligne" },
  T: { icon: "zone_tShape", label: "Ligne perpendiculaire" }, // ex. Bourrasque (Féca) : icône donnée par l'utilisateur
  // "l" minuscule (ex. Foulée Rubiconde) : ligne du lanceur jusqu'à la cible, longueur selon la distance
  l: { icon: "zone_lignePerpendiculaire", label: "Ligne jusqu'à la cible", noSize: true },
  X: { icon: "zone_croix", label: "Croix" },
  "#": { icon: "zone_croixDiag", label: "Croix diagonale" },
  Q: { icon: "zone_croixDiag", label: "Croix diagonale" }, // confirmé par l'utilisateur sur Horion (DofusDB)
  V: { icon: "zone_cone", label: "Cône" },
  O: { icon: "zone_anneau", label: "Anneau" },
  F: { icon: "zone_fork", label: "Fourche" },
  G: { icon: "zone_carre", label: "Carré" },
  // « * » (ex. Effondrement du Forgelance) : icône étoile donnée par l'utilisateur
  "*": { icon: "zone_etoile", label: "Étoile" },
  // « + » (ex. Parafuso du Zobal, Larcin du Sram) : icône donnée par l'utilisateur
  "+": { icon: "zone_plus", label: "Plus" },
  // « a » : tout le monde (ex. Ouroboros, Roulette, Raulebaque, Diffraction) : icône « tous ». Pas de taille.
  a: { icon: "zone_tous", label: "Tout le monde", noSize: true },
  // « A » : tout le terrain (Interruption, Retraite Anticipée) : icône « tous » donnée par l'utilisateur, pas de taille
  A: { icon: "zone_tous", label: "Tout le monde", noSize: true },
};

/**
 * Zones d'un sort précis qui s'affichent autrement que leur code : l'API donne parfois le même code de zone pour
 * des zones différentes dans le jeu. Par id de sort, puis par lettre de zone.
 */
const ZONE_OVERRIDES: Record<number, Record<string, { icon?: string; symbol?: string; label: string; noSize?: boolean }>> = {
  // Aucune pour l'instant. Exemple : 13385: { a: { icon: "zone_etoile", label: "Étoile", noSize: true } },
};

/** Icône + libellé d'une zone ; size = null pour une zone d'une seule case (monocible). */
export type ZoneDisplay = { icon: string | null; symbol?: string; label: string; size: number | null };

export function zoneDisplay(zone: EffectZone, spellId?: number): ZoneDisplay {
  const letter = String.fromCharCode(zone.shape);
  const known = (spellId !== undefined ? ZONE_OVERRIDES[spellId]?.[letter] : undefined) ?? ZONE_SHAPES[letter];
  if (!known) return { icon: null, label: `Zone inconnue (code ${zone.shape}, « ${letter} »)`, size: zone.size };
  if (known.noSize) return { icon: known.icon ?? null, symbol: known.symbol, label: known.label, size: null };
  const single = letter === "P" || zone.size === 0;
  if (single) return { icon: "zone_monocible", label: "Monocible", size: null };
  return { icon: known.icon ?? null, symbol: known.symbol, label: `${known.label} de taille ${zone.size}`, size: zone.size };
}

// Sorts dont toutes les lignes de dégâts s'appliquent ensemble (on affiche alors un Total).
// Pour les autres, chaque ligne dépend d'une condition (cible, état…) : pas de cumul.
// Identifiés par leur id (plus sûr que le nom, qui peut changer ou être mal orthographié).
const CUMULATIVE_SPELL_IDS = new Set<number>([
  33211, // Lance Azur (Bellaphone)
  13403, // Appui (Zobal) : Feu, Terre, Eau et Air ensemble
  13835, // Embuscade (Steamer) : Eau, Terre, Feu et Air ensemble
  13300, // Glas (Xélor) : Feu, Eau, Air et Terre ensemble
]);
// Vérifiés comme NON cumulatifs (une condition par ligne) : Drain Élémentaire, Traversée (Huppermage), Pyrolyse (Bellaphone).

export function linesAreCumulative(spell: Spell): boolean {
  return CUMULATIVE_SPELL_IDS.has(spell.id);
}

/**
 * Soin en % des PV max, ex. « Soin : 5% des PV max » -> 52 pour 1050 PV max.
 * Renvoie le texte à afficher entre parenthèses ("52" ou "52 à 105"), ou null si la ligne n'est pas un tel soin.
 * Arrondi à l'entier inférieur (hypothèse, comme pour les boucliers).
 */
export function healPercentAmount(text: string, maxHp: number): string | null {
  if (!/soin/i.test(text)) return null;
  const match = text.match(/(\d+)(?:\s*à\s*(\d+))?\s*%\s*des PV max/i);
  if (!match) return null;
  const amount = (percent: string) => Math.floor((maxHp * Number(percent)) / 100);
  return match[2] ? `${amount(match[1])} à ${amount(match[2])}` : String(amount(match[1]));
}

/**
 * Effets qui dépendent des PV d'un combattant, d'après leur texte (relevés dans les données) :
 * - current : PV actuels du lanceur (« Transfère 10% des PV », « Dommages Neutre : 20% PV du lanceur », « -5% PV ») ;
 * - missing : PV manquants du lanceur (PV max - PV actuels) ;
 * - erodedCaster / erodedTarget : PV érodés du lanceur / de la cible.
 */
export type HpKind = "current" | "missing" | "erodedCaster" | "erodedTarget";
export type HpValues = { maxHp: number; current: number; erodedCaster: number; erodedTarget: number };

export function hpEffectKind(text: string): HpKind | null {
  const t = text.replace(/<sprite[^>]*>/g, " ");
  if (!/%/.test(t)) return null;
  if (/PV érodés de la cible/i.test(t)) return "erodedTarget";
  if (/PV érodés du lanceur/i.test(t)) return "erodedCaster";
  if (/PV manquants du lanceur/i.test(t)) return "missing";
  if (/Transfère\s+\d+(?:\s*à\s*\d+)?\s*%\s*des PV/i.test(t) || /PV du lanceur/i.test(t) || /^-\d+(?:\s*à\s*-?\d+)?\s*%\s*PV$/i.test(t.trim())) {
    return "current";
  }
  return null;
}

/**
 * Montant réel d'un effet qui dépend des PV (« 342 » ou « 342 à 685 »), ou null s'il n'en dépend pas : X % des PV
 * concernés, arrondi à l'inférieur. Les stats offensives (dommages, dommages %, dommages finaux) ne comptent pas.
 */
export function hpEffectAmount(text: string, hp: HpValues): string | null {
  const kind = hpEffectKind(text);
  if (!kind) return null;
  const match = text.replace(/<sprite[^>]*>/g, " ").match(/-?(\d+)(?:\s*à\s*-?(\d+))?\s*%/);
  if (!match) return null;
  const base =
    kind === "current" ? hp.current : kind === "missing" ? Math.max(0, hp.maxHp - hp.current) : kind === "erodedCaster" ? hp.erodedCaster : hp.erodedTarget;
  const amount = (percent: string) => Math.floor((base * Number(percent)) / 100);
  return match[2] ? `${amount(match[1])} à ${amount(match[2])}` : String(amount(match[1]));
}

export const HP_KIND_LABELS: Record<HpKind, string> = {
  current: "PV actuels du lanceur",
  missing: "PV manquants du lanceur",
  erodedCaster: "PV érodés du lanceur",
  erodedTarget: "PV érodés de la cible",
};

/** Sort mis à jour depuis l'import précédent : lui-même ou l'un de ses niveaux (sa date ne bouge pas pour un niveau). */
export function spellUpdated(spell: Spell): boolean {
  return !!spell.changed || spell.levels.some((l) => l.changed);
}

/** Date lisible pour les bulles d'aide, ex. « 18/11/2026 ». */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "date inconnue";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "date inconnue" : date.toLocaleDateString("fr-FR");
}

/**
 * Sort correspondant dans une autre version des sorts (dernier patch <-> version précédente).
 * Le nombre de sorts étant fixe, un sort absent de l'autre version a remplacé un ancien sort :
 *  1. même identifiant de sort ;
 *  2. même position dans le même couple de variantes ;
 *  3. même position dans le même groupe (sorts de classe / sorts communs).
 */
export function findCounterpart(spell: Spell, from: Spell[], to: Spell[]): Spell | undefined {
  const sameId = to.find((s) => s.id === spell.id);
  if (sameId) return sameId;

  // Un candidat qui existe aussi dans la version de départ correspond déjà à lui-même : ce n'est pas un remplacement.
  const isReplacement = (candidate: Spell | undefined) => !!candidate && !from.some((s) => s.id === candidate.id);

  const fromVariant = from.filter((s) => s.variantId === spell.variantId);
  const toVariant = to.filter((s) => s.variantId === spell.variantId);
  const byVariant = toVariant[fromVariant.findIndex((s) => s.id === spell.id)];
  if (isReplacement(byVariant)) return byVariant;

  const group = spell.group ?? "classe";
  const fromGroup = from.filter((s) => (s.group ?? "classe") === group);
  const toGroup = to.filter((s) => (s.group ?? "classe") === group);
  const byGroup = toGroup[fromGroup.findIndex((s) => s.id === spell.id)];
  if (isReplacement(byGroup)) return byGroup;
  return undefined;
}
