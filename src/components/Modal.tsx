import { ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/**
 * Modale générique, rendue dans document.body (portal) pour ne pas être coupée par le overflow des colonnes.
 * Échap ou un clic sur le fond ferment la modale du dessus seulement. Échap est écouté sur le document (et pas
 * sur la modale) : il marche même si le focus a été perdu, par exemple après un clic sur une croix qui disparaît.
 */
const openModals: object[] = []; // pile des modales ouvertes : la dernière est celle du dessus
export default function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose; // toujours la dernière version, sans réabonner l'écouteur

  useEffect(() => {
    const me = {};
    openModals.push(me);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && openModals[openModals.length - 1] === me) {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      openModals.splice(openModals.indexOf(me), 1);
    };
  }, []);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    // Focus dans la modale (sauf si un champ autoFocus l'a déjà pris), puis retour au bouton d'origine à la fermeture.
    if (!dialogRef.current?.contains(document.activeElement)) dialogRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} className={`modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" tabIndex={-1}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="remove-mini" title="Fermer (Échap)" aria-label="Fermer" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
