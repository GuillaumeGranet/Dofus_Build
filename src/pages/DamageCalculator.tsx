import { CSSProperties, FormEvent, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import NumberField from "../components/NumberField";
import AssetIcon from "../components/AssetIcon";
import GameIcon from "../components/GameIcon";
import type { Item } from "../stuff";
import FinalDamageTip from "../components/FinalDamageTip";
import SpellBrowser from "../components/SpellBrowser";
import EyeToggle from "../components/EyeToggle";
import { usePersistentState } from "../usePersistentState";
import SpellDetail, { CritReal, EffectList, WeaponEffects } from "../components/SpellDetail";
import { Character, EquippedItem, WeaponFm, WeaponMasteryMode, ELEMENTS, ElementId, STAT_LABELS, StatKey, characterLevel, parseNonNegativeInt } from "../character";
import { DamageLine, HP_KIND_LABELS, HpKind, hpEffectKind, Spell, SpellLevel, SpellSet, VariableElement, VARIABLE_ELEMENT_LABELS, breedName, findCounterpart, hasDamage, isVariableElement, linesAreCumulative } from "../spells";

type DamageResult = { min_damage: number; max_damage: number };

/** Une ligne prête à calculer : son élément est résolu (plus de « meilleur élément »). */
// heal : ligne de soins (formule des soins, jamais comptée dans le Total de dégâts).
type CalcLine = { element: ElementId; min: number; max: number; label: string; inTotal: boolean; heal?: boolean };
type LineResult = CalcLine & DamageResult;
type Side = { lines: LineResult[]; total: DamageResult };
type Results = { normal: Side; crit: Side | null };
type Plan = { normal: CalcLine[]; crit: CalcLine[] | null };
type Mode = "sort" | "arme" | "manuel";
/** Sort qui donne de la Puissance aux armes (Maîtrise d'Arme), au grade du perso : voir weaponMastery (bonus.ts). */
type Mastery = { name: string; icon: string | null; value: number; critValue: number | null; minLevel: number };
type Range = "distance" | "melee"; // dommages % appliqués avec les Dommages Sorts (%)

type Props = {
  character: Character;
  spellSet: SpellSet; // sorts de la classe du perso + sorts communs
  onEditCharacter: () => void;
  maxHp?: number; // PV max (mode stuff uniquement) pour les soins en % des PV max
  enemyDamageTaken?: number; // part des dommages finaux venant des « dommages subis » des ennemis (mode stuff)
  weapon?: Item; // arme équipée (mode stuff)
  equippedWeapon?: EquippedItem; // la même, telle que portée (forgemagie élémentaire)
  onWeaponFmChange: (kind: "weaponFm" | "weaponHealFm", fm: WeaponFm | null) => void;
  mastery: Mastery | null; // Maîtrise d'Arme, si un sort importé la donne
  masteryMode: WeaponMasteryMode; // désactivée, bonus normal ou bonus critique
  onMasteryChange: (mode: WeaponMasteryMode) => void;
  // Bonus de base actifs d'un sort (ex. Chœur Cristallin : +6 dégâts / soins de base par cumul)
  baseBonus: (spellId: number) => { damage: number; heal: number; details: string[] };
  activeBonusCount: number;
  onOpenBonuses: () => void; // ouvre la modale « Bonus actifs »
  critBonus?: number; // Critique de l'équipement (mode stuff) : taux de coup critique réel
};

/** Ajoute les bonus de base aux lignes : dégâts et vols de vie d'un côté, soins de l'autre. */
function withBaseBonus(lines: DamageLine[], bonus: { damage: number; heal: number }): DamageLine[] {
  return lines.map((line) => {
    const add = line.kind === "heal" ? bonus.heal : bonus.damage;
    return add ? { ...line, min: Math.max(0, line.min + add), max: Math.max(0, line.max + add) } : line;
  });
}

const WEAPON_ELEMENTS = new Set<ElementId>(["neutre", "terre", "feu", "eau", "air"]);

/**
 * Lignes de frappe d'une arme. Champ weapon de l'import (avec bonus critique) ; à défaut (import plus ancien),
 * relues dans le texte des effets (« 8 à 10 dommages Neutre »), sans critique.
 */
/** 10 % d'une base : arrondi classique (2,1 -> 2 ; 2,5 -> 3), minimum 1 ; calcul en entiers pour éviter 2,4999… */
const tenPercent = (v: number) => Math.max(1, Math.floor((v + 5) / 10));

/**
 * Forgemagie élémentaire : les lignes Neutre passent dans l'élément de la potion (dégâts et vols de vie pour la
 * potion de dégâts, soins pour la potion de soin), valeurs gardées à 100 % ou réduites à 10 %.
 */
function applyWeaponFm(lines: DamageLine[], damageFm?: WeaponFm | null, healFm?: WeaponFm | null): DamageLine[] {
  return lines.map((line) => {
    if (line.element !== "neutre") return line;
    const fm = line.kind === "heal" ? healFm : damageFm;
    if (!fm) return line;
    return fm.mode === 100
      ? { ...line, element: fm.element }
      : { ...line, element: fm.element, min: tenPercent(line.min), max: tenPercent(line.max) };
  });
}

/** Lignes Neutre de l'arme : quelles potions proposer. */
function neutralKinds(item: Item): { damage: boolean; heal: boolean } {
  const lines = weaponLines(item).normal.filter((l) => l.element === "neutre");
  return { damage: lines.some((l) => l.kind !== "heal"), heal: lines.some((l) => l.kind === "heal") };
}

function weaponLines(
  item: Item,
  equipped?: EquippedItem,
): { normal: DamageLine[]; crit: DamageLine[]; fromText: boolean } {
  const toLine = (kind: DamageLine["kind"], element: ElementId, min: number, max: number): DamageLine => ({
    kind, element, min, max, duration: 0, chance: 0, effectId: 0,
  });
  if (item.weapon) {
    // Forgemagie élémentaire sur les bases, puis le bonus critique s'ajoute aux bases converties
    const normal = applyWeaponFm(
      item.weapon.lines.map((l) => toLine(l.kind, l.element, l.min, l.max)),
      equipped?.weaponFm,
      equipped?.weaponHealFm,
    );
    // Coup critique : le bonus critique de l'arme s'ajoute à chaque ligne
    const bonus = item.weapon.critBonus;
    const crit = bonus > 0 ? normal.map((l) => ({ ...l, min: l.min + bonus, max: l.max + bonus })) : [];
    return { normal, crit, fromText: false };
  }
  const normal: DamageLine[] = [];
  for (const effect of item.effects) {
    if (!("text" in effect)) continue;
    const m = /^(\d+)(?:\s*à\s*(\d+))?\s*\(?(dommages|vol|soins)\s+(neutre|terre|feu|eau|air)\)?$/i.exec(effect.text.trim());
    if (!m) continue;
    const element = m[4].toLowerCase() as ElementId;
    if (!WEAPON_ELEMENTS.has(element)) continue;
    const kind = m[3].toLowerCase() === "vol" ? "steal" : m[3].toLowerCase() === "soins" ? "heal" : "damage";
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    normal.push(toLine(kind, element, Math.min(a, b), Math.max(a, b)));
  }
  return { normal: applyWeaponFm(normal, equipped?.weaponFm, equipped?.weaponHealFm), crit: [], fromText: true };
}

const ELEMENT_BY_ID = Object.fromEntries(ELEMENTS.map((e) => [e.id, e])) as Record<ElementId, (typeof ELEMENTS)[number]>;
// Éléments candidats pour « meilleur / pire élément » : un par caractéristique (Neutre partage la Force avec Terre).
const CANDIDATE_ELEMENTS: ElementId[] = ["terre", "feu", "eau", "air"];

/** Grade présélectionné : le plus haut accessible au niveau du perso, sinon le premier grade du sort. */
function bestLevelFor(spell: Spell, playerLevel: number): SpellLevel | undefined {
  const available = spell.levels.filter((l) => l.minPlayerLevel <= playerLevel);
  return available[available.length - 1] ?? spell.levels[0];
}
const unique = <T,>(items: T[]) => [...new Set(items)];

/** Valide une paire min/max. Renvoie un message d'erreur, ou les deux nombres. */
function parseRange(minRaw: string, maxRaw: string, what: string): string | [number, number] {
  const min = parseNonNegativeInt(minRaw);
  const max = parseNonNegativeInt(maxRaw);
  if (min === null || max === null) return `Les ${what} doivent être des nombres entiers positifs ou nuls.`;
  if (min > max) return `Pour les ${what}, le minimum doit être inférieur ou égal au maximum.`;
  return [min, max];
}

/**
 * Élément suggéré pour un élément variable, d'après la fiche.
 * HYPOTHÈSE (non vérifiée) : « meilleur » = caractéristique la plus haute, « pire » = la plus basse.
 * Pour « aléatoire », on propose le meilleur par défaut.
 */
function suggestElement(kind: VariableElement, character: Character): ElementId {
  const score = (e: ElementId) => parseNonNegativeInt(character[ELEMENT_BY_ID[e].stat]) ?? 0;
  const sorted = [...CANDIDATE_ELEMENTS].sort((a, b) => score(b) - score(a)); // tri stable : en cas d'égalité, l'ordre de la liste
  return kind === "worst" ? sorted[sorted.length - 1] : sorted[0];
}

/** Transforme les lignes d'un sort importé en lignes calculables. */
function resolveLines(lines: DamageLine[], variableElement: ElementId): CalcLine[] {
  return lines.map((line) => {
    const element: ElementId = isVariableElement(line.element) ? variableElement : line.element;
    let label = `${line.kind === "steal" ? "Vol " : line.kind === "heal" ? "Soin " : ""}${ELEMENT_BY_ID[element].label}`;
    if (isVariableElement(line.element)) label += ` (${VARIABLE_ELEMENT_LABELS[line.element]})`;
    if (line.duration > 0) label += ` · ${line.duration} tours`;
    if (line.chance > 0) label += ` · ${line.chance} %`;
    // Les effets sur plusieurs tours ou aléatoires ne s'additionnent pas simplement au coup direct :
    // on les affiche dans le détail, mais hors total.
    const heal = line.kind === "heal";
    const inTotal = !heal && line.duration === 0 && line.chance === 0;
    return { element, min: line.min, max: line.max, label, inTotal, heal };
  });
}

/** Vérifie la fiche puis calcule toutes les lignes. Renvoie un message d'erreur ou les résultats. */
async function computePlan(
  plan: Plan,
  character: Character,
  range: Range,
  weapon: { masteryPower: number } | null = null, // frappe d'arme : Dommages Armes % au lieu de Sorts %, Puissance des armes
): Promise<string | Results> {
  // Stats nécessaires selon les lignes : dégâts (caractéristique, Puissance, Dommages…) ou soins (caractéristique, Soins).
  const all = [...plan.normal, ...(plan.crit ?? [])];
  const damageLines = all.filter((l) => !l.heal);
  const healLines = all.filter((l) => l.heal);
  const needed: StatKey[] = unique([
    ...(damageLines.length > 0 ? (["puissance", "dommages"] as StatKey[]) : []),
    ...(plan.crit?.some((l) => !l.heal) ? (["dommagesCritiques"] as StatKey[]) : []),
    ...(healLines.length > 0 ? (["soins"] as StatKey[]) : []),
    ...damageLines.flatMap((l) => [ELEMENT_BY_ID[l.element].stat, ELEMENT_BY_ID[l.element].damage]),
    ...healLines.map((l) => ELEMENT_BY_ID[l.element].stat),
  ]);
  const v = Object.fromEntries(needed.map((key) => [key, parseNonNegativeInt(character[key])])) as Record<StatKey, number>;
  // Dommages % (Sorts + Mêlée ou Distance, additionnés) et dommages finaux % : facultatifs (0 si vides).
  const pct = (key: StatKey) => parseNonNegativeInt(character[key]) ?? 0;
  // Arme : mêmes dommages %, sauf Dommages Sorts (%) remplacés par Dommages Armes (%)
  const percentDamage = pct(weapon ? "dommagesArmes" : "dommagesSorts") + pct(range === "melee" ? "dommagesMelee" : "dommagesDistance");
  // Arme : la Puissance des armes (équipement, Maîtrise d'Arme) s'ajoute à la Puissance
  const extraPower = weapon ? pct("puissanceArmes") + weapon.masteryPower : 0;
  const finalDamage = pct("dommagesFinaux");
  const invalid = needed.filter((key) => v[key] === null);
  if (invalid.length > 0) return `Valeur invalide dans ta fiche : ${invalid.map((k) => STAT_LABELS[k]).join(", ")}.`;

  // Chaque ligne passe par la commande Rust, qui n'arrondit qu'à la fin :
  // ⌊ (base × (100 + caractéristique + Puissance) / 100 + dommages fixes) × (1 + dommages %) × (1 + dommages finaux) ⌋
  // Soins : base × (1 + caractéristique / 100) + Soins, soit la même commande avec Puissance = 0, Soins à la place
  // des dommages fixes, et ni dommages % ni dommages finaux (pas de Dommages critiques sur un soin).
  async function computeSide(lines: CalcLine[], crit: boolean): Promise<Side> {
    const computed = await Promise.all(
      lines.map((line) => {
        const el = ELEMENT_BY_ID[line.element];
        if (line.heal) {
          return invoke<DamageResult>("calculate_damage", {
            baseMin: line.min,
            baseMax: line.max,
            stat: v[el.stat],
            // Soin d'une arme : la Puissance des armes compte (pas la Puissance) ; jamais de Dommages critiques
            power: extraPower,
            flatDamage: v.soins,
            percentDamage: 0,
            // Soins finaux % : multiplient le soin calculé (un seul arrondi, à l'inférieur, à la fin)
            finalDamage: pct("soinsFinaux"),
          });
        }
        return invoke<DamageResult>("calculate_damage", {
          baseMin: line.min,
          baseMax: line.max,
          stat: v[el.stat],
          power: v.puissance + extraPower,
          flatDamage: v.dommages + v[el.damage] + (crit ? v.dommagesCritiques : 0),
          percentDamage,
          finalDamage,
        });
      }),
    );
    const withResults = lines.map((line, i) => ({ ...line, ...computed[i] }));
    const counted = withResults.filter((l) => l.inTotal);
    return {
      lines: withResults,
      total: {
        min_damage: counted.reduce((sum, l) => sum + l.min_damage, 0),
        max_damage: counted.reduce((sum, l) => sum + l.max_damage, 0),
      },
    };
  }

  try {
    const [normal, crit] = await Promise.all([
      computeSide(plan.normal, false),
      plan.crit ? computeSide(plan.crit, true) : Promise.resolve(null),
    ]);
    return { normal, crit };
  } catch (e) {
    return `Erreur lors du calcul : ${String(e)}`;
  }
}

export default function DamageCalculator({
  character,
  spellSet,
  onEditCharacter,
  maxHp,
  enemyDamageTaken = 0,
  weapon,
  equippedWeapon,
  onWeaponFmChange,
  mastery,
  masteryMode,
  onMasteryChange,
  baseBonus,
  activeBonusCount,
  onOpenBonuses,
  critBonus,
}: Props) {
  const SPELLS = spellSet.latest.spells;
  const PREVIOUS_SPELLS = spellSet.previous.spells;
  const hasSpells = SPELLS.length > 0;
  const [mode, setMode] = useState<Mode>(hasSpells ? "sort" : "manuel");

  // Mode « sort de la classe »
  // null = premier sort qui fait des dégâts (pas une invocation, par exemple)
  const [spellId, setSpellId] = useState<number | null>(null);
  const [latestPatch, setLatestPatch] = useState(true);
  // Œil : affichage complet (true) ou essentiel ; retenu même après fermeture de l'app, pour tous les formats
  const [details, setDetails] = usePersistentState("dofus-build.degats.details", true);
  // Grade choisi à la main ; null = on suit la présélection d'après le niveau du perso.
  const [levelOverride, setLevelOverride] = useState<number | null>(null);
  // Choix manuel de l'élément variable ; null = on suit la suggestion tirée de la fiche.
  const [elementOverride, setElementOverride] = useState<ElementId | null>(null);

  // Mode manuel (l'ancien fonctionnement : un sort d'une seule ligne)
  const [baseMin, setBaseMin] = useState("");
  const [baseMax, setBaseMax] = useState("");
  const [critMin, setCritMin] = useState("");
  const [critMax, setCritMax] = useState("");
  const [manualElement, setManualElement] = useState<ElementId>("feu");
  // Mode manuel : dégâts ou soins (choisit la formule appliquée).
  const [manualKind, setManualKind] = useState<"damage" | "heal">("damage");
  // Mêlée ou Distance : choisit quels dommages % s'ajoutent aux Dommages Sorts (%)
  const [range, setRange] = useState<Range>("distance");
  const [manualLines, setManualLines] = useState<{ normal: DamageLine[]; crit: DamageLine[] } | null>(null);

  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState("");
  // Jauges de PV (sorts qui dépendent des PV) : null = valeur par défaut (PV actuels = PV max, PV érodés = 1)
  const [hpChoice, setHpChoice] = useState<Partial<Record<HpKind, number>>>({});
  // Onglet Arme : lignes de frappe de l'arme équipée ; Maîtrise d'Arme comptée seulement si active
  const weaponData = weapon ? weaponLines(weapon, equippedWeapon) : null;
  const masteryPower = !mastery ? 0 : masteryMode === "crit" ? mastery.critValue ?? mastery.value : masteryMode === "normal" ? mastery.value : 0;

  const playerLevel = characterLevel(character);
  // « Dernier patch » activé : version la plus récente des sorts ; désactivé : version d'avant le dernier patch.
  const hasPrevious = PREVIOUS_SPELLS.length > 0;
  const showLatest = latestPatch || !hasPrevious;
  const spells = showLatest ? SPELLS : PREVIOUS_SPELLS;
  const spellData = showLatest ? spellSet.latest : spellSet.previous;
  // Si le sort choisi n'existe pas dans la version affichée : premier sort qui fait des dégâts.
  const spell = spells.find((s) => s.id === spellId) ?? spells.find(hasDamage) ?? spells[0];
  const rawLevel = spell?.levels.find((l) => l.id === levelOverride) ?? (spell ? bestLevelFor(spell, playerLevel) : undefined);
  // Bonus de base actifs pour ce sort : ajoutés aux bases de ses lignes (affichage et calcul)
  const bonus = spell ? baseBonus(spell.id) : { damage: 0, heal: 0, details: [] };
  const level = useMemo(
    () =>
      rawLevel && (bonus.damage || bonus.heal)
        ? { ...rawLevel, normal: withBaseBonus(rawLevel.normal, bonus), crit: withBaseBonus(rawLevel.crit, bonus) }
        : rawLevel,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rawLevel, bonus.damage, bonus.heal],
  );

  // Nouveau niveau de perso (ou changement de perso) : on revient à la présélection.
  useEffect(() => setLevelOverride(null), [playerLevel]);
  const levelLines = level ? [...level.normal, ...level.crit] : [];
  const variableKind = levelLines.map((l) => l.element).find(isVariableElement) ?? null;
  const suggested = variableKind ? suggestElement(variableKind, character) : null;
  const variableElement: ElementId = elementOverride ?? suggested ?? "feu";

  // Calcul automatique en mode Sort : relancé à chaque changement de sort, niveau, élément ou fiche.
  useEffect(() => {
    if (mode !== "sort") return;
    let stale = false; // si une saisie plus récente arrive, on ignore la réponse de ce calcul-ci
    if (!level) {
      setResults(null);
      setError(hasSpells ? "Choisis un sort." : "");
      return;
    }
    if (level.normal.length === 0) {
      setResults(null);
      setError(level.crit.length > 0 ? "Ce niveau de sort n'a de dégâts qu'en coup critique." : "");
      return;
    }
    const plan: Plan = {
      normal: resolveLines(level.normal, variableElement),
      crit: level.crit.length > 0 ? resolveLines(level.crit, variableElement) : null,
    };
    computePlan(plan, character, range).then((outcome) => {
      if (stale) return;
      if (typeof outcome === "string") {
        setResults(null);
        setError(outcome);
      } else {
        setResults(outcome);
        setError("");
      }
    });
    return () => {
      stale = true;
    };
  }, [mode, level, variableElement, character, hasSpells, range]);

  // Calcul automatique en mode Arme : relancé à chaque changement d'arme, de portée, de Maîtrise ou de fiche.
  useEffect(() => {
    if (mode !== "arme") return;
    let stale = false;
    if (!weapon || !weaponData || weaponData.normal.length === 0) {
      setResults(null);
      setError("");
      return;
    }
    const toCalc = (lines: DamageLine[]): CalcLine[] =>
      lines.map((l) => ({
        element: l.element as ElementId,
        min: l.min,
        max: l.max,
        label: `${l.kind === "steal" ? "Vol " : l.kind === "heal" ? "Soin " : ""}${ELEMENT_BY_ID[l.element as ElementId].label}`,
        inTotal: l.kind !== "heal", // toutes les lignes de dégâts d'une arme frappent ensemble
        heal: l.kind === "heal",
      }));
    const plan: Plan = { normal: toCalc(weaponData.normal), crit: weaponData.crit.length ? toCalc(weaponData.crit) : null };
    computePlan(plan, character, range, { masteryPower }).then((outcome) => {
      if (stale) return;
      if (typeof outcome === "string") {
        setResults(null);
        setError(outcome);
      } else {
        setResults(outcome);
        setError("");
      }
    });
    return () => {
      stale = true;
    };
    // weaponData dépend de weapon et de sa forgemagie (dans character.stuff) : character suffit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, weapon, character, range, masteryPower]);

  // Mode manuel : un changement de saisie efface l'ancien résultat, le calcul se fait au bouton.
  function resetResult() {
    setResults(null);
    setError("");
  }

  function field(label: string, value: string, setter: (v: string) => void) {
    return <NumberField label={label} value={value} onChange={(v) => { setter(v); resetResult(); }} />;
  }

  async function calculateManual(event: FormEvent) {
    event.preventDefault();
    if (mode !== "manuel") return;
    resetResult();
    const base = parseRange(baseMin, baseMax, "bases du sort");
    if (typeof base === "string") return setError(base);
    const wantsCrit = critMin.trim() !== "" || critMax.trim() !== "";
    const crit = wantsCrit ? parseRange(critMin, critMax, "bases critiques") : null;
    if (typeof crit === "string") return setError(crit);
    const heal = manualKind === "heal";
    const label = `${heal ? "Soin " : ""}${ELEMENT_BY_ID[manualElement].label}`;
    const line = (range: [number, number]): CalcLine => ({
      element: manualElement,
      min: range[0],
      max: range[1],
      label,
      inTotal: !heal,
      heal,
    });
    const baseLine = (range: [number, number]): DamageLine => ({
      kind: heal ? "heal" : "damage",
      element: manualElement,
      min: range[0],
      max: range[1],
      duration: 0,
      chance: 0,
      effectId: 0,
    });
    const outcome = await computePlan({ normal: [line(base)], crit: crit ? [line(crit)] : null }, character, range);
    if (typeof outcome === "string") return setError(outcome);
    setManualLines({ normal: [baseLine(base)], crit: crit ? [baseLine(crit)] : [] });
    setResults(outcome);
  }

  function switchMode(next: Mode) {
    setMode(next);
    resetResult();
    // Arme : mêlée par défaut, distance si l'arme frappe au-delà d'une case (arcs, baguettes…)
    if (next === "arme") setRange(weapon?.weapon && weapon.weapon.range > 1 ? "distance" : "melee");
  }

  // Éléments concernés, pour afficher les bonnes stats de la fiche.
  const previewElements: ElementId[] =
    mode === "manuel"
      ? [manualElement]
      : mode === "arme"
        ? unique((weaponData?.normal ?? []).map((l) => l.element as ElementId))
        : unique(levelLines.map((l) => (isVariableElement(l.element) ? variableElement : l.element)));
  const manualHeal = mode === "manuel" && manualKind === "heal";
  const shownStats: StatKey[] = manualHeal
    ? [ELEMENT_BY_ID[manualElement].stat, "soins", "soinsFinaux"] // soins : caractéristique, Soins et Soins finaux
    : unique([
        ...previewElements.flatMap((e) => [ELEMENT_BY_ID[e].stat, ELEMENT_BY_ID[e].damage]),
        "puissance",
        ...(mode === "arme" ? (["puissanceArmes"] as StatKey[]) : []),
        "dommages",
        "dommagesCritiques",
        mode === "arme" ? "dommagesArmes" : "dommagesSorts",
        range === "melee" ? "dommagesMelee" : "dommagesDistance",
        "dommagesFinaux",
        ...(mode === "sort" && levelLines.some((l) => l.kind === "heal") ? (["soins", "soinsFinaux"] as StatKey[]) : []),
      ]);

  const elementPicker = (selected: ElementId, onPick: (id: ElementId) => void, ariaLabel: string) => (
    <div className="element-picker" role="group" aria-label={ariaLabel}>
      {ELEMENTS.map((e) => (
        <button
          key={e.id}
          type="button"
          className={`element-btn el-${e.id}`}
          aria-pressed={e.id === selected}
          onClick={() => onPick(e.id)}
        >
          {e.label}
        </button>
      ))}
    </div>
  );

  const hasExcluded = !!results && [...results.normal.lines, ...(results.crit?.lines ?? [])].some((l) => !l.inTotal);
  const computed = results ? { normal: results.normal.lines, crit: results.crit?.lines ?? null } : null;

  // Mêlée ou Distance : décide quels dommages % s'ajoutent aux Dommages Sorts (%) ; sans objet pour des soins.
  const rangeControls = !manualHeal && (
    <div className="segmented range-toggle" role="tablist" aria-label="Portée de l'attaque">
      {(["distance", "melee"] as Range[]).map((r) => (
        <button key={r} type="button" role="tab" aria-selected={range === r} onClick={() => { setRange(r); if (mode === "manuel") resetResult(); }}>
          {r === "distance" ? "Distance" : "Mêlée"}
        </button>
      ))}
    </div>
  );

  // Choix de l'élément variable : placé avant les effets, puisque c'est lui qui les modifie.
  const variableControls = mode === "sort" && variableKind && (
    <div className="variable-element">
      <p className="hint">
        Ce sort frappe dans le {VARIABLE_ELEMENT_LABELS[variableKind]}.{" "}
        {elementOverride
          ? "Élément choisi manuellement."
          : `Suggéré d'après ta fiche : ${ELEMENT_BY_ID[variableElement].label} (à corriger si besoin).`}
      </p>
      {elementPicker(variableElement, setElementOverride, "Élément variable du sort")}
    </div>
  );

  // Effets du grade qui dépendent des PV : une jauge par PV concerné (PV manquants = PV max - PV actuels)
  const hpKinds = unique(
    [...(level?.effects ?? []), ...(level?.critEffects ?? [])]
      .map((e) => (e.type === "other" ? hpEffectKind(e.text) : null))
      .filter((k): k is HpKind => k !== null)
      .map((k) => (k === "missing" ? "current" : k)),
  );
  const hpMax = maxHp ?? 0;
  const hpValue = (kind: HpKind) =>
    Math.min(hpMax, Math.max(1, hpChoice[kind] ?? (kind === "current" ? hpMax : 1)));
  const hp = hpMax > 0 ? { maxHp: hpMax, current: hpValue("current"), erodedCaster: hpValue("erodedCaster"), erodedTarget: hpValue("erodedTarget") } : undefined;
  const hpControls =
    mode === "sort" && hpKinds.length > 0 ? (
      hpMax > 0 ? (
        <div className="hp-gauges">
          {hpKinds.map((kind) => (
            <label key={kind} className="hp-gauge">
              <span className="hp-gauge-label">{HP_KIND_LABELS[kind]}</span>
              <input
                type="range"
                min={1}
                max={hpMax}
                value={hpValue(kind)}
                // Remplissage de la jauge jusqu'au curseur (0 au minimum, 1 au maximum)
                style={{ "--p": hpMax > 1 ? (hpValue(kind) - 1) / (hpMax - 1) : 1 } as CSSProperties}
                onChange={(e) => setHpChoice((prev) => ({ ...prev, [kind]: Number(e.target.value) }))}
              />
              <b className="hp-gauge-value">
                {hpValue(kind).toLocaleString("fr-FR")} / {hpMax.toLocaleString("fr-FR")}
              </b>
            </label>
          ))}
        </div>
      ) : (
        <p className="hint">Ce sort dépend des PV : passe la fiche en mode Stuff pour connaître tes PV max et régler les jauges.</p>
      )
    ) : null;

  // Sous les effets : erreurs éventuelles, stats utilisées et formule.
  const afterEffects = (
    <div className="calc-footer">
      {error && <p className="error" role="alert">{error}</p>}
      {/* Œil fermé : ni stats utilisées ni formules (affichage essentiel) */}
      {details && (<>
      {hasExcluded && mode === "sort" && spell && linesAreCumulative(spell) && <p className="hint">Les lignes grisées (effet sur plusieurs tours ou aléatoire) ne sont pas comptées dans le total.</p>}
      <div className="used-stats">
        <span>Depuis ta fiche :</span>
        {shownStats.map((key) => (
          <span key={key} className={`used-stat-chip${key === "dommagesFinaux" && enemyDamageTaken ? " has-tip" : ""}`}>
            {STAT_LABELS[key]} <b>{character[key] || "—"}</b>
            {key === "dommagesFinaux" && <FinalDamageTip total={Number(character[key]) || 0} enemy={enemyDamageTaken} />}
          </span>
        ))}
        <button type="button" className="link-btn" onClick={onEditCharacter}>Modifier</button>
      </div>
        {mode === "arme" ? (
        <p className="formula">
          Par ligne : ⌊ (base × (100 + caractéristique + Puissance + Puissance des armes{masteryPower ? ` + ${masteryPower} Maîtrise d'Arme${masteryMode === "crit" ? " (critique)" : ""}` : ""}) / 100
          + Dommages + Dommages de l'élément) × (1 + (Dommages Armes % + {range === "melee" ? "Mêlée" : "Distance"} %) / 100) × (1 + Dommages finaux % / 100) ⌋
          <br />
          Critique : bases + bonus critique de l'arme, + Dommages critiques sur chaque ligne de dégâts
          <br />
          Total : somme des lignes, chacune calculée et arrondie séparément
          <br />
          Soins : ⌊ (base × (100 + caractéristique + Puissance des armes) / 100 + Soins) × (1 + Soins finaux % / 100) ⌋ (sans Dommages critiques)
        </p>
        ) : (
        <p className="formula">
        Par ligne : ⌊ (base × (100 + caractéristique + Puissance) / 100 + Dommages + Dommages de l'élément)
        × (1 + (Dommages Sorts % + {range === "melee" ? "Mêlée" : "Distance"} %) / 100) × (1 + Dommages finaux % / 100) ⌋
        <br />
        Critique : bases critiques du sort, + Dommages critiques
        <br />
        Soins : ⌊ (base × (1 + caractéristique / 100) + Soins) × (1 + Soins finaux % / 100) ⌋
      </p>
        )}
      </>)}
    </div>
  );
  const eye = <EyeToggle on={details} onToggle={() => setDetails((d) => !d)} />;

  return (
    // Un seul formulaire pour les deux colonnes : en mode Manuel, Entrée ou le bouton lancent le calcul.
    <form className="calc-layout" onSubmit={calculateManual}>
      {/* Colonne de gauche : choix du sort (ou saisie manuelle) */}
      <section className="panel calc-left">
        {/* En-tête à disposition fixe (Sort, Arme, Manuel) : titre, Dernier patch et Bonus actifs sur la 1re ligne,
            onglets sur la 2e. Un bouton sans objet dans le mode affiché reste à sa place, invisible. */}
        <div className="panel-head calc-head">
          <h2>{mode === "arme" ? "Arme" : `Sorts · ${breedName(spellSet.breed)}`}</h2>
          {hasSpells && (
            <button
              type="button"
              className={`patch-toggle${showLatest ? " on" : ""}${mode === "sort" ? "" : " placeholder"}`}
              tabIndex={mode === "sort" ? undefined : -1}
              aria-hidden={mode === "sort" ? undefined : true}
              aria-pressed={showLatest}
              aria-label="Dernier patch" // nom accessible même quand le texte est masqué (fenêtre étroite)
              disabled={!hasPrevious}
              title={
                hasPrevious
                  ? "Activé : dernière version des sorts, avec les mises à jour en jaune. Désactivé : version précédente."
                  : "Pas encore de version précédente : elle apparaîtra après un import qui apporte des changements."
              }
              onClick={() => {
                // On garde le même sort, ou celui qu'il a remplacé / qui l'a remplacé dans l'autre version.
                const target = showLatest ? PREVIOUS_SPELLS : SPELLS;
                const counterpart = spell ? findCounterpart(spell, spells, target) : undefined;
                if (counterpart) setSpellId(counterpart.id);
                setLevelOverride(null);
                setLatestPatch((on) => !on);
              }}
            >
              <span className="patch-dot" aria-hidden="true" /> <span className="patch-label">Dernier patch</span>
            </button>
          )}
          <button
            type="button"
            className={`bar-btn bonus-btn${activeBonusCount ? " active" : ""}${mode === "manuel" ? " placeholder" : ""}`}
            tabIndex={mode === "manuel" ? -1 : undefined}
            aria-hidden={mode === "manuel" ? true : undefined}
            onClick={onOpenBonuses}
          >
            Bonus actifs ({activeBonusCount})
          </button>
          {
            <div className="segmented" role="tablist" aria-label="Mode de saisie">
              {hasSpells && (
                <button type="button" role="tab" aria-selected={mode === "sort"} onClick={() => switchMode("sort")}>
                  Sort de la classe
                </button>
              )}
              <button type="button" role="tab" aria-selected={mode === "arme"} onClick={() => switchMode("arme")}>
                Arme
              </button>
              <button type="button" role="tab" aria-selected={mode === "manuel"} onClick={() => switchMode("manuel")}>
                Manuel
              </button>
            </div>
          }
        </div>

        {mode === "arme" && (
          <WeaponPanel
            weapon={weapon}
            fromText={!!weaponData?.fromText}
            mastery={mastery}
            masteryMode={masteryMode}
            onMasteryChange={onMasteryChange}
            equippedWeapon={equippedWeapon}
            onWeaponFmChange={onWeaponFmChange}
            playerLevel={playerLevel}
            onEditCharacter={onEditCharacter}
            critBonus={critBonus}
          />
        )}

        {mode !== "arme" && !spellSet.classImported && (
          <p className="hint warning">
            Sorts de {breedName(spellSet.breed)} pas encore importés : lance{" "}
            <code>npm run import:spells -- {spellSet.breed}</code>
            {hasSpells ? " (seuls les sorts communs sont proposés)." : "."}
          </p>
        )}

        {mode === "sort" && spell && (
          <SpellBrowser
            spells={spells}
            showUpdates={showLatest}
            selectedId={spell.id}
            onSelect={(id) => {
              const next = spells.find((s) => s.id === id);
              setSpellId(next?.id ?? null);
              setLevelOverride(null); // nouveau sort : grade présélectionné d'après le niveau du perso
              setElementOverride(null); // nouveau sort : on repart de la suggestion
            }}
          />
        )}

        {mode === "manuel" && (
          <>
            {!hasSpells && (
              <p className="hint">Aucun sort importé : lance <code>npm run import:spells</code>.</p>
            )}
            <div className="segmented manual-kind" role="tablist" aria-label="Type d'effet">
              {(["damage", "heal"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  role="tab"
                  aria-selected={manualKind === kind}
                  onClick={() => {
                    setManualKind(kind);
                    resetResult();
                  }}
                >
                  {kind === "damage" ? "Dégâts" : "Soins"}
                </button>
              ))}
            </div>
            {elementPicker(manualElement, (id) => { setManualElement(id); resetResult(); }, "Élément du sort")}
            {rangeControls}
            <div className="field-row">
              {field("Base minimum", baseMin, setBaseMin)}
              {field("Base maximum", baseMax, setBaseMax)}
            </div>
            <div className="field-row">
              {field("Base crit minimum", critMin, setCritMin)}
              {field("Base crit maximum", critMax, setCritMax)}
            </div>
            <button type="submit" className="calculate">{manualKind === "heal" ? "Calculer les soins" : "Calculer les dégâts"}</button>
          </>
        )}

        {mode === "sort" && spellData.importedAt && (
          <p className="formula">
            {showLatest ? "Sorts importés" : "Version précédente, importée"} depuis DofusDB (beta) le{" "}
            {new Date(spellData.importedAt).toLocaleDateString("fr-FR")}.
          </p>
        )}
      </section>

      {/* Colonne de droite : fiche du sort, dégâts calculés sous chaque dégât de base */}
      <section className="panel calc-right">
        {mode === "arme" ? (
          <div className="spell-detail">
            <div className="spell-detail-head with-eye">
              {weapon && (
                <span className="detail-icon">
                  <AssetIcon path={weapon.icon} name={weapon.name} size={40} />
                </span>
              )}
              <strong className="spell-detail-name">{weapon ? weapon.name : "Aucune arme"}</strong>
              {eye}
            </div>
            {weapon && weaponData && weaponData.normal.length > 0 ? (
              <>
                {rangeControls}
                <WeaponEffects normal={weaponData.normal} crit={weaponData.crit} computed={computed} />
              </>
            ) : (
              <p className="hint">
                {weapon ? "Cette arme n'a pas de dégâts de frappe reconnus." : "Équipe une arme dans la fiche perso (mode Stuff) pour calculer ses dégâts."}
              </p>
            )}
            {afterEffects}
          </div>
        ) : mode === "sort" && spell ? (
          <SpellDetail
            spell={spell}
            level={level}
            onSelectLevel={setLevelOverride}
            playerLevel={playerLevel}
            maxHp={maxHp}
            showUpdates={showLatest}
            computed={computed}
            critBonus={critBonus}
            hp={hp}
            eye={eye}
            details={details}
            controls={
              <>
                {rangeControls}
                {variableControls}
                {hpControls}
                {details && bonus.details.length > 0 && (
                  <p className="hint base-bonus-note">
                    Bases augmentées par les bonus actifs : {bonus.details.join(", ")}.{" "}
                    <button type="button" className="link-btn" onClick={onOpenBonuses}>
                      Modifier
                    </button>
                  </p>
                )}
              </>
            }
          >
            {afterEffects}
          </SpellDetail>
        ) : (
          <div className="spell-detail">
            <div className="spell-detail-head with-eye">
              <strong className="spell-detail-name">Sort manuel</strong>
              {eye}
            </div>
            {results && manualLines ? (
              <>
                <EffectList title="Effets" lines={manualLines.normal} computed={computed?.normal} />
                <EffectList title="Effets critiques" lines={manualLines.crit} computed={computed?.crit} />
              </>
            ) : (
              <p className="hint">Saisis les bases du sort à gauche, puis lance le calcul.</p>
            )}
            {afterEffects}
          </div>
        )}
      </section>
    </form>
  );
}

/** Onglet Arme, colonne de gauche : arme équipée (coût, portée, critique) et Maîtrise d'Arme à activer. */
function WeaponPanel({
  weapon,
  fromText,
  mastery,
  masteryMode,
  onMasteryChange,
  equippedWeapon,
  onWeaponFmChange,
  playerLevel,
  onEditCharacter,
  critBonus,
}: {
  critBonus?: number;
  equippedWeapon?: EquippedItem;
  onWeaponFmChange: (kind: "weaponFm" | "weaponHealFm", fm: WeaponFm | null) => void;
  weapon?: Item;
  fromText: boolean;
  mastery: Mastery | null;
  masteryMode: WeaponMasteryMode;
  onMasteryChange: (mode: WeaponMasteryMode) => void;
  playerLevel: number;
  onEditCharacter: () => void;
}) {
  if (!weapon) {
    return (
      <p className="hint">
        Aucune arme équipée.{" "}
        <button type="button" className="link-btn" onClick={onEditCharacter}>
          Ouvrir la fiche perso
        </button>
      </p>
    );
  }
  const w = weapon.weapon;
  return (
    <div className="weapon-panel">
      <div className="weapon-card">
        <AssetIcon path={weapon.icon} name={weapon.name} size={64} />
        <div>
          <b>{weapon.name}</b>
          <span className="muted">Niveau {weapon.level}</span>
          {w && (
            <ul className="weapon-infos">
              <li>
                Coût <b>{w.ap} PA</b>
              </li>
              <li>
                Portée <b>{w.minRange === w.range ? w.range : `${w.minRange} - ${w.range}`}</b>
              </li>
              {w.critChance > 0 && (
                <li>
                  Critique <b>{w.critChance} %</b> <CritReal base={w.critChance} bonus={critBonus} /> (+{w.critBonus} aux dégâts)
                </li>
              )}
              <li>
                Utilisations par tour <b>{w.maxCastPerTurn}</b>
              </li>
            </ul>
          )}
        </div>
      </div>
      {fromText && (
        <p className="hint warning">
          Coût, portée et critique de l'arme inconnus : relance <code>npm run import:items</code> pour les récupérer.
        </p>
      )}
      {mastery ? (
        // Le sort n'a pas le même effet en coup normal et en coup critique : on choisit lequel est actif
        <div className={`mastery-box${masteryMode !== "off" ? " on" : ""}`}>
          <div className="mastery-head">
            <AssetIcon path={mastery.icon} name={mastery.name} size={32} />
            <span>
              <b>{mastery.name}</b>
              <span className="muted">
                Puissance des armes
                {mastery.minLevel > playerLevel ? ` · disponible au niveau ${mastery.minLevel}` : ""}
              </span>
            </span>
          </div>
          <div className="segmented mastery-modes" role="tablist" aria-label="Effet de la Maîtrise d'Arme">
            <button type="button" role="tab" aria-selected={masteryMode === "off"} onClick={() => onMasteryChange("off")}>
              Désactivée
            </button>
            <button type="button" role="tab" aria-selected={masteryMode === "normal"} onClick={() => onMasteryChange("normal")}>
              Normal +{mastery.value}
            </button>
            <button
              type="button" role="tab" aria-selected={masteryMode === "crit"} disabled={mastery.critValue === null}
              title={mastery.critValue === null ? "Effet critique inconnu : relance npm run import:spells" : undefined}
              onClick={() => onMasteryChange("crit")}
            >
              Critique {mastery.critValue !== null ? `+${mastery.critValue}` : ""}
            </button>
          </div>
        </div>
      ) : (
        <p className="hint">Maîtrise d'Arme introuvable dans les sorts importés.</p>
      )}
      <WeaponFmPicker weapon={weapon} equipped={equippedWeapon} onChange={onWeaponFmChange} />
    </div>
  );
}

const FM_ELEMENTS: { id: WeaponFm["element"]; label: string; icon: string; fallback: string }[] = [
  { id: "feu", label: "Feu", icon: "fmFeu", fallback: "🔥" },
  { id: "eau", label: "Eau", icon: "fmEau", fallback: "💧" },
  { id: "air", label: "Air", icon: "fmAir", fallback: "🌪️" },
  { id: "terre", label: "Terre", icon: "fmTerre", fallback: "🌱" },
];

/**
 * Forgemagie élémentaire de l'arme : une potion de dégâts (si l'arme a des dégâts ou vols de vie Neutre) et une
 * potion de soin (si elle a des soins Neutre). Pour chaque élément : 100 % ou 10 % ; re-cliquer retire la potion.
 */
function WeaponFmPicker({
  weapon,
  equipped,
  onChange,
}: {
  weapon: Item;
  equipped?: EquippedItem;
  onChange: (kind: "weaponFm" | "weaponHealFm", fm: WeaponFm | null) => void;
}) {
  const kinds = neutralKinds(weapon);
  const rows: { kind: "weaponFm" | "weaponHealFm"; title: string; hint: string }[] = [
    ...(kinds.damage ? [{ kind: "weaponFm" as const, title: "Potion de dégâts", hint: "dégâts et vols de vie Neutre" }] : []),
    ...(kinds.heal ? [{ kind: "weaponHealFm" as const, title: "Potion de soin", hint: "soins Neutre" }] : []),
  ];
  if (rows.length === 0) return <p className="hint">Forgemagie élémentaire : cette arme n'a pas de ligne Neutre.</p>;
  return (
    <div className="weapon-fm">
      <h4>Forgemagie élémentaire</h4>
      {rows.map(({ kind, title, hint }) => {
        const current = equipped?.[kind] ?? null;
        return (
          <div key={kind} className="weapon-fm-row">
            <span className="weapon-fm-title">
              <b>{title}</b>
              <span className="muted">{hint}</span>
            </span>
            <div className="weapon-fm-elements">
              {FM_ELEMENTS.map((el) => (
                <div key={el.id} className="weapon-fm-element" title={`${title} ${el.label}`}>
                  <GameIcon name={el.icon} fallback={el.fallback} size={28} />
                  {([100, 10] as const).map((mode) => {
                    const on = current?.element === el.id && current.mode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        className={`fm-btn${on ? " on" : ""}`}
                        aria-pressed={on}
                        title={`${el.label} ${mode} % : ${mode === 100 ? "valeurs gardées" : "valeurs × 0,1 (arrondi, minimum 1)"}`}
                        onClick={() => onChange(kind, on ? null : { element: el.id, mode })}
                      >
                        {mode} %
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

