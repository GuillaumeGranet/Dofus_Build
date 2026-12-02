import { FormEvent, useState } from "react";
import AssetIcon from "./AssetIcon";
import Modal from "./Modal";
import { BREEDS } from "../spells";

/** Grille des classes (logo, nom au survol), 5 par ligne, triées par numéro de classe. */
export function BreedGrid({ selected, onSelect }: { selected: number | null; onSelect: (breed: number) => void }) {
  // Ordre : numéro de classe (calculé ici : le catalogue est lu au lancement, après le chargement du module)
  const breeds = [...BREEDS].sort((a, b) => a.id - b.id);
  return (
    <div className="breed-grid" role="listbox" aria-label="Classes">
      {breeds.map((b) => (
        <button
          key={b.id}
          type="button"
          role="option"
          aria-selected={b.id === selected}
          aria-label={b.name}
          data-name={b.name} // infobulle immédiate en CSS (le title natif met ~1 s à apparaître)
          className={`breed-tile${b.id === selected ? " selected" : ""}`}
          onClick={() => onSelect(b.id)}
        >
          <AssetIcon path={b.icon} name={b.name} size={56} />
        </button>
      ))}
    </div>
  );
}

/** Modale de choix de classe, ouverte par le logo de classe de l'équipement. */
export function BreedModal({ breed, onSelect, onClose }: { breed: number; onSelect: (breed: number) => void; onClose: () => void }) {
  return (
    <Modal title="Choisir une classe" onClose={onClose}>
      <BreedGrid
        selected={breed}
        onSelect={(id) => {
          onSelect(id);
          onClose();
        }}
      />
    </Modal>
  );
}

/** Modale « Nouveau » : nom du stuff et classe, obligatoires tous les deux, avant de créer le perso. */
export function NewCharacterModal({ onCreate, onClose }: { onCreate: (nom: string, breed: number) => void; onClose: () => void }) {
  const [nom, setNom] = useState("");
  const [breed, setBreed] = useState<number | null>(null);
  const ready = nom.trim() !== "" && breed !== null;
  const breedName = BREEDS.find((b) => b.id === breed)?.name;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || breed === null) return;
    onCreate(nom.trim(), breed);
    onClose();
  }

  return (
    <Modal title="Nouveau stuff" onClose={onClose}>
      <form className="new-character" onSubmit={submit}>
        <label className="field">
          <span>Nom du stuff</span>
          <input autoFocus value={nom} maxLength={60} placeholder="Ex. Iop Terre PvM" onChange={(e) => setNom(e.target.value)} />
        </label>
        <div className="field">
          <span>Classe{breedName ? ` : ${breedName}` : ""}</span>
          <BreedGrid selected={breed} onSelect={setBreed} />
        </div>
        <div className="new-character-actions">
          <span className="hint">{ready ? "" : !nom.trim() ? "Donne un nom au stuff." : "Choisis une classe."}</span>
          <button type="button" className="bar-btn" onClick={onClose}>Annuler</button>
          <button type="submit" className="bar-btn primary" disabled={!ready}>Créer</button>
        </div>
      </form>
    </Modal>
  );
}
