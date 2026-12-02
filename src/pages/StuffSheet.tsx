import { CSSProperties, KeyboardEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import AssetIcon from "../components/AssetIcon";
import GameIcon from "../components/GameIcon";
import Dropdown from "../components/Dropdown";
import Modal from "../components/Modal";
import { COMPACT_QUERY, useMediaQuery } from "../useMediaQuery";
import { usePersistentState } from "../usePersistentState";
import { CriteriaContext, describeCriteria, itemProblems, knownPart, parseCriteria } from "../criteria";
import { BreedModal } from "../components/BreedModal";
import BonusModal, { boostDetails, boostText } from "../components/BonusModal";
import { BonusOption, FINAL_DAMAGE, Passive, boostIconChar, countsInCalc } from "../bonus";
import FinalDamageTip from "../components/FinalDamageTip";
import {
  BASE_STAT_KEYS,
  BaseStatKey,
  Character,
  EquippedItem,
  Exo,
  ItemExo,
  MAX_LEVEL,
  SlotId,
  characterLevel,
  isValidOrEmpty,
  normalizeNumberInput,
  parseNonNegativeInt,
} from "../character";
import { BREEDS, breedName, normalizeSearch } from "../spells";
import {
  BASE_STAT_CHAR,
  CATEGORY_LABELS,
  CHAR,
  FORGE_LIMIT,
  Item,
  ItemSet,
  ItemEffect,
  ItemsIndex,
  SINGLE_EXO,
  SLOTS,
  StatsResult,
  TransRune,
  USABLE_CAPS,
  applyTrans,
  characteristicLabel,
  checkExo,
  exoCandidates,
  forgeState,
  pointCost,
  removeTrans,
  statWeight,
  transAllowedValue,
  isForgeable,
  RESIST_PERCENT_ALL,
  rollValue,
} from "../stuff";

type Props = {
  character: Character;
  index: ItemsIndex | null;
  itemsState: "loading" | "ready" | "empty" | "error";
  stats: StatsResult;
  clamped: string[]; // stats négatives ramenées à 0 pour le calcul
  onPatch: (patch: Partial<Character>) => void;
  // Éléments d'identité fournis par la fiche (partagés avec la saisie manuelle)
  modeToggle: ReactNode; // bascule Stuff / Saisie manuelle
  nameField: ReactNode; // nom modifiable
  levelField: ReactNode; // niveau du perso
  bonusList: BonusOption[]; // bonus proposés dans la modale « Bonus actifs »
  classPassives: Passive[]; // passifs de classe à choix unique (Bellauras), panneau à droite de l'équipement
};

const BASE_LABELS: Record<BaseStatKey, string> = {
  vitalite: "Vitalité",
  sagesse: "Sagesse",
  force: "Force",
  intelligence: "Intelligence",
  chance: "Chance",
  agilite: "Agilité",
};

// Icône du site par caractéristique (mêmes icônes que dans les sorts) ; absente = pas d'icône.
export const CHAR_ICONS: Record<number, string> = {
  [CHAR.PV]: "pv",
  [CHAR.INVOCATION]: "invocation",
  [CHAR.PA]: "pa",
  [CHAR.PM]: "pm",
  [CHAR.PO]: "po",
  [CHAR.VITALITE]: "pv",
  [CHAR.SAGESSE]: "sagesse",
  [CHAR.FORCE]: "terre",
  [CHAR.INTELLIGENCE]: "feu",
  [CHAR.CHANCE]: "eau",
  [CHAR.AGILITE]: "air",
  [CHAR.PUISSANCE]: "puissance",
  [CHAR.CRITIQUE]: "critique",
  [CHAR.DOMMAGES]: "dommages",
  [CHAR.DO_CRITIQUES]: "dommagesCritiques",
  [CHAR.DO_TERRE]: "terre",
  [CHAR.DO_FEU]: "feu",
  [CHAR.DO_EAU]: "eau",
  [FINAL_DAMAGE]: "dommagesFinaux",
  133: "fuite", // Fuite %
  [RESIST_PERCENT_ALL]: "resTous", // % de résistance dans tous les éléments
  [CHAR.DO_AIR]: "air",
  [CHAR.DO_NEUTRE]: "neutre",
  78: "fuite",
  49: "soin",
  143: "soin", // Soins finaux
  50: "renvoi",
  84: "dmgPoussee",
  75: "erosion",
  // Caractéristiques secondaires
  79: "tacle",
  82: "retraitPA",
  27: "esquivePA",
  83: "retraitPM",
  28: "esquivePM",
  44: "initiative",
  48: "pp", // Prospection
  40: "pod",
  // Dommages
  70: "dmgPiege",
  69: "puissancePiege",
  123: "dmgSort",
  122: "dmgArme",
  125: "dmgMelee",
  120: "dmgDistance",
  // Résistances : même icône pour la valeur fixe et le %
  58: "resNeutre", 37: "resNeutre",
  54: "resTerre", 33: "resTerre",
  55: "resFeu", 34: "resFeu",
  56: "resEau", 35: "resEau",
  57: "resAir", 36: "resAir",
  87: "resCrit",
  85: "resPoussee",
  141: "resSort",
  142: "resArme",
  124: "resMelee",
  121: "resDistance",
};

// Stats toujours affichées, même à 0 (les autres apparaissent si un équipement de l'import les propose).
const MAIN_CHARS: number[] = [
  CHAR.PV, CHAR.PA, CHAR.PM, CHAR.PO, CHAR.INVOCATION, CHAR.PROSPECTION, CHAR.VITALITE, CHAR.SAGESSE, CHAR.FORCE, CHAR.INTELLIGENCE, CHAR.CHANCE, CHAR.AGILITE,
  CHAR.PUISSANCE, CHAR.CRITIQUE, CHAR.DOMMAGES, CHAR.DO_CRITIQUES, CHAR.DO_NEUTRE, CHAR.DO_TERRE, CHAR.DO_FEU,
  CHAR.DO_EAU, CHAR.DO_AIR, FINAL_DAMAGE,
];
// Libellés de secours quand les équipements ne sont pas encore importés.
const FALLBACK_LABELS: Record<number, string> = {
  [CHAR.PV]: "Points de vie", [CHAR.INVOCATION]: "Invocation", [CHAR.PROSPECTION]: "Prospection",
  [CHAR.PA]: "PA", [CHAR.PM]: "PM", [CHAR.PO]: "Portée", [CHAR.VITALITE]: "Vitalité", [CHAR.SAGESSE]: "Sagesse",
  [CHAR.FORCE]: "Force", [CHAR.INTELLIGENCE]: "Intelligence", [CHAR.CHANCE]: "Chance", [CHAR.AGILITE]: "Agilité",
  [CHAR.PUISSANCE]: "Puissance", [CHAR.CRITIQUE]: "Critique", [CHAR.DOMMAGES]: "Dommages",
  [CHAR.DO_CRITIQUES]: "Dommages Critiques", [CHAR.DO_NEUTRE]: "Dommages Neutre", [CHAR.DO_TERRE]: "Dommages Terre",
  [CHAR.DO_FEU]: "Dommages Feu", [CHAR.DO_EAU]: "Dommages Eau", [CHAR.DO_AIR]: "Dommages Air",
  [FINAL_DAMAGE]: "Dommages finaux",
};

// Catégorie de secours (2 = principales, 4 = dommages) si une caractéristique manque dans les données importées.
// Catégorie imposée à l'affichage : les PV sont rangés en « divers » dans l'API, on les montre avec les principales.
const DISPLAY_CATEGORY: Record<number, number> = { [CHAR.PV]: 2, [FINAL_DAMAGE]: 4 };
// Libellés imposés : l'API nomme la caractéristique 107 « Multiplicateur de dommages », mais son effet (1171)
// s'affiche « % Dommages finaux », le nom utilisé en jeu.
const LABEL_OVERRIDES: Record<number, string> = { [FINAL_DAMAGE]: "Dommages finaux", [RESIST_PERCENT_ALL]: "% Résistance (tous éléments)", 143: "Soins finaux" };
const FALLBACK_CATEGORY: Record<number, number> = {
  [CHAR.INVOCATION]: 2, [CHAR.PROSPECTION]: 3,
  [CHAR.DOMMAGES]: 4, [CHAR.DO_CRITIQUES]: 4, [CHAR.DO_NEUTRE]: 4, [CHAR.DO_TERRE]: 4, [CHAR.DO_FEU]: 4,
  [CHAR.DO_EAU]: 4, [CHAR.DO_AIR]: 4, [FINAL_DAMAGE]: 4,
};

// Boutons de catégorie dans la recherche d'objets (emplacements à plusieurs types d'objets).
// Plusieurs catégories peuvent être cochées : on affiche les objets de l'une ou l'autre.
const TYPE_FILTERS: Record<string, { label: string; types: number[] }[]> = {
  dofus: [
    { label: "Dofus", types: [23] },
    { label: "Trophée", types: [151] },
    { label: "Prysmaradite", types: [217] },
  ],
  // ids de /item-types, recoupés avec les noms des objets importés
  familier: [
    { label: "Familier", types: [18] },
    { label: "Montilier", types: [121] },
    { label: "Dragodinde", types: [331] },
    { label: "Muldo", types: [332] },
    { label: "Volkorne", types: [333] },
  ],
  arme: [
    { label: "Arc", types: [2] },
    { label: "Baguette", types: [3] },
    { label: "Bâton", types: [4] },
    { label: "Dague", types: [5] },
    { label: "Épée", types: [6] },
    { label: "Marteau", types: [7] },
    { label: "Pelle", types: [8] },
    { label: "Hache", types: [19] },
    { label: "Faux", types: [22] },
    { label: "Lance", types: [271] },
    { label: "Outil", types: [20] },
    { label: "Pioche", types: [21] },
    { label: "Arme magique", types: [114] },
  ],
};

// Libellé du type d'objet affiché sur les cartes de la recherche (« Bouclier - Niveau 50 »).
const TYPE_LABELS: Record<number, string> = {
  1: "Amulette", 9: "Anneau", 10: "Ceinture", 11: "Bottes", 16: "Coiffe", 17: "Cape", 82: "Bouclier",
  18: "Familier", 121: "Montilier", 331: "Dragodinde", 332: "Muldo", 333: "Volkorne",
  ...Object.fromEntries(Object.values(TYPE_FILTERS).flatMap((list) => list.flatMap((f) => f.types.map((t) => [t, f.label])))),
};

// Cadre des cases d'équipement selon la forgemagie : couleur de l'icône de la stat pour ces exos
// (relevée dans public/icons), violet pour une transcendance, blanc pour un over ou un autre exo.
const EXO_FRAME_COLORS: [number, string][] = [
  [CHAR.PA, "#47c3ea"],
  [CHAR.PM, "#51b058"],
  [CHAR.PO, "#0bb091"],
  [CHAR.INVOCATION, "#c56026"],
]; // ordre = priorité si l'objet porte plusieurs de ces exos
const TRANS_FRAME_COLOR = "#c9a6ff";
const OVER_FRAME_COLOR = "#ffffff";

function forgeFrameColor(index: ItemsIndex, item: Item, equipped: EquippedItem): string | undefined {
  if (!isForgeable(item)) return undefined; // pas de forgemagie sur ce type d'objet
  if (equipped.trans) return TRANS_FRAME_COLOR;
  const exoCs = new Set((equipped.exos ?? []).map((e) => e.c));
  const colored = EXO_FRAME_COLORS.find(([c]) => exoCs.has(c));
  if (colored) return colored[1];
  if (exoCs.size > 0 || forgeState(index, item, equipped).lines.some((l) => l.over > 0)) return OVER_FRAME_COLOR;
  return undefined;
}

// Disposition des emplacements, comme sur Dofusbook : deux colonnes autour du logo de classe, les Dofus en dessous.
// Ordre d'affichage des caractéristiques, comme en jeu (l'ordre interne BASE_STAT_KEYS ne change pas)
const BASE_DISPLAY_ORDER: BaseStatKey[] = ["vitalite", "force", "intelligence", "chance", "agilite", "sagesse"];

// Résumé des stats, disposé comme en jeu : grandes stats à gauche, puis blocs à deux colonnes et tableau
// dommages / résistances. [caractéristique dommages, résistance fixe, résistance %] ; null = « - ».
// Onglets des catégories de stats dans le choix d'objet (nom complet, et abrégé quand la place manque)
const PICKER_TABS: { id: number; long: string; short: string }[] = [
  { id: 2, long: "Principales", short: "Prin" },
  { id: 3, long: "Secondaires", short: "Sec" },
  { id: 4, long: "Dommages", short: "Dmg" },
  { id: 5, long: "Résistances", short: "Res" },
];

// Fenêtre très étroite (app posée à côté du jeu) : résumé des stats réorganisé, sections secondaires repliables

const GAME_HEXES: number[] = [CHAR.PV, CHAR.FORCE, CHAR.INTELLIGENCE, CHAR.CHANCE, CHAR.AGILITE, CHAR.SAGESSE];
const GAME_BLOCKS: number[][] = [
  [CHAR.PA, CHAR.CRITIQUE, CHAR.PM, CHAR.PUISSANCE, CHAR.PO, CHAR.INVOCATION],
  [40, CHAR.PROSPECTION], // Pods, Prospection
  [79, 78, 82, 27, 83, 28, 44, CHAR.SOINS, 50], // Tacle, Fuite, Retrait / Esquive PA et PM, Initiative, Soins, Renvoi
];
const GAME_DAMAGE_ROWS: { label: string; icon: string; dmg: number; res: number | null; resPct: number | null; pct?: boolean }[] = [
  { label: "Neutre", icon: "neutre", dmg: CHAR.DO_NEUTRE, res: 58, resPct: 37 },
  { label: "Terre", icon: "terre", dmg: CHAR.DO_TERRE, res: 54, resPct: 33 },
  { label: "Feu", icon: "feu", dmg: CHAR.DO_FEU, res: 55, resPct: 34 },
  { label: "Eau", icon: "eau", dmg: CHAR.DO_EAU, res: 56, resPct: 35 },
  { label: "Air", icon: "air", dmg: CHAR.DO_AIR, res: 57, resPct: 36 },
  { label: "Critiques", icon: "dommagesCritiques", dmg: CHAR.DO_CRITIQUES, res: 87, resPct: null },
  { label: "Poussée", icon: "dmgPoussee", dmg: 84, res: 85, resPct: null },
  { label: "Sorts", icon: "dmgSort", dmg: 123, res: null, resPct: 141, pct: true },
  { label: "Armes", icon: "dmgArme", dmg: 122, res: null, resPct: 142, pct: true },
  { label: "Distance", icon: "dmgDistance", dmg: 120, res: null, resPct: 121, pct: true },
  { label: "Mêlée", icon: "dmgMelee", dmg: 125, res: null, resPct: 124, pct: true },
  { label: "Dommages finaux", icon: "dommagesFinaux", dmg: FINAL_DAMAGE, res: null, resPct: null, pct: true },
];
// Placées dans la disposition du jeu ; les autres stats (Dommages, Dommages finaux, pièges…) vont dans « Autres »
const GAME_PLACED = new Set<number>([
  ...GAME_HEXES, CHAR.VITALITE, ...GAME_BLOCKS.flat(),
  ...GAME_DAMAGE_ROWS.flatMap((r) => [r.dmg, r.res, r.resPct].filter((c): c is number => c !== null)),
]);

const LEFT_SLOTS: SlotId[] = ["amulette", "bouclier", "anneau1", "ceinture", "bottes"];
const RIGHT_SLOTS: SlotId[] = ["coiffe", "arme", "anneau2", "cape", "familier"];
const DOFUS_SLOTS: SlotId[] = ["dofus1", "dofus2", "dofus3", "dofus4", "dofus5", "dofus6"];

const EXOS: { id: Exo; label: string }[] = [
  { id: "pa", label: "PA" },
  { id: "pm", label: "PM" },
  { id: "po", label: "PO" },
];

export default function StuffSheet({ character, index, itemsState, stats, clamped, onPatch, modeToggle, nameField, levelField, bonusList, classPassives }: Props) {
  const compact = useMediaQuery(COMPACT_QUERY);
  // Volets de la fiche (ouverts par défaut, état retenu même après fermeture de l'app)
  const [statsOpen, setStatsOpen] = usePersistentState("dofus-build.volet.caracteristiques", true);
  const [summaryOpen, setSummaryOpen] = usePersistentState("dofus-build.volet.resume", true);
  const [selectedSlot, setSelectedSlot] = useState<SlotId | null>(null);
  const [openSetId, setOpenSetId] = useState<number | null>(null); // modale de panoplie (depuis la fiche d'un objet)
  const [picking, setPicking] = useState(false);
  const [breedOpen, setBreedOpen] = useState(false);
  const [bonusOpen, setBonusOpen] = useState(false);
  // Bonus actifs encore disponibles (un bonus d'objet retiré n'est plus compté)
  const bonusKeys = new Set(bonusList.map((o) => o.key));
  const activeBonusCount = character.activeBonuses.filter((b) => "custom" in b || bonusKeys.has(b.key)).length;
  const statIcon = (c: number) => (CHAR_ICONS[c] ? <GameIcon name={CHAR_ICONS[c]} fallback="" size={16} /> : null);
  const breed = BREEDS.find((b) => b.id === character.breed);
  const level = characterLevel(character);

  const label = (c: number) =>
    LABEL_OVERRIDES[c] ??
    (index?.data.characteristics[c] ? characteristicLabel(index, c) : FALLBACK_LABELS[c] ?? `Caractéristique ${c}`);
  const total = (c: number) => stats.totals.get(c) ?? 0;

  function setBase(stat: BaseStatKey, value: string) {
    onPatch({ base: { ...character.base, [stat]: value } });
  }
  function setParchemin(stat: BaseStatKey, value: string) {
    onPatch({ parchemins: { ...character.parchemins, [stat]: value } });
  }
  const allParchemins = BASE_STAT_KEYS.every((k) => parseNonNegativeInt(character.parchemins[k]) === 100);
  function toggleParchemins() {
    const value = allParchemins ? "0" : "100";
    onPatch({ parchemins: Object.fromEntries(BASE_STAT_KEYS.map((k) => [k, value])) as Record<BaseStatKey, string> });
  }

  function updateSlot(slot: SlotId, equipped: EquippedItem | null) {
    const stuff = { ...character.stuff };
    if (equipped) stuff[slot] = equipped;
    else delete stuff[slot];
    // Un exo PA / PM / PO sur un objet remplace la forgemagie globale du même type : on la désactive.
    const forgemagie = { ...character.forgemagie };
    for (const exo of EXOS) {
      if (equipped?.exos?.some((e) => e.c === SINGLE_EXO[exo.id])) forgemagie[exo.id] = false;
    }
    onPatch({ stuff, forgemagie });
  }
  /** Équipe plusieurs objets d'un coup (modale de panoplie) : emplacement -> id d'objet, jets au maximum. */
  function equipMany(assignments: { slot: SlotId; itemId: number }[]) {
    const stuff = { ...character.stuff };
    for (const { slot, itemId } of assignments) stuff[slot] = { itemId, rolls: {} };
    onPatch({ stuff });
  }
  const exoHoldersTitle = (exo: Exo) => {
    const holders = stats.exoHolders[exo];
    if (holders.length === 0) return undefined;
    // Une ligne par objet (l'infobulle native respecte les retours à la ligne)
    const lines = [`Exo ${exo.toUpperCase()} porté par :`, ...holders.map((name) => `  - ${name}`)];
    if (holders.length > 1) lines.push("(un seul compte)");
    return lines.join("\n");
  };

  const remaining = stats.pointsAvailable - stats.pointsSpent;

  function statCell(c: number) {
    const value = total(c);
    const cap = USABLE_CAPS[c];
    const capped = cap !== undefined && value > cap;
    const exo = (Object.keys(SINGLE_EXO) as Exo[]).find((k) => SINGLE_EXO[k] === c);
    const title = [capped ? `Utilisable : ${cap} (réel : ${value})` : "", exo ? exoHoldersTitle(exo) ?? "" : ""].filter(Boolean).join("\n");
    return (
      <li
        key={c}
        className={`${value === 0 ? "zero" : value < 0 ? "negative" : ""}${c === FINAL_DAMAGE && stats.enemyDamageTaken ? " has-tip" : ""}`}
        title={title || undefined}
      >
        {c === FINAL_DAMAGE && <FinalDamageTip total={value} enemy={stats.enemyDamageTaken} />}
        <span className="stat-icon">{CHAR_ICONS[c] ? <GameIcon name={CHAR_ICONS[c]} fallback="" size={16} /> : null}</span>
        <span className="all-stats-label">{label(c)}</span>
        <b>
          {capped ? (
            <>
              {cap} <span className="forged">({value})</span>
            </>
          ) : (
            value.toLocaleString("fr-FR")
          )}
        </b>
      </li>
    );
  }

  // --- Toutes les stats, regroupées par catégorie (comme dans le jeu) ---
  const statGroups = useMemo(() => {
    const ids = new Set<number>([...MAIN_CHARS, ...(index?.data.usedCharacteristics ?? []), ...stats.totals.keys()]);
    const groups = new Map<string, { c: number; order: number }[]>();
    for (const c of ids) {
      const info = index?.data.characteristics[c];
      const categoryId = DISPLAY_CATEGORY[c] ?? info?.categoryId ?? FALLBACK_CATEGORY[c] ?? (MAIN_CHARS.includes(c) ? 2 : 0);
      const category = CATEGORY_LABELS[categoryId] ?? "Autres";
      const list = groups.get(category) ?? [];
      list.push({ c, order: c === CHAR.PV ? -1 : info?.order ?? MAIN_CHARS.indexOf(c) }); // PV en tête
      groups.set(category, list);
    }
    const order = [...Object.values(CATEGORY_LABELS), "Autres"];
    return order
      .filter((name) => groups.has(name))
      .map((name) => ({ name, stats: groups.get(name)!.sort((a, b) => a.order - b.order).map((s) => s.c) }));
  }, [index, stats.totals]);

  // Conditions d'équipement : comparées aux totaux réels du perso (équipement et exos compris).
  const criteriaContext: CriteriaContext = useMemo(
    () => ({
      totals: stats.totals,
      // une panoplie apporte un bonus par objet équipé au-delà du premier (2 objets = 1 bonus)
      setBonuses: stats.activeSets.reduce((sum, s) => sum + Math.max(0, s.count - 1), 0),
    }),
    [stats],
  );

  // Case d'équipement : icône seule, nom de l'objet au survol (nom de l'emplacement si vide).
  // Cadre rouge si une condition d'équipement n'est pas remplie, avec le détail au survol.
  function slotTile(slotId: SlotId) {
    const slot = SLOTS.find((s) => s.id === slotId)!;
    const equipped = character.stuff[slotId];
    const item = equipped ? index?.items.get(equipped.itemId) : undefined;
    // Problèmes de l'objet : doublon, forgemagie, objet introuvable (moteur) + niveau et conditions (criteria.ts)
    const problems = [...(stats.slotWarnings[slotId] ?? []), ...(item ? itemProblems(item, level, criteriaContext) : [])];
    // Conditions non remplies (cadre rouge) : prioritaires sur le cadre de forgemagie
    const forgeColor = item && equipped && index && problems.length === 0 ? forgeFrameColor(index, item, equipped) : undefined;
    const baseTitle = item ? `${slot.label} : ${item.name} (niveau ${item.level})` : equipped ? `${slot.label} : objet introuvable` : slot.label;
    // Côté d'ouverture de la carte au survol : vers l'intérieur du paperdoll (au-dessus pour la rangée des Dofus)
    const tipSide = LEFT_SLOTS.includes(slotId) ? "tip-right" : RIGHT_SLOTS.includes(slotId) ? "tip-left" : "tip-up";
    return (
      <button
        key={slotId}
        type="button"
        className={`slot-tile${selectedSlot === slotId ? " selected" : ""}${item ? "" : " empty"}${problems.length ? " unmet" : ""}${forgeColor ? " forged-frame" : ""}`}
        style={forgeColor ? ({ "--frame-color": forgeColor } as CSSProperties) : undefined}
        onClick={() => {
          setSelectedSlot(slotId);
          setPicking(!equipped);
        }}
        // Objet équipé : carte complète au survol (ci-dessous) ; case vide ou objet introuvable : simple infobulle
        title={item ? undefined : problems.length ? `${baseTitle}\nProblèmes :\n${problems.map((p) => `  - ${p}`).join("\n")}` : baseTitle}
        aria-label={item ? `${slot.label} : ${item.name}` : `${slot.label} (vide)`}
      >
        {item ? <AssetIcon path={item.icon} name={item.name} size={52} /> : <span className="slot-tile-label">{slot.label}</span>}
        {item && equipped && index && (
          <SlotCard index={index} item={item} equipped={equipped} slotLabel={slot.label} problems={problems} side={tipSide} label={label} />
        )}
        {problems.length > 0 && (
          <span className="slot-warn" aria-hidden="true">
            {/* Panneau « attention » : triangle à bordure rouge, fond blanc, point d'exclamation noir */}
            <svg viewBox="0 0 24 22" width="22" height="20">
              <path d="M12 1.6 L22.6 20.4 H1.4 Z" fill="#ffffff" stroke="#e03131" strokeWidth="2.6" strokeLinejoin="round" />
              <rect x="10.85" y="7.6" width="2.3" height="7.2" rx="1.1" fill="#111111" />
              <circle cx="12" cy="17.3" r="1.35" fill="#111111" />
            </svg>
          </span>
        )}
      </button>
    );
  }

  // Résumé des stats : hexagones des caractéristiques et tableau dommages / résistances (deux dispositions)
  const hexCell = (c: number) => (
    <div key={c} className={`game-hex${total(c) === 0 ? " zero" : ""}`} title={label(c)}>
      <span className="game-hex-icon">{CHAR_ICONS[c] ? <GameIcon name={CHAR_ICONS[c]} fallback="" size={26} /> : null}</span>
      <b>{total(c).toLocaleString("fr-FR")}</b>
    </div>
  );
  const damageTable = (
    <table className="game-dmg">
      <thead>
        <tr>
          <th />
          <th>Dmg.</th>
          <th>Rés.</th>
          <th>Rés. %</th>
        </tr>
      </thead>
      <tbody>
        {GAME_DAMAGE_ROWS.map((row) => {
          const cell = (c: number | null, pct: boolean) => {
            // Le nombre et l'unité dans deux zones de largeur fixe : les nombres (et les « - ») restent alignés
            // dans chaque colonne, qu'il y ait un « % » ou non
            if (c === null)
              return (
                <td className="muted">
                  <span className="dmg-num">-</span>
                  <span className="dmg-unit" />
                </td>
              );
            const v = total(c);
            const tip = c === FINAL_DAMAGE && !!stats.enemyDamageTaken;
            return (
              <td className={`${v === 0 ? "zero" : v < 0 ? "negative" : ""}${tip ? " has-tip" : ""}`}>
                {tip && <FinalDamageTip total={v} enemy={stats.enemyDamageTaken} />}
                <span className="dmg-num">{v}</span>
                <span className="dmg-unit">{pct ? "%" : ""}</span>
              </td>
            );
          };
          return (
            <tr key={row.label}>
              <th scope="row">
                {/* Icône et nom côte à côte : un nom trop long passe à la ligne à droite de l'icône, pas dessous */}
                <span className="dmg-label">
                  <span className="stat-icon">
                    <GameIcon name={row.icon} fallback="" size={16} />
                  </span>
                  <span>{row.label}</span>
                </span>
              </th>
              {cell(row.dmg, !!row.pct)}
              {cell(row.res, false)}
              {cell(row.resPct, true)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const selected = selectedSlot ? SLOTS.find((s) => s.id === selectedSlot)! : null;
  const equippedInSelected = selectedSlot ? character.stuff[selectedSlot] : undefined;

  return (
    <div className="stuff-layout">
      {/* ---------------- Colonne gauche : caractéristiques ---------------- */}
      <section className="panel stuff-col">
        <div className="panel-head">
          <h2>Caractéristiques</h2>
          {modeToggle}
        </div>
        <details className="sheet-volet" open={statsOpen} onToggle={(e) => setStatsOpen(e.currentTarget.open)}>
        <summary>Caractéristiques modifiables</summary>
        {/* Ligne d'outils sous le titre : la colonne est trop étroite pour tout mettre sur la ligne du titre */}
        <div className="head-actions stuff-tools">
            {levelField}
            <button type="button" className={`bar-btn${allParchemins ? " active" : ""}`} onClick={toggleParchemins}>
              {allParchemins ? "Retirer les parchemins" : "Parchemins : 100 partout"}
            </button>
            {/* Forgemagie : chaque bonus s'active une seule fois, indépendamment des autres */}
            <div className="exo-row" role="group" aria-label="Forgemagie">
              {EXOS.map((exo) => (
                <button
                  key={exo.id}
                  type="button"
                  className="exo-btn"
                  aria-pressed={character.forgemagie[exo.id]}
                  disabled={stats.exoHolders[exo.id].length > 0}
                  title={stats.exoHolders[exo.id].length > 0 ? `${exoHoldersTitle(exo.id)}\nLa forgemagie globale est désactivée.` : undefined}
                  onClick={() => onPatch({ forgemagie: { ...character.forgemagie, [exo.id]: !character.forgemagie[exo.id] } })}
                >
                  <GameIcon name={exo.id} fallback="" size={16} /> +1 {exo.label}
                </button>
              ))}
            </div>
        </div>

        <p className={`points-line${remaining < 0 ? " over" : ""}`}>
          Points de caractéristiques : <b>{remaining}</b> restants sur {stats.pointsAvailable}
          <span className="hint"> (niveau {level}, 5 par niveau)</span>
        </p>

        <table className="base-table">
          <thead>
            <tr>
              <th>Stat</th>
              <th title="Valeur investie avec les points du perso">Base</th>
              <th className="col-parchemin" title="0 à 100 ; ne consomme pas de points et ne compte pas pour les paliers">Parchemin</th>
              <th>Équip.</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {BASE_DISPLAY_ORDER.map((stat) => {
              const c = BASE_STAT_CHAR[stat];
              const parchemin = Math.min(100, parseNonNegativeInt(character.parchemins[stat]) ?? 0);
              const base = parseNonNegativeInt(character.base[stat]) ?? 0;
              const parcheminValid = isValidOrEmpty(character.parchemins[stat]) && (parseNonNegativeInt(character.parchemins[stat]) ?? 0) <= 100;
              return (
                <tr key={stat}>
                  <td>
                    <span className="stat-name">
                      <span className="stat-icon">{CHAR_ICONS[c] ? <GameIcon name={CHAR_ICONS[c]} fallback="" size={18} /> : null}</span>
                      {BASE_LABELS[stat]}
                    </span>
                  </td>
                  <td>
                    <input
                      className={`table-input${isValidOrEmpty(character.base[stat]) ? "" : " invalid"}`}
                      type="number" min="0" step="1" inputMode="numeric"
                      value={character.base[stat]}
                      aria-label={`${BASE_LABELS[stat]} : base`}
                      onChange={(e) => setBase(stat, normalizeNumberInput(e.target.value))}
                    />
                  </td>
                  <td className="col-parchemin">
                    <input
                      className={`table-input${parcheminValid ? "" : " invalid"}`}
                      type="number" min="0" max="100" step="1" inputMode="numeric"
                      value={character.parchemins[stat]}
                      aria-label={`${BASE_LABELS[stat]} : parchemin`}
                      onChange={(e) => setParchemin(stat, normalizeNumberInput(e.target.value))}
                    />
                  </td>
                  <td className="num">{signed(stats.equipment.get(c) ?? 0)}</td>
                  <td className="num total">{total(c)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {clamped.length > 0 && (
          <p className="hint warning">Total négatif ramené à 0 pour le calcul de dégâts : {clamped.join(", ")}.</p>
        )}
        </details>

        <details className="sheet-volet" open={summaryOpen} onToggle={(e) => setSummaryOpen(e.currentTarget.open)}>
        <summary>Résumé des statistiques</summary>

        {/* Résumé des stats, disposé comme en jeu. Fenêtre très étroite : caractéristiques par 3, puis PA / PM / PO…,
            puis deux volets repliables (stats secondaires ; dommages et résistances). */}
        {compact ? (
          <div className="game-stats compact">
            <div className="game-hexes">{GAME_HEXES.map(hexCell)}</div>
            <ul className="all-stats game-block game-block-main">{GAME_BLOCKS[0].map(statCell)}</ul>
            <details className="stat-volet">
              <summary>Stats secondaires</summary>
              {GAME_BLOCKS.slice(1).map((block, i) => (
                <ul key={i} className="all-stats game-block">
                  {block.map(statCell)}
                </ul>
              ))}
            </details>
            <details className="stat-volet">
              <summary>Dommages et résistances</summary>
              {damageTable}
            </details>
          </div>
        ) : (
        <div className="game-stats">
          <div className="game-hexes">{GAME_HEXES.map(hexCell)}</div>
          <div className="game-main">
            {GAME_BLOCKS.map((block, i) => (
              <ul key={i} className="all-stats game-block">
                {block.map(statCell)}
              </ul>
            ))}
            {damageTable}
          </div>
        </div>
        )}
        {/* Stats hors de la disposition du jeu, si non nulles (pièges, Puissance des armes…). Les Dommages fixes
            n'apparaissent pas : ils sont déjà répartis dans les dommages de chaque élément (comme en jeu). */}
        {(() => {
          const others = statGroups
            .flatMap((g) => g.stats)
            .filter((c) => !GAME_PLACED.has(c) && c !== CHAR.DOMMAGES && total(c) !== 0);
          return others.length > 0 ? (
            <div className="stat-group-block">
              <h4>Autres</h4>
              <ul className="all-stats game-block">{others.map(statCell)}</ul>
            </div>
          ) : null;
        })()}
        </details>
      </section>

      {/* ---------------- Colonne droite : équipement ---------------- */}
      <section className="panel stuff-col">
        {/* Titre à gauche, nom au centre, date d'import à droite */}
        <div className="panel-head centered-head">
          <h2>Équipement</h2>
          {nameField}
          <span className="hint head-end">
            {index?.data.importedAt ? `Objets importés le ${new Date(index.data.importedAt).toLocaleDateString("fr-FR")}` : ""}
          </span>
        </div>

        {itemsState === "loading" && <p className="hint">Chargement des équipements…</p>}
        {(itemsState === "empty" || itemsState === "error") && (
          <p className="hint warning">
            Aucun équipement importé : lance <code>npm run import:items</code> (ou <code>npm run import</code> pour tout).
            Les points et parchemins fonctionnent déjà.
          </p>
        )}


        <div className="paperdoll-row" onMouseOver={placeHoverCard} onFocus={placeHoverCard}>
        <div className="paperdoll">
          <div className="paperdoll-col">{LEFT_SLOTS.map(slotTile)}</div>
          <div className="paperdoll-center">
            <button type="button" className="paperdoll-breed" onClick={() => setBreedOpen(true)} title={`${breedName(character.breed)} : changer de classe`}>
              <AssetIcon path={breed?.icon ?? null} name={breedName(character.breed)} size={128} />
            </button>
            <button type="button" className={`bar-btn bonus-btn${activeBonusCount ? " active" : ""}`} onClick={() => setBonusOpen(true)}>
              Bonus actifs ({activeBonusCount})
            </button>
          </div>
          <div className="paperdoll-col">{RIGHT_SLOTS.map(slotTile)}</div>
          <div className="paperdoll-dofus">{DOFUS_SLOTS.map(slotTile)}</div>
        </div>
        {classPassives.length > 0 && (
          <LineagePanel passives={classPassives} selected={character.lineage} onSelect={(lineage) => onPatch({ lineage })} label={label} />
        )}
        </div>
        {breedOpen && <BreedModal breed={character.breed} onSelect={(id) => onPatch({ breed: id })} onClose={() => setBreedOpen(false)} />}
        {bonusOpen && (
          <ActiveBonusModal character={character} index={index} bonusList={bonusList} onPatch={onPatch} onClose={() => setBonusOpen(false)} />
        )}

        {openSetId !== null && index && index.sets.get(openSetId) && (
          <SetModal
            index={index}
            set={index.sets.get(openSetId)!}
            stuff={character.stuff}
            level={level}
            criteriaContext={criteriaContext}
            label={label}
            onEquip={(assignments) => {
              equipMany(assignments);
              setOpenSetId(null);
            }}
            onClose={() => setOpenSetId(null)}
          />
        )}

        {selected && index && (
          <Modal
            title={picking || !equippedInSelected ? `Choisir : ${selected.label}` : selected.label}
            onClose={() => setSelectedSlot(null)}
            wide={picking || !equippedInSelected} // recherche : place pour le menu des stats
          >
            {picking || !equippedInSelected ? (
              <ItemPicker
                index={index}
                kind={selected.kind}
                level={level}
                label={label}
                criteriaContext={criteriaContext}
                onPick={(item) => {
                  updateSlot(selected.id, { itemId: item.id, rolls: {} });
                  // Objet choisi : on ferme tout (on rouvre l'emplacement pour régler ses jets ou sa forgemagie)
                  setPicking(false);
                  setSelectedSlot(null);
                }}
                onOpenSet={(setId) => {
                  setPicking(false);
                  setSelectedSlot(null);
                  setOpenSetId(setId);
                }}
                // Retour à la fiche de l'objet porté, ou fermeture si l'emplacement est vide
                onCancel={equippedInSelected ? () => setPicking(false) : () => setSelectedSlot(null)}
                cancelLabel={equippedInSelected ? "Retour à l'objet" : "Annuler"}
              />
            ) : (
              <ItemDetail
                index={index}
                equipped={equippedInSelected}
                level={level}
                criteriaContext={criteriaContext}
                warnings={stats.slotWarnings[selected.id] ?? []}
                label={label}
                onChange={(next) => updateSlot(selected.id, next)}
                onReplace={() => setPicking(true)}
                onOpenSet={(setId) => {
                  setSelectedSlot(null); // la fiche de l'objet se ferme, la panoplie s'ouvre à sa place
                  setOpenSetId(setId);
                }}
                onRemove={() => {
                  updateSlot(selected.id, null);
                  setSelectedSlot(null);
                }}
              />
            )}
          </Modal>
        )}

        {/* Seules les panoplies qui donnent un bonus (ex. pas celle d'un seul objet porté) */}
        {stats.activeSets.some((s) => s.bonus.length > 0) && (
          <div className="sets-block">
            <h4>Panoplies</h4>
            {stats.activeSets.filter((s) => s.bonus.length > 0).map(({ set, count, bonus }) => (
              <div key={set.id} className="set-card">
                <div className="set-head">
                  {/* Comme sur les fiches d'objets : le nom ouvre la panoplie (ses objets, à équiper) */}
                  <button type="button" className="link-btn set-link" onClick={() => setOpenSetId(set.id)} title="Voir les objets de la panoplie">
                    {set.name}
                  </button>
                  <span className="muted">
                    {count} / {set.items.length} objets
                  </span>
                </div>
                <ul className="effect-mini">
                    {bonus.map((effect, i) => (
                      <li key={i} className={"c" in effect && effect.sign < 0 ? "malus" : undefined}>
                        <span className="stat-icon">
                          {"c" in effect && CHAR_ICONS[effect.c] ? <GameIcon name={CHAR_ICONS[effect.c]} fallback="" size={16} /> : null}
                        </span>
                        {effectText(effect, label)}
                      </li>
                    ))}
                  </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Texte d'un effet d'objet avec sa fourchette, ou sa valeur fixe. */
function effectText(effect: ItemEffect, label: (c: number) => string): string {
  if ("text" in effect) return effect.text;
  const sign = effect.sign < 0 ? "-" : "";
  const range = effect.min === effect.max ? `${sign}${effect.max}` : `${sign}${effect.min} à ${sign}${effect.max}`;
  return `${range} ${label(effect.c)}`;
}

// ---------------- Recherche d'objets pour un emplacement ----------------

function ItemPicker({
  index,
  kind,
  level,
  label,
  criteriaContext,
  onPick,
  onCancel,
  cancelLabel,
  onOpenSet,
}: {
  onOpenSet: (setId: number) => void; // clic sur le nom de la panoplie d'une carte
  index: ItemsIndex;
  kind: string;
  level: number;
  label: (c: number) => string;
  criteriaContext: CriteriaContext;
  onPick: (item: Item) => void;
  onCancel: () => void;
  cancelLabel: string;
}) {
  const [query, setQuery] = useState("");
  // Niveau des objets : 1 au niveau du perso par défaut ; champ vide = pas de limite de ce côté.
  const [minLevel, setMinLevel] = useState("1");
  const [maxLevel, setMaxLevel] = useState(String(level));
  const minBound = parseNonNegativeInt(minLevel) ?? 0;
  const maxBound = parseNonNegativeInt(maxLevel) ?? Infinity;
  const filters = TYPE_FILTERS[kind] ?? [];
  const [categories, setCategories] = useState<Set<number>>(new Set()); // indices dans filters ; vide = toutes
  const [wanted, setWanted] = useState<Set<number>>(new Set()); // stats cochées : l'objet doit les avoir toutes
  // Onglets des catégories de stats : tous fermés par défaut, état retenu. Format réduit : un seul ouvert à la fois.
  const [openTabs, setOpenTabs] = usePersistentState<number[]>("dofus-build.choix-objet.onglets", []);
  const compactPicker = useMediaQuery(COMPACT_QUERY);
  const [itemFavorites, setItemFavorites] = useState<number[]>(() => loadFavorites(ITEM_FAVORITES_KEY));
  function toggleItemFavorite(id: number) {
    const next = toggled(itemFavorites, id);
    setItemFavorites(next);
    saveFavorites(ITEM_FAVORITES_KEY, next);
  }
  // Le menu des stats reste collé juste sous la barre de recherche (collée elle aussi) : on mesure sa hauteur,
  // qui varie quand les catégories passent sur deux lignes.
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarHeight, setToolbarHeight] = useState(0);
  useEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const observer = new ResizeObserver(() => setToolbarHeight(toolbar.offsetHeight));
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, []);
  const setName = (id: number | null) => (id ? index.sets.get(id)?.name : undefined);

  const slotTypes = index.data.slotTypes[kind] ?? [];
  const types = categories.size ? [...categories].flatMap((i) => filters[i]?.types ?? []) : slotTypes;
  const toggle = (setter: (fn: (prev: Set<number>) => Set<number>) => void, value: number) =>
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  // Une stat compte si l'objet la donne en bonus (un malus de Vitalité ne fait pas d'un objet « un objet Vitalité »).
  const givesStat = (item: Item, c: number) => item.effects.some((e) => "c" in e && e.c === c && e.sign > 0);

  // Menu de gauche : stats données par au moins un objet de l'emplacement, regroupées par catégorie comme dans le jeu.
  const statGroups = useMemo(() => {
    const ids = new Set<number>();
    for (const item of index.data.items) {
      if (!slotTypes.includes(item.typeId) || index.hiddenItems.has(item.id)) continue;
      for (const e of item.effects) if ("c" in e && e.sign > 0) ids.add(e.c);
    }
    const groups = new Map<number, number[]>();
    for (const c of ids) {
      const raw = index.data.characteristics[c]?.categoryId ?? 0;
      // 4 onglets seulement : une stat sans catégorie connue est rangée avec les secondaires
      const category = PICKER_TABS.some((t) => t.id === raw) ? raw : 3;
      groups.set(category, [...(groups.get(category) ?? []), c]);
    }
    const order = (c: number) => index.data.characteristics[c]?.order ?? 999;
    return PICKER_TABS.filter((t) => groups.has(t.id)).map((t) => ({
      id: t.id,
      name: CATEGORY_LABELS[t.id] ?? t.long,
      stats: groups.get(t.id)!.sort((a, b) => order(a) - order(b)),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, kind]);

  const MAX_RESULTS = 80;
  const results = useMemo(() => {
    const q = normalizeSearch(query);
    return index.data.items
      .filter((item) => types.includes(item.typeId) && !index.hiddenItems.has(item.id))
      .filter((item) => item.level >= minBound && item.level <= maxBound)
      .filter((item) => [...wanted].every((c) => givesStat(item, c)))
      .filter((item) => !q || normalizeSearch(item.name).includes(q) || normalizeSearch(setName(item.setId) ?? "").includes(q))
      .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name, "fr"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, kind, query, minBound, maxBound, categories, wanted]);
  // Favoris en tête (ils respectent les filtres), puis les autres ; Entrée choisit donc d'abord un favori
  const favoriteResults = results.filter((item) => itemFavorites.includes(item.id));
  const otherResults = results.filter((item) => !itemFavorites.includes(item.id));
  const ordered = [...favoriteResults, ...otherResults];

  // Carte d'un objet (inspirée de Dofusbook) + étoile de favori
  function renderCard(item: Item) {
    const favorite = itemFavorites.includes(item.id);
    return (
      <div key={item.id} className="item-card-wrap">
        <ItemCard
          index={index}
          item={item}
          level={level}
          label={label}
          criteriaContext={criteriaContext}
          wanted={wanted}
          onClick={() => onPick(item)}
          onOpenSet={onOpenSet}
        />
        {/* Étoile à côté de la carte (un bouton dans un bouton serait du HTML invalide) */}
        <button
          type="button"
          className={`dropdown-star card-star${favorite ? " active" : ""}`}
          title={favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
          aria-label={favorite ? `Retirer ${item.name} des favoris` : `Ajouter ${item.name} aux favoris`}
          aria-pressed={favorite}
          onClick={() => toggleItemFavorite(item.id)}
        >
          {favorite ? "★" : "☆"}
        </button>
      </div>
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (ordered[0]) onPick(ordered[0]);
    }
  }

  return (
    <div className="item-picker">
      <div className="modal-toolbar" ref={toolbarRef}>
        <input
          className="picker-search"
          type="search"
          value={query}
          placeholder="Rechercher un objet ou une panoplie…"
          aria-label="Rechercher un objet"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          autoFocus
        />
        <button type="button" className="bar-btn" onClick={onCancel}>
          {cancelLabel}
        </button>
        {filters.length > 0 && (
          <div className="picker-filters" role="group" aria-label="Catégories">
            <button type="button" className="filter-chip" aria-pressed={categories.size === 0} onClick={() => setCategories(new Set())}>
              Tous
            </button>
            {filters.map((filter, i) => (
              <button key={filter.label} type="button" className="filter-chip" aria-pressed={categories.has(i)} onClick={() => toggle(setCategories, i)}>
                {filter.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="picker-layout">
        {/* Menu des stats : l'objet doit avoir toutes les stats cochées */}
        <aside className="picker-stats" aria-label="Filtres" style={{ top: Math.max(0, toolbarHeight - 2) }}>
          <div className="picker-stats-head">
            <b>Niveau</b>
          </div>
          <div className="level-range">
            <input
              type="number" min={1} max={MAX_LEVEL} step="1" inputMode="numeric" placeholder="min"
              aria-label="Niveau minimum" value={minLevel}
              onChange={(e) => setMinLevel(normalizeNumberInput(e.target.value))}
            />
            <span className="muted">à</span>
            <input
              type="number" min={1} max={MAX_LEVEL} step="1" inputMode="numeric" placeholder="max"
              aria-label="Niveau maximum" value={maxLevel}
              onChange={(e) => setMaxLevel(normalizeNumberInput(e.target.value))}
            />
          </div>
          {minBound > maxBound && <p className="hint warning">Le minimum dépasse le maximum.</p>}
          <div className="picker-stats-head stats-title">
            <b>Stats</b>
            {wanted.size > 0 && (
              <button type="button" className="link-btn" onClick={() => setWanted(new Set())}>
                Tout décocher
              </button>
            )}
          </div>
          {/* Une ligne de 4 onglets (noms abrégés quand la place manque). Grande fenêtre : chaque onglet s'ouvre
              indépendamment, les catégories ouvertes séparées par un trait ; format réduit : un seul à la fois. */}
          <div className="stat-tabs" role="group" aria-label="Catégories de stats">
            {statGroups.map((group) => {
              const tab = PICKER_TABS.find((t) => t.id === group.id)!;
              const open = compactPicker ? openTabs[0] === group.id : openTabs.includes(group.id);
              const selected = group.stats.filter((c) => wanted.has(c)).length;
              return (
                <button
                  key={group.id}
                  type="button"
                  className={`stat-tab${open ? " open" : ""}`}
                  aria-pressed={open}
                  title={`${group.name}${selected ? ` (${selected} cochée${selected > 1 ? "s" : ""})` : ""}`}
                  onClick={() =>
                    setOpenTabs((prev) =>
                      compactPicker
                        ? prev[0] === group.id ? [] : [group.id]
                        : prev.includes(group.id) ? prev.filter((id) => id !== group.id) : [...prev, group.id],
                    )
                  }
                >
                  <span className="tab-long">{tab.long}</span>
                  <span className="tab-short">{tab.short}</span>
                  {selected > 0 && <span className="stat-tab-count">{selected}</span>}
                </button>
              );
            })}
          </div>
          {statGroups
            .filter((group) => (compactPicker ? openTabs[0] === group.id : openTabs.includes(group.id)))
            .map((group, i) => (
            <div key={group.id} className="picker-stats-group">
              {i > 0 && <hr className="stat-sep" />}
              <div className="stat-chips">
                {group.stats.map((c) => {
                  const name = label(c);
                  // Sans icône téléchargée : les premières lettres du nom (sans « Dommages » / « Résistance »)
                  const short = name.replace(/^(Dommages|Résistance)\s+/, "").slice(0, 3);
                  return (
                    <button
                      key={c}
                      type="button"
                      className="stat-chip"
                      aria-pressed={wanted.has(c)}
                      aria-label={name}
                      data-name={name} // infobulle immédiate en CSS
                      onClick={() => toggle(setWanted, c)}
                    >
                      {CHAR_ICONS[c] ? <GameIcon name={CHAR_ICONS[c]} fallback={short} size={20} /> : <span>{short}</span>}
                      {/* Résistances fixe / % : même icône, le badge distingue la version en % */}
                      {name.includes("%") && <span className="stat-chip-pct">%</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </aside>

        <div className="picker-results">
          {/* Cartes inspirées de Dofusbook : favoris en premier, puis les autres objets */}
          {favoriteResults.length > 0 && <h5 className="cards-group">Favoris</h5>}
          <div className="item-cards">{favoriteResults.slice(0, MAX_RESULTS).map(renderCard)}</div>
          {favoriteResults.length > 0 && otherResults.length > 0 && <h5 className="cards-group">Autres objets</h5>}
          <div className="item-cards">{otherResults.slice(0, Math.max(0, MAX_RESULTS - favoriteResults.length)).map(renderCard)}</div>
          {ordered.length > MAX_RESULTS && (
            <p className="hint">{ordered.length - MAX_RESULTS} autres résultats : affine ta recherche.</p>
          )}
          {results.length === 0 && <p className="hint">Aucun objet ne correspond.</p>}
        </div>
      </div>
    </div>
  );
}

// ---------------- Détail d'un objet porté : jets et forgemagie ----------------

const round2 = (n: number) => Math.round(n * 100) / 100;

function ItemDetail({
  index,
  equipped,
  level,
  criteriaContext,
  warnings,
  label,
  onChange,
  onReplace,
  onRemove,
  onOpenSet,
}: {
  onOpenSet: (setId: number) => void;
  index: ItemsIndex;
  equipped: EquippedItem;
  level: number;
  criteriaContext: CriteriaContext;
  warnings: string[]; // avertissements du moteur pour cet emplacement (doublon, forgemagie)
  label: (c: number) => string;
  onChange: (next: EquippedItem) => void;
  onReplace: () => void;
  onRemove: () => void;
}) {
  // Hooks avant tout return anticipé (règle de React : même ordre d'appel à chaque rendu).
  const [forgeOpen, setForgeOpen] = useState(false);
  // Mêmes favoris que la recherche d'objets (stockage local partagé)
  const [itemFavorites, setItemFavorites] = useState<number[]>(() => loadFavorites(ITEM_FAVORITES_KEY));
  const item = index.items.get(equipped.itemId);
  if (!item) {
    return (
      <div className="item-detail">
        <p className="hint warning">Cet objet n'existe plus dans les données importées.</p>
        <button type="button" className="bar-btn" onClick={onRemove}>Retirer</button>
      </div>
    );
  }
  const set = item.setId ? index.sets.get(item.setId) : undefined;
  const forge = forgeState(index, item, equipped);
  const hasWeights = Object.keys(index.data.runeWeights ?? {}).length > 0;
  const forgeable = isForgeable(item); // pas de forgemagie sur les Dofus / trophées / familiers / montures
  const favorite = itemFavorites.includes(item.id);

  function setRoll(i: number, value: string) {
    const rolls = { ...equipped.rolls };
    const parsed = parseNonNegativeInt(value);
    if (parsed === null) delete rolls[i]; // champ vidé : on revient au jet maximum
    else rolls[i] = parsed;
    onChange({ ...equipped, rolls });
  }
  const icon = (c: number) => (
    <span className="stat-icon">{CHAR_ICONS[c] ? <GameIcon name={CHAR_ICONS[c]} fallback="" size={16} /> : null}</span>
  );
  // Ligne de l'objet portant la stat de la rune : elle affiche le total (jet + rune), non modifiable.
  const transLine = forge.trans
    ? item.effects.findIndex((e) => "c" in e && e.sign > 0 && e.c === forge.trans!.c)
    : -1;
  const transRow = (value: number, title: string, key: number | string = "trans") => (
    <li key={key} title={title}>
      {icon(forge.trans!.c)}
      <b className="roll-fixed forged">{value}</b>
      <span>{label(forge.trans!.c)}</span>
      <span className="forge-tag">transcendance</span>
      <button
        type="button" className="remove-mini" title="Retirer la rune (la ligne revient à son jet parfait)"
        onClick={() => onChange(removeTrans(index, item, equipped))}
      >
        ×
      </button>
    </li>
  );

  return (
    <div className="item-detail">
      <div className="modal-toolbar">
        <button type="button" className="bar-btn" onClick={onReplace}>Changer d'objet</button>
        {forgeable && (
          <button
            type="button" className="exo-btn" disabled={!hasWeights} onClick={() => setForgeOpen(true)}
            title={hasWeights ? "Ajouter un exo ou une rune de transcendance" : "Relance npm run import:items pour importer les poids des runes"}
          >
            Forgemagie
          </button>
        )}
        <button type="button" className="bar-btn danger toolbar-end" onClick={onRemove}>Retirer l'objet</button>
      </div>
      <div className="item-detail-head">
        <AssetIcon path={item.icon} name={item.name} size={44} />
        <div>
          <b>{item.name}</b>
          <div className="muted">
            Niveau {item.level}
            {set && (
              <>
                {" · "}
                <button type="button" className="link-btn set-link" onClick={() => onOpenSet(set.id)} title="Voir les objets de la panoplie">
                  {set.name}
                </button>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          className={`dropdown-star detail-star${favorite ? " active" : ""}`}
          title={favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
          aria-label={favorite ? `Retirer ${item.name} des favoris` : `Ajouter ${item.name} aux favoris`}
          aria-pressed={favorite}
          onClick={() => {
            const next = toggled(itemFavorites, item.id);
            setItemFavorites(next);
            saveFavorites(ITEM_FAVORITES_KEY, next);
          }}
        >
          {favorite ? "★" : "☆"}
        </button>
      </div>
      <ItemConditions item={item} level={level} context={criteriaContext} />
      <ItemPassive index={index} item={item} label={label} />
      {warnings.length > 0 && (
        <ul className="warnings item-warnings">
          {warnings.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      )}

      <ul className="roll-list">
        {forge.trans && transLine < 0 && transRow(forge.trans.value, `${forge.trans.name} (+${forge.trans.value})`)}
        {(equipped.exos ?? []).map((exo, k) => (
          <li key={`exo-${exo.c}`}>
            {icon(exo.c)}
            <b className="roll-fixed forged">{exo.value}</b>
            <span>{label(exo.c)}</span>
            <span className="forge-tag">exo</span>
            <button
              type="button" className="remove-mini" title="Retirer l'exo"
              onClick={() => onChange({ ...equipped, exos: (equipped.exos ?? []).filter((_, j) => j !== k) })}
            >
              ×
            </button>
          </li>
        ))}
        {item.effects.map((effect, i) => {
          if (forge.trans && i === transLine && "c" in effect) {
            const roll = equipped.rolls[i] ?? effect.max;
            return transRow(roll + forge.trans.value, `Jet ${roll} + ${forge.trans.name} (+${forge.trans.value})`, i);
          }
          if ("text" in effect) {
            return (
              <li key={i} className="muted">
                {effect.text}
              </li>
            );
          }
          const line = forge.lines.find((l) => l.index === i);
          const value = line?.value ?? effect.max;
          // Positif : sous le minimum autorisé (forgemagie qui fait baisser la ligne). Malus : au-delà de sa fourchette.
          // Sans forgemagie, une valeur hors de la fourchette n'est pas un over : elle est invalide
          const invalid = effect.sign > 0
            ? !forgeable && value > effect.max
            : value > effect.max || (!forgeable && value < effect.min);
          const weight = statWeight(index, effect.c);
          const overTitle = !forgeable
            ? undefined // pas de forgemagie : pas de notion de poids
            : line?.modified
            ? `Over : ${effect.sign < 0 ? "malus remonté de" : "+"}${line.over} (poids ${round2(line.overWeight)})`
            : weight !== undefined
              ? `Poids de la ligne : ${round2(value * weight)}`
              : undefined;
          return (
            <li key={i} className={effect.sign < 0 ? "malus" : undefined}>
              {icon(effect.c)}
              {effect.sign < 0 && <span>-</span>}
              <input
                className={`roll-input${invalid ? " invalid" : ""}${forgeable && line?.modified ? " forged" : ""}`}
                type="number" min={0} step="1" inputMode="numeric"
                value={equipped.rolls[i] !== undefined ? String(equipped.rolls[i]) : ""}
                placeholder={String(effect.max)}
                aria-label={`Jet ${label(effect.c)}`}
                title={overTitle}
                onChange={(e) => setRoll(i, normalizeNumberInput(e.target.value))}
              />
              <span>{label(effect.c)}</span>
              {forgeable && line?.modified && <span className="forge-tag">over (+{line.over})</span>}
              <span className="muted roll-range">
                {effect.min === effect.max ? "(fixe)" : `(${effect.min} à ${effect.max})`}
                {line?.transReduced ? " · redescendu pour la rune" : ""}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="hint">
        Jet maximum par défaut : modifie la valeur pour ton jet réel (champ vide = maximum{forgeable ? ", au-delà = over" : ""}).
      </p>

      {forgeable && (
      <div className="forge-row">
        {hasWeights ? (
          <div className={`forge-gauge${forge.totalWeight > FORGE_LIMIT + 1e-6 ? " over" : ""}`} title="Poids des overs et des exos de l'objet">
            <span>Poids</span>
            <div className="gauge-bar">
              <div style={{ width: `${Math.min(100, (forge.totalWeight / FORGE_LIMIT) * 100)}%` }} />
            </div>
            <b>
              {round2(forge.totalWeight)} / {FORGE_LIMIT}
            </b>
          </div>
        ) : (
          <span className="hint">Forgemagie indisponible : relance <code>npm run import:items</code> pour importer les poids des runes.</span>
        )}
      </div>
      )}
      {forgeOpen && hasWeights && (
        <Modal title={`Forgemagie : ${item.name}`} onClose={() => setForgeOpen(false)}>
          <ForgePanel index={index} item={item} equipped={equipped} label={label} onChange={onChange} onClose={() => setForgeOpen(false)} />
        </Modal>
      )}
    </div>
  );
}

// ---------------- Passif d'un objet (ex. Dofus Pourpre : « Pourpre Profond ») ----------------

/**
 * Garde la carte de survol dans la section Équipement : on la mesure à sa position par défaut (elle est cachée
 * mais déjà mise en page), puis on la décale de ce qui dépasse, via --tip-dx / --tip-dy (voir .hover-card).
 */
function placeHoverCard(event: { target: EventTarget }) {
  const host = (event.target as HTMLElement).closest?.(".slot-tile, .lineage-icon");
  const card = host?.querySelector<HTMLElement>(":scope > .hover-card");
  const zone = host?.closest<HTMLElement>(".stuff-col");
  if (!card || !zone) return;
  card.style.setProperty("--tip-dx", "0px");
  card.style.setProperty("--tip-dy", "0px");
  const c = card.getBoundingClientRect();
  const z = zone.getBoundingClientRect();
  const margin = 8;
  // Décalage minimal pour rentrer : vers le bas / la droite si ça dépasse en haut / à gauche, et inversement
  const shift = (start: number, end: number, zoneStart: number, zoneEnd: number) =>
    start < zoneStart + margin ? zoneStart + margin - start : end > zoneEnd - margin ? Math.max(zoneEnd - margin - end, zoneStart + margin - start) : 0;
  card.style.setProperty("--tip-dx", `${shift(c.left, c.right, z.left, z.right)}px`);
  card.style.setProperty("--tip-dy", `${shift(c.top, c.bottom, z.top, z.bottom)}px`);
}

// ---------------- Carte d'un objet équipé, au survol de sa case ----------------
function SlotCard({
  index,
  item,
  equipped,
  slotLabel,
  problems,
  side,
  label,
}: {
  index: ItemsIndex;
  item: Item;
  equipped: EquippedItem;
  slotLabel: string;
  problems: string[];
  side: string;
  label: (c: number) => string;
}) {
  // Même ordre et mêmes couleurs que la fiche de l'objet : rune seule, exos, puis lignes (over / rune en violet)
  const forge = forgeState(index, item, equipped);
  const forgeable = isForgeable(item);
  const passive = index.data.passives?.[item.id];
  const transLine = forge.trans ? item.effects.findIndex((e) => "c" in e && e.sign > 0 && e.c === forge.trans!.c) : -1;
  const statLine = (key: string | number, c: number, value: number, forged = false, tag?: string) => (
    <li key={key} className={value < 0 ? "malus" : undefined}>
      <span className="stat-icon">{CHAR_ICONS[c] ? <GameIcon name={CHAR_ICONS[c]} fallback="" size={14} /> : null}</span>
      <span>
        <span className={forged ? "forged" : undefined}>{signed(value)}</span> {label(c)}
        {tag && <span className="forge-tag">{tag}</span>}
      </span>
    </li>
  );
  return (
    <span className={`hover-card ${side}`} role="tooltip">
      <span className="hover-card-head">
        <AssetIcon path={item.icon} name={item.name} size={32} />
        <span>
          <b>{item.name}</b>
          <span className="hover-card-sub">
            {slotLabel} · niveau {item.level}
          </span>
        </span>
      </span>
      {problems.length > 0 && (
        <ul className="hover-card-problems">
          {problems.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}
      <ul className="effect-mini">
        {forge.trans && transLine < 0 && statLine("trans", forge.trans.c, forge.trans.value, true, "transcendance")}
        {(equipped.exos ?? []).map((exo, k) => statLine(`exo${k}`, exo.c, exo.value, true, "exo"))}
        {item.effects.map((effect, i) => {
          if ("text" in effect) {
            return (
              <li key={i} className="muted">
                <span className="stat-icon" />
                <span>{effect.text}</span>
              </li>
            );
          }
          const value = effect.sign * rollValue(equipped, effect, i);
          if (forge.trans && i === transLine) return statLine(i, effect.c, value + forge.trans.value, true, "transcendance");
          const line = forge.lines.find((l) => l.index === i);
          const over = forgeable && !!line?.modified;
          return statLine(i, effect.c, value, over, over ? `over (+${line!.over})` : undefined);
        })}
      </ul>
      {passive && (
        <span className="hover-card-sub">
          Passif : <b>{passive.name}</b>
        </span>
      )}
    </span>
  );
}

// ---------------- Passifs de classe à choix unique (Bellauras de la Bellaphone) ----------------
function LineagePanel({
  passives,
  selected,
  onSelect,
  label,
}: {
  passives: Passive[];
  selected: number | null;
  onSelect: (id: number | null) => void;
  label: (c: number) => string;
}) {
  return (
    <div className="lineage-panel" role="radiogroup" aria-label="Bellaura">
      {passives.map((passive) => {
        const on = passive.spellId === selected;
        return (
          // Icône seule ; la carte complète (icône, nom, description, effets) s'affiche au survol ou au focus clavier
          <button
            key={passive.spellId}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={passive.name}
            className={`lineage-icon${on ? " on" : ""}`}
            onClick={() => onSelect(on ? null : passive.spellId)} // re-cliquer désélectionne
          >
            <AssetIcon path={passive.icon ?? null} name={passive.name} size={52} />
            <span className="hover-card tip-left" role="tooltip">
            <span className="lineage-head">
              <AssetIcon path={passive.icon ?? null} name={passive.name} size={32} />
              <b>{passive.name}</b>
              {on && <span className="lineage-chosen">Choisie</span>}
            </span>
            {passive.description && <span className="lineage-desc">{passive.description}</span>}
            <ul className="effect-mini">
              {passive.boosts.map((boost, i) => (
                <li key={i} className={countsInCalc(boost) ? undefined : "muted"}>
                  <span className="stat-icon">{CHAR_ICONS[boostIconChar(boost)] ? <GameIcon name={CHAR_ICONS[boostIconChar(boost)]} fallback="" size={14} /> : null}</span>
                  <span>
                    {boostText(boost, label)}
                    {boost.targets.length > 0 && <span className="lineage-targets muted">{boost.targets.join(" + ")}</span>}
                  </span>
                </li>
              ))}
            </ul>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function ItemPassive({ index, item, label }: { index: ItemsIndex; item: Item; label: (c: number) => string }) {
  const passive = index.data.passives?.[item.id];
  if (!passive) return null;
  return (
    <div className="item-passive">
      <p>
        <span className="item-conditions-title">Passif :</span> <b>{passive.name}</b>
      </p>
      {passive.description && <p className="muted item-passive-desc">{passive.description}</p>}
      {passive.boosts.length > 0 && (
        <ul className="effect-mini item-passive-boosts">
          {passive.boosts.map((boost, i) => (
            <li key={i} className={boost.sign < 0 ? "malus" : undefined}>
              <span className="stat-icon">{CHAR_ICONS[boostIconChar(boost)] ? <GameIcon name={CHAR_ICONS[boostIconChar(boost)]} fallback="" size={16} /> : null}</span>
              {boostText(boost, label)}
              {boostDetails(boost) && <span className="muted"> · {boostDetails(boost)}</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="hint">À activer depuis « Bonus actifs » sur la fiche.</p>
    </div>
  );
}

// ---------------- Conditions d'équipement d'un objet ----------------

function ItemConditions({ item, level, context }: { item: Item; level: number; context: CriteriaContext }) {
  const parsed = parseCriteria(item.criteria);
  const node = parsed ? knownPart(parsed) : null; // codes non gérés (quête, métier…) : pas affichés
  const problems = itemProblems(item, level, context);
  if (!node && problems.length === 0) return null;
  return (
    <div className={`item-conditions${problems.length ? " unmet" : ""}`}>
      {node && (
        <p>
          <span className="item-conditions-title">Conditions :</span> {describeCriteria(node)}
        </p>
      )}
      {problems.length > 0 && (
        <ul className="warnings">
          {problems.map((problem) => (
            <li key={problem}>⚠ {problem}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------- Fenêtre EXO : exo de stat, transcendance, dracorunes ----------------

// Exos qu'on met quasiment toujours à +1 : valeur pré-remplie à la sélection.
// % de dommages (catégorie « dommages » de l'import ; les mêmes noms existent en résistances : 121, 124, 141, 142).
const DO_PERCENT = { DISTANCE: 120, ARMES: 122, SORTS: 123, MELEE: 125 };
const EXO_DEFAULT_ONE = new Set<number>([
  CHAR.PA, CHAR.PM, CHAR.PO, CHAR.INVOCATION,
  DO_PERCENT.ARMES, DO_PERCENT.DISTANCE, DO_PERCENT.MELEE, DO_PERCENT.SORTS,
]);
const defaultExoValue = (c: number | undefined) => (c !== undefined && EXO_DEFAULT_ONE.has(c) ? "1" : "");
// Ordre de la liste des exos : ces 4 stats en tête, puis les favoris, puis le reste (ordre alphabétique).
const MAIN_EXO_ORDER: number[] = [CHAR.PA, CHAR.PM, CHAR.PO, CHAR.INVOCATION];

// Favoris (stats d'exo, runes de transcendance) : communs à tous les persos, gardés dans le stockage local de l'app.
const EXO_FAVORITES_KEY = "dofus-calc.exo-favorites.v1"; // ids de caractéristiques
const TRANS_FAVORITES_KEY = "dofus-calc.trans-favorites.v1"; // ids de runes
function loadFavorites(key: string): number[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((n): n is number => Number.isInteger(n)) : [];
  } catch {
    return []; // stockage indisponible ou contenu illisible : pas de favoris
  }
}
function saveFavorites(key: string, favorites: number[]) {
  try {
    localStorage.setItem(key, JSON.stringify(favorites));
  } catch {
    // stockage indisponible : les favoris restent valables jusqu'à la fermeture de la fenêtre
  }
}
const ITEM_FAVORITES_KEY = "dofus-calc.item-favorites.v1"; // ids d'objets
const toggled = (list: number[], id: number) => (list.includes(id) ? list.filter((f) => f !== id) : [...list, id]);

function ForgePanel({
  index,
  item,
  equipped,
  label,
  onChange,
  onClose,
}: {
  index: ItemsIndex;
  item: Item;
  equipped: EquippedItem;
  label: (c: number) => string;
  onChange: (next: EquippedItem) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"stat" | "trans">("stat");
  const [favorites, setFavorites] = useState<number[]>(() => loadFavorites(EXO_FAVORITES_KEY));
  const [transFavorites, setTransFavorites] = useState<number[]>(() => loadFavorites(TRANS_FAVORITES_KEY));
  function toggleTransFavorite(id: number) {
    const next = toggled(transFavorites, id);
    setTransFavorites(next);
    saveFavorites(TRANS_FAVORITES_KEY, next);
  }
  // Tri sur le libellé affiché (il peut venir des libellés de secours si l'import n'a pas le nom de la stat).
  const available = exoCandidates(index, item, equipped).sort((a, b) => label(a).localeCompare(label(b), "fr"));
  const mainExos = MAIN_EXO_ORDER.filter((c) => available.includes(c));
  const favoriteExos = available.filter((c) => !MAIN_EXO_ORDER.includes(c) && favorites.includes(c));
  const otherExos = available.filter((c) => !MAIN_EXO_ORDER.includes(c) && !favorites.includes(c));
  const candidates = [...mainExos, ...favoriteExos, ...otherExos];
  function toggleFavorite(c: number) {
    const next = toggled(favorites, c);
    setFavorites(next);
    saveFavorites(EXO_FAVORITES_KEY, next);
  }
  const [chosen, setChosen] = useState<number | null>(null);
  const [value, setValue] = useState(() => defaultExoValue(candidates[0]));
  const valueRef = useRef<HTMLInputElement>(null);
  const [focusValue, setFocusValue] = useState(0); // incrémenté pour demander le focus du champ de valeur
  const [query, setQuery] = useState("");
  const [transError, setTransError] = useState<string | null>(null);
  const forge = forgeState(index, item, equipped);

  // --- Onglet Statistique
  const c = chosen !== null && candidates.includes(chosen) ? chosen : candidates[0];
  function selectStat(id: number) {
    setChosen(id);
    const preset = defaultExoValue(id);
    setValue(preset);
    if (!preset) setFocusValue((n) => n + 1); // stat sans valeur par défaut : on va directement à la saisie
  }
  // Après le rendu : la liste déroulante a déjà remis le focus sur son bouton, on le déplace ici.
  useEffect(() => {
    if (focusValue > 0) valueRef.current?.focus();
  }, [focusValue]);
  const weight = c !== undefined ? statWeight(index, c) ?? 0 : 0;
  const parsed = parseNonNegativeInt(value);
  const exo: ItemExo | null = c !== undefined && parsed ? { c, value: parsed } : null;
  const exoErrors = exo ? checkExo(index, item, equipped, exo) : [];
  // Valeur maximale : reste du budget de l'objet, et 101 de poids par ligne.
  const maxValue = weight > 0 ? Math.max(0, Math.floor(Math.min(FORGE_LIMIT - forge.totalWeight, FORGE_LIMIT) / weight + 1e-6)) : 0;

  // --- Onglet Transcendance
  const runes: TransRune[] = useMemo(
    () =>
      // Palier du plus grand au plus petit (Rata 80, Pata 60, Ta 40), puis par nom
      [...(index.data.transRunes ?? [])].sort((a, b) => b.tier - a.tier || a.name.localeCompare(b.name, "fr")),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [index],
  );
  const q = normalizeSearch(query);
  // Runes utiles seulement : le total de la ligne après la rune (ligne redescendue au maximum permis par le palier,
  // puis + valeur de la rune) doit dépasser le jet max de l'objet. Stat absente de l'objet : la rune ajoute toujours.
  const useful = (rune: TransRune) => {
    const line = item.effects.find((e) => "c" in e && e.c === rune.c && e.sign > 0);
    if (!line || "text" in line) return true;
    const allowed = transAllowedValue(index, rune);
    return allowed === undefined || Math.min(line.max, allowed) + rune.value > line.max;
  };
  const usefulRunes = runes.filter(useful);
  const hiddenRunes = runes.length - usefulRunes.length;
  const matching = q ? usefulRunes.filter((r) => normalizeSearch(`${label(r.c)} ${r.name}`).includes(q)) : usefulRunes;
  // Favoris en tête (triés eux aussi par palier), puis les autres
  const favoriteRunes = matching.filter((r) => transFavorites.includes(r.id));
  const shownRunes = [...favoriteRunes, ...matching.filter((r) => !transFavorites.includes(r.id))];
  const transBlocked = equipped.trans
    ? "Une rune de transcendance est déjà posée sur cet objet : retire-la d'abord."
    : forge.hasOverOrExo
      ? "Une rune de transcendance interdit tout exo et tout over : retire-les d'abord."
      : null;

  return (
    <div className="forge-panel">
      <div className="forge-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "stat"} onClick={() => setTab("stat")}>Statistique</button>
        <button type="button" role="tab" aria-selected={tab === "trans"} onClick={() => setTab("trans")}>Transcendance</button>
        <button type="button" role="tab" aria-selected={false} disabled title="Bientôt">Dracorunes</button>
      </div>

      {tab === "stat" &&
        (equipped.trans ? (
          <p className="hint warning">Retire d'abord la rune de transcendance : elle interdit tout exo.</p>
        ) : candidates.length === 0 ? (
          <p className="hint">Aucune stat disponible en exo sur cet objet.</p>
        ) : (
          <div className="forge-form">
            <div className="forge-inputs">
              <Dropdown
                value={c}
                options={candidates.map((id) => ({
                  value: id,
                  label: label(id),
                  // trait au début des favoris et au début du reste
                  separator: (id === favoriteExos[0] && mainExos.length > 0) || (id === otherExos[0] && candidates[0] !== id),
                  star: MAIN_EXO_ORDER.includes(id) ? undefined : { active: favorites.includes(id), onToggle: () => toggleFavorite(id) },
                }))}
                onChange={selectStat}
                ariaLabel="Stat de l'exo"
              />
              <input
                ref={valueRef}
                className="roll-input" type="number" min={1} step="1" inputMode="numeric" placeholder="1"
                value={value} aria-label="Valeur de l'exo"
                onChange={(e) => setValue(normalizeNumberInput(e.target.value))}
              />
              <button
                type="button" className="bar-btn" disabled={!exo || exoErrors.length > 0}
                onClick={() => {
                  if (!exo) return;
                  onChange({ ...equipped, exos: [...(equipped.exos ?? []), exo] });
                  onClose(); // l'objet et sa modale se mettent à jour directement
                }}
              >
                Valider
              </button>
            </div>
            <p className="hint">
              Poids : {round2(weight)} par point · max possible : {maxValue}
              {exo ? ` · total après : ${round2(forge.totalWeight + exo.value * weight)} / ${FORGE_LIMIT}` : ""}
            </p>
            {exoErrors.length > 0 && (
              <ul className="warnings">
                {exoErrors.map((err) => (
                  <li key={err}>⚠ {err}</li>
                ))}
              </ul>
            )}
          </div>
        ))}

      {tab === "trans" &&
        (runes.length === 0 ? (
          <p className="hint">Aucune rune importée : relance <code>npm run import:items</code>.</p>
        ) : transBlocked ? (
          <p className="hint warning">{transBlocked}</p>
        ) : (
          <div className="forge-form">
            <input className="rune-search" type="search" placeholder="Rechercher une stat ou une rune…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <ul className="rune-list">
              {shownRunes.map((rune, i) => (
                <li key={rune.id} className={`rune-item${i === favoriteRunes.length && i > 0 ? " separator" : ""}`}>
                  <button
                    type="button" className="rune-row" title={`${label(rune.c)} +${rune.value} · palier ${rune.tier} · niveau ${rune.level}`}
                    onClick={() => {
                      const result = applyTrans(index, item, equipped, rune);
                      if (typeof result === "string") setTransError(result);
                      else {
                        setTransError(null);
                        onChange(result);
                        onClose();
                      }
                    }}
                  >
                    <span>{rune.name}</span>
                    <b>+{rune.value}</b>
                  </button>
                  {/* L'étoile est à côté du bouton de la rune (un bouton dans un bouton serait du HTML invalide) */}
                  <button
                    type="button"
                    className={`dropdown-star${transFavorites.includes(rune.id) ? " active" : ""}`}
                    title={transFavorites.includes(rune.id) ? "Retirer des favoris" : "Ajouter aux favoris"}
                    aria-label={transFavorites.includes(rune.id) ? `Retirer ${rune.name} des favoris` : `Ajouter ${rune.name} aux favoris`}
                    aria-pressed={transFavorites.includes(rune.id)}
                    onClick={() => toggleTransFavorite(rune.id)}
                  >
                    {transFavorites.includes(rune.id) ? "★" : "☆"}
                  </button>
                </li>
              ))}
              {shownRunes.length === 0 && <li className="hint">Aucune rune ne correspond.</li>}
            </ul>
            {hiddenRunes > 0 && (
              <p className="hint">
                {hiddenRunes} rune{hiddenRunes > 1 ? "s" : ""} masquée{hiddenRunes > 1 ? "s" : ""} : elle{hiddenRunes > 1 ? "s" : ""} ne
                dépasserai{hiddenRunes > 1 ? "ent" : "t"} pas le jet max de l'objet.
              </p>
            )}
            {transError && <p className="hint warning">{transError}</p>}
          </div>
        ))}
    </div>
  );
}

/** Libellé d'une caractéristique, comme sur la fiche (noms corrigés, libellé par défaut). */
function statLabel(index: ItemsIndex | null, c: number): string {
  return LABEL_OVERRIDES[c] ?? (index?.data.characteristics[c] ? characteristicLabel(index, c) : FALLBACK_LABELS[c] ?? `Caractéristique ${c}`);
}

/** Modale « Bonus actifs » toute prête : utilisée par la fiche perso et par la page Calcul. */
export function ActiveBonusModal({
  character,
  index,
  bonusList,
  onPatch,
  onClose,
}: {
  character: Character;
  index: ItemsIndex | null;
  bonusList: BonusOption[];
  onPatch: (patch: Partial<Character>) => void;
  onClose: () => void;
}) {
  const label = (c: number) => statLabel(index, c);
  return (
    <BonusModal
      options={bonusList}
      active={character.activeBonuses}
      onChange={(activeBonuses) => onPatch({ activeBonuses })}
      onClose={onClose}
      label={label}
      icon={(c) => (CHAR_ICONS[c] ? <GameIcon name={CHAR_ICONS[c]} fallback="" size={16} /> : null)}
      statChoices={[...new Set([FINAL_DAMAGE, ...(index?.data.usedCharacteristics ?? MAIN_CHARS)])]
        .filter((c) => c !== CHAR.PV)
        .sort((a, b) => label(a).localeCompare(label(b), "fr"))}
    />
  );
}

// ---------------- Carte d'un objet (recherche d'objets, panoplie) ----------------

/**
 * Carte d'un objet, inspirée de Dofusbook. Toute la carte est cliquable (rôle bouton, Entrée / Espace au clavier) ;
 * le nom de la panoplie est un bouton à part qui ouvre la panoplie. selected : carte verte ; note : ligne sous le
 * titre (ex. emplacement visé) ; disabled : objet déjà porté.
 */
function ItemCard({
  index,
  item,
  level,
  label,
  criteriaContext,
  wanted,
  selected = false,
  disabled = false,
  note,
  onClick,
  onOpenSet,
  preview = false,
}: {
  preview?: boolean; // aperçu dans une infobulle : ni cliquable, ni atteignable au clavier
  index: ItemsIndex;
  item: Item;
  level: number;
  label: (c: number) => string;
  criteriaContext: CriteriaContext;
  wanted?: Set<number>;
  selected?: boolean;
  disabled?: boolean;
  note?: ReactNode;
  onClick: () => void;
  onOpenSet?: (setId: number) => void;
}) {
  const parsed = parseCriteria(item.criteria);
  const shown = parsed ? knownPart(parsed) : null; // conditions connues seulement
  const unmet = itemProblems(item, level, criteriaContext).length > 0;
  const set = item.setId ? index.sets.get(item.setId) : undefined;
  const activate = () => {
    if (!disabled) onClick();
  };
  return (
    <div
      role={preview ? undefined : "button"}
      tabIndex={preview || disabled ? -1 : 0}
      aria-pressed={preview ? undefined : selected}
      aria-disabled={disabled || undefined}
      className={`item-card${selected ? " selected" : ""}${disabled ? " disabled" : ""}${preview ? " preview" : ""}`}
      onClick={activate}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return; // touche sur le bouton de la panoplie
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          activate();
        }
      }}
    >
      <span className="item-card-head">
        <span className="item-card-title">
          <b>{item.name}</b>
          <span className="muted">
            {TYPE_LABELS[item.typeId] ?? "Objet"} - Niveau {item.level}
          </span>
          {set &&
            (onOpenSet ? (
              <button
                type="button"
                className="item-card-set link-btn"
                title="Voir les objets de la panoplie"
                onClick={(e) => {
                  e.stopPropagation(); // ne pas choisir l'objet
                  onOpenSet(set.id);
                }}
              >
                {set.name}
              </button>
            ) : (
              <span className="item-card-set">{set.name}</span>
            ))}
          {note && <span className="item-card-note">{note}</span>}
        </span>
        <AssetIcon path={item.icon} name={item.name} size={64} />
      </span>
      {/* Stats (les effets en texte, ex. Dofus Pourpre ou dégâts d'arme, restent dans la fiche de l'objet) */}
      <span className="item-card-stats">
        {item.effects.map((effect, i) =>
          "text" in effect ? null : (
            <span key={i} className={`${effect.sign < 0 ? "malus" : ""}${wanted?.has(effect.c) ? " wanted" : ""}`.trim() || undefined}>
              <span className="stat-icon">{CHAR_ICONS[effect.c] ? <GameIcon name={CHAR_ICONS[effect.c]} fallback="" size={16} /> : null}</span>
              {effectText(effect, label)}
            </span>
          ),
        )}
      </span>
      {shown && <span className={`item-card-conditions${unmet ? " unmet" : ""}`}>{describeCriteria(shown)}</span>}
    </div>
  );
}

// ---------------- Panoplie : tous ses objets, à équiper un par un, en sélection ou en entier ----------------

/** Emplacements possibles d'un objet, d'après son type (ex. un anneau : Anneau 1 et Anneau 2). */
function slotsForItem(index: ItemsIndex, item: Item): SlotId[] {
  const kind = Object.entries(index.data.slotTypes).find(([, types]) => types.includes(item.typeId))?.[0];
  return kind ? SLOTS.filter((s) => s.kind === kind).map((s) => s.id) : [];
}

/**
 * Où mettre chaque objet choisi : un objet déjà porté est ignoré ; sinon un emplacement libre de son type, puis un
 * emplacement occupé (à confirmer). Deux objets du même type (anneaux, Dofus) prennent des emplacements différents.
 */
function planSet(index: ItemsIndex, items: Item[], stuff: Partial<Record<SlotId, EquippedItem>>) {
  const worn = new Set(Object.values(stuff).map((e) => e?.itemId));
  const taken = new Set<SlotId>();
  const plan: { item: Item; slot: SlotId | null; replaces: Item | null; alreadyWorn: boolean }[] = [];
  for (const item of items) {
    if (worn.has(item.id)) {
      plan.push({ item, slot: null, replaces: null, alreadyWorn: true });
      continue;
    }
    const slots = slotsForItem(index, item).filter((s) => !taken.has(s));
    const slot = slots.find((s) => !stuff[s]) ?? slots[0] ?? null;
    if (slot) taken.add(slot);
    const current = slot ? stuff[slot] : undefined;
    plan.push({ item, slot, replaces: current ? index.items.get(current.itemId) ?? null : null, alreadyWorn: false });
  }
  return plan;
}

function SetModal({
  index,
  set,
  stuff,
  level,
  criteriaContext,
  label,
  onEquip,
  onClose,
}: {
  label: (c: number) => string;
  index: ItemsIndex;
  set: ItemSet;
  stuff: Partial<Record<SlotId, EquippedItem>>;
  level: number;
  criteriaContext: CriteriaContext;
  onEquip: (assignments: { slot: SlotId; itemId: number }[]) => void;
  onClose: () => void;
}) {
  const items = set.items.map((id) => index.items.get(id)).filter((i): i is Item => !!i);
  const wornIds = new Set(Object.values(stuff).map((e) => e?.itemId));
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  // Échanges à confirmer (emplacements déjà occupés par un autre objet) avant d'équiper
  const [pending, setPending] = useState<ReturnType<typeof planSet> | null>(null);
  const slotLabel = (slot: SlotId) => SLOTS.find((s) => s.id === slot)?.label ?? slot;

  function equip(chosen: Item[]) {
    const plan = planSet(index, chosen, stuff).filter((p) => !p.alreadyWorn && p.slot);
    if (plan.length === 0) return;
    if (plan.some((p) => p.replaces)) setPending(plan);
    else onEquip(plan.map((p) => ({ slot: p.slot!, itemId: p.item.id })));
  }
  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const notWorn = items.filter((i) => !wornIds.has(i.id));
  // Icône d'un objet, avec sa carte complète au survol (ou au focus clavier)
  const iconTip = (item: Item) => (
    <span className="set-icon-tip" tabIndex={0} aria-label={item.name}>
      <AssetIcon path={item.icon} name={item.name} size={32} />
      <span className="hover-card tip-right set-card-tip" role="tooltip">
        <ItemCard index={index} item={item} level={level} label={label} criteriaContext={criteriaContext} onClick={() => {}} preview />
      </span>
    </span>
  );

  return (
    <Modal title={set.name} onClose={onClose} wide>
      {pending ? (
        <div className="set-confirm">
          <p>Ces emplacements sont déjà occupés. Échanger les objets ?</p>
          <ul className="set-confirm-list">
            {pending
              .filter((p) => p.replaces)
              .map((p) => (
                <li key={p.item.id}>
                  <b>{slotLabel(p.slot!)}</b> :{" "}
                  {/* Survol de l'échange : carte de l'objet porté → carte de l'objet qui le remplace */}
                  <span className="set-swap set-icon-tip" tabIndex={0} aria-label={`${p.replaces!.name} remplacé par ${p.item.name}`}>
                    <AssetIcon path={p.replaces!.icon} name={p.replaces!.name} size={32} />
                    <span className="muted">{p.replaces!.name}</span>
                    <span aria-hidden="true">→</span>
                    <AssetIcon path={p.item.icon} name={p.item.name} size={32} />
                    <span>{p.item.name}</span>
                    <span className="hover-card tip-up set-swap-tip" role="tooltip">
                      <ItemCard index={index} item={p.replaces!} level={level} label={label} criteriaContext={criteriaContext} onClick={() => {}} preview />
                      {/* Grosse flèche violette entre les deux cartes */}
                      <svg className="set-swap-arrow" viewBox="0 0 64 32" width="64" height="32" aria-hidden="true">
                        <path d="M2 11 H40 V2 L62 16 L40 30 V21 H2 Z" fill="#c9a6ff" stroke="#0b0e14" strokeWidth="1.5" strokeLinejoin="round" />
                      </svg>
                      <ItemCard index={index} item={p.item} level={level} label={label} criteriaContext={criteriaContext} onClick={() => {}} preview />
                    </span>
                  </span>
                </li>
              ))}
          </ul>
          {pending.some((p) => !p.replaces) && (
            <div className="hint set-free">
              Et {pending.filter((p) => !p.replaces).length} objet(s) sur des emplacements libres :
              <span className="set-free-icons">
                {pending.filter((p) => !p.replaces).map((p) => (
                  <span key={p.item.id}>{iconTip(p.item)}</span>
                ))}
              </span>
            </div>
          )}
          <div className="set-actions">
            <button type="button" className="bar-btn" onClick={() => setPending(null)}>
              Annuler
            </button>
            <button type="button" className="bar-btn active" onClick={() => onEquip(pending.map((p) => ({ slot: p.slot!, itemId: p.item.id })))}>
              Échanger et équiper
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="hint">
            {wornIds.size && items.some((i) => wornIds.has(i.id))
              ? `${items.filter((i) => wornIds.has(i.id)).length} / ${items.length} objets déjà portés.`
              : `${items.length} objets.`}{" "}
            Clique sur les objets à équiper (ils passent en vert), ou équipe toute la panoplie.
          </p>
          <div className="item-cards set-cards">
            {items.map((item) => {
              const worn = wornIds.has(item.id);
              const target = planSet(index, [item], stuff)[0];
              return (
                <ItemCard
                  key={item.id}
                  index={index}
                  item={item}
                  level={level}
                  label={label}
                  criteriaContext={criteriaContext}
                  selected={selected.has(item.id)}
                  disabled={worn}
                  note={
                    worn
                      ? "Déjà porté"
                      : target.slot
                        ? `→ ${slotLabel(target.slot)}${target.replaces ? ` (remplace ${target.replaces.name})` : ""}`
                        : "Aucun emplacement"
                  }
                  onClick={() => toggle(item.id)}
                />
              );
            })}
          </div>
          <div className="set-actions">
            <button type="button" className="bar-btn" disabled={selected.size === 0} onClick={() => equip(items.filter((i) => selected.has(i.id)))}>
              Équiper la sélection ({selected.size})
            </button>
            <button type="button" className="bar-btn active" disabled={notWorn.length === 0} onClick={() => equip(notWorn)}>
              Tout équiper
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

