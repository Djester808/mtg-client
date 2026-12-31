/** Saved and automatic covers can be scans. Keep the printing, face and cache key,
 * including for a lossless scan (Scryfall serves its art crop as a JPEG). */
export function coverArt(uri: string | null | undefined): string | null {
  return (
    uri?.replace(
      /^(https?:\/\/cards\.scryfall\.io\/)(?:small|normal|large|png|border_crop)\/((?:front|back)\/[^?#]+)\.(?:jpg|png)(?=[?#]|$)/i,
      '$1art_crop/$2.jpg',
    ) ?? null
  );
}
