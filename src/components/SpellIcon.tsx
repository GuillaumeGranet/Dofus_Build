import { Spell } from "../spells";
import AssetIcon from "./AssetIcon";

type Props = { spell: Spell; size?: number };

/** Icône du sort (locale, sinon depuis l'API) ; à défaut, ses initiales. */
export default function SpellIcon({ spell, size = 44 }: Props) {
  return <AssetIcon path={spell.icon ?? null} name={spell.name} size={size} className="spell-icon" />;
}
