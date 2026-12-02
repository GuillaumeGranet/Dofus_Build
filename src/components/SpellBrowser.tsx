import { KeyboardEvent, useState } from "react";
import SpellIcon from "./SpellIcon";
import { usePersistentState } from "../usePersistentState";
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
  // Sections repliées (clic sur leur titre), retenues même après fermeture de l'app
  const [collapsed, setCollapsed] = usePersistentState<Record<string, boolean>>("dofus-build.sections-sorts", {});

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
          <h3 className="spell-section-title">
            {/* Le titre replie / déplie la section, sans changer son apparence */}
            <button
              type="button"
              className="section-toggle"
              aria-expanded={!collapsed[section.group]}
              title={collapsed[section.group] ? "Afficher ces sorts" : "Masquer ces sorts"}
              onClick={() => setCollapsed((c) => ({ ...c, [section.group]: !c[section.group] }))}
            >
              {SPELL_GROUP_LABELS[section.group]}
            </button>
          </h3>
          {!collapsed[section.group] && (
          <div className="spell-grid" role="listbox" aria-label={SPELL_GROUP_LABELS[section.group]}>
            {section.columns.map((column) =>
              // Groupe avec des Bellauras : chaque paire (sort de lignée + Bellaura) devient une colonne à part, avec le
              // même écart que les autres colonnes, pour rester alignée sur la grille des sorts
              column.some((sp) => sp.lineageAura) ? (
                lineagePairs(column).map(([top, bottom], i) => (
                  <div
                    key={top?.id ?? bottom?.id ?? i}
                    className={`variant-col lineage-col${variantChanged(column) ? " changed" : ""}`}
                    title={variantChanged(column) ? `Couple de variantes mis à jour le ${formatDate(column[0].variantUpdatedAt)}` : undefined}
                  >
                    {top ? tile(top) : <span className="spell-tile-empty" />}
                    {bottom ? tile(bottom) : <span className="spell-tile-empty" />}
                  </div>
                ))
              ) : (
                // Un sort et sa variante s'empilent ; un groupe plus grand (ex. 6 invocations) s'affiche en ligne.
                <div
                  key={column[0].variantId}
                  className={`variant-col${column.length > 2 ? " horizontal" : ""}${variantChanged(column) ? " changed" : ""}`}
                  title={variantChanged(column) ? `Couple de variantes mis à jour le ${formatDate(column[0].variantUpdatedAt)}` : undefined}
                >
                  {column.map(tile)}
                </div>
              ),
            )}
          </div>
          )}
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
