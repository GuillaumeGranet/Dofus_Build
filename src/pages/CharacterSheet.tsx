import ElementIcon from "../components/ElementIcon";
import GameIcon from "../components/GameIcon";
import StuffSheet from "./StuffSheet";
import { Character, CharacterMode, ElementId, MAX_LEVEL, StatKey, isValidOrEmpty, normalizeNumberInput, parseNonNegativeInt } from "../character";
import { ItemsIndex, StatsResult } from "../stuff";
import type { BonusOption, Passive } from "../bonus";

type StringKey = "nom" | "niveau" | StatKey;

type Props = {
  character: Character;
  onChange: (key: StringKey, value: string) => void;
  onPatch: (patch: Partial<Character>) => void;
  itemsIndex: ItemsIndex | null;
  itemsState: "loading" | "ready" | "empty" | "error";
  stats: StatsResult;
  clamped: string[];
  bonusList: BonusOption[]; // bonus proposés (modale « Bonus actifs »)
  classPassives: Passive[]; // passifs de classe (Bellauras), choisis dans le panneau de l'équipement
};

// Mise en page de la fiche, inspirée de la fiche du jeu.
// `el` sert à colorer l'icône avec la couleur de l'élément (classes .el-* dans styles.css).
// iconName : icône du site pour les stats sans élément (puissance, critique).
type RowMeta = { key: StatKey; label: string; icon: string; el?: ElementId; iconName?: string };

const CARAC_ROWS: RowMeta[] = [
  { key: "force", label: "Force", icon: "🌱", el: "terre" },
  { key: "intelligence", label: "Intelligence", icon: "🔥", el: "feu" },
  { key: "chance", label: "Chance", icon: "💧", el: "eau" },
  { key: "agilite", label: "Agilité", icon: "🌪️", el: "air" },
];

const PUISSANCE_ROW: RowMeta = { key: "puissance", label: "Puissance", icon: "⚡", iconName: "puissance" };

const DAMAGE_ROWS: RowMeta[] = [
  { key: "dommagesNeutre", label: "Do Neutre", icon: "☯️", el: "neutre" },
  { key: "dommagesTerre", label: "Do Terre", icon: "🌱", el: "terre" },
  { key: "dommagesFeu", label: "Do Feu", icon: "🔥", el: "feu" },
  { key: "dommagesEau", label: "Do Eau", icon: "💧", el: "eau" },
  { key: "dommagesAir", label: "Do Air", icon: "🌪️", el: "air" },
  { key: "dommages", label: "Dommages", icon: "✴️", iconName: "dommages" },
  { key: "dommagesCritiques", label: "Do Critique", icon: "💥", iconName: "dommagesCritiques" },
  { key: "soins", label: "Soins", icon: "💚", iconName: "soin" },
  { key: "dommagesSorts", label: "Do sorts %", icon: "✨", iconName: "dmgSort" },
  { key: "dommagesMelee", label: "Do mêlée %", icon: "🗡️", iconName: "dmgMelee" },
  { key: "dommagesDistance", label: "Do distance %", icon: "🏹", iconName: "dmgDistance" },
  { key: "dommagesArmes", label: "Do armes %", icon: "⚔️", iconName: "dmgArme" },
  { key: "puissanceArmes", label: "Puissance armes", icon: "🗡️", iconName: "puissance" },
  { key: "dommagesFinaux", label: "Do finaux %", icon: "🎯", iconName: "dommagesFinaux" },
  { key: "soinsFinaux", label: "Soins finaux %", icon: "💚", iconName: "soin" },
];

export default function CharacterSheet({ character, onChange, onPatch, itemsIndex, itemsState, stats, clamped, bonusList, classPassives }: Props) {
  const puissance = parseNonNegativeInt(character.puissance);
  const parsedLevel = parseNonNegativeInt(character.niveau);
  const levelValid = character.niveau.trim() === "" || (parsedLevel !== null && parsedLevel >= 1 && parsedLevel <= MAX_LEVEL);

  // Colonne « +⚡ » : caractéristique + puissance, la valeur réellement utilisée dans la formule.
  function withPower(key: StatKey): string {
    const value = parseNonNegativeInt(character[key]);
    return value === null || puissance === null ? "—" : String(value + puissance);
  }

  function row(meta: RowMeta, extra?: string) {
    const id = `stat-${meta.key}`;
    const value = character[meta.key];
    return (
      <div className="stat-row" key={meta.key}>
        <input
          id={id}
          className={`stat-input${isValidOrEmpty(value) ? "" : " invalid"}`}
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          value={value}
          onChange={(event) => onChange(meta.key, normalizeNumberInput(event.target.value))}
        />
        {/* Mêmes icônes que les sorts pour les stats liées à un élément ; emoji pour les autres. */}
        <span className={`stat-icon${meta.el ? ` el-${meta.el}` : ""}`} aria-hidden="true">
          {meta.el ? (
            <ElementIcon element={meta.el} size={20} />
          ) : meta.iconName ? (
            <GameIcon name={meta.iconName} fallback={meta.icon} size={20} />
          ) : (
            meta.icon
          )}
        </span>
        <label htmlFor={id} className="stat-label">{meta.label}</label>
        <span className="stat-extra">{extra}</span>
      </div>
    );
  }

  // Identité du perso : placée dans les en-têtes de section (StuffSheet en mode stuff, ci-dessous en saisie manuelle).
  const modeToggle = (
    <div className="segmented" role="tablist" aria-label="Mode de la fiche">
      {(["stuff", "manuel"] as CharacterMode[]).map((mode) => (
        <button
          key={mode}
          type="button"
          role="tab"
          aria-selected={character.mode === mode}
          title={mode === "stuff" ? "Totaux calculés : points, parchemins et équipement" : "Totaux saisis à la main"}
          onClick={() => onPatch({ mode })}
        >
          {mode === "stuff" ? "Stuff" : "Saisie manuelle"}
        </button>
      ))}
    </div>
  );
  const nameField = (
    <input
      className="name-input"
      type="text"
      value={character.nom}
      placeholder="Nom du stuff"
      aria-label="Nom du stuff"
      onChange={(event) => onChange("nom", event.target.value)}
    />
  );
  const levelField = (
    <label className="level-field">
      <span>Niveau</span>
      <input
        type="number"
        min="1"
        max={MAX_LEVEL}
        step="1"
        inputMode="numeric"
        value={character.niveau}
        className={levelValid ? undefined : "invalid"}
        title={`Entre 1 et ${MAX_LEVEL}`}
        onChange={(event) => onChange("niveau", normalizeNumberInput(event.target.value))}
      />
    </label>
  );

  if (character.mode === "stuff") {
    return (
      <div className="sheet-page">
        <StuffSheet
          character={character} index={itemsIndex} itemsState={itemsState} stats={stats} clamped={clamped} onPatch={onPatch}
          modeToggle={modeToggle} nameField={nameField} levelField={levelField} bonusList={bonusList} classPassives={classPassives}
        />
      </div>
    );
  }

  return (
    <section className="panel">
      <div className="panel-head centered-head compact">
        <h2>Caractéristiques</h2>
        {nameField}
        <div className="head-actions head-end">
          {levelField}
          {modeToggle}
        </div>
      </div>

      <div className="sheet-columns">
        <div className="sheet-block">
          <div className="stat-row stat-row-head">
            <span />
            <span />
            <span className="stat-label">Caractéristiques</span>
            <span className="stat-extra">+ ⚡</span>
          </div>
          {CARAC_ROWS.map((meta) => row(meta, withPower(meta.key)))}
          {row(PUISSANCE_ROW)}
        </div>

        <div className="sheet-block">
          <div className="stat-row stat-row-head">
            <span />
            <span />
            <span className="stat-label">Dommages</span>
            <span className="stat-extra" />
          </div>
          {DAMAGE_ROWS.map((meta) => row(meta))}
        </div>
      </div>

      <p className="hint">Saisis les valeurs totales affichées en jeu. Enregistrement automatique.</p>
    </section>
  );
}
