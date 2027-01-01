type Size = Pick<DOMRect, 'width' | 'height'>;

/**
 * The symbol shares the count line so it can never displace a word of the name. With `nameFirst`
 * (a money tile) a tile with room for one line gives it to the name, not to the amount.
 */
export function tileCaption(
  area: Size,
  title: Size,
  count: Size,
  withIcon: number,
  short?: Size,
  nameFirst = false,
) {
  const counted = count.width <= area.width && count.height <= area.height;
  if (!counted && !nameFirst) return 'empty';
  const fitsIcon = withIcon <= area.width;
  const fits = (words: Size, below: number) =>
    words.width <= area.width && words.height + below <= area.height;
  if (counted && fits(title, count.height)) return fitsIcon ? 'full' : 'label';
  if (counted && short && fits(short, count.height)) return 'short';
  if (nameFirst && fits(title, 0)) return 'name';
  if (nameFirst && short && fits(short, 0)) return 'short-name';
  if (!counted) return 'empty';
  return fitsIcon ? 'icon' : 'count';
}
