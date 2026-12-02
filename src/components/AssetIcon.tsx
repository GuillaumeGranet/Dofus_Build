import { useEffect, useState } from "react";
import { iconSources, initialsOf } from "../assets";

type Props = { path: string | null; name: string; size?: number; className?: string };

/** Icône : fichier local, sinon image de l'API (voir assets.ts) ; à défaut, les initiales du nom. */
export default function AssetIcon({ path, name, size = 40, className = "asset-icon" }: Props) {
  const sources = iconSources(path);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setAttempt(0), [path]);
  const src = sources[attempt];
  if (!src) {
    return (
      <span className={`${className} fallback`} style={{ width: size, height: size }} aria-hidden="true">
        {initialsOf(name)}
      </span>
    );
  }
  return (
    <img
      className={className}
      src={src}
      width={size}
      height={size}
      alt=""
      draggable={false}
      loading="lazy"
      onError={() => setAttempt((n) => n + 1)}
    />
  );
}
