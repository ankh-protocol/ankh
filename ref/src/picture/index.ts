// An identity's seed as a picture, a secret ankh (docs/secret-ankh.md): drawn as an SVG,
// and read from the pixels of any image. It isn't in the reference implementation's own index, as
// only what asks people for their secret needs it.

export { drawSecret } from './draw.ts';
export type { Pixels } from './image.ts';
export { type Found, type NotFound, readPicture } from './read.ts';
