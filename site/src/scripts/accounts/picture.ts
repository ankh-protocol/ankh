// A secret ankh as a file: made from its SVG, and read as pixels. What draws and
// reads the ankh itself is the reference implementation (ref/src/picture/), in the worker.

/** How wide or high an image is read at most, in pixels: phones refuse much larger canvases. */
const MOST = 2400;

function context(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  return canvas.getContext('2d', { willReadFrequently: true })!;
}

/** Whether this browser gives sites noise for the pixels they draw, as some do so that nobody is known by them. */
function scrambled(): boolean {
  const g = context(16, 16);
  const color = [142, 28, 18];
  g.fillStyle = `rgb(${color.join(' ')})`;
  g.fillRect(0, 0, 16, 16);
  const { data } = g.getImageData(0, 0, 16, 16);
  // A few changed a little do no harm.
  const off = data.reduce((sum, v, i) => sum + (i % 4 === 3 ? 0 : Math.abs(v - color[i % 4]!)), 0);
  return off / (16 * 16 * 3) > 4;
}

/** Draws an image file on a canvas, on white, at its own size or up to `most`. */
async function drawn(file: Blob, most: number): Promise<CanvasRenderingContext2D> {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    await img.decode();
    const k = Math.min(1, most / Math.max(img.naturalWidth, img.naturalHeight));
    const g = context(Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k));
    g.fillStyle = '#fff';
    g.fillRect(0, 0, g.canvas.width, g.canvas.height);
    g.drawImage(img, 0, 0, g.canvas.width, g.canvas.height);
    return g;
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

/**
 * A secret ankh to show and save: a JPEG, as the gold's wear and the glass's veins make a PNG
 * many times as large and the signs read as well, or the SVG where that would be noise.
 */
export async function toFile(svg: string): Promise<Blob> {
  const file = new Blob([svg], { type: 'image/svg+xml' });
  if (scrambled()) return file;
  const { canvas } = await drawn(file, MOST);
  return new Promise((resolve) => canvas.toBlob((jpeg) => resolve(jpeg ?? file), 'image/jpeg', 0.85));
}

/** What's in an image that the user gave. */
export async function toPixels(file: Blob): Promise<ImageData> {
  if (scrambled()) throw new Error('This browser hides what’s in pictures from websites. Log in with the code instead, or allow this site to use canvas.');
  const g = await drawn(file, MOST).catch(() => {
    throw new Error('This browser can’t open that file as a picture.');
  });
  return g.getImageData(0, 0, g.canvas.width, g.canvas.height);
}
