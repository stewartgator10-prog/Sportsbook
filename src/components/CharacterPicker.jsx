import { CHARACTERS } from '../lib/characters.js';

export default function CharacterPicker({ value, onChange, taken = [] }) {
  return (
    <fieldset className="char-picker">
      <legend>Pick your character</legend>
      <div className="char-grid">
        {CHARACTERS.map((c) => {
          const isTaken = taken.includes(c.key);
          return (
            <label key={c.key} className={`char ${value === c.key ? 'on' : ''}`} style={{ '--tint': c.color }}>
              <input type="radio" name="character" value={c.key} checked={value === c.key} onChange={() => onChange(c.key)} />
              <img src={`/avatars/${c.key}-${value === c.key ? 'cheer' : 'idle'}.webp`} alt="" width="88" height="88" />
              <span className="char-name">{c.name}</span>
              <span className="char-species">{c.species}</span>
              {isTaken && (
                <span className="char-taken" title="Someone in the room is playing this character">
                  In room
                </span>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
