// The Bad Beat Club cast. Sprites are rendered in Blender by art/characters.py.
export const CHARACTERS = [
  { key: 'goat', name: 'Gus', species: 'Goat', color: '#2E6BFF' },
  { key: 'shark', name: 'Chompers', species: 'Shark', color: '#FF5A3C' },
  { key: 'bear', name: 'Bruno', species: 'Bear', color: '#21C46B' },
  { key: 'goose', name: 'Ace', species: 'Goose', color: '#E8413A' },
  { key: 'tiger', name: 'Tig', species: 'Tiger', color: '#7B4DFF' },
  { key: 'frog', name: 'Hopper', species: 'Frog', color: '#FF6FB5' },
  { key: 'pig', name: 'Hambone', species: 'Pig', color: '#16B3C8' },
  { key: 'raccoon', name: 'Bandit', species: 'Raccoon', color: '#FFB547' },
];

export const charByKey = Object.fromEntries(CHARACTERS.map((c) => [c.key, c]));
export const characterOf = (avatar) => charByKey[avatar] || CHARACTERS[0];
// Absolute, so sprites also resolve inside the pop-out overlay window.
export const spriteUrl = (avatar, mood = 'idle') => `${window.location.origin}/avatars/${characterOf(avatar).key}-${mood}.webp`;

export function preloadSprites() {
  for (const c of CHARACTERS) {
    for (const m of ['idle', 'cheer', 'ouch', 'sleep']) {
      const img = new Image();
      img.src = spriteUrl(c.key, m);
    }
  }
}
