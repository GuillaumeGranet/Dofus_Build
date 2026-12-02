/**
 * Œil de la page Dégâts : ouvert = affichage complet (description, infos du sort, stats utilisées, formules) ;
 * fermé = l'essentiel seulement (effets et dégâts calculés), la description passe en infobulle sur l'icône du sort.
 */
export default function EyeToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={`eye-toggle${on ? "" : " closed"}`}
      aria-pressed={!on}
      aria-label={on ? "Masquer les détails" : "Afficher les détails"}
      title={on ? "Masquer les détails (description, infos du sort, stats et formules)" : "Afficher tous les détails"}
      onClick={onToggle}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx="12" cy="12" r="3" fill="currentColor" />
        {!on && <path d="M4 20 20 4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />}
      </svg>
    </button>
  );
}
