import { CollectionDetailDto, CollectionDto } from '../../models/card.models';

/**
 * What the binder's header draws while the binder is on its way (MtgEngine#1194): the name,
 * description, cover and count the binder list already has, and no cards. With no row (a
 * direct link) it keeps the usual room: a one-line name and no description.
 */
export function awaitedBinder(id: string, row?: CollectionDto): CollectionDetailDto {
  const copies = row?.cardCount ?? 0;
  return {
    id,
    name: row?.name ?? 'Loading…',
    description: row?.description ?? null,
    coverUri: row?.coverUri ?? null,
    createdAt: '',
    updatedAt: '',
    cards: [],
    pageData: {
      page: 1,
      pageSize: 0,
      total: copies,
      totalRows: copies,
      // The value is not in the list row. A zero keeps the usual single line.
      valuation: { copies, priced: copies, value: 0 },
      insights: [],
      setOptions: [],
      queryError: null,
    },
  };
}
