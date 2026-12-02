import { useEffect, useState } from "react";
import { SavedCharacter } from "../character";

type Props = {
  characters: SavedCharacter[];
  activeId: string;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
};

export default function CharacterBar({ characters, activeId, onSelect, onCreate, onDelete }: Props) {
  // Suppression en deux clics : le premier arme le bouton, le second confirme.
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Si on change de perso, on annule une confirmation en attente.
  useEffect(() => setConfirmDelete(false), [activeId]);

  const active = characters.find((c) => c.id === activeId);

  return (
    <div className="character-bar">
      <select
        aria-label="Personnage"
        value={activeId}
        onChange={(event) => onSelect(event.target.value)}
      >
        {characters.map((c, index) => (
          <option key={c.id} value={c.id}>
            {c.nom.trim() || `Perso sans nom ${index + 1}`}
          </option>
        ))}
      </select>
      <button type="button" className="bar-btn" onClick={onCreate}>+ Nouveau</button>
      {confirmDelete ? (
        <>
          <button type="button" className="bar-btn danger" onClick={() => onDelete(activeId)}>
            Confirmer la suppression{active?.nom.trim() ? ` de ${active.nom.trim()}` : ""}
          </button>
          <button type="button" className="bar-btn" onClick={() => setConfirmDelete(false)}>Annuler</button>
        </>
      ) : (
        <button type="button" className="bar-btn" onClick={() => setConfirmDelete(true)}>Supprimer</button>
      )}
    </div>
  );
}
