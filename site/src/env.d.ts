declare module 'subset-font' {
  /** The font with only the characters in `text`, and at one place on each of `variationAxes`. */
  export default function subsetFont(font: Buffer, text: string, options?: { targetFormat?: 'woff2' | 'woff' | 'truetype'; variationAxes?: Record<string, number> }): Promise<Buffer>;
}
