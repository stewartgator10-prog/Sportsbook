// How long the game runs. null = until the host ends it.
export const LENGTHS = [
  [60, '1 hr'],
  [120, '2 hrs'],
  [180, '3 hrs'],
  [240, '4 hrs'],
  [null, 'Until I end it'],
];

export function fmtLength(minutes) {
  if (!minutes) return 'until the host ends it';
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return [h && `${h} hr${h === 1 ? '' : 's'}`, m && `${m} min`].filter(Boolean).join(' ');
}

export default function LengthPicker({ value, onChange, legend = 'Game length' }) {
  return (
    <fieldset className="field">
      <legend>{legend}</legend>
      <div className="chip-row wrap">
        {LENGTHS.map(([m, label]) => (
          <button type="button" key={label} className={`chip ${value === m ? 'on' : ''}`} aria-pressed={value === m} onClick={() => onChange(m)}>
            {label}
          </button>
        ))}
      </div>
      <p className="hint">{value ? `Biggest bankroll after ${fmtLength(value)} wins. You can change it from the Host tab.` : 'No clock. You end the night from the Host tab.'}</p>
    </fieldset>
  );
}
