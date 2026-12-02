// En-tête du format réduit (fenêtre très étroite, app posée à côté du jeu) :
//   ligne 1 : titre « Dofus Build », puis [loupe sur Mes stuffs] [épingle] [menu burger violet]
//   ligne 2 : le stuff actif (bouton vers Mes stuffs), ou la recherche ouverte sur Mes stuffs
// Le menu burger regroupe Nouveau, Supprimer, Dégâts, Fiche perso et Mes stuffs.

import { useEffect, useRef, useState } from "react";
import { SavedCharacter } from "../character";
import AlwaysOnTopButton from "./AlwaysOnTopButton";
import { MiniFolder } from "./Folders";

type Page = "calcul" | "fiche" | "stuffs";

type Props = {
  characters: SavedCharacter[];
  activeId: string | null;
  page: Page;
  onPage: (page: Page) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  search: string;
  onSearch: (query: string) => void;
};

export default function CompactHeader({ characters, activeId, page, onPage, onCreate, onDelete, search, onSearch }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [searchOpen, setSearchOpen] = useState(search !== "");
  const menuRef = useRef<HTMLDivElement>(null);
  const activeIndex = characters.findIndex((c) => c.id === activeId);
  const active = characters[activeIndex];
  const empty = !active;
  const activeName = empty ? "Aucun stuff" : active.nom.trim() || `Perso sans nom ${activeIndex + 1}`;

  // Menu : fermé par un clic ailleurs ou Échap ; la confirmation de suppression s'annule à la fermeture
  useEffect(() => {
    if (!menuOpen) {
      setConfirmDelete(false);
      return;
    }
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const go = (target: Page) => {
    onPage(target);
    setMenuOpen(false);
  };
  const onStuffs = page === "stuffs" && !empty;

  return (
    <header className="topbar compact-header">
      <div className="compact-row">
        <h1>Dofus Build</h1>
        <div className="compact-icons">
          {onStuffs && (
            <button
              type="button"
              className={`icon-btn violet${searchOpen ? " active" : ""}`}
              aria-label="Rechercher un stuff"
              aria-pressed={searchOpen}
              title="Rechercher un stuff"
              onClick={() => {
                if (searchOpen) onSearch(""); // refermer la recherche l'efface
                setSearchOpen(!searchOpen);
              }}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" strokeWidth="2.4" />
                <path d="m15.2 15.2 5 5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
              </svg>
            </button>
          )}
          <AlwaysOnTopButton />
          <div className="burger-wrap" ref={menuRef}>
            <button
              type="button"
              className={`icon-btn violet burger${menuOpen ? " active" : ""}`}
              aria-label="Menu"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path d="M4 6.5h16M4 12h16M4 17.5h16" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
            </button>
            {menuOpen && (
              <div className="burger-menu" role="menu">
                <button type="button" role="menuitem" className="highlight" onClick={() => { setMenuOpen(false); onCreate(); }}>
                  + Nouveau stuff
                </button>
                {confirmDelete && active ? (
                  <button type="button" role="menuitem" className="danger" onClick={() => { onDelete(active.id); setMenuOpen(false); }}>
                    Confirmer la suppression{active.nom.trim() ? ` de ${active.nom.trim()}` : ""}
                  </button>
                ) : (
                  <button type="button" role="menuitem" disabled={empty} onClick={() => setConfirmDelete(true)}>
                    Supprimer ce stuff
                  </button>
                )}
                <hr />
                <button type="button" role="menuitem" disabled={empty} aria-current={page === "calcul"} onClick={() => go("calcul")}>Dégâts</button>
                <button type="button" role="menuitem" disabled={empty} aria-current={page === "fiche"} onClick={() => go("fiche")}>Fiche perso</button>
                <button type="button" role="menuitem" disabled={empty} aria-current={page === "stuffs"} onClick={() => go("stuffs")}>Mes stuffs</button>
              </div>
            )}
          </div>
        </div>
      </div>
      {onStuffs ? (
        searchOpen && (
          <input
            type="search"
            className="stuff-search"
            autoFocus
            value={search}
            placeholder="Nom, classe, niveau, objet, panoplie…"
            aria-label="Rechercher un stuff"
            onChange={(e) => onSearch(e.target.value)}
          />
        )
      ) : (
        <button type="button" className="stuff-picker" disabled={empty} onClick={() => onPage("stuffs")} title="Mes stuffs : choisir ou ranger un stuff">
          <span className="stuff-picker-name">{activeName}</span>
          <MiniFolder size={22} />
        </button>
      )}
    </header>
  );
}
