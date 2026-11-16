export const HOT_TAKE_MAX_LENGTH = 280;

interface HotTakeInputProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function HotTakeInput({ value, onChange, disabled }: HotTakeInputProps) {
  const remaining = HOT_TAKE_MAX_LENGTH - value.length;
  return (
    <label className="hot-take-input">
      <span className="hot-take-input__label">
        🔥 Hot take <span className="muted-text">(optional)</span>
      </span>
      <textarea
        rows={2}
        value={value}
        disabled={disabled}
        maxLength={HOT_TAKE_MAX_LENGTH}
        placeholder="Why are you so sure? Put it on record."
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="hot-take-input__hint muted-text">
        Posted in the discussion with your pick{remaining <= 40 ? ` · ${remaining} left` : ""}
      </span>
    </label>
  );
}
