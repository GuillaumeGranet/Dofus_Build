import { FormEvent, useState } from "react";
import AssetIcon from "./AssetIcon";
import Modal from "./Modal";
import { BREEDS } from "../spells";
import { StuffFolder, folderPath } from "../character";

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

/** Dossier choisi à la création : un dossier existant (null = racine) ou un nouveau dossier à créer. */
export type NewStuffFolder = { id: string | null } | { newName: string };
const NEW_FOLDER = "__nouveau__";

/** Modale « Nouveau » : nom du stuff et classe (obligatoires), dossier de rangement, avant de créer le perso. */
export function NewCharacterModal({
  folders,
  defaultFolderId,
  onCreate,
  onClose,
}: {
  folders: StuffFolder[];
  defaultFolderId: string | null; // dossier ouvert dans « Mes stuffs »
  onCreate: (nom: string, breed: number, folder: NewStuffFolder) => void;
  onClose: () => void;
}) {
  const [nom, setNom] = useState("");
  const [breed, setBreed] = useState<number | null>(null);
  const [folderChoice, setFolderChoice] = useState(defaultFolderId ?? "");
  const [newFolderName, setNewFolderName] = useState("");
  const creatingFolder = folderChoice === NEW_FOLDER;
  const ready = nom.trim() !== "" && breed !== null && (!creatingFolder || newFolderName.trim() !== "");
  // Dossiers listés avec leur chemin complet (deux dossiers peuvent porter le même nom)
  const folderOptions = folders
    .map((f) => ({ id: f.id, label: folderPath(folders, f.id).map((p) => p.name || "Sans nom").join(" / ") }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
  const breedName = BREEDS.find((b) => b.id === breed)?.name;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || breed === null) return;
    onCreate(nom.trim(), breed, creatingFolder ? { newName: newFolderName.trim() } : { id: folderChoice || null });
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
        <div className="field-row">
          <label className="field">
            <span>Dossier</span>
            <select value={folderChoice} onChange={(e) => setFolderChoice(e.target.value)}>
              <option value="">Mes stuffs (aucun dossier)</option>
              {folderOptions.map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
              <option value={NEW_FOLDER}>+ Nouveau dossier…</option>
            </select>
          </label>
          {creatingFolder && (
            <label className="field">
              <span>Nom du nouveau dossier</span>
              <input value={newFolderName} maxLength={40} onChange={(e) => setNewFolderName(e.target.value)} />
            </label>
          )}
        </div>
        <div className="new-character-actions">
          <span className="hint">
            {ready ? "" : !nom.trim() ? "Donne un nom au stuff." : breed === null ? "Choisis une classe." : "Donne un nom au nouveau dossier."}
          </span>
          <button type="button" className="bar-btn" onClick={onClose}>Annuler</button>
          <button type="submit" className="bar-btn primary" disabled={!ready}>Créer</button>
        </div>
      </form>
    </Modal>
  );
}
