import { useEffect, useState } from "react";

/**
 * État d'affichage enregistré dans le navigateur de l'app (localStorage) : il survit à la fermeture de l'app et ne
 * dépend pas de la taille de la fenêtre (même clé pour tous les formats, ex. un volet fermé en 300 px reste fermé en
 * plein écran). Valeur illisible ou stockage indisponible : la valeur par défaut.
 */
export function usePersistentState<T>(key: string, initial: T): [T, (value: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // stockage indisponible : l'état vaut pour cette session seulement
    }
  }, [key, value]);
  return [value, setValue];
}
