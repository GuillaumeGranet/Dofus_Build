import { CSSProperties, KeyboardEvent, useEffect, useRef, useState } from "react";

export type DropdownOption = {
  value: number;
  label: string;
  separator?: boolean; // trait au-dessus de l'option (début d'un groupe)
  star?: { active: boolean; onToggle: () => void }; // bouton étoile à droite (favori)
};

/**
 * Liste déroulante qui s'ouvre toujours vers le bas (un <select> natif choisit seul son sens d'ouverture).
 * La liste est en position fixe, calée sous le bouton : elle n'est pas coupée par le défilement de la modale.
 */
export default function Dropdown({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: number | undefined;
  options: DropdownOption[];
  onChange: (value: number) => void;
  ariaLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const current = options.find((o) => o.value === value);

  function openList() {
    const rect = buttonRef.current!.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    setPosition({ top: rect.bottom + 4, left: rect.left, width: rect.width, maxHeight: Math.max(120, Math.min(300, spaceBelow)) });
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }
  function pick(i: number) {
    const option = options[i];
    if (option) onChange(option.value);
    setOpen(false);
    buttonRef.current?.focus();
  }

  // Fermeture : clic à l'extérieur, défilement de la page ou redimensionnement (la position fixe serait fausse).
  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      !!target && (buttonRef.current?.contains(target as Node) || listRef.current?.contains(target as Node));
    const onMouseDown = (e: MouseEvent) => !inside(e.target) && setOpen(false);
    const onScroll = (e: Event) => !inside(e.target) && setOpen(false);
    const onResize = () => setOpen(false);
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  // Garde l'option active visible pendant la navigation au clavier.
  useEffect(() => {
    if (open) (listRef.current?.children[active] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        openList();
      }
      return;
    }
    if (event.key === "ArrowDown") setActive((a) => Math.min(options.length - 1, a + 1));
    else if (event.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
    else if (event.key === "Enter" || event.key === " ") pick(active);
    else if (event.key === "Escape") {
      event.stopPropagation(); // ferme la liste, pas la modale
      setOpen(false);
    } else if (event.key === "Tab") setOpen(false);
    else return;
    event.preventDefault();
  }

  return (
    <div className="dropdown">
      <button
        ref={buttonRef} type="button" className="dropdown-btn" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openList())} onKeyDown={onKeyDown}
      >
        <span>{current?.label ?? "—"}</span>
        <span className="dropdown-caret">▾</span>
      </button>
      {open && (
        <ul ref={listRef} className="dropdown-list" role="listbox" style={position}>
          {options.map((option, i) => (
            <li
              key={option.value} role="option" aria-selected={option.value === value}
              className={[i === active ? "active" : "", option.separator ? "separator" : ""].filter(Boolean).join(" ") || undefined}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()} // garde le focus sur le bouton
              onClick={() => pick(i)}
            >
              <span>{option.label}</span>
              {option.star && (
                <button
                  type="button" tabIndex={-1}
                  className={`dropdown-star${option.star.active ? " active" : ""}`}
                  title={option.star.active ? "Retirer des favoris" : "Ajouter aux favoris"}
                  aria-label={option.star.active ? `Retirer ${option.label} des favoris` : `Ajouter ${option.label} aux favoris`}
                  aria-pressed={option.star.active}
                  onClick={(e) => {
                    e.stopPropagation(); // l'étoile ne sélectionne pas la stat et laisse la liste ouverte
                    option.star!.onToggle();
                  }}
                >
                  {option.star.active ? "★" : "☆"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
