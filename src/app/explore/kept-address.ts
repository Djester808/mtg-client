import { ActivatedRoute, Router } from '@angular/router';

/**
 * The address the filters are in now, as a step that writes it again: the sheet's `keepAddress`.
 * Without `state`, the entry landed on keeps none of the sheet's mark.
 */
export function keptAddress(router: Router, route: ActivatedRoute): () => void {
  const queryParams = route.snapshot.queryParams;
  return () => void router.navigate([], { relativeTo: route, queryParams, replaceUrl: true });
}
