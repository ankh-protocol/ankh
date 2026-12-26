declare module 'subset-font' {
  /** The font with only the characters in `text`. */
  export default function subsetFont(font: Buffer, text: string, options?: { targetFormat?: 'woff2' | 'woff' | 'truetype' }): Promise<Buffer>;
}
