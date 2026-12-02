import { useEffect, useState } from "react";
import { SavedCharacter } from "../character";
import { MiniFolder } from "./Folders";

type Props = {
  characters: SavedCharacter[];
  activeId: string | null; // null : aucun stuff enregistré
  onOpenStuffs: () => void; // page « Mes stuffs » (choix du stuff)
  stuffsOpen: boolean; // sur « Mes stuffs », le bouton devient la recherche de stuffs
  search: string;
  onSearch: (query: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
};

export default function CharacterBar({ characters, activeId, onOpenStuffs, stuffsOpen, search, onSearch, onCreate, onDelete }: Props) {
  // Suppression en deux clics : le premier arme le bouton, le second confirme.
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Si on change de perso, on annule une confirmation en attente.
  useEffect(() => setConfirmDelete(false), [activeId]);

  const activeIndex = characters.findIndex((c) => c.id === activeId);
  const active = characters[activeIndex];
  const empty = !active; // aucun stuff : seule la création reste possible

  return (
    <div className="character-bar">
      {/* Nom du stuff actif ; le dossier violet mène à « Mes stuffs », où l'on choisit un autre stuff.
          Sur « Mes stuffs », ce bouton ne servirait à rien : il laisse la place à la recherche de stuffs. */}
      {stuffsOpen && !empty ? (
        <input
          type="search"
          className="stuff-search"
          autoFocus
          value={search}
          placeholder="Rechercher : nom, classe, niveau, objet, panoplie…"
          aria-label="Rechercher un stuff"
          onChange={(e) => onSearch(e.target.value)}
        />
      ) : (
      <button
        type="button"
        className={`stuff-picker${stuffsOpen ? " open" : ""}`}
        disabled={empty}
        onClick={onOpenStuffs}
        title="Mes stuffs : choisir ou ranger un stuff"
      >
        <span className="stuff-picker-name">{empty ? "Aucun stuff" : active.nom.trim() || `Perso sans nom ${activeIndex + 1}`}</span>
        <MiniFolder size={22} />
      </button>
      )}
      <button type="button" className={`bar-btn${empty ? " highlight" : ""}`} onClick={onCreate} title="Nouveau stuff" aria-label="Nouveau stuff">
        +<span className="btn-label"> Nouveau</span>
      </button>
      {confirmDelete && active ? (
        <>
          <button type="button" className="bar-btn danger" onClick={() => onDelete(active.id)}>
            Confirmer la suppression{active.nom.trim() ? ` de ${active.nom.trim()}` : ""}
          </button>
          <button type="button" className="bar-btn" onClick={() => setConfirmDelete(false)}>Annuler</button>
        </>
      ) : (
        <button type="button" className="bar-btn" disabled={empty} onClick={() => setConfirmDelete(true)} title="Supprimer ce stuff" aria-label="Supprimer ce stuff">
          {/* Fenêtre très étroite : seule l'icône de corbeille reste (texte masqué en CSS) */}
          <svg className="btn-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 5h12l-1 12.2A2 2 0 0 1 15 22H9a2 2 0 0 1-2-1.8L6 8Z" fill="currentColor" />
          </svg>
          <span className="btn-label">Supprimer</span>
        </button>
      )}
    </div>
  );
}
