import { useEffect, useState } from "react";

/** Format « réduit » (fenêtre très étroite, app posée à côté du jeu) : menu burger, stats repliables… */
export const COMPACT_QUERY = "(max-width: 400px)";

/** Vrai tant que la requête média correspond (suivi en direct quand la fenêtre change de taille). */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}
