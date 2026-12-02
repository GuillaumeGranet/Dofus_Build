import { normalizeNumberInput } from "../character";

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
};

export default function NumberField({ label, value, onChange }: Props) {
  const invalid = value.trim() !== "" && !(Number.isInteger(Number(value)) && Number(value) >= 0);
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        min="0"
        step="1"
        inputMode="numeric"
        value={value}
        aria-invalid={invalid}
        className={invalid ? "invalid" : undefined}
        onChange={(event) => onChange(normalizeNumberInput(event.target.value))}
      />
    </label>
  );
}
