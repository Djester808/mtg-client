import { CardFilters } from '../../models/card-filters';
import { CARD_FINISHES } from '../../models/card-finishes';
import { CollectionChoices } from '../../services/collection-api.service';
import { CardLanguage } from '../../services/card-languages.service';
import { RARITY_LABEL } from '../../services/card-grid-filter.service';
import {
  COLOR_CHIPS,
  CMC_CHIPS,
  RARITY_CHIPS,
  SEARCH_TYPE_CHIPS,
  SORT_CHIPS,
} from '../filter-chips/filter-chip-sets';
import { FilterChip } from '../filter-chips/filter-chips.component';
import { SelectMenuOption } from '../select-menu/select-menu.component';

/** Same menu item from the binder facets and the page's fallback set catalogue. */
export function setOption(
  value: string,
  name?: string,
  code = value.toUpperCase(),
): SelectMenuOption {
  return {
    value,
    iconCode: value,
    buttonLabel: code,
    label: name && name !== code ? code + ' · ' + name : code,
  };
}

export type FilterVariant = 'binder' | 'build';

const conditions: Record<string, string> = {
  NM: 'Near mint',
  LP: 'Lightly played',
  MP: 'Moderately played',
  HP: 'Heavily played',
  DMG: 'Damaged',
};
interface Catalogs {
  tags?: string[];
  sets?: SelectMenuOption[] | null;
  languages?: CardLanguage[] | null;
  locations?: SelectMenuOption[];
}

/** A missing facet is unknown, an empty one is known empty. The server describes the
 * whole binder, never just the current page. Keep stale selections until cleared. */
export function filterRows(
  choices: CollectionChoices | undefined,
  filters: CardFilters,
  variant: FilterVariant,
  catalogs: Catalogs = {},
) {
  const same: string[] = [];
  const binder = variant === 'binder';
  function chips(
    known: string[] | undefined,
    all: FilterChip[],
    active: ReadonlySet<string>,
    canSummarize = false,
  ) {
    const codes = new Set([...(known ?? all.map((c) => c.code)), ...active]);
    const offered = all.filter((c) => codes.delete(c.code));
    for (const code of codes) offered.push({ code, label: RARITY_LABEL[code] ?? code });
    if (canSummarize && known && !active.size && offered.length === 1) {
      const item = offered[0];
      same.push(item.title ?? item.label ?? item.code);
      return [];
    }
    return offered;
  }
  function menu(
    known: SelectMenuOption[] | undefined,
    fallback: SelectMenuOption[],
    active: string,
    missing = active,
    summarize = true,
  ) {
    const values = (known ?? fallback).filter((o) => o.value);
    if (active && !values.some((o) => o.value === active))
      values.push(fallback.find((o) => o.value === active) ?? { value: active, label: missing });
    if (known && !active && (values.length === 0 || (summarize && values.length === 1))) {
      if (values.length && values[0].value !== 'none') same.push(values[0].label);
      return [];
    }
    return [{ value: '', label: 'Any' }, ...values];
  }
  const types = chips(
    choices?.types,
    choices ? SEARCH_TYPE_CHIPS : [...SEARCH_TYPE_CHIPS, { code: 'Battle', label: 'Battle' }],
    filters.types,
  );
  const colors = chips(choices?.colors, COLOR_CHIPS, filters.colors, true);
  const cmc = chips(choices?.cmc, CMC_CHIPS, filters.activeAsSet(filters.cmc));
  const rarities = chips(choices?.rarities, RARITY_CHIPS, filters.rarities);
  const finish = binder
    ? chips(
        choices?.finish,
        CARD_FINISHES.map(({ value, label }) => ({ code: value, label })),
        filters.activeAsSet(filters.finish || null),
        true,
      )
    : [];
  const condition = binder
    ? chips(
        choices?.condition,
        Object.entries(conditions).map(([code, title]) => ({ code, label: code, title })),
        filters.activeAsSet(filters.condition || null),
      )
    : [];
  const set = menu(
    choices?.set?.map(({ code, name }) => setOption(code, name)),
    catalogs.sets?.filter((o) => o.value !== '__all') ?? [],
    filters.set ?? '',
    filters.set?.toUpperCase(),
    false,
  );
  function ownedMenus() {
    const boxes = catalogs.locations;
    const location =
      binder && boxes
        ? menu(locationOptions(choices, boxes), boxes, filters.location, 'Location unavailable')
        : [];
    const languages = (catalogs.languages ?? []).map(({ code, name }) => ({
      value: code,
      label: name,
    }));
    const language = binder
      ? menu(
          choices?.language?.map(
            (code) => languages.find((o) => o.value === code) ?? { value: code, label: code },
          ),
          languages,
          filters.language,
        )
      : [];
    // A legacy response only has prefix suggestions, never a complete tag inventory.
    const tags = (catalogs.tags ?? choices?.tags)?.map((label) => ({ value: label, label })) ?? [];
    const tag =
      binder && (choices?.colors === undefined || tags.length || filters.tag)
        ? menu(undefined, tags, filters.tag)
        : [];
    const duplicates = binder && (filters.duplicatesOnly || choices?.duplicatesOnly !== false);
    return { location, language, tag, duplicates };
  }
  const owned = ownedMenus();
  const sort = binder ? [] : SORT_CHIPS.map((c) => ({ value: c.code, label: c.label! }));
  return {
    types,
    colors,
    cmc,
    rarities,
    finish,
    condition,
    set,
    ...owned,
    sort,
    same: same.join(', '),
  };
}

function locationOptions(choices: CollectionChoices | undefined, boxes: SelectMenuOption[]) {
  if (!choices?.location) return undefined;
  const result = choices.location.map(
    ({ id, name }) => boxes.find((o) => o.value === id) ?? { value: id, label: name },
  );
  if (choices.hasNoLocation !== false) result.unshift({ value: 'none', label: 'No location' });
  return result;
}
