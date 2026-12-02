// Dossiers de la page « Mes stuffs » : dessin du dossier (couleur + icône posée dessus), roue chromatique,
// choix de l'icône et modale de création / modification.

import { FormEvent, PointerEvent as ReactPointerEvent, useMemo, useRef, useState } from "react";
import { DEFAULT_FOLDER_COLOR, FolderIcon, MAX_FOLDER_ICONS, StuffFolder } from "../character";
import { BREEDS } from "../spells";
import { CHAR_ICONS } from "../pages/StuffSheet";
import AssetIcon from "./AssetIcon";
import GameIcon from "./GameIcon";
import Modal from "./Modal";

// --- Couleurs (HSV : teinte 0-360, saturation et valeur 0-1) ------------------------------------------
type Hsv = { h: number; s: number; v: number };

function hexToHsv(hex: string): Hsv {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

function hsvToHex({ h, s, v }: Hsv): string {
  const f = (k: number) => {
    const x = (k + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(x, 4 - x, 1));
  };
  return `#${[f(5), f(3), f(1)].map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** Couleur assombrie (dos du dossier), mélangée avec du noir. */
function darken(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => Math.round(x * (1 - amount)));
  return `#${c.map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

// --- Icônes possibles : toutes les icônes de statistiques (sans doublon), deux icônes de zone (monocible,
// étoile) et les logos de classes -------------------------------------------------------------------------
export function statIconNames(): string[] {
  return [...new Set(Object.values(CHAR_ICONS))];
}
const ZONE_ICONS: { name: string; label: string }[] = [
  { name: "zone_monocible", label: "Zone monocible" },
  { name: "zone_etoile", label: "Zone en étoile" },
];

function FolderIconImage({ icon, size }: { icon: FolderIcon; size: number }) {
  if (icon.kind === "stat") return <GameIcon name={icon.name} fallback="" size={size} />;
  const breed = BREEDS.find((b) => b.id === icon.id);
  return <AssetIcon path={breed?.icon ?? null} name={breed?.name ?? "Classe"} size={size} />;
}

// Disposition des icônes sur la face avant du dossier (rectangle x 4-96, y 22-76 dans le repère 100 × 80) :
// centre de chaque icône (x, y) et taille, dans le même repère. Plus il y a d'icônes, plus elles sont petites,
// pour rester dans la face avant.
const ICON_LAYOUTS: { size: number; at: [number, number][] }[] = [
  { size: 0, at: [] },
  { size: 36, at: [[50, 49]] }, // 1 : centrée
  { size: 30, at: [[32, 49], [68, 49]] }, // 2 : une à gauche, une à droite
  { size: 24, at: [[50, 36], [35, 62], [65, 62]] }, // 3 : triangle (une en haut, deux en bas)
  { size: 22, at: [[38, 37], [62, 37], [38, 61], [62, 61]] }, // 4 : carré
];

/** Dossier dessiné en SVG, de la couleur choisie, avec jusqu'à 4 icônes posées sur la face avant. */
export function FolderGlyph({ color, icons, size = 96 }: { color: string; icons: FolderIcon[]; size?: number }) {
  const shown = icons.slice(0, MAX_FOLDER_ICONS);
  const layout = ICON_LAYOUTS[shown.length];
  const unit = size / 100; // 1 unité du repère SVG en pixels
  return (
    <span className="folder-glyph" style={{ width: size, height: size * 0.8 }}>
      <svg viewBox="0 0 100 80" width={size} height={size * 0.8} aria-hidden="true">
        <path d="M4 14a6 6 0 0 1 6-6h24l8 8h48a6 6 0 0 1 6 6v8H4z" fill={darken(color, 0.3)} />
        <rect x="4" y="22" width="92" height="54" rx="7" fill={color} />
        <rect x="4" y="22" width="92" height="10" rx="5" fill="#ffffff" opacity="0.14" />
      </svg>
      {shown.map((icon, i) => (
        <span key={i} className="folder-glyph-icon" style={{ left: layout.at[i][0] * unit, top: layout.at[i][1] * unit }}>
          <FolderIconImage icon={icon} size={Math.round(layout.size * unit)} />
        </span>
      ))}
    </span>
  );
}

/** Petit dossier violet (bouton du stuff dans l'en-tête). */
export function MiniFolder({ size = 18 }: { size?: number }) {
  return <FolderGlyph color={DEFAULT_FOLDER_COLOR} icons={[]} size={size} />;
}

// --- Roue chromatique : teinte selon l'angle, saturation selon la distance au centre, luminosité à part ----
function ColorWheel({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const hsv = useMemo(() => hexToHsv(value), [value]);
  const [brightness, setBrightness] = useState(() => Math.max(0.25, hsv.v));
  const disk = useRef<HTMLDivElement>(null);
  const SIZE = 168;

  function pick(event: ReactPointerEvent) {
    const rect = disk.current!.getBoundingClientRect();
    const dx = event.clientX - rect.left - rect.width / 2;
    const dy = event.clientY - rect.top - rect.height / 2;
    const radius = rect.width / 2;
    const h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360; // 0° en haut, sens horaire (comme le dégradé)
    const s = Math.min(1, Math.hypot(dx, dy) / radius);
    onChange(hsvToHex({ h, s, v: brightness }));
  }

  // Position du curseur sur le disque
  const angle = (hsv.h * Math.PI) / 180;
  const r = (hsv.s * SIZE) / 2;
  return (
    <div className="color-wheel">
      <div
        ref={disk}
        className="color-wheel-disk"
        style={{ width: SIZE, height: SIZE }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(e);
        }}
      >
        <span className="color-wheel-shade" style={{ opacity: 1 - brightness }} />
        <span className="color-wheel-cursor" style={{ left: SIZE / 2 + r * Math.sin(angle), top: SIZE / 2 - r * Math.cos(angle), background: value }} />
      </div>
      <label className="color-wheel-brightness">
        <span>Luminosité</span>
        <input
          type="range"
          min={25}
          max={100}
          value={Math.round(brightness * 100)}
          onChange={(e) => {
            const v = Number(e.target.value) / 100;
            setBrightness(v);
            onChange(hsvToHex({ ...hsv, v }));
          }}
        />
      </label>
      <button type="button" className="bar-btn" onClick={() => {
        setBrightness(hexToHsv(DEFAULT_FOLDER_COLOR).v);
        onChange(DEFAULT_FOLDER_COLOR);
      }}>
        Couleur par défaut
      </button>
    </div>
  );
}

// --- Choix de l'icône ---------------------------------------------------------------------------------
const sameIcon = (a: FolderIcon, b: FolderIcon) =>
  a.kind === b.kind && (a.kind === "stat" ? a.name === (b as typeof a).name : a.id === (b as typeof a).id);

/** Choix de 0 à 4 icônes : un clic ajoute (à la fin) ou retire l'icône ; une fois 4 choisies, les autres sont grisées. */
function IconPicker({ value, onChange }: { value: FolderIcon[]; onChange: (icons: FolderIcon[]) => void }) {
  const full = value.length >= MAX_FOLDER_ICONS;
  const tile = (icon: FolderIcon | null, content: JSX.Element, label: string, key: string) => {
    const selected = icon ? value.some((v) => sameIcon(v, icon)) : value.length === 0;
    return (
      <button
        key={key}
        type="button"
        className={`icon-pick${selected ? " selected" : ""}`}
        title={label}
        aria-label={label}
        aria-pressed={selected}
        disabled={!!icon && !selected && full}
        onClick={() => {
          if (!icon) onChange([]); // « Aucune » : retire toutes les icônes
          else if (selected) onChange(value.filter((v) => !sameIcon(v, icon)));
          else if (!full) onChange([...value, icon]);
        }}
      >
        {content}
      </button>
    );
  };
  const breeds = [...BREEDS].sort((a, b) => a.id - b.id);
  return (
    <div className="icon-picker">
      {/* « Aucune » à part, puis les catégories par ordre alphabétique */}
      <div className="icon-picker-grid">{tile(null, <span className="icon-pick-none">Aucune</span>, "Aucune icône", "none")}</div>
      <span className="icon-picker-title">Classes</span>
      <div className="icon-picker-grid">
        {/* Icône « tous » (zone qui touche tout le monde) : pour un dossier commun à toutes les classes */}
        {tile({ kind: "stat", name: "zone_tous" }, <GameIcon name="zone_tous" fallback="?" size={24} />, "Toutes les classes", "zone_tous")}
        {breeds.map((b) => tile({ kind: "breed", id: b.id }, <AssetIcon path={b.icon} name={b.name} size={28} />, b.name, `b-${b.id}`))}
      </div>
      <span className="icon-picker-title">Statistiques</span>
      <div className="icon-picker-grid">
        {statIconNames().map((name) => tile({ kind: "stat", name }, <GameIcon name={name} fallback="?" size={24} />, name, `s-${name}`))}
      </div>
      <span className="icon-picker-title">Zones</span>
      <div className="icon-picker-grid">
        {ZONE_ICONS.map((z) => tile({ kind: "stat", name: z.name }, <GameIcon name={z.name} fallback="?" size={24} />, z.label, `z-${z.name}`))}
      </div>
    </div>
  );
}

// --- Modale de création / modification ------------------------------------------------------------------
export type FolderDraft = Pick<StuffFolder, "name" | "color" | "icons">;

export function FolderModal({
  folder,
  onSave,
  onDelete,
  onClose,
}: {
  folder: FolderDraft | null; // null : nouveau dossier
  onSave: (draft: FolderDraft) => void;
  onDelete?: () => void; // modification seulement
  onClose: () => void;
}) {
  const [name, setName] = useState(folder?.name ?? "Nouveau dossier");
  const [color, setColor] = useState(folder?.color ?? DEFAULT_FOLDER_COLOR);
  const [icons, setIcons] = useState<FolderIcon[]>(folder?.icons ?? []);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    onSave({ name: name.trim(), color, icons });
    onClose();
  }

  return (
    <Modal title={folder ? "Modifier le dossier" : "Nouveau dossier"} onClose={onClose} wide>
      <form className="folder-form" onSubmit={submit}>
        <div className="folder-form-top">
          <div className="folder-form-preview">
            <FolderGlyph color={color} icons={icons} size={120} />
            <span className="folder-name">{name.trim() || "Sans nom"}</span>
          </div>
          <div className="folder-form-fields">
            <label className="field">
              <span>Nom du dossier</span>
              <input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="field">
              <span>Couleur</span>
              <ColorWheel value={color} onChange={setColor} />
            </div>
          </div>
        </div>
        <div className="field">
          <span>
            Icônes <span className="icon-count">{icons.length}/{MAX_FOLDER_ICONS}</span>
          </span>
          <IconPicker value={icons} onChange={setIcons} />
        </div>
        <div className="new-character-actions">
          {onDelete &&
            (confirmDelete ? (
              <button type="button" className="bar-btn danger" onClick={() => { onDelete(); onClose(); }}>
                Confirmer : les stuffs et dossiers qu'il contient remontent d'un niveau
              </button>
            ) : (
              <button type="button" className="bar-btn" onClick={() => setConfirmDelete(true)}>Supprimer le dossier</button>
            ))}
          <span className="hint">{name.trim() ? "" : "Donne un nom au dossier."}</span>
          <button type="button" className="bar-btn" onClick={onClose}>Annuler</button>
          <button type="submit" className="bar-btn primary" disabled={!name.trim()}>{folder ? "Enregistrer" : "Créer"}</button>
        </div>
      </form>
    </Modal>
  );
}
