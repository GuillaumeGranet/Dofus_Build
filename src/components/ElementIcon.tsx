import GameIcon from "./GameIcon";
import { ElementId } from "../character";
import { ELEMENT_ICONS } from "../spells";

type Props = { element: ElementId; size?: number };

/** Icône d'un élément : les fichiers du site portent le même nom que nos éléments (feu.png, air.png…). */
export default function ElementIcon({ element, size = 18 }: Props) {
  return <GameIcon name={element} fallback={ELEMENT_ICONS[element]} size={size} />;
}
