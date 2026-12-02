/**
 * Détail des dommages finaux au survol, quand une partie vient des « dommages subis » des ennemis
 * (ex. Bellaura Ébène : dommages subis x110% -> +10 % ajoutés aux dommages finaux du joueur).
 */
export default function FinalDamageTip({ total, enemy, side = "tip-up" }: { total: number; enemy: number; side?: string }) {
  if (!enemy) return null;
  return (
    <span className={`hover-card final-damage-tip ${side}`} role="tooltip">
      <span>
        Dommages finaux : <b>{total - enemy} %</b>
      </span>
      <span>
        Dommages subis par l'ennemi : <b>{enemy} %</b>
      </span>
    </span>
  );
}
