import { useEffect, useMemo, useState } from "react";
import { Character, PLACEHOLDER_CHARACTER, Roster, STAT_LABELS, characterLevel, createCharacter, createFolder, folderPath, loadRoster, saveRoster } from "./character";
import { activeBoostValues, baseBonusFor, bonusOptions, lineageBoostValues, weaponMastery } from "./bonus";
import { CHAR, ItemsData, ItemsIndex, calcStats, computeStats, indexItems } from "./stuff";
import CharacterBar from "./components/CharacterBar";
import { NewCharacterModal, type NewStuffFolder } from "./components/BreedModal";
import type { FolderDraft } from "./components/Folders";
import StuffsPage from "./pages/StuffsPage";
import CharacterSheet from "./pages/CharacterSheet";
import { ActiveBonusModal } from "./pages/StuffSheet";
import DamageCalculator from "./pages/DamageCalculator";
import { SpellSet, forgetSpellSets, loadSpellSet } from "./spells";
import { onDataChanged, readDataFile } from "./dataStore";
import { runDataUpdate } from "./dataUpdate";
import DataUpdateBadge from "./components/DataUpdateBadge";
import AppUpdateToast from "./components/AppUpdateToast";
import AlwaysOnTopButton from "./components/AlwaysOnTopButton";
import CompactHeader from "./components/CompactHeader";
import TitleBar from "./components/TitleBar";
import { COMPACT_QUERY, useMediaQuery } from "./useMediaQuery";
import { checkAppUpdate } from "./appUpdate";

type Page = "calcul" | "fiche" | "stuffs";

export default function App() {
  // Fiche perso au lancement : les dégâts n'ont d'intérêt qu'une fois le stuff préparé.
  const [page, setPage] = useState<Page>("fiche");
  const compact = useMediaQuery(COMPACT_QUERY); // format réduit : en-tête avec menu burger
  const [newCharacterOpen, setNewCharacterOpen] = useState(false); // modale « Nouveau » (nom + classe)
  const [stuffsFolderId, setStuffsFolderId] = useState<string | null>(null); // dossier ouvert dans « Mes stuffs »
  const [stuffSearch, setStuffSearch] = useState(""); // recherche de stuffs (en-tête, sur « Mes stuffs »)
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

  // Aucun stuff (premier lancement ou tous supprimés) : on affiche une fiche vide (Féca), grisée et non modifiable.
  const activeCharacter = roster.characters.find((c) => c.id === roster.activeId) ?? null;
  const noCharacter = activeCharacter === null;
  const character = activeCharacter ?? PLACEHOLDER_CHARACTER;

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
    if (noCharacter) return; // fiche d'attente : rien à enregistrer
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

  function addCharacter(nom: string, breed: number, folder: NewStuffFolder) {
    // Nouveau dossier demandé dans la modale : créé dans le dossier ouvert de « Mes stuffs »
    const newFolder = "newName" in folder ? createFolder(folder.newName, stuffsFolderId) : null;
    const created = createCharacter(nom, breed, newFolder ? newFolder.id : "id" in folder ? folder.id : null);
    setRoster((prev) => ({
      ...prev,
      activeId: created.id,
      characters: [...prev.characters, created],
      folders: newFolder ? [...prev.folders, newFolder] : prev.folders,
    }));
    setPage("fiche"); // Un nouveau perso est vide : on ouvre directement sa fiche.
  }

  // --- Dossiers de « Mes stuffs » ---
  function moveStuff(id: string, folderId: string | null) {
    setRoster((prev) => ({ ...prev, characters: prev.characters.map((c) => (c.id === id ? { ...c, folderId } : c)) }));
  }
  /** Déplace un dossier (avec son contenu) ; refusé s'il irait dans lui-même ou un de ses sous-dossiers. */
  function moveFolder(id: string, parentId: string | null) {
    setRoster((prev) => {
      if (parentId && folderPath(prev.folders, parentId).some((f) => f.id === id)) return prev;
      return { ...prev, folders: prev.folders.map((f) => (f.id === id ? { ...f, parentId } : f)) };
    });
  }
  function addFolder(draft: FolderDraft, parentId: string | null) {
    setRoster((prev) => ({ ...prev, folders: [...prev.folders, { ...createFolder(draft.name, parentId), color: draft.color, icons: draft.icons }] }));
  }
  function updateFolder(id: string, draft: FolderDraft) {
    setRoster((prev) => ({ ...prev, folders: prev.folders.map((f) => (f.id === id ? { ...f, ...draft } : f)) }));
  }
  /** Suppression d'un dossier : ses stuffs et sous-dossiers remontent dans son dossier parent. */
  function deleteFolder(id: string) {
    const parentId = roster.folders.find((f) => f.id === id)?.parentId ?? null;
    setRoster((prev) => ({
      ...prev,
      folders: prev.folders.filter((f) => f.id !== id).map((f) => (f.parentId === id ? { ...f, parentId } : f)),
      characters: prev.characters.map((c) => (c.folderId === id ? { ...c, folderId: parentId } : c)),
    }));
    if (stuffsFolderId === id) setStuffsFolderId(parentId);
  }

  function deleteCharacter(id: string) {
    setRoster((prev) => {
      const characters = prev.characters.filter((c) => c.id !== id);
      // Plus aucun stuff : activeId null, l'app passe en fiche d'attente grisée.
      const activeId = characters.some((c) => c.id === prev.activeId) ? prev.activeId : (characters[0]?.id ?? null);
      return { ...prev, activeId, characters };
    });
    if (roster.characters.every((c) => c.id === id)) setPage("fiche"); // dernier stuff supprimé : retour à la fiche
  }

  return (
    <main className="app-shell">
      <TitleBar />
      <div className="toast-stack">
        <AppUpdateToast />
        <DataUpdateBadge />
      </div>
      {/* En-tête compact sur une ligne : titre à gauche, perso et onglets à droite. */}
      {compact ? (
        <CompactHeader
          characters={roster.characters}
          activeId={activeCharacter?.id ?? null}
          page={page}
          onPage={setPage}
          onCreate={() => setNewCharacterOpen(true)}
          onDelete={deleteCharacter}
          search={stuffSearch}
          onSearch={setStuffSearch}
        />
      ) : (
      <header className="topbar">
        <div className="brand">
          <h1>Dofus Build</h1>
          <p>Choisis ton perso, puis calcule tes sorts.</p>
        </div>
        <div className="topbar-controls">
          <CharacterBar
            characters={roster.characters}
            activeId={activeCharacter?.id ?? null}
            onOpenStuffs={() => setPage("stuffs")}
            stuffsOpen={page === "stuffs"}
            search={stuffSearch}
            onSearch={setStuffSearch}
            onCreate={() => setNewCharacterOpen(true)}
            onDelete={deleteCharacter}
          />
          <nav className="tabs" role="tablist">
            <button role="tab" aria-selected={page === "calcul"} disabled={noCharacter} onClick={() => setPage("calcul")}>Dégâts</button>
            <button role="tab" aria-selected={page === "fiche"} disabled={noCharacter} onClick={() => setPage("fiche")}>Fiche perso</button>
          </nav>
          <AlwaysOnTopButton />
        </div>
      </header>
      )}

      {/* Zone des pages : prend toute la hauteur restante. Les deux pages restent montées
          (on cache juste l'inactive), sinon la page Calcul perdrait le sort sélectionné. */}
      {noCharacter && (
        <p className="no-character-hint">
          Aucun stuff enregistré. Clique sur <strong>+ Nouveau</strong> pour en créer un.
        </p>
      )}
      {/* Sans stuff, les pages sont grisées et inertes (ni clic, ni clavier, ni focus) */}
      <div className={`page-area${noCharacter ? " locked" : ""}`} {...(noCharacter ? { inert: "" } : {})}>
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
        <div hidden={page !== "stuffs"} className="page">
          <StuffsPage
            characters={roster.characters}
            folders={roster.folders}
            activeId={activeCharacter?.id ?? null}
            itemsIndex={itemsIndex}
            currentFolderId={stuffsFolderId}
            search={stuffSearch}
            onNavigate={setStuffsFolderId}
            onOpenStuff={(id) => {
              selectCharacter(id);
              setPage("fiche");
            }}
            onMoveStuff={moveStuff}
            onMoveFolder={moveFolder}
            onDeleteStuff={deleteCharacter}
            onCreateFolder={addFolder}
            onUpdateFolder={updateFolder}
            onDeleteFolder={deleteFolder}
          />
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

      {newCharacterOpen && <NewCharacterModal folders={roster.folders} defaultFolderId={stuffsFolderId} onCreate={addCharacter} onClose={() => setNewCharacterOpen(false)} />}

      <footer>Calcul simplifié — résistances, critiques et bonus conditionnels non pris en compte.</footer>
    </main>
  );
}
