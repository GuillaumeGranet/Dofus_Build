import { KeyboardEvent, useState } from "react";
import SpellIcon from "./SpellIcon";
import {
  LINEAGE_ICON_OFFSET,
  SPELL_GROUP_LABELS,
  Spell,
  SpellGroup,
  formatDate,
  normalizeSearch,
  spellIconNumber,
  spellUpdated,
} from "../spells";

type Props = {
  spells: Spell[];
  selectedId: number;
  onSelect: (id: number) => void;
  showUpdates?: boolean; // pastilles / contours jaunes du dernier patch
};

const GROUP_ORDER: SpellGroup[] = ["classe", "commun"];

/** Regroupe les sorts par variante (un sort et sa variante = une colonne), dans l'ordre de l'import. */
function byVariant(spells: Spell[]): Spell[][] {
  const columns = new Map<number, Spell[]>();
  for (const spell of spells) {
    const column = columns.get(spell.variantId);
    if (column) column.push(spell);
    else columns.set(spell.variantId, [spell]);
  }
  return [...columns.values()];
}

/**
 * Bloc des sorts de lignée : chaque Bellaura au-dessus de son sort lié (icône du sort = icône de l'aura + 7).
 * Renvoie des paires [haut, bas] ; une aura sans sort lié garde sa case, le bas reste vide.
 */
function lineagePairs(column: Spell[]): [Spell | null, Spell | null][] {
  const auras = column.filter((s) => s.lineageAura);
  const used = new Set<number>();
  const pairs: [Spell | null, Spell | null][] = column
    .filter((s) => !s.lineageAura)
    .map((spell) => {
      const n = spellIconNumber(spell);
      const aura = auras.find((a) => !used.has(a.id) && n !== null && spellIconNumber(a) === n - LINEAGE_ICON_OFFSET);
      if (aura) used.add(aura.id);
      return [aura ?? null, spell];
    });
  for (const aura of auras) if (!used.has(aura.id)) pairs.push([aura, null]);
  return pairs;
}

/** Premier niveau du perso auquel le sort s'obtient (son grade le plus bas). */
const obtainLevel = (spell: Spell) => Math.min(...spell.levels.map((l) => l.minPlayerLevel), Infinity);

/**
 * Sorts de classe : colonnes triées par niveau d'obtention du sort de base (premier de la colonne),
 * puis, à égalité, par celui de sa variante (deuxième de la colonne ; sans variante : en dernier).
 * Tri stable : à égalité complète, l'ordre de l'import est gardé. Les sorts communs gardent l'ordre de l'import.
 */
function orderColumns(group: SpellGroup, columns: Spell[][]): Spell[][] {
  if (group !== "classe") return columns;
  const variantLevel = (column: Spell[]) => (column[1] ? obtainLevel(column[1]) : Infinity);
  return [...columns].sort((a, b) => obtainLevel(a[0]) - obtainLevel(b[0]) || variantLevel(a) - variantLevel(b));
}

/** Grille d'icônes façon DofusDB, avec recherche. */
export default function SpellBrowser({ spells, selectedId, onSelect, showUpdates = true }: Props) {
  const updated = (spell: Spell) => showUpdates && spellUpdated(spell);
  const variantChanged = (column: Spell[]) => showUpdates && column.some((sp) => sp.variantChanged);
  const [query, setQuery] = useState("");

  const q = normalizeSearch(query);
  const matches = (spell: Spell) => !q || normalizeSearch(spell.name).includes(q);
  // Une colonne reste visible si au moins un de ses deux sorts correspond ; l'autre est grisé.
  const sections = GROUP_ORDER.map((group) => ({
    group,
    columns: orderColumns(group, byVariant(spells.filter((s) => (s.group ?? "classe") === group))).filter((column) => column.some(matches)),
  })).filter((section) => section.columns.length > 0);
  const firstMatch = sections.flatMap((section) => section.columns.flat()).find(matches);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      // Dans le formulaire, Entrée soumettrait la page : ici on choisit le premier résultat.
      event.preventDefault();
      if (firstMatch) onSelect(firstMatch.id);
    } else if (event.key === "Escape") {
      setQuery("");
    }
  }

  return (
    <div className="spell-browser">
      <input
        type="search"
        className="spell-search-input"
        value={query}
        placeholder="Rechercher un sort…"
        aria-label="Rechercher un sort"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {sections.length === 0 && <p className="spell-empty">Aucun sort ne correspond à « {query} ».</p>}
      {sections.map((section) => (
        <section key={section.group} className="spell-section">
          <h3 className="spell-section-title">{SPELL_GROUP_LABELS[section.group]}</h3>
          <div className="spell-grid" role="listbox" aria-label={SPELL_GROUP_LABELS[section.group]}>
            {section.columns.map((column) => (
              // Un sort et sa variante s'empilent ; un groupe plus grand (ex. 6 invocations) s'affiche en ligne.
              <div
                key={column[0].variantId}
                className={`variant-col${column.length > 2 ? " horizontal" : ""}${variantChanged(column) ? " changed" : ""}`}
                title={variantChanged(column) ? `Couple de variantes mis à jour le ${formatDate(column[0].variantUpdatedAt)}` : undefined}
              >
                {column.some((sp) => sp.lineageAura)
                  ? lineagePairs(column).map(([top, bottom], i) => (
                      <div key={top?.id ?? bottom?.id ?? i} className="lineage-pair">
                        {top ? tile(top) : <span className="spell-tile-empty" />}
                        {bottom ? tile(bottom) : <span className="spell-tile-empty" />}
                      </div>
                    ))
                  : column.map(tile)}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );

  function tile(spell: Spell) {
    return (
                  <button
                    key={spell.id}
                    type="button"
                    role="option"
                    aria-selected={spell.id === selectedId}
                    aria-label={spell.name}
                    title={updated(spell) ? `${spell.name} — mis à jour depuis le dernier import` : spell.name}
                    className={`spell-tile${matches(spell) ? "" : " dimmed"}`}
                    onClick={() => onSelect(spell.id)}
                  >
                    <SpellIcon spell={spell} />
                    {updated(spell) && <span className="update-dot" aria-label="Mis à jour" />}
                  </button>
    );
  }
}
