// Page « Mes stuffs » : les stuffs rangés dans des dossiers (imbriquables), par glisser-déposer.
// Une carte = le paperdoll du stuff en miniature (objets et logo de classe, comme dans « Équipement »).
// Dans un dossier, la première case « retour » mène au dossier parent ; y déposer un stuff ou un dossier le fait
// remonter. Pendant un glisser, une corbeille apparaît à droite de l'écran : y déposer supprime (après confirmation).

import { DragEvent, useState } from "react";
import { SavedCharacter, SlotId, StuffFolder, characterLevel, folderPath } from "../character";
import { BREEDS, breedName, normalizeSearch } from "../spells";
import { ItemsIndex, SLOTS } from "../stuff";
import AssetIcon from "../components/AssetIcon";
import Modal from "../components/Modal";
import { FolderDraft, FolderGlyph, FolderModal } from "../components/Folders";

const LEFT_SLOTS: SlotId[] = ["amulette", "bouclier", "anneau1", "ceinture", "bottes"];
const RIGHT_SLOTS: SlotId[] = ["coiffe", "arme", "anneau2", "cape", "familier"];
const DOFUS_SLOTS: SlotId[] = ["dofus1", "dofus2", "dofus3", "dofus4", "dofus5", "dofus6"];
const DRAG_TYPE = "application/x-dofus-build"; // type des données glissées (« stuff:id » ou « folder:id »)

/** Élément en cours de glisser (connu dès le début du glisser, alors que les données ne sont lisibles qu'au dépôt). */
type Dragged = { kind: "stuff" | "folder"; id: string };

type Props = {
  characters: SavedCharacter[];
  folders: StuffFolder[];
  activeId: string | null;
  itemsIndex: ItemsIndex | null;
  currentFolderId: string | null; // dossier ouvert (null = racine)
  search: string; // recherche (en-tête) : non vide = résultats de tous les dossiers
  onNavigate: (folderId: string | null) => void;
  onOpenStuff: (id: string) => void;
  onMoveStuff: (id: string, folderId: string | null) => void;
  onMoveFolder: (id: string, parentId: string | null) => void;
  onDeleteStuff: (id: string) => void;
  onCreateFolder: (draft: FolderDraft, parentId: string | null) => void;
  onUpdateFolder: (id: string, draft: FolderDraft) => void;
  onDeleteFolder: (id: string) => void;
};

export default function StuffsPage(props: Props) {
  const { characters, folders, activeId, itemsIndex, currentFolderId, onNavigate, onOpenStuff } = props;
  const [editing, setEditing] = useState<StuffFolder | "new" | null>(null);
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [over, setOver] = useState<string | null>(null); // cible survolée pendant un glisser
  const [toDelete, setToDelete] = useState<Dragged | null>(null); // déposé sur la corbeille, en attente de confirmation

  const path = folderPath(folders, currentFolderId);
  const current = path[path.length - 1] ?? null;
  const parentId = current?.parentId ?? null;
  const parentName = parentId ? (folders.find((f) => f.id === parentId)?.name ?? "Mes stuffs") : "Mes stuffs";
  const subFolders = folders.filter((f) => f.parentId === (current?.id ?? null));
  // Recherche : chaque mot doit se retrouver dans le nom, la classe, le niveau, un objet ou une panoplie équipés
  const words = normalizeSearch(props.search).split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const stuffs = searching
    ? characters.filter((c) => {
        const text = normalizeSearch(searchText(c, itemsIndex));
        return words.every((w) => text.includes(w));
      })
    : characters.filter((c) => c.folderId === (current?.id ?? null));

  /** Un dossier ne peut pas aller dans lui-même ni dans un de ses sous-dossiers. */
  function canDropIn(target: string | null): boolean {
    if (!dragged) return false;
    if (dragged.kind === "stuff" || target === null) return true;
    return !folderPath(folders, target).some((f) => f.id === dragged.id);
  }

  function dragSource(item: Dragged) {
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.setData(DRAG_TYPE, `${item.kind}:${item.id}`);
        e.dataTransfer.effectAllowed = "move";
        setDragged(item);
      },
      onDragEnd: () => {
        setDragged(null);
        setOver(null);
      },
    };
  }

  /** Props d'une cible de dépôt : key identifie la cible (surbrillance), onDropItem reçoit l'élément déposé. */
  function dropTarget(key: string, accept: boolean, onDropItem: (item: Dragged) => void) {
    return {
      onDragOver: (e: DragEvent) => {
        if (!accept || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault(); // autorise le dépôt
        e.dataTransfer.dropEffect = "move";
        if (over !== key) setOver(key);
      },
      onDragLeave: () => setOver((o) => (o === key ? null : o)),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setOver(null);
        const [kind, id] = e.dataTransfer.getData(DRAG_TYPE).split(":");
        if ((kind === "stuff" || kind === "folder") && id) onDropItem({ kind, id });
        setDragged(null);
      },
    };
  }
  const overClass = (key: string) => (over === key ? " drop-over" : "");

  /** Cible « dossier » (dossier, case retour, fil d'Ariane) : l'élément déposé y est rangé. */
  const moveTarget = (key: string, folderId: string | null) =>
    dropTarget(key, canDropIn(folderId), (item) =>
      item.kind === "stuff" ? props.onMoveStuff(item.id, folderId) : item.id !== folderId && props.onMoveFolder(item.id, folderId),
    );

  const deleting = toDelete
    ? toDelete.kind === "stuff"
      ? characters.find((c) => c.id === toDelete.id)
      : folders.find((f) => f.id === toDelete.id)
    : undefined;

  return (
    <section className="panel stuffs-page">
      {searching ? (
      <div className="stuffs-head">
        <h2 className="stuffs-results">
          {stuffs.length} résultat{stuffs.length > 1 ? "s" : ""} pour « {props.search.trim()} »
        </h2>
      </div>
      ) : (
      <div className="stuffs-head">
        <nav className="stuffs-breadcrumb" aria-label="Emplacement">
          {[null, ...path].map((f, i) => {
            const id = f?.id ?? null;
            const key = `crumb-${id ?? "root"}`;
            return (
              <span key={id ?? "root"} className="crumb-wrap">
                {i > 0 && <span className="crumb-sep">/</span>}
                <button type="button" className={`crumb${i === path.length ? " current" : ""}${overClass(key)}`} onClick={() => onNavigate(id)} {...moveTarget(key, id)}>
                  {f ? f.name || "Sans nom" : "Mes stuffs"}
                </button>
              </span>
            );
          })}
        </nav>
        <button type="button" className="bar-btn" onClick={() => setEditing("new")}>+ Nouveau dossier</button>
      </div>
      )}

      {/* Dossiers sur une rangée, puis les cartes dans une grille (au moins 4 par ligne sur un écran de 1280 px) */}
      {!searching && (
      <div className="stuffs-folders">
        {current && (
          <button
            type="button"
            className={`folder-tile back${overClass("back")}`}
            onClick={() => onNavigate(parentId)}
            title={`Revenir à ${parentName} (dépose un stuff ou un dossier ici pour l'y remonter)`}
            {...moveTarget("back", parentId)}
          >
            <span className="folder-back-glyph">
              <FolderGlyph color="#3a4458" icons={[]} size={96} />
              <span className="folder-back-arrow" aria-hidden="true">↩</span>
            </span>
            <span className="folder-name">{parentName}</span>
          </button>
        )}
        {subFolders.map((f) => {
          const key = `folder-${f.id}`;
          const count = characters.filter((c) => c.folderId === f.id).length;
          return (
            <div
              key={f.id}
              className={`folder-tile${overClass(key)}${dragged?.id === f.id ? " dragging" : ""}`}
              {...dragSource({ kind: "folder", id: f.id })}
              {...moveTarget(key, f.id)}
            >
              <button type="button" className="folder-open" onClick={() => onNavigate(f.id)} title={`Ouvrir ${f.name || "le dossier"} (glisser pour le déplacer)`}>
                <FolderGlyph color={f.color} icons={f.icons} size={96} />
                <span className="folder-name">{f.name || "Sans nom"}</span>
                <span className="folder-count">{count} stuff{count > 1 ? "s" : ""}</span>
              </button>
              <button type="button" className="folder-edit" title="Modifier le dossier" aria-label={`Modifier ${f.name}`} onClick={() => setEditing(f)}>
                ✎
              </button>
            </div>
          );
        })}
      </div>
      )}
      <div className="stuffs-cards">
        {stuffs.map((c) => (
          <StuffCard
            key={c.id}
            character={c}
            active={c.id === activeId}
            dragging={dragged?.id === c.id}
            index={itemsIndex}
            onOpen={() => onOpenStuff(c.id)}
            // Résultats de recherche : on indique le dossier de chaque stuff
            location={searching ? folderPath(folders, c.folderId).map((f) => f.name || "Sans nom").join(" / ") || "Mes stuffs" : undefined}
            drag={dragSource({ kind: "stuff", id: c.id })}
          />
        ))}
      </div>
      {searching && stuffs.length === 0 && <p className="hint stuffs-empty">Aucun stuff ne correspond à cette recherche.</p>}
      {!searching && subFolders.length === 0 && stuffs.length === 0 && (
        <p className="hint stuffs-empty">
          {current ? "Ce dossier est vide : glisse un stuff sur la case de retour ou sur un dossier pour le déplacer." : "Aucun stuff pour l'instant."}
        </p>
      )}

      {/* Corbeille : visible seulement pendant un glisser, fixe à droite de l'écran (même si la page défile) */}
      {dragged && (
        <div
          className={`stuffs-trash${overClass("trash")}`}
          title="Déposer ici pour supprimer"
          {...dropTarget("trash", true, (item) => setToDelete(item))}
        >
          <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true">
            <path d="M9 3h6l1 2h4v2H4V5h4l1-2Z" fill="currentColor" />
            <path d="M6 8h12l-1 12.2A2 2 0 0 1 15 22H9a2 2 0 0 1-2-1.8L6 8Zm4 3v8h1.6v-8H10Zm3.4 0v8H15v-8h-1.6Z" fill="currentColor" />
          </svg>
          <span>Supprimer</span>
        </div>
      )}

      {toDelete && deleting && (
        <Modal title={toDelete.kind === "stuff" ? "Supprimer le stuff" : "Supprimer le dossier"} onClose={() => setToDelete(null)}>
          <p className="confirm-text">
            {toDelete.kind === "stuff" ? (
              <>Supprimer définitivement le stuff <b>{(deleting as SavedCharacter).nom.trim() || "Sans nom"}</b> ?</>
            ) : (
              <>
                Supprimer le dossier <b>{(deleting as StuffFolder).name || "Sans nom"}</b> ? Les stuffs et dossiers qu'il contient ne sont pas
                supprimés : ils remontent d'un niveau.
              </>
            )}
          </p>
          <div className="new-character-actions">
            <button type="button" className="bar-btn" onClick={() => setToDelete(null)}>Annuler</button>
            <button
              type="button"
              className="bar-btn danger"
              autoFocus
              onClick={() => {
                if (toDelete.kind === "stuff") props.onDeleteStuff(toDelete.id);
                else props.onDeleteFolder(toDelete.id);
                setToDelete(null);
              }}
            >
              Supprimer
            </button>
          </div>
        </Modal>
      )}

      {editing && (
        <FolderModal
          folder={editing === "new" ? null : editing}
          onSave={(draft) => (editing === "new" ? props.onCreateFolder(draft, current?.id ?? null) : props.onUpdateFolder(editing.id, draft))}
          onDelete={editing === "new" ? undefined : () => props.onDeleteFolder(editing.id)}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

/** Texte dans lequel la recherche cherche : nom, classe, niveau, objets équipés et leurs panoplies. */
function searchText(c: SavedCharacter, index: ItemsIndex | null): string {
  const parts = [c.nom, breedName(c.breed), `niveau ${characterLevel(c)}`];
  for (const equipped of Object.values(c.stuff)) {
    const item = equipped ? index?.items.get(equipped.itemId) : undefined;
    if (!item) continue;
    parts.push(item.name);
    const set = item.setId ? index?.sets.get(item.setId) : undefined;
    if (set) parts.push(set.name);
  }
  return parts.join(" | ");
}

/** Carte d'un stuff : nom, classe et niveau, paperdoll en miniature. Glissable vers un dossier ou la corbeille. */
function StuffCard({
  character,
  active,
  dragging,
  index,
  onOpen,
  drag,
  location,
}: {
  character: SavedCharacter;
  active: boolean;
  dragging: boolean;
  index: ItemsIndex | null;
  onOpen: () => void;
  drag: { draggable: boolean; onDragStart: (e: DragEvent) => void; onDragEnd: () => void };
  location?: string; // dossier du stuff (affiché dans les résultats de recherche)
}) {
  const breed = BREEDS.find((b) => b.id === character.breed);
  const tile = (slotId: SlotId) => {
    const equipped = character.stuff[slotId];
    const item = equipped ? index?.items.get(equipped.itemId) : undefined;
    const label = SLOTS.find((s) => s.id === slotId)?.label ?? slotId;
    return (
      <span key={slotId} className={`slot-tile mini${item ? "" : " empty"}`} title={item ? `${label} : ${item.name}` : label}>
        {item && <AssetIcon path={item.icon} name={item.name} size={40} />}
      </span>
    );
  };
  return (
    <button
      type="button"
      className={`stuff-card${active ? " active" : ""}${dragging ? " dragging" : ""}`}
      {...drag}
      onClick={onOpen}
      title="Ouvrir ce stuff (glisser pour le ranger dans un dossier ou le supprimer)"
    >
      <span className="stuff-card-head">
        <b>{character.nom.trim() || "Sans nom"}</b>
        <span className="hint">
          {breedName(character.breed)} · niveau {characterLevel(character)}
        </span>
        {location && <span className="stuff-card-location">📁 {location}</span>}
      </span>
      <span className="paperdoll mini">
        <span className="paperdoll-col">{LEFT_SLOTS.map(tile)}</span>
        <span className="paperdoll-center">
          <AssetIcon path={breed?.icon ?? null} name={breedName(character.breed)} size={88} />
        </span>
        <span className="paperdoll-col">{RIGHT_SLOTS.map(tile)}</span>
        <span className="paperdoll-dofus">{DOFUS_SLOTS.map(tile)}</span>
      </span>
    </button>
  );
}
