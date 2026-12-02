import { ReactNode, useState } from "react";
import AssetIcon from "./AssetIcon";
import Dropdown from "./Dropdown";
import Modal from "./Modal";
import { normalizeSearch } from "../spells";
import { ActiveBonus, BONUS_GROUPS, Boost, BonusOption, FINAL_DAMAGE, HEAL_FINAL, baseBonusOf, boostIconChar, chosenBoost, clampStacks, enemyDamageTaken, isPercentBoost } from "../bonus";

/** Texte d'un bonus : « +1 % Dommages finaux », « +70 Puissance », « -2 Portée ». */
export function boostText(boost: Boost, label: (c: number) => string): string {
  if (boost.c === 0) return boost.text ?? "Effet sans caractéristique"; // effet hors stats : texte du jeu
  const sign = boost.sign < 0 ? "-" : "+";
  const value = boost.min === boost.max ? `${boost.max}` : `${boost.min} à ${boost.max}`;
  // Vitalité en % (ex. Pacte de Sang) : « +25 % Vitalité »
  if (isPercentBoost(boost)) return `${sign}${value} % ${label(11)}`;
  return `${sign}${value}${boost.c === FINAL_DAMAGE || boost.c === HEAL_FINAL ? " %" : ""} ${label(boost.c)}`;
}

/** Détails d'un bonus : durée, cibles, cumul. */
export function boostDetails(boost: Boost): string {
  const parts: string[] = [];
  if (boost.duration < 0) parts.push("permanent");
  else if (boost.duration > 0) parts.push(`${boost.duration} tour${boost.duration > 1 ? "s" : ""}`);
  if (boost.targets.length) parts.push(boost.targets.join(" + "));
  if (boost.maxStack > 1) parts.push(`cumulable ${boost.maxStack}×`);
  return parts.join(" · ");
}

let customCounter = 0;

/** Modale « Bonus actifs » : bonus importés à cocher (avec cumuls) et bonus saisis à la main. */
export default function BonusModal({
  options,
  active,
  onChange,
  onClose,
  label,
  icon,
  statChoices,
}: {
  options: BonusOption[];
  active: ActiveBonus[];
  onChange: (next: ActiveBonus[]) => void;
  onClose: () => void;
  label: (c: number) => string;
  icon: (c: number) => ReactNode; // icône d'une caractéristique
  statChoices: number[]; // caractéristiques proposées pour un bonus saisi à la main
}) {
  const [query, setQuery] = useState("");
  const [customStat, setCustomStat] = useState<number>(FINAL_DAMAGE);
  const [customValue, setCustomValue] = useState("");
  const [customLabel, setCustomLabel] = useState("");

  const activeByKey = new Map(active.map((b) => [b.key, b]));
  const q = normalizeSearch(query);
  const matches = (o: BonusOption) =>
    !q || normalizeSearch(`${o.sourceName} ${o.passiveName ?? ""} ${label(o.boost.c)}`).includes(q);
  const customs = active.filter((b): b is Extract<ActiveBonus, { custom: true }> => "custom" in b);
  const activeCount = options.filter((o) => activeByKey.has(o.key)).length + customs.length;

  function toggle(option: BonusOption) {
    onChange(activeByKey.has(option.key) ? active.filter((b) => b.key !== option.key) : [...active, { key: option.key, stacks: 1 }]);
  }
  /** Cumuls d'un bonus : l'active s'il ne l'était pas (boutons « +1 » et « Max »). */
  function setStacks(option: BonusOption, stacks: number) {
    const value = clampStacks(stacks, option.boost.maxStack);
    onChange(
      activeByKey.has(option.key)
        ? active.map((b) => (b.key === option.key && !("custom" in b) ? { ...b, stacks: value } : b))
        : [...active, { key: option.key, stacks: value }],
    );
  }
  const remove = (key: string) => onChange(active.filter((b) => b.key !== key));
  /** Effet normal ou critique (sorts dont l'effet critique diffère) : l'active s'il ne l'était pas. */
  function setCrit(option: BonusOption, crit: boolean) {
    onChange(
      activeByKey.has(option.key)
        ? active.map((b) => (b.key === option.key && !("custom" in b) ? { ...b, crit } : b))
        : [...active, { key: option.key, stacks: 1, crit }],
    );
  }
  const stacksOf = (b: ActiveBonus | undefined) => (b && !("custom" in b) ? b.stacks : 0);
  // Bonus actifs, dans l'ordre d'activation, pour le panneau de droite
  const optionByKey = new Map(options.map((o) => [o.key, o]));
  const activeEntries = active.filter((b) => "custom" in b || optionByKey.has(b.key));
  function addCustom() {
    const value = Number(customValue);
    if (!customValue || !Number.isFinite(value) || value === 0) return;
    customCounter += 1;
    onChange([...active, { key: `custom:${Date.now()}-${customCounter}`, custom: true, label: customLabel.trim(), c: customStat, value }]);
    setCustomValue("");
    setCustomLabel("");
  }

  return (
    <Modal title={`Bonus actifs (${activeCount})`} onClose={onClose} wide>
      <div className="bonus-layout">
      <div className="bonus-main-col">
      <div className="modal-toolbar">
        <input
          className="picker-search"
          type="search"
          value={query}
          placeholder="Rechercher un sort, un objet ou une stat…"
          aria-label="Rechercher un bonus"
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
        {active.length > 0 && (
          <button type="button" className="bar-btn" onClick={() => onChange([])}>
            Tout désactiver
          </button>
        )}
      </div>

      {options.length === 0 && (
        <p className="hint">
          Aucun bonus importé pour ce perso : équipe des objets à passif, ou relance <code>npm run import:items</code> et{" "}
          <code>npm run import:spells</code> pour récupérer les bonus.
        </p>
      )}

      {BONUS_GROUPS.map((group) => {
        const rows = options.filter((o) => o.group === group && matches(o));
        if (rows.length === 0) return null;
        return (
          <section key={group} className="bonus-group">
            <h5>
              {group} <span className="muted">({rows.length})</span>
            </h5>
            <ul className="bonus-list">
              {rows.map((option) => {
                const current = activeByKey.get(option.key);
                const on = !!current;
                const shown = chosenBoost(option, current); // effet critique si choisi
                const isCrit = shown !== option.boost;
                return (
                  <li key={option.key} className={`bonus-row${on ? " on" : ""}${option.affectsPlayer ? "" : " enemy"}`}>
                    <button
                      type="button"
                      className="bonus-toggle"
                      // Sélection signalée par la ligne verte (plus d'interrupteur)
                      aria-pressed={on}
                      aria-label={`${boostText(shown, label)} (${option.sourceName})`}
                      onClick={() => toggle(option)}
                    >
                      <AssetIcon path={option.icon} name={option.sourceName} size={28} />
                      <span className="bonus-text">
                        <span className="bonus-main">
                          <span className="stat-icon">{icon(boostIconChar(shown))}</span>
                          {boostText(shown, label)}
                        </span>
                        <span className="muted">
                          {option.sourceName}
                          {option.passiveName ? ` · ${option.passiveName}` : ""}
                          {boostDetails(shown) ? ` · ${boostDetails(shown)}` : ""}
                        </span>
                        {baseBonusOf(option.boost) ? (
                          <span className="bonus-note">
                            Ajouté aux {baseBonusOf(option.boost)!.kind === "heal" ? "soins" : "dégâts"} de base du sort (page Calcul)
                          </span>
                        ) : enemyDamageTaken(option.boost) !== null ? (
                          <span className="bonus-note">Dommages subis par l'ennemi : ajoutés à tes dommages finaux</span>
                        ) : (
                          !option.affectsPlayer && (
                            <span className="bonus-note">
                              {option.boost.c === 0 ? "Effet hors stats : non pris en compte dans le calcul" : "Sur les ennemis : pas ajouté à tes stats"}
                            </span>
                          )
                        )}
                      </span>
                    </button>
                    {option.critBoost && (
                      // Effet critique différent (ex. Puissance : 300 / 350) : on choisit lequel est actif
                      <span className="segmented bonus-crit" role="group" aria-label="Effet normal ou critique">
                        <button type="button" aria-pressed={on && !isCrit} className={on && !isCrit ? "on" : undefined} onClick={() => setCrit(option, false)}>
                          Normal{option.boost.c > 0 ? ` ${option.boost.sign < 0 ? "-" : "+"}${option.boost.max}` : ""}
                        </button>
                        <button type="button" aria-pressed={on && isCrit} className={on && isCrit ? "on" : undefined} onClick={() => setCrit(option, true)}>
                          Critique{option.critBoost.c > 0 ? ` ${option.critBoost.sign < 0 ? "-" : "+"}${option.critBoost.max}` : ""}
                        </button>
                      </span>
                    )}
                    {option.boost.maxStack > 1 && (
                      // Cumuls : +1 (grisé au max) ou directement le max ; ajouter un cumul active le bonus
                      <span className="bonus-stacks">
                        <span className="bonus-stacks-count" title="Cumuls actifs / maximum">
                          {stacksOf(current)}/{option.boost.maxStack}
                        </span>
                        <button
                          type="button" className="bar-btn stack-btn" title="Ajouter un cumul"
                          disabled={stacksOf(current) >= option.boost.maxStack}
                          onClick={() => setStacks(option, stacksOf(current) + 1)}
                        >
                          +1
                        </button>
                        <button
                          type="button" className="bar-btn stack-btn" title={`Cumul maximum (${option.boost.maxStack})`}
                          disabled={stacksOf(current) >= option.boost.maxStack}
                          onClick={() => setStacks(option, option.boost.maxStack)}
                        >
                          Max
                        </button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {/* Bonus saisis à la main : passif sans valeur chiffrée dans l'API, buff d'un allié… */}
      <section className="bonus-group">
        <h5>Bonus personnalisés</h5>
        {customs.length > 0 && (
          <ul className="bonus-list">
            {customs.map((b) => (
              <li key={b.key} className="bonus-row on">
                <span className="bonus-custom">
                  <span className="stat-icon">{icon(b.c)}</span>
                  {b.value > 0 ? "+" : ""}
                  {b.value}
                  {b.c === FINAL_DAMAGE ? " %" : ""} {label(b.c)}
                  {b.label && <span className="muted"> · {b.label}</span>}
                </span>
                <button type="button" className="remove-mini" title="Retirer ce bonus" onClick={() => onChange(active.filter((x) => x.key !== b.key))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="bonus-custom-form">
          <Dropdown value={customStat} options={statChoices.map((c) => ({ value: c, label: label(c) }))} onChange={setCustomStat} ariaLabel="Stat du bonus" />
          <input
            className="roll-input" type="text" inputMode="numeric" placeholder="valeur" aria-label="Valeur du bonus"
            value={customValue} onChange={(e) => setCustomValue(e.target.value.replace(/[^\d-]/g, ""))}
            onKeyDown={(e) => e.key === "Enter" && addCustom()}
          />
          <input
            className="bonus-custom-label" type="text" placeholder="libellé (facultatif)" aria-label="Libellé du bonus"
            value={customLabel} onChange={(e) => setCustomLabel(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addCustom()}
          />
          <button type="button" className="bar-btn" onClick={addCustom} disabled={!customValue || Number(customValue) === 0}>
            Ajouter
          </button>
        </div>
      </section>
      </div>

      {/* Panneau de droite : tous les bonus actifs d'un coup d'œil, retirables un par un */}
      <aside className="bonus-active-panel" aria-label="Bonus actifs">
        <h5>Actifs ({activeEntries.length})</h5>
        {activeEntries.length === 0 && <p className="hint">Aucun bonus actif.</p>}
        <ul className="bonus-active-list">
          {activeEntries.map((b) => {
            if ("custom" in b) {
              return (
                <li key={b.key}>
                  <span className="stat-icon">{icon(b.c)}</span>
                  <span className="bonus-active-text">
                    <b>
                      {b.value > 0 ? "+" : ""}
                      {b.value}
                      {b.c === FINAL_DAMAGE ? " %" : ""} {label(b.c)}
                    </b>
                    <span className="muted">{b.label || "Bonus personnalisé"}</span>
                  </span>
                  <button type="button" className="remove-mini" title="Retirer ce bonus" onClick={() => remove(b.key)}>
                    ×
                  </button>
                </li>
              );
            }
            const option = optionByKey.get(b.key)!;
            const shownBoost = chosenBoost(option, b);
            return (
              <li key={b.key} className={option.affectsPlayer ? undefined : "enemy"}>
                <span className="stat-icon">{icon(boostIconChar(shownBoost))}</span>
                <span className="bonus-active-text">
                  <b>
                    {boostText(shownBoost, label)}
                    {shownBoost !== option.boost ? " (critique)" : ""}
                    {option.boost.maxStack > 1 ? ` ×${clampStacks(b.stacks, option.boost.maxStack)}` : ""}
                  </b>
                  <span className="muted">{option.sourceName}</span>
                </span>
                <button type="button" className="remove-mini" title="Retirer ce bonus" onClick={() => remove(b.key)}>
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      </div>
    </Modal>
  );
}
