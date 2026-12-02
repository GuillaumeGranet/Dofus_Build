import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * Barre de titre de l'app (la barre de Windows est retirée : "decorations": false dans tauri.conf.json).
 * Une fine bande transparente de 22 px lui est toujours réservée en haut (classe titlebar-space sur <body>) : le
 * contenu ne bouge jamais. Le nom et les boutons n'apparaissent qu'au survol de la bande (ou au clavier) ;
 * on peut toujours déplacer la fenêtre en tirant sur la bande.
 */
export default function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!inTauri) return;
    document.body.classList.add("titlebar-space");
    const win = getCurrentWindow();
    let unlisten: (() => void) | null = null;
    const refresh = () => void win.isMaximized().then(setMaximized).catch(() => {});
    refresh();
    void win.onResized(refresh).then((u) => (unlisten = u));
    return () => {
      unlisten?.();
      document.body.classList.remove("titlebar-space");
    };
  }, []);

  if (!inTauri) return null;
  const win = getCurrentWindow();
  return (
    <div className="titlebar" data-tauri-drag-region>
      <span className="titlebar-name" data-tauri-drag-region>
        Dofus Build
      </span>
      <div className="titlebar-buttons">
        <button type="button" title="Réduire" aria-label="Réduire" onClick={() => void win.minimize()}>
          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2 6.5h8" stroke="currentColor" strokeWidth="1.3" /></svg>
        </button>
        <button type="button" title={maximized ? "Restaurer" : "Agrandir"} aria-label={maximized ? "Restaurer" : "Agrandir"} onClick={() => void win.toggleMaximize()}>
          {maximized ? (
            <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M3.5 3.5V2h6.5v6.5H8.5M2 3.5h6.5V10H2z" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
          ) : (
            <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><rect x="2" y="2" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
          )}
        </button>
        <button type="button" className="close" title="Fermer" aria-label="Fermer" onClick={() => void win.close()}>
          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.3" /></svg>
        </button>
      </div>
    </div>
  );
}
