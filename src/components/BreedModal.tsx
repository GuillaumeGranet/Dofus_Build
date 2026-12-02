import AssetIcon from "./AssetIcon";
import Modal from "./Modal";
import { BREEDS } from "../spells";

/** Modale de choix de classe : le logo de chaque classe, nom au survol. Ouverte par le logo de classe de l'équipement. */
export function BreedModal({ breed, onSelect, onClose }: { breed: number; onSelect: (breed: number) => void; onClose: () => void }) {
  // Ordre de la modale : numéro de classe (calculé ici : le catalogue est lu au lancement, après le chargement du module)
  const BREEDS_BY_ID = [...BREEDS].sort((a, b) => a.id - b.id);
  return (
    <Modal title="Choisir une classe" onClose={onClose}>
      <div className="breed-grid" role="listbox" aria-label="Classes">
        {BREEDS_BY_ID.map((b) => (
          <button
            key={b.id}
            type="button"
            role="option"
            aria-selected={b.id === breed}
            aria-label={b.name}
            data-name={b.name} // infobulle immédiate en CSS (le title natif met ~1 s à apparaître)
            className={`breed-tile${b.id === breed ? " selected" : ""}`}
            onClick={() => {
              onSelect(b.id);
              onClose();
            }}
          >
            <AssetIcon path={b.icon} name={b.name} size={56} />
          </button>
        ))}
      </div>
    </Modal>
  );
}
