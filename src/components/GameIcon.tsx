import { useState } from "react";
import { gameIconPath } from "../spells";

type Props = {
  name: string; // nom de l'icône du site : "feu", "puissance", "multiElement"…
  fallback: string; // emoji affiché si l'icône n'a pas été téléchargée
  size?: number;
};

/** Icône du jeu téléchargée à l'import ; à défaut, un emoji de remplacement. */
export default function GameIcon({ name, fallback, size = 18 }: Props) {
  const [failed, setFailed] = useState(false);
  const path = gameIconPath(name);
  if (!path || failed) return <span aria-hidden="true">{fallback}</span>;
  return (
    <img
      className="game-icon"
      src={`/${path}`}
      width={size}
      height={size}
      alt=""
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}
