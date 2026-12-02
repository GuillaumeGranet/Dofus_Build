// Modèle de la fiche personnage + persistance locale.

import type { ActiveBonus } from "./bonus";

export type StatKey =
  | "force"
  | "intelligence"
  | "chance"
  | "agilite"
  | "puissance"
  | "dommages"
  | "dommagesNeutre"
  | "dommagesTerre"
  | "dommagesFeu"
  | "dommagesEau"
  | "dommagesAir"
  | "dommagesCritiques"
  | "soins"
  | "dommagesFinaux" // en %, appliqués en dernier
  // Dommages % (additionnés) : Sorts toujours, plus Mêlée ou Distance selon le choix du calculateur
  | "dommagesSorts"
  | "dommagesMelee"
  | "dommagesDistance"
  // Armes : Dommages Armes (%) à la place des Dommages Sorts (%), et Puissance des armes (ex. Maîtrise d'Arme)
  | "soinsFinaux" // en %, appliqués après le calcul des soins
  | "dommagesArmes"
  | "puissanceArmes";

// --- Mode « stuff » : points de caractéristiques, parchemins et équipement ---------------

/** Les 6 caractéristiques dans lesquelles on investit des points. */
export type BaseStatKey = "vitalite" | "sagesse" | "force" | "intelligence" | "chance" | "agilite";
export const BASE_STAT_KEYS: BaseStatKey[] = ["vitalite", "sagesse", "force", "intelligence", "chance", "agilite"];

/** Emplacements d'équipement (arme comprise : ses stats comptent, pas ses dégâts de frappe). */
export type SlotId =
  | "coiffe" | "cape" | "amulette" | "arme" | "anneau1" | "anneau2" | "ceinture" | "bottes" | "bouclier" | "familier"
  | "dofus1" | "dofus2" | "dofus3" | "dofus4" | "dofus5" | "dofus6";

/** Forgemagie simple, au niveau de la fiche : +1 PA, +1 PM et +1 PO, chacun activable une fois. */
export type Exo = "pa" | "pm" | "po";
export type Forgemagie = Record<Exo, boolean>;

/** Exo posé sur un objet : stat absente de l'objet de base (c = caractéristique) et sa valeur. */
export type ItemExo = { c: number; value: number };

/**
 * Rune de transcendance posée sur un objet. savedRoll = jet d'origine de la ligne redescendue pour rendre
 * la rune légale (rétabli quand on retire la rune ; value absente = le jet était au maximum par défaut).
 */
export type ItemTrans = { runeId: number; savedRoll?: { index: number; value?: number } };

/**
 * Objet porté : rolls[i] = jet choisi pour l'effet i de l'objet (absent = jet maximum ; au-dessus = over),
 * exos = stats ajoutées, trans = rune de transcendance.
 */
export type EquippedItem = {
  itemId: number;
  rolls: Record<number, number>;
  exos?: ItemExo[];
  trans?: ItemTrans | null;
  weaponFm?: WeaponFm | null; // arme : potion de dégâts (lignes de dégâts et vols de vie Neutre)
  weaponHealFm?: WeaponFm | null; // arme : potion de soin (lignes de soins Neutre)
};

/**
 * Forgemagie élémentaire d'une arme : les lignes Neutre passent dans l'élément choisi, à 100 % (valeurs gardées)
 * ou à 10 % (valeurs × 0,1, arrondi classique, minimum 1). Deux potions distinctes : dégâts (dégâts et vols de vie)
 * et soin (soins), chacune sans effet sur les lignes de l'autre.
 */
export type WeaponFm = { element: "feu" | "eau" | "air" | "terre"; mode: 100 | 10 };
const WEAPON_FM_ELEMENTS = ["feu", "eau", "air", "terre"];

export type CharacterMode = "manuel" | "stuff";

// Les valeurs saisies sont stockées en string : c'est ce que contiennent les <input>,
// et ça permet de laisser un champ vide pendant la saisie sans le transformer en 0.
export type Character = { nom: string; niveau: string; mode: CharacterMode } & Record<StatKey, string> & {
  base: Record<BaseStatKey, string>; // valeur investie par stat (hors parchemins et équipement)
  parchemins: Record<BaseStatKey, string>; // 0 à 100
  stuff: Partial<Record<SlotId, EquippedItem>>;
  forgemagie: Forgemagie;
  breed: number; // id de la classe (DofusDB)
  activeBonuses: ActiveBonus[]; // bonus actifs cochés (passifs d'objets, bonus de sorts, saisies)
  lineage: number | null; // Bellaura choisie (id du sort de passif), une seule à la fois
  weaponMastery: WeaponMasteryMode; // Maîtrise d'Arme : désactivée, bonus normal ou bonus critique (onglet Arme)
};

/** Niveau maximum d'un personnage : utilisé aussi quand le niveau saisi est vide ou invalide. */
export const MAX_LEVEL = 200;

/** Niveau du perso pour filtrer les grades de sort ; vide ou invalide = pas de restriction. */
export function characterLevel(character: Character): number {
  const level = parseNonNegativeInt(character.niveau);
  return level && level >= 1 ? Math.min(level, MAX_LEVEL) : MAX_LEVEL;
}

export const STAT_LABELS: Record<StatKey, string> = {
  force: "Force",
  intelligence: "Intelligence",
  chance: "Chance",
  agilite: "Agilité",
  puissance: "Puissance",
  dommages: "Dommages",
  dommagesNeutre: "Dommages Neutre",
  dommagesTerre: "Dommages Terre",
  dommagesFeu: "Dommages Feu",
  dommagesEau: "Dommages Eau",
  dommagesAir: "Dommages Air",
  dommagesCritiques: "Dommages critiques",
  soins: "Soins",
  dommagesFinaux: "Dommages finaux (%)",
  dommagesSorts: "Dommages Sorts (%)",
  dommagesMelee: "Dommages Mêlée (%)",
  dommagesDistance: "Dommages Distance (%)",
  soinsFinaux: "Soins finaux (%)",
  dommagesArmes: "Dommages Armes (%)",
  puissanceArmes: "Puissance des armes",
};

/** Vrai si la saisie est vide (en cours de frappe) ou un entier >= 0. */
export function isValidOrEmpty(value: string): boolean {
  return value.trim() === "" || parseNonNegativeInt(value) !== null;
}

/** Maîtrise d'Arme : effets différents en coup normal et en coup critique (ex. +300 / +360 Puissance des armes). */
export type WeaponMasteryMode = "off" | "normal" | "crit";

export type ElementId = "neutre" | "terre" | "feu" | "eau" | "air";

// Pour chaque élément : quelle caractéristique et quels dommages élémentaires s'appliquent.
export const ELEMENTS: { id: ElementId; label: string; stat: StatKey; damage: StatKey }[] = [
  { id: "neutre", label: "Neutre", stat: "force", damage: "dommagesNeutre" },
  { id: "terre", label: "Terre", stat: "force", damage: "dommagesTerre" },
  { id: "feu", label: "Feu", stat: "intelligence", damage: "dommagesFeu" },
  { id: "eau", label: "Eau", stat: "chance", damage: "dommagesEau" },
  { id: "air", label: "Air", stat: "agilite", damage: "dommagesAir" },
];

const zeroBase = (): Record<BaseStatKey, string> =>
  Object.fromEntries(BASE_STAT_KEYS.map((k) => [k, "0"])) as Record<BaseStatKey, string>;

/** Classe par défaut (Féca, id 1 dans DofusDB) : celle affichée tant qu'aucun stuff n'existe. */
export const DEFAULT_BREED = 1;

export const DEFAULT_CHARACTER: Character = {
  nom: "",
  niveau: String(200), // par défaut : aucun grade de sort n'est masqué
  mode: "stuff", // un nouveau perso utilise le calcul par stuff ; les anciens restent en saisie manuelle
  base: zeroBase(),
  parchemins: zeroBase(),
  stuff: {},
  forgemagie: { pa: false, pm: false, po: false },
  breed: DEFAULT_BREED,
  activeBonuses: [],
  lineage: null,
  weaponMastery: "off",
  soinsFinaux: "0",
  dommagesArmes: "0",
  puissanceArmes: "0",
  dommagesFinaux: "0",
  dommagesSorts: "0",
  dommagesMelee: "0",
  dommagesDistance: "0",
  force: "0",
  intelligence: "0",
  chance: "0",
  agilite: "0",
  puissance: "0",
  dommages: "0",
  dommagesNeutre: "0",
  dommagesTerre: "0",
  dommagesFeu: "0",
  dommagesEau: "0",
  dommagesAir: "0",
  dommagesCritiques: "0",
  soins: "0",
};

/** Entier >= 0, ou null si vide / invalide (corrige le piège Number("") === 0). */
export function parseNonNegativeInt(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** Nettoie une saisie numérique : retire les zéros en tête ("0700" -> "700", "0" reste "0"). */
export function normalizeNumberInput(value: string): string {
  return value.replace(/^0+(?=\d)/, "");
}

// ---------------------------------------------------------------------------
// Plusieurs personnages
// ---------------------------------------------------------------------------

/** folderId : dossier de la page « Mes stuffs » (null = à la racine). */
export type SavedCharacter = Character & { id: string; folderId: string | null };

/** Icône posée sur un dossier : une icône de statistique (nom de l'icône du site) ou le logo d'une classe. */
export type FolderIcon = { kind: "stat"; name: string } | { kind: "breed"; id: number };
/**
 * Dossier de la page « Mes stuffs ». Nom, couleur et icône peuvent être identiques entre deux dossiers :
 * seul l'id les distingue. parentId null = à la racine (« Mes stuffs »).
 */
export type StuffFolder = { id: string; name: string; color: string; icons: FolderIcon[]; parentId: string | null };
/** Nombre maximum d'icônes posées sur un dossier. */
export const MAX_FOLDER_ICONS = 4;
/** Couleur par défaut d'un dossier : le violet de l'app. */
export const DEFAULT_FOLDER_COLOR = "#a47be8";

/** activeId null : aucun stuff enregistré (premier lancement, ou tous supprimés). */
export type Roster = { activeId: string | null; characters: SavedCharacter[]; folders: StuffFolder[] };

// Pas de crypto.randomUUID() : il exige un "contexte sécurisé" et je préfère ne pas dépendre
// de l'origine utilisée par la webview. Pour un identifiant local, ceci suffit largement.
function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Nouveau stuff vide, avec son nom et sa classe (choisis dans la modale « Nouveau »). */
export function createCharacter(nom = "", breed = DEFAULT_BREED, folderId: string | null = null): SavedCharacter {
  return {
    id: newId(),
    folderId,
    ...DEFAULT_CHARACTER,
    nom,
    breed,
    base: zeroBase(),
    parchemins: zeroBase(),
    stuff: {},
    forgemagie: { pa: false, pm: false, po: false },
  };
}

/** Nouveau dossier (couleur de l'app, sans icône). */
export function createFolder(name: string, parentId: string | null = null): StuffFolder {
  return { id: newId(), name, color: DEFAULT_FOLDER_COLOR, icons: [], parentId };
}

function sanitizeFolders(raw: unknown): StuffFolder[] {
  if (!Array.isArray(raw)) return [];
  const folders: StuffFolder[] = [];
  for (const f of raw) {
    if (!f || typeof f !== "object") continue;
    const d = f as Record<string, unknown>;
    if (typeof d.id !== "string" || !d.id) continue;
    // icons : liste (jusqu'à 4) ; icon : ancien format à une seule icône
    const rawIcons: unknown[] = Array.isArray(d.icons) ? d.icons : d.icon ? [d.icon] : [];
    const icons: FolderIcon[] = [];
    for (const raw of rawIcons) {
      const icon = raw as Record<string, unknown> | null;
      if (icon?.kind === "stat" && typeof icon.name === "string") icons.push({ kind: "stat", name: icon.name });
      else if (icon?.kind === "breed" && typeof icon.id === "number") icons.push({ kind: "breed", id: icon.id });
    }
    folders.push({
      id: d.id,
      name: typeof d.name === "string" ? d.name : "",
      color: typeof d.color === "string" && /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : DEFAULT_FOLDER_COLOR,
      icons: icons.slice(0, MAX_FOLDER_ICONS),
      parentId: typeof d.parentId === "string" ? d.parentId : null,
    });
  }
  // Parent introuvable, ou boucle (A dans B dans A) : le dossier repasse à la racine
  const ids = new Set(folders.map((f) => f.id));
  const byId = new Map(folders.map((f) => [f.id, f]));
  for (const f of folders) {
    if (f.parentId && !ids.has(f.parentId)) f.parentId = null;
    const seen = new Set([f.id]);
    for (let p = f.parentId; p; p = byId.get(p)?.parentId ?? null) {
      if (seen.has(p)) {
        f.parentId = null;
        break;
      }
      seen.add(p);
    }
  }
  return folders;
}

/** Chemin d'un dossier depuis la racine (« Dossier 1 / Dossier 2 »). */
export function folderPath(folders: StuffFolder[], id: string | null): StuffFolder[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path: StuffFolder[] = [];
  const seen = new Set<string>();
  for (let f = id ? byId.get(id) : undefined; f && !seen.has(f.id); f = f.parentId ? byId.get(f.parentId) : undefined) {
    seen.add(f.id);
    path.unshift(f);
  }
  return path;
}

/** Fiche affichée (grisée) quand aucun stuff n'existe : jamais enregistrée. */
export const PLACEHOLDER_CHARACTER: SavedCharacter = { ...createCharacter(), id: "aucun-stuff" };

const SLOT_IDS: SlotId[] = [
  "coiffe", "cape", "amulette", "arme", "anneau1", "anneau2", "ceinture", "bottes", "bouclier", "familier",
  "dofus1", "dofus2", "dofus3", "dofus4", "dofus5", "dofus6",
];
const STRING_KEYS = ["nom", "niveau", ...(Object.keys(STAT_LABELS) as StatKey[])] as const;

function sanitizeBase(raw: unknown): Record<BaseStatKey, string> {
  const result = zeroBase();
  if (raw && typeof raw === "object") {
    for (const key of BASE_STAT_KEYS) {
      const value = (raw as Record<string, unknown>)[key];
      if (typeof value === "string") result[key] = value;
    }
  }
  return result;
}

function sanitizeStuff(raw: unknown): Partial<Record<SlotId, EquippedItem>> {
  const result: Partial<Record<SlotId, EquippedItem>> = {};
  if (!raw || typeof raw !== "object") return result;
  for (const slot of SLOT_IDS) {
    const entry = (raw as Record<string, unknown>)[slot] as Record<string, unknown> | undefined;
    if (!entry || typeof entry.itemId !== "number") continue;
    const rolls: Record<number, number> = {};
    if (entry.rolls && typeof entry.rolls === "object") {
      for (const [index, value] of Object.entries(entry.rolls as Record<string, unknown>)) {
        if (typeof value === "number" && Number.isFinite(value)) rolls[Number(index)] = value;
      }
    }
    const exos: ItemExo[] = Array.isArray(entry.exos)
      ? (entry.exos as unknown[]).flatMap((exo) => {
          const e = exo as Record<string, unknown>;
          return typeof e?.c === "number" && typeof e?.value === "number" ? [{ c: e.c, value: e.value }] : [];
        })
      : [];
    let trans: ItemTrans | null = null;
    const rawTrans = entry.trans as Record<string, unknown> | null | undefined;
    if (rawTrans && typeof rawTrans.runeId === "number") {
      trans = { runeId: rawTrans.runeId };
      const saved = rawTrans.savedRoll as Record<string, unknown> | undefined;
      if (saved && typeof saved.index === "number") {
        trans.savedRoll = { index: saved.index, ...(typeof saved.value === "number" ? { value: saved.value } : {}) };
      }
    }
    const readFm = (raw: unknown): WeaponFm | null => {
      const fm = raw as Record<string, unknown> | null | undefined;
      return fm && WEAPON_FM_ELEMENTS.includes(fm.element as string) && (fm.mode === 100 || fm.mode === 10)
        ? { element: fm.element as WeaponFm["element"], mode: fm.mode }
        : null;
    };
    const weaponFm = readFm(entry.weaponFm);
    const weaponHealFm = readFm(entry.weaponHealFm);
    result[slot] = {
      itemId: entry.itemId,
      rolls,
      exos,
      trans,
      ...(weaponFm ? { weaponFm } : {}),
      ...(weaponHealFm ? { weaponHealFm } : {}),
    };
  }
  return result;
}

/**
 * Forgemagie de la fiche. Migration : les exos qui étaient posés sur des objets (ancienne version)
 * sont repris sur les boutons de la fiche.
 */
function sanitizeForgemagie(raw: unknown, rawStuff: unknown): Forgemagie {
  const result: Forgemagie = { pa: false, pm: false, po: false };
  if (raw && typeof raw === "object") {
    for (const exo of ["pa", "pm", "po"] as Exo[]) result[exo] = (raw as Record<string, unknown>)[exo] === true;
    return result;
  }
  if (rawStuff && typeof rawStuff === "object") {
    for (const entry of Object.values(rawStuff as Record<string, unknown>)) {
      const exo = entry && typeof entry === "object" ? (entry as Record<string, unknown>).exo : null;
      if (exo === "pa" || exo === "pm" || exo === "po") result[exo] = true;
    }
  }
  return result;
}

/** Reprend uniquement les données connues et bien typées : une donnée corrompue ne casse pas l'app. */
function sanitizeActiveBonuses(raw: unknown): ActiveBonus[] {
  if (!Array.isArray(raw)) return [];
  const result: ActiveBonus[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const b = entry as Record<string, unknown>;
    if (typeof b.key !== "string") continue;
    if (b.custom === true) {
      if (typeof b.c === "number" && typeof b.value === "number" && Number.isFinite(b.value)) {
        result.push({ key: b.key, custom: true, label: typeof b.label === "string" ? b.label : "", c: b.c, value: b.value });
      }
    } else {
      result.push({
        key: b.key,
        stacks: typeof b.stacks === "number" && b.stacks >= 1 ? Math.floor(b.stacks) : 1,
        ...(b.crit === true ? { crit: true } : {}),
      });
    }
  }
  return result;
}

function sanitizeCharacter(raw: unknown): Character {
  const result: Character = {
    ...DEFAULT_CHARACTER,
    base: zeroBase(),
    parchemins: zeroBase(),
    stuff: {},
    forgemagie: { pa: false, pm: false, po: false },
    activeBonuses: [],
  };
  if (!raw || typeof raw !== "object") return result;
  const data = raw as Record<string, unknown>;
  for (const key of STRING_KEYS) {
    if (typeof data[key] === "string") result[key] = data[key] as string;
  }
  // Fiche enregistrée avant le mode stuff : elle garde ses totaux saisis à la main.
  result.mode = data.mode === "stuff" || data.mode === "manuel" ? data.mode : "manuel";
  result.base = sanitizeBase(data.base);
  result.parchemins = sanitizeBase(data.parchemins);
  result.stuff = sanitizeStuff(data.stuff);
  result.forgemagie = sanitizeForgemagie(data.forgemagie, data.stuff);
  // Fiche enregistrée avant le choix de classe : Bellaphone (21), la seule classe importée jusque-là.
  result.breed = typeof data.breed === "number" && Number.isInteger(data.breed) && data.breed > 0 ? data.breed : 21;
  result.activeBonuses = sanitizeActiveBonuses(data.activeBonuses);
  result.lineage = typeof data.lineage === "number" && Number.isInteger(data.lineage) ? data.lineage : null;
  // true : ancien format (interrupteur), équivaut au bonus normal
  result.weaponMastery =
    data.weaponMastery === "normal" || data.weaponMastery === "crit" ? data.weaponMastery : data.weaponMastery === true ? "normal" : "off";
  return result;
}

// Clés versionnées : v1 = une seule fiche, v2 = liste de personnages.
const LEGACY_KEY_V1 = "dofus-calc.character.v1";
const STORAGE_KEY = "dofus-calc.roster.v2";

function singleRoster(character: Character): Roster {
  const saved = { id: newId(), folderId: null, ...character };
  return { activeId: saved.id, characters: [saved], folders: [] };
}

export function loadRoster(): Roster {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { activeId?: unknown; characters?: unknown; folders?: unknown };
      // Liste enregistrée, même vide (l'utilisateur a supprimé tous ses stuffs) : on la reprend telle quelle
      if (Array.isArray(parsed.characters)) {
        const folders = sanitizeFolders(parsed.folders);
        const folderIds = new Set(folders.map((f) => f.id));
        const characters: SavedCharacter[] = parsed.characters.map((c: unknown) => {
          const data = (c && typeof c === "object" ? c : {}) as { id?: unknown; folderId?: unknown };
          const id = typeof data.id === "string" ? data.id : newId();
          // Dossier disparu : le stuff revient à la racine
          const folderId = typeof data.folderId === "string" && folderIds.has(data.folderId) ? data.folderId : null;
          return { id, folderId, ...sanitizeCharacter(c) };
        });
        const activeId = characters.some((c) => c.id === parsed.activeId)
          ? (parsed.activeId as string)
          : (characters[0]?.id ?? null);
        return { activeId, characters, folders };
      }
    }
    // Migration : l'ancienne fiche unique devient le premier personnage.
    const legacy = localStorage.getItem(LEGACY_KEY_V1);
    if (legacy) return singleRoster(sanitizeCharacter(JSON.parse(legacy)));
  } catch {
    // Données illisibles : on repart d'une liste neuve.
  }
  // Premier lancement : aucun stuff (l'utilisateur en crée un avec « Nouveau »)
  return { activeId: null, characters: [], folders: [] };
}

export function saveRoster(roster: Roster): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(roster));
  } catch {
    // Stockage indisponible : l'app reste utilisable, les fiches ne seront juste pas conservées.
  }
}
