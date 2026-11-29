// Split "Minnesota Vikings" into place + nickname so names fit on a phone.
// Pro teams lead with the nickname (Vikings); colleges lead with the school (Ohio State).
const TWO_WORD = new Set([
  'red sox', 'white sox', 'blue jays', 'maple leafs', 'golden knights', 'blue jackets', 'red wings',
  'trail blazers', 'crimson tide', 'tar heels', 'blue devils', 'golden bears', 'sun devils',
  'fighting irish', 'nittany lions', 'yellow jackets', 'horned frogs', 'red raiders', 'scarlet knights',
  'golden gophers', 'demon deacons', 'black knights', 'golden flashes', 'mean green', 'red storm',
  'golden eagles', 'blue raiders', 'rainbow warriors', 'green wave', "ragin' cajuns", 'wolf pack',
  'fighting illini', 'golden hurricane', 'blue hens', 'big red', 'red foxes', 'black bears',
]);

export function splitTeam(name, sportKey = '') {
  const full = String(name || '');
  if (sportKey.startsWith('soccer') || sportKey.startsWith('mma') || full === 'Draw') return { main: full, sub: '' };
  const words = full.split(' ');
  if (words.length < 2) return { main: full, sub: '' };
  const lastTwo = words.slice(-2).join(' ').toLowerCase();
  const n = TWO_WORD.has(lastTwo) && words.length > 2 ? 2 : 1;
  const nickname = words.slice(-n).join(' ');
  const place = words.slice(0, -n).join(' ');
  const college = sportKey.includes('ncaa');
  return college ? { main: place, sub: nickname } : { main: nickname, sub: place };
}
