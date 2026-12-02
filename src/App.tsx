import { useEffect, useMemo, useState } from "react";
import { Character, Roster, STAT_LABELS, characterLevel, createCharacter, loadRoster, saveRoster } from "./character";
import { activeBoostValues, baseBonusFor, bonusOptions, lineageBoostValues, weaponMastery } from "./bonus";
import { CHAR, ItemsData, ItemsIndex, calcStats, computeStats, indexItems } from "./stuff";
import CharacterBar from "./components/CharacterBar";
import CharacterSheet from "./pages/CharacterSheet";
import { ActiveBonusModal } from "./pages/StuffSheet";
import DamageCalculator from "./pages/DamageCalculator";
import { SpellSet, forgetSpellSets, loadSpellSet } from "./spells";
import { onDataChanged, readDataFile } from "./dataStore";
import { runDataUpdate } from "./dataUpdate";
import DataUpdateBadge from "./components/DataUpdateBadge";
import AppUpdateToast from "./components/AppUpdateToast";
import { checkAppUpdate } from "./appUpdate";

type Page = "calcul" | "fiche";

export default function App() {
  const [page, setPage] = useState<Page>("calcul");
  const [calcBonusOpen, setCalcBonusOpen] = useState(false); // modale « Bonus actifs » ouverte depuis la page Calcul
  // Toute la liste des persos vit ici : une seule source de vérité, sauvegardée à un seul endroit.
  const [roster, setRoster] = useState<Roster>(loadRoster);

  useEffect(() => {
    saveRoster(roster);
  }, [roster]);

  // Données mises à jour pendant que l'app tourne : on relit objets et sorts (sans redémarrer).
  const [dataVersion, setDataVersion] = useState(0);
  useEffect(
    () =>
      onDataChanged(() => {
        forgetSpellSets();
        setDataVersion((v) => v + 1);
      }),
    [],
  );

  // Mise à jour des données au lancement, en arrière-plan (dans l'application seulement)
  useEffect(() => {
    void runDataUpdate();
    void checkAppUpdate(); // nouvelle version de l'app (app compilée seulement)
  }, []);

  // Équipements : gros fichier, lu après l'affichage (fichier de données, plus compilé avec le code).
  const [itemsIndex, setItemsIndex] = useState<ItemsIndex | null>(null);
  const [itemsState, setItemsState] = useState<"loading" | "ready" | "empty" | "error">("loading");
  useEffect(() => {
    readDataFile<ItemsData>("items.json")
      .then((data) => {
        if (data && data.items.length > 0) {
          setItemsIndex(indexItems(data));
          setItemsState("ready");
        } else {
          setItemsState("empty");
        }
      })
      .catch(() => setItemsState("error"));
  }, [dataVersion]);

  // loadRoster garantit au moins un perso et un activeId valide.
  const character = roster.characters.find((c) => c.id === roster.activeId) ?? roster.characters[0];

  // Sorts de la classe du perso (+ sorts communs), chargés quand la classe change.
  const [spellSet, setSpellSet] = useState<SpellSet | null>(null);
  const [spellError, setSpellError] = useState(false);
  useEffect(() => {
    let stale = false; // un changement de classe plus récent ignore la réponse de celui-ci
    setSpellError(false);
    loadSpellSet(character.breed)
      .then((set) => !stale && setSpellSet(set))
      .catch(() => !stale && setSpellError(true));
    return () => {
      stale = true;
    };
  }, [character.breed, dataVersion]);
  const currentSpellSet = spellSet?.breed === character.breed ? spellSet : null;

  // Mode stuff : totaux calculés (points, parchemins, équipement, panoplies) envoyés tels quels à la page Calcul.
  // Bonus actifs : proposés d'après l'équipement, la classe et le niveau ; ceux cochés s'ajoutent aux totaux.
  const bonusList = useMemo(
    () => bonusOptions(character, itemsIndex, currentSpellSet, characterLevel(character)),
    [character, itemsIndex, currentSpellSet],
  );
  const classPassives = currentSpellSet?.latest.passives ?? [];
  const stats = useMemo(
    () =>
      computeStats(character, itemsIndex, [
        ...activeBoostValues(bonusList, character.activeBonuses),
        ...lineageBoostValues(classPassives, character.lineage),
      ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [character, itemsIndex, bonusList, currentSpellSet],
  );
  const derived = useMemo(() => calcStats(stats), [stats]);
  const calcCharacter = useMemo<Character>(
    () => (character.mode === "stuff" ? { ...character, ...derived.stats } : character),
    [character, derived],
  );

  function patchCharacter(patch: Partial<Character>) {
    setRoster((prev) => ({
      ...prev,
      characters: prev.characters.map((c) => (c.id === prev.activeId ? { ...c, ...patch } : c)),
    }));
  }

  function updateCharacter(key: "nom" | "niveau" | keyof typeof STAT_LABELS, value: string) {
    patchCharacter({ [key]: value } as Partial<Character>);
  }

  function selectCharacter(id: string) {
    setRoster((prev) => ({ ...prev, activeId: id }));
  }

  function addCharacter() {
    const created = createCharacter();
    setRoster((prev) => ({ activeId: created.id, characters: [...prev.characters, created] }));
    setPage("fiche"); // Un nouveau perso est vide : on ouvre directement sa fiche.
  }

  function deleteCharacter(id: string) {
    setRoster((prev) => {
      const remaining = prev.characters.filter((c) => c.id !== id);
      // On garde toujours au moins un perso pour que l'app ait une fiche active.
      const characters = remaining.length > 0 ? remaining : [createCharacter()];
      const activeId = characters.some((c) => c.id === prev.activeId) ? prev.activeId : characters[0].id;
      return { activeId, characters };
    });
  }

  return (
    <main className="app-shell">
      <div className="toast-stack">
        <AppUpdateToast />
        <DataUpdateBadge />
      </div>
      {/* En-tête compact sur une ligne : titre à gauche, perso et onglets à droite. */}
      <header className="topbar">
        <div className="brand">
          <h1>Dofus Build</h1>
          <p>Choisis ton perso, puis calcule tes sorts.</p>
        </div>
        <div className="topbar-controls">
          <CharacterBar
            characters={roster.characters}
            activeId={character.id}
            onSelect={selectCharacter}
            onCreate={addCharacter}
            onDelete={deleteCharacter}
          />
          <nav className="tabs" role="tablist">
            <button role="tab" aria-selected={page === "calcul"} onClick={() => setPage("calcul")}>Calcul</button>
            <button role="tab" aria-selected={page === "fiche"} onClick={() => setPage("fiche")}>Fiche perso</button>
          </nav>
        </div>
      </header>

      {/* Zone des pages : prend toute la hauteur restante. Les deux pages restent montées
          (on cache juste l'inactive), sinon la page Calcul perdrait le sort sélectionné. */}
      <div className="page-area">
        <div hidden={page !== "calcul"} className="page">
          {currentSpellSet ? (
          <DamageCalculator
            // Nouvelle classe : on repart d'un calculateur neuf (sort sélectionné, grade, mode)
            key={character.breed}
            spellSet={currentSpellSet}
            character={calcCharacter}
            onEditCharacter={() => setPage("fiche")}
            // PV max connus seulement en mode stuff (la fiche manuelle n'a pas de champ PV)
            maxHp={character.mode === "stuff" ? stats.totals.get(CHAR.PV) : undefined}
            enemyDamageTaken={character.mode === "stuff" ? stats.enemyDamageTaken : 0}
            weapon={character.mode === "stuff" && character.stuff.arme ? itemsIndex?.items.get(character.stuff.arme.itemId) : undefined}
            equippedWeapon={character.mode === "stuff" ? character.stuff.arme : undefined}
            onWeaponFmChange={(kind, fm) => {
              const arme = character.stuff.arme;
              if (arme) patchCharacter({ stuff: { ...character.stuff, arme: { ...arme, [kind]: fm } } });
            }}
            mastery={weaponMastery(currentSpellSet, characterLevel(character))}
            baseBonus={(spellId) => baseBonusFor(bonusList, character.activeBonuses, spellId)}
            activeBonusCount={character.activeBonuses.filter((b) => "custom" in b || bonusList.some((o) => o.key === b.key)).length}
            onOpenBonuses={() => setCalcBonusOpen(true)}
            critBonus={character.mode === "stuff" ? stats.totals.get(CHAR.CRITIQUE) ?? 0 : undefined}
            masteryMode={character.weaponMastery}
            onMasteryChange={(weaponMastery) => patchCharacter({ weaponMastery })}
          />
          ) : (
            <p className="hint page-loading">{spellError ? "Impossible de charger les sorts de cette classe." : "Chargement des sorts…"}</p>
          )}
          {calcBonusOpen && (
            <ActiveBonusModal
              character={character}
              index={itemsIndex}
              bonusList={bonusList}
              onPatch={patchCharacter}
              onClose={() => setCalcBonusOpen(false)}
            />
          )}
        </div>
        {/* La fiche en mode stuff utilise toute la largeur ; en saisie manuelle elle reste centrée. */}
        <div hidden={page !== "fiche"} className={`page${character.mode === "manuel" ? " narrow-page" : ""}`}>
          <CharacterSheet
            character={character}
            onChange={updateCharacter}
            onPatch={patchCharacter}
            itemsIndex={itemsIndex}
            itemsState={itemsState}
            bonusList={bonusList}
            classPassives={classPassives}
            stats={stats}
            clamped={derived.clamped.map((k) => STAT_LABELS[k])}
          />
        </div>
      </div>

      <footer>Calcul simplifié — résistances, critiques et bonus conditionnels non pris en compte.</footer>
    </main>
  );
}
