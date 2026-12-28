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

export type FilterVariant = 'binder' | 'build' | 'deck';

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
  /** Copies behind the choices: with one, every single value is on every card. */
  copies?: number;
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
  /** Whether a filter's only value is on every card. The server names those; one card needs
   * no naming. A server that names none keeps what the panel assumed before (`legacy`). */
  const everyCard = (facet: string, legacy: boolean) =>
    catalogs.copies === 1 || (choices?.uniform?.includes(facet) ?? legacy);
  function chips(
    facet: string,
    known: string[] | undefined,
    all: FilterChip[],
    active: ReadonlySet<string>,
    legacy = false,
  ) {
    const codes = new Set([...(known ?? all.map((c) => c.code)), ...active]);
    const offered = all.filter((c) => codes.delete(c.code));
    for (const code of codes) offered.push({ code, label: RARITY_LABEL[code] ?? code });
    if (known && !active.size && offered.length === 1 && everyCard(facet, legacy)) {
      const item = offered[0];
      const value = item.title ?? item.label ?? item.code;
      same.push(facet === 'cmc' ? 'Mana value ' + value : value);
      return [];
    }
    return offered;
  }
  function menu(
    facet: string,
    name: string,
    known: SelectMenuOption[] | undefined,
    fallback: SelectMenuOption[],
    active: string,
    { missing = active, legacy = false } = {},
  ): SelectMenuOption[] {
    const values = (known ?? fallback).filter((o) => o.value);
    if (active && !values.some((o) => o.value === active))
      values.push(fallback.find((o) => o.value === active) ?? { value: active, label: missing });
    const only = values.length === 1 && everyCard(facet, legacy);
    // "No location" alone narrows nothing, and the server never calls it uniform.
    const nothing = values.every((o) => o.value === 'none');
    if (known && !active && (nothing || only)) {
      // "Trade" alone does not say that it is a tag.
      if (!nothing) same.push((facet === 'tags' ? name + ' ' : '') + values[0].label);
      return [];
    }
    return named(name, [{ value: '', label: 'Any' }, ...values]);
  }
  const types = chips(
    'types',
    choices?.types,
    choices ? SEARCH_TYPE_CHIPS : [...SEARCH_TYPE_CHIPS, { code: 'Battle', label: 'Battle' }],
    filters.types,
  );
  const colors = chips('colors', choices?.colors, COLOR_CHIPS, filters.colors, true);
  const cmc = chips('cmc', choices?.cmc, CMC_CHIPS, filters.activeAsSet(filters.cmc));
  const rarities = chips('rarities', choices?.rarities, RARITY_CHIPS, filters.rarities);
  const finish = binder
    ? chips(
        'finish',
        choices?.finish,
        CARD_FINISHES.map(({ value, label }) => ({ code: value, label })),
        filters.activeAsSet(filters.finish || null),
        true,
      )
    : [];
  const condition = binder
    ? chips(
        'condition',
        choices?.condition,
        Object.entries(conditions).map(([code, title]) => ({ code, label: code, title })),
        filters.activeAsSet(filters.condition || null),
      )
    : [];
  const set = menu(
    'set',
    'Set',
    choices?.set?.map(({ code, name }) => setOption(code, name)),
    catalogs.sets?.filter((o) => o.value !== '__all') ?? [],
    filters.set ?? '',
    { missing: filters.set?.toUpperCase() },
  );
  function ownedMenus() {
    const boxes = catalogs.locations;
    const location =
      binder && boxes
        ? menu('location', 'Location', locationOptions(choices, boxes), boxes, filters.location, {
            missing: 'Location unavailable',
            legacy: true,
          })
        : [];
    const languages = (catalogs.languages ?? []).map(({ code, name }) => ({
      value: code,
      label: name,
    }));
    const language = binder
      ? menu(
          'language',
          'Language',
          choices?.language?.map(
            (code) => languages.find((o) => o.value === code) ?? { value: code, label: code },
          ),
          languages,
          filters.language,
          { legacy: true },
        )
      : [];
    // A legacy response only has prefix suggestions, never a complete tag inventory.
    const tags = (catalogs.tags ?? choices?.tags)?.map((label) => ({ value: label, label })) ?? [];
    // The first suggestions hold every tag only when the server says there is one, or
    // there is one card: the fold asks for one of the two.
    const tag =
      binder && (choices?.colors === undefined || tags.length || filters.tag)
        ? menu('tags', 'Tag', choices?.colors && tags, tags, filters.tag)
        : [];
    const duplicates = binder && (filters.duplicatesOnly || choices?.duplicatesOnly !== false);
    return { location, language, tag, duplicates };
  }
  const owned = ownedMenus();
  const sort =
    variant !== 'build'
      ? []
      : named(
          'Sort',
          SORT_CHIPS.map((c) => ({ value: c.code, label: c.label! })),
        );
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

/** Each of the More menus names its choice inside its button: "Set M11". */
function named(name: string, options: SelectMenuOption[]): SelectMenuOption[] {
  return options.map((option) => ({ ...option, buttonPrefix: name }));
}

function locationOptions(choices: CollectionChoices | undefined, boxes: SelectMenuOption[]) {
  if (!choices?.location) return undefined;
  const result = choices.location.map(
    ({ id, name }) => boxes.find((o) => o.value === id) ?? { value: id, label: name },
  );
  if (choices.hasNoLocation !== false) result.unshift({ value: 'none', label: 'No location' });
  return result;
}
