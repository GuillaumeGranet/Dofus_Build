import { ReactNode } from "react";
import SpellIcon from "./SpellIcon";
import ElementIcon from "./ElementIcon";
import GameIcon from "./GameIcon";
import { ElementId } from "../character";
import { DamageLine, ELEMENT_ICONS, EffectEntry, Spell, SpellLevel, castInfos, describeLine, formatDate, spellUpdated, effectIconName, healPercentAmount, hpEffectAmount, hpEffectKind, isVariableElement, linesAreCumulative, shieldAmount, splitSprites, zoneDisplay } from "../spells";
import type { EffectZone, HpValues } from "../spells";

/** Résultat calculé d'une ligne d'effet (même ordre que les lignes du niveau de sort). */
export type ComputedLine = { min_damage: number; max_damage: number; element: ElementId; inTotal: boolean };
export type ComputedEffects = { normal: ComputedLine[]; crit: ComputedLine[] | null };

type Range = { min: number; max: number };
// element null : plusieurs éléments (icône multi-élément, comme les sorts « meilleur élément »)
export type Totals = { damage: (Range & { element: ElementId | null }) | null; steal: Range | null; heal: Range | null; lines: number };

/**
 * Totaux d'une frappe (sort ou arme). Chaque ligne est calculée entièrement (arrondie) puis on additionne :
 * - dommages : dégâts + vols de vie ; icône = l'élément utilisé, ou l'icône multi-élément s'il y en a plusieurs ;
 * - vol de vie : 50 % des dégâts de chaque ligne de vol, arrondi à l'inférieur (la stat Soins ne compte pas) ;
 * - soins : somme des lignes de soin.
 * Les lignes sur plusieurs tours ou aléatoires restent hors total.
 */
export function computeTotals(lines: DamageLine[], computed: ComputedLine[] | null | undefined): Totals {
  const sum = (list: Range[]): Range | null =>
    list.length ? { min: list.reduce((a, r) => a + r.min, 0), max: list.reduce((a, r) => a + r.max, 0) } : null;
  const direct = (computed ?? [])
    .map((c, i) => ({ c, line: lines[i] }))
    .filter(({ line }) => line && line.duration === 0 && line.chance === 0);
  const hits = direct.filter(({ line }) => line.kind !== "heal");
  const damage = sum(hits.map(({ c }) => ({ min: c.min_damage, max: c.max_damage })));
  const elements = [...new Set(hits.map(({ c }) => c.element))];
  const element = elements.length === 1 ? elements[0] : null;
  const steal = sum(
    direct
      .filter(({ line }) => line.kind === "steal")
      .map(({ c }) => ({ min: Math.floor(c.min_damage / 2), max: Math.floor(c.max_damage / 2) })),
  );
  const heal = sum(direct.filter(({ line }) => line.kind === "heal").map(({ c }) => ({ min: c.min_damage, max: c.max_damage })));
  return { damage: damage ? { ...damage, element } : null, steal, heal, lines: direct.length };
}

/** Faut-il un bloc de totaux ? Plusieurs lignes, ou du vol de vie à convertir en soin. */
export const showTotals = (t: Totals) => t.lines > 1 || !!t.steal;

const rangeText = (r: Range) => (r.min === r.max ? `${r.min}` : `${r.min} à ${r.max}`);

/** Lignes de total : [type, icône, texte] (vides si la frappe n'a pas cet effet). */
function totalRows(t: Totals): { key: "damage" | "steal" | "heal"; icon: ReactNode; text: string; className: string }[] {
  const rows = [];
  if (t.damage) {
    const el = t.damage.element;
    rows.push({
      key: "damage" as const,
      icon: el ? <ElementIcon element={el} /> : <GameIcon name="multiElement" fallback={ELEMENT_ICONS.best} />,
      text: `Dommages : ${rangeText(t.damage)}`,
      className: el ? `el-${el}` : "el-multi",
    });
  }
  if (t.steal) rows.push({ key: "steal" as const, icon: <GameIcon name="soin" fallback="💚" />, text: `Vol de vie : ${rangeText(t.steal)}`, className: "el-heal" });
  if (t.heal) rows.push({ key: "heal" as const, icon: <GameIcon name="soin" fallback="💚" />, text: `Soins : ${rangeText(t.heal)}`, className: "el-heal" });
  return rows;
}

type Props = {
  spell: Spell;
  level: SpellLevel | undefined;
  onSelectLevel: (levelId: number) => void;
  playerLevel?: number; // grades au-dessus de ce niveau : grisés
  maxHp?: number; // PV max du perso (mode stuff) : convertit les soins « % des PV max » en points
  showUpdates?: boolean; // pastilles jaunes du dernier patch
  computed?: ComputedEffects | null;
  critBonus?: number; // Critique de l'équipement (mode stuff) : taux réel affiché entre parenthèses
  hp?: HpValues; // PV choisis sur les jauges : montants réels des effets qui dépendent des PV
  controls?: ReactNode; // affiché avant les effets (ex. choix de l'élément variable)
  eye?: ReactNode; // œil (affichage complet / essentiel), au centre de l'en-tête
  details?: boolean; // false : infos du sort masquées, description en infobulle sur l'icône
  children?: ReactNode; // affiché après les effets
};

/** Fiche du sort sélectionné, à la manière de DofusDB, avec les dégâts calculés sous chaque effet. */
export default function SpellDetail({ spell, level, onSelectLevel, playerLevel, maxHp, computed, critBonus, hp, controls, eye, details = true, children, showUpdates = true }: Props) {
  const noDamage = !!level && level.normal.length === 0 && level.crit.length === 0;
  const cumulative = linesAreCumulative(spell); // lignes cumulées (Total) seulement pour certains sorts
  return (
    <div className="spell-detail">
      <div className={`spell-detail-head${eye ? " with-eye" : ""}`}>
        {/* key : l'état « image en échec » ne doit pas passer d'un sort à l'autre */}
        <span className={`detail-icon${!details && spell.description ? " has-desc-tip" : ""}`} tabIndex={!details && spell.description ? 0 : undefined}>
          <SpellIcon key={spell.id} spell={spell} size={40} />
          {showUpdates && spellUpdated(spell) && <span className="update-dot" title="Mis à jour lors du dernier patch" />}
          {/* Détails masqués : la description s'affiche au survol de l'icône */}
          {!details && spell.description && <span className="desc-tip" role="tooltip">{spell.description}</span>}
        </span>
        <strong className="spell-detail-name">{spell.name}</strong>
        {eye}
        <div className="level-picker" role="group" aria-label="Niveau du sort">
          <span>Niveau</span>
          {spell.levels.map((l) => (
            <button
              key={l.id}
              type="button"
              aria-pressed={l.id === level?.id}
              className={playerLevel !== undefined && l.minPlayerLevel > playerLevel ? "above" : undefined}
              title={`Grade ${l.grade} — disponible au niveau ${l.minPlayerLevel}${playerLevel !== undefined && l.minPlayerLevel > playerLevel ? " (au-dessus du niveau de ton perso)" : ""}${showUpdates && l.changed ? ` — mis à jour le ${formatDate(l.updatedAt)}` : ""}`}
              onClick={() => onSelectLevel(l.id)}
            >
              {l.minPlayerLevel}
              {showUpdates && l.changed && <span className="update-dot small" aria-label="Mis à jour" />}
            </button>
          ))}
        </div>
      </div>

      {level && (
        <>
          {details && (
          <ul className="spell-info">
            {/* Icône après la valeur, comme sur DofusDB ; le mot « PA » revient si l'icône manque. */}
            <li>
              Coût <b>{level.apCost}</b> <GameIcon name="pa" fallback="PA" size={14} />
            </li>
            {level.range !== undefined && (
              <li>
                Portée <b>{level.minRange ?? 0} - {level.range}</b> <GameIcon name="po" fallback="" size={14} />
              </li>
            )}
            {/* Pas de coup critique possible (0 %) : ligne masquée */}
            {level.critChance > 0 && (
              <li>
                Critique <b>{level.critChance} %</b> <CritReal base={level.critChance} bonus={critBonus} />{" "}
                <GameIcon name="critique" fallback="" size={14} />
              </li>
            )}
            {castInfos(level).map((info) => (
              <li key={info.label}>
                {info.label}
                {info.value && <> : <b>{info.value}</b></>}
              </li>
            ))}
          </ul>
          )}
          {playerLevel !== undefined && level.minPlayerLevel > playerLevel && (
            <p className="hint level-warning">
              Ce grade demande le niveau {level.minPlayerLevel} : ton perso est niveau {playerLevel}.
            </p>
          )}
          {controls}
          {details && spell.description && <p className="spell-description">{spell.description}</p>}
          <EffectList title="Effets" lines={level.normal} entries={level.effects} computed={computed?.normal} playerLevel={playerLevel} maxHp={maxHp} hp={hp} showTotal={cumulative} spellId={spell.id} />
          <EffectList title="Effets critiques" lines={level.crit} entries={level.critEffects} computed={computed?.crit} playerLevel={playerLevel} maxHp={maxHp} hp={hp} showTotal={cumulative} spellId={spell.id} />
          {noDamage && !level.effects?.some((e) => e.type === "other" && hpEffectKind(e.text)) && (
            <p className="hint">Ce sort n'inflige pas de dégâts directs : rien à calculer.</p>
          )}
        </>
      )}
      {children}
    </div>
  );
}

/**
 * Liste d'effets dans l'ordre du jeu. Une ligne de dégâts est suivie de sa ligne calculée (couleur de l'élément) ;
 * les autres effets (bouclier, PA…) sont affichés en texte. Sans `entries` (ancien import, mode manuel) :
 * seulement les lignes de dégâts.
 */
export function EffectList({
  title,
  lines,
  entries,
  computed,
  playerLevel,
  maxHp,
  showTotal = false,
  spellId,
  hp,
}: {
  title: string;
  lines: DamageLine[];
  entries?: EffectEntry[];
  computed?: ComputedLine[] | null;
  playerLevel?: number; // pour convertir les boucliers « % du niveau » en points
  maxHp?: number; // pour convertir les soins « % des PV max » en points
  hp?: HpValues; // PV choisis sur les jauges (effets qui dépendent des PV)
  showTotal?: boolean; // true seulement si toutes les lignes de dégâts s'appliquent ensemble
  spellId?: number; // pour les zones propres à un sort (voir ZONE_OVERRIDES)
}) {
  const items: EffectEntry[] = entries ?? lines.map((_, index) => ({ type: "damage" as const, index }));
  if (items.length === 0) return null;
  const totals = computeTotals(lines, computed);
  return (
    <div className="effect-block">
      <h4>{title}</h4>
      <ul className="effect-list">
        {items.map((entry, i) => {
          if (entry.type === "other") {
            let text = entry.text;
            if (entry.chance > 0) text += ` (${entry.chance} % de chances)`;
            const shield = playerLevel !== undefined ? shieldAmount(entry.text, playerLevel) : null;
            const healPercent = maxHp !== undefined ? healPercentAmount(entry.text, maxHp) : null;
            const hpAmount = hp ? hpEffectAmount(entry.text, hp) : null;
            return (
              <li key={i}>
                <span className="effect-icon" aria-hidden="true">
                  <GameIcon name={effectIconName(entry.text) ?? ""} fallback="•" />
                </span>
                <div className="effect-text">
                  <span className="effect-other">
                    {/* Les balises <sprite> du jeu deviennent des icônes (le texte autour reste) */}
                    {splitSprites(text).map((part, k) =>
                      "icon" in part ? (
                        <span key={k} className="inline-icon">
                          <GameIcon name={part.icon} fallback="" size={16} />
                        </span>
                      ) : (
                        <span key={k}>{part.text}</span>
                      ),
                    )}
                    {shield && (
                      <b className="effect-shield" title={`Bouclier réel pour un perso niveau ${playerLevel}`}>
                        ({shield})
                      </b>
                    )}
                    {healPercent && (
                      <b className="effect-shield" title={`Soin réel pour ${maxHp} PV max`}>
                        ({healPercent})
                      </b>
                    )}
                    {hpAmount && (
                      <b className="effect-shield" title="Valeur réelle avec les PV choisis sur les jauges : % des PV seulement (les stats offensives ne comptent pas)">
                        ({hpAmount})
                      </b>
                    )}
                    <Duration turns={entry.duration} />
                  </span>
                </div>
                <Zone zone={entry.zone} spellId={spellId} />
              </li>
            );
          }
          const line = lines[entry.index];
          if (!line) return null;
          const result = computed?.[entry.index];
          return (
            <li key={i} className={showTotal && (line.duration > 0 || line.chance > 0) ? "secondary" : undefined}>
              <span className="effect-icon" aria-hidden="true">
                {line.kind === "heal" ? (
                  <GameIcon name="soin" fallback="💚" />
                ) : isVariableElement(line.element) ? (
                  <GameIcon name="multiElement" fallback={ELEMENT_ICONS[line.element]} />
                ) : (
                  <ElementIcon element={line.element} />
                )}
              </span>
              <div className="effect-text">
                <span>
                  {describeLine(line)}
                  <Duration turns={line.duration} />
                </span>
                {result && (
                  // Même formulation que la ligne de base, avec les valeurs calculées et l'élément résolu.
                  <span className={`effect-computed el-${result.element}`} title="Dégâts calculés avec ta fiche">
                    {describeLine({ ...line, element: result.element, min: result.min_damage, max: result.max_damage })}
                  </span>
                )}
                {result && line.kind === "steal" && <StealHeal result={result} />}
              </div>
              <Zone zone={entry.zone} spellId={spellId} />
            </li>
          );
        })}
        {showTotal &&
          !!computed &&
          showTotals(totals) &&
          totalRows(totals).map((row, k) => (
            <li key={row.key} className={`effect-total${k > 0 ? " follow" : ""}`}>
              <span className="effect-icon" aria-hidden="true">{row.icon}</span>
              <div className="effect-text">
                <span className={`effect-computed ${row.className}`}>{row.text}</span>
              </div>
            </li>
          ))}
      </ul>
    </div>
  );
}

/** Durée d'un effet, à la manière de DofusDB : « (2 ⏱) » avec l'icône des tours. */
function Duration({ turns }: { turns: number }) {
  if (turns <= 0) return null;
  return (
    <span className="effect-duration" title={`${turns} tour${turns > 1 ? "s" : ""}`}>
      ({turns} <GameIcon name="tours" fallback={turns > 1 ? "tours" : "tour"} size={14} />)
    </span>
  );
}

/** Zone de l'effet, à droite de la ligne : icône de forme + taille (rien pour le monocible). */
function Zone({ zone, spellId }: { zone?: EffectZone | null; spellId?: number }) {
  if (!zone) return null;
  const display = zoneDisplay(zone, spellId);
  return (
    <span className="effect-zone" title={display.label}>
      {display.icon ? (
        <GameIcon name={display.icon} fallback="◇" size={36} />
      ) : display.symbol ? (
        <span className="zone-symbol" aria-hidden="true">{display.symbol}</span>
      ) : (
        <span aria-hidden="true">?</span>
      )}
      {display.size !== null && <b>{display.size}</b>}
    </span>
  );
}

/**
 * Effets d'une arme sur deux colonnes : coup normal à gauche, coup critique à droite, ligne par ligne
 * (les lignes critiques d'une arme sont les mêmes que les normales, bonus critique ajouté).
 */
export function WeaponEffects({
  normal,
  crit,
  computed,
}: {
  normal: DamageLine[];
  crit: DamageLine[];
  computed?: ComputedEffects | null;
}) {
  if (normal.length === 0) return null;
  const cell = (line: DamageLine | undefined, result: ComputedLine | undefined) =>
    line ? (
      <div className="effect-text">
        <span>{describeLine(line)}</span>
        {result && (
          <span className={`effect-computed el-${result.element}`} title="Dégâts calculés avec ta fiche">
            {describeLine({ ...line, element: result.element, min: result.min_damage, max: result.max_damage })}
          </span>
        )}
        {result && line.kind === "steal" && <StealHeal result={result} />}
      </div>
    ) : (
      <div className="effect-text muted">—</div>
    );
  // Totaux alignés : une rangée par type (dommages, vol de vie, soins), normal à gauche, critique à droite
  const tNormal = computeTotals(normal, computed?.normal);
  const tCrit = computeTotals(crit, computed?.crit);
  const rowsNormal = computed && showTotals(tNormal) ? totalRows(tNormal) : [];
  const rowsCrit = computed?.crit && showTotals(tCrit) ? totalRows(tCrit) : [];
  const keys = (["damage", "steal", "heal"] as const).filter((k) => rowsNormal.some((r) => r.key === k) || rowsCrit.some((r) => r.key === k));
  const totalCell = (row: ReturnType<typeof totalRows>[number] | undefined) => (
    <div className="effect-text">{row && <span className={`effect-computed ${row.className}`}>{row.text}</span>}</div>
  );
  return (
    <div className="effect-block weapon-effects">
      <div className="weapon-effects-head">
        <span />
        <h4>Effets</h4>
        <h4>Effets critiques</h4>
      </div>
      <ul className="effect-list">
        {normal.map((line, i) => (
          <li key={i}>
            <span className="effect-icon" aria-hidden="true">
              {line.kind === "heal" ? <GameIcon name="soin" fallback="💚" /> : <ElementIcon element={line.element as ElementId} />}
            </span>
            {cell(line, computed?.normal[i])}
            {cell(crit[i], computed?.crit?.[i])}
          </li>
        ))}
        {keys.map((key, k) => {
          const left = rowsNormal.find((r) => r.key === key);
          const right = rowsCrit.find((r) => r.key === key);
          return (
            <li key={key} className={`effect-total${k > 0 ? " follow" : ""}`}>
              <span className="effect-icon" aria-hidden="true">{(left ?? right)!.icon}</span>
              {totalCell(left)}
              {totalCell(right)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Soin rendu par une ligne de vol de vie : 50 % des dégâts calculés, arrondi à l'inférieur (sans la stat Soins). */
function StealHeal({ result }: { result: ComputedLine }) {
  const min = Math.floor(result.min_damage / 2);
  const max = Math.floor(result.max_damage / 2);
  return (
    <span className="effect-computed el-heal steal-heal" title="Vol de vie : 50 % des dégâts infligés, arrondi à l'inférieur">
      {/* Icône dans la colonne des icônes (sous celle de l'élément) : le texte reste aligné sur celui des dégâts */}
      <span className="steal-heal-icon" aria-hidden="true">
        <GameIcon name="soin" fallback="💚" size={16} />
      </span>
      {min === max ? min : `${min} à ${max}`} PV soignés
    </span>
  );
}

/**
 * Taux de coup critique réel : celui du sort ou de l'arme + la Critique de l'équipement, sans plafond (105 % reste
 * 105 %). Entre parenthèses, en violet comme les autres valeurs réelles (boucliers, soins en %).
 */
export function CritReal({ base, bonus }: { base: number; bonus?: number }) {
  if (bonus === undefined || base <= 0) return null; // pas de stats d'équipement (saisie manuelle) ou pas de critique
  const real = Math.max(0, base + bonus);
  return (
    <b className="effect-shield crit-real" title={`Taux réel avec ta Critique (${bonus >= 0 ? "+" : ""}${bonus}) : ${base} + ${bonus}`}>
      ({real} %)
    </b>
  );
}

