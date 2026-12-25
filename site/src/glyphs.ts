// The hieroglyphs the site uses, by their numbers in Gardiner's list, each with
// what it shows. The font the site serves has these signs and no others
// (pages/fonts/hieroglyphs.woff2.ts), so one that isn't here won't show.

export const SIGNS = {
  D2: ['𓁷', 'A face, seen from the front'],
  D4: ['𓁹', 'An eye: to see, and to do'],
  D21: ['𓂋', 'A mouth: speech'],
  D36: ['𓂝', 'A forearm, which measured the cubit'],
  D46: ['𓂧', 'A hand'],
  D54: ['𓂻', 'Legs, walking'],
  F34: ['𓄣', 'The heart, where thought was'],
  G5: ['𓅃', 'The falcon'],
  G39: ['𓅭', 'A pintail duck, a bird of passage'],
  L1: ['𓆣', 'The scarab: to become'],
  M12: ['𓆼', 'A lotus: a thousand'],
  N5: ['𓇳', 'The sun: Ra, and a day'],
  N35A: ['𓈗', 'Three ripples: water'],
  N36: ['𓈘', 'A canal'],
  O1: ['𓉐', 'A house, from above'],
  O26: ['𓉸', 'A stela: a stone to be read'],
  O28: ['𓉺', 'A column'],
  O49: ['𓊖', 'A town, where roads cross'],
  P2: ['𓊝', 'A ship under sail'],
  P3: ['𓊞', 'The sacred boat, which carried the sun'],
  Q5: ['𓊬', 'A chest, shut'],
  S12: ['𓋞', 'A collar of beads: gold'],
  S19: ['𓋨', 'A seal on its cord'],
  S34: ['𓋹', 'The ankh: life'],
  U38: ['𓍝', 'The scales the heart is weighed on'],
  V1: ['𓍢', 'A coil of rope: a hundred'],
  V10: ['𓍷', 'A cartouche, the ring round a name'],
  W24: ['𓏌', 'A bowl, filled again'],
  Y1: ['𓏛', 'A papyrus roll, tied and sealed'],
  Y3: ['𓏞', "A scribe's palette, water pot and reed"],
  Y8: ['𓏣', 'A sistrum, shaken to wake the gods'],
} as const;

export type SignName = keyof typeof SIGNS;

/** What's carved on the homepage's wall: each a phrase, in groups as they're stacked. */
export const INSCRIPTIONS = [
  // ꜥnḫ wḏꜣ snb: life, prosperity, health
  '𓋹 𓍑 𓋴',
  // dỉ ꜥnḫ mỉ Rꜥ ḏt: given life like Ra, for ever
  '𓏙 𓋹 𓏇𓇋 𓇳𓏤 𓆓𓏏 𓇾',
  // ꜥnḫ ḏd wꜣs: life, stability, dominion
  '𓋹 𓊽 𓌀',
  // Rꜥ nb pt: Ra, lord of the sky
  '𓇳𓏤 𓎟 𓊪𓏏 𓇯',
  // Rꜥ-Ḥr-ꜣḫty: Ra, Horus of the two horizons
  '𓇳 𓅃 𓈌 𓈌',
  // wḏꜣt: the eye made whole
  '𓍑 𓄿 𓏏 𓂀',
];

/** Life, prosperity, health: what's written after a king's name. */
export const LPH = '𓋹𓍑𓋴';

/** One to four, as strokes. */
export const NUMERALS = ['𓏺', '𓏻', '𓏼', '𓏽'];

/** Signs for sounds: near enough how scribes under the Ptolemies spelled foreign names, such as Cleopatra's. */
const SOUNDS: Record<string, string> = {
  sh: '𓈙', ch: '𓍿', kh: '𓐍', ph: '𓆑', oo: '𓅱', ee: '𓇌',
  a: '𓄿', b: '𓃀', c: '𓎡', d: '𓂧', e: '𓇋', f: '𓆑', g: '𓎼', h: '𓉔', i: '𓇋', j: '𓆓', k: '𓎡', l: '𓃭', m: '𓅓',
  n: '𓈖', o: '𓍯', p: '𓊪', q: '𓈎', r: '𓂋', s: '𓋴', t: '𓏏', u: '𓅱', v: '𓆑', w: '𓅱', x: '𓎡𓋴', y: '𓇌', z: '𓊃',
};
/** Signs so low that two are set one over the other. */
const LOW = new Set('𓈖𓂋𓏏𓊪𓊃𓂧𓎡𓈙𓆑𓐍𓈎');

/** A name in hieroglyphs, as groups of one sign or two stacked. */
export function spell(name: string): string[][] {
  const letters = name.normalize('NFD').toLowerCase().replace(/[^a-z]/g, '');
  const signs = (letters.match(/sh|ch|kh|ph|oo|ee|[a-z]/g) ?? []).flatMap((sound) => [...SOUNDS[sound]!]);
  const groups: string[][] = [];
  for (const sign of signs) {
    const last = groups.at(-1);
    if (last?.length === 1 && LOW.has(sign) && LOW.has(last[0]!)) last.push(sign);
    else groups.push([sign]);
  }
  return groups;
}

/** A name in its ring, as HTML. */
export const cartouche = (name: string) =>
  spell(name).map((g) => `<span>${g.map((s) => `<i>${s}</i>`).join('')}</span>`).join('');

/** Every sign the font needs. */
export const ALL_SIGNS = [
  ...new Set(
    [
      ...Object.values(SIGNS).map(([s]) => s),
      ...INSCRIPTIONS,
      ...NUMERALS,
      ...Object.values(SOUNDS),
      // The Rosetta Stone's (stone.ts).
      '𓆓𓂧𓆳𓆼𓎆𓏿𓋨',
    ].join('').replaceAll(' ', ''),
  ),
].join('');
