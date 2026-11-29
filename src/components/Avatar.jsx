import { spriteUrl, characterOf } from '../lib/characters.js';

// A character sprite plus its live state: asleep, frozen, shielded, on fire, and
// whatever just happened to it (mood + fx from useMoods).
export default function Avatar({ avatar, size = 64, asleep = false, frozen = false, shielded = false, shieldCharges = 1, onFire = false, react }) {
  const mood = asleep ? 'sleep' : react?.mood || 'idle';
  const fx = asleep ? null : react?.fx;
  const ch = characterOf(avatar);
  return (
    <span
      className={`avatar mood-${mood} ${fx ? `fx-${fx}` : ''} ${frozen ? 'is-frozen' : ''} ${asleep ? 'is-asleep' : ''}`}
      style={{ '--size': `${size}px`, '--tint': ch.color }}
      role="img"
      aria-label={`${ch.name} the ${ch.species}${asleep ? ', asleep' : ''}${frozen ? ', frozen' : ''}`}
    >
      {onFire && !asleep && <span className="av-fire" aria-hidden="true" />}
      {shielded && <span className={`av-shield ${shieldCharges > 1 ? 'double' : ''}`} aria-hidden="true" />}
      <img src={spriteUrl(avatar, mood)} alt="" draggable="false" width={size} height={size} />
      {frozen && <span className="av-ice" aria-hidden="true" />}
      {asleep && (
        <span className="av-z" aria-hidden="true">
          <i>z</i>
          <i>z</i>
          <i>Z</i>
        </span>
      )}
      {mood === 'ouch' && (
        <span className="av-stars" aria-hidden="true">
          <i>★</i>
          <i>★</i>
          <i>★</i>
        </span>
      )}
      {fx === 'cash' && <span className="av-pop" aria-hidden="true">💸</span>}
      {fx === 'skim' && <span className="av-pop" aria-hidden="true">🍌💸</span>}
      {fx === 'box' && <span className="av-pop" aria-hidden="true">🎁</span>}
      {fx === 'block' && <span className="av-pop" aria-hidden="true">🛡️</span>}
      {fx === 'boost' && <span className="av-pop" aria-hidden="true">🍄</span>}
      {fx === 'badbeat' && <span className="av-pop" aria-hidden="true">💀</span>}
    </span>
  );
}
