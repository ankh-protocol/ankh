// A link as a QR code, for a camera to read.

import encodeQR from 'qr';

/** An SVG, dark on light whatever the page is, as not every camera reads the other way round. */
export const qr = (text: string): string => encodeQR(text, 'svg', { ecc: 'low', border: 2 });
