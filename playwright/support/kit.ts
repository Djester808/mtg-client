import { test as base } from '@playwright/test';
import { isolate, type ApiLedger } from './mock-api';
import { noUnansweredApi } from './open-route';

// The capture kit (MtgEngine#596): one import for what a UI spec or capture run needs. See
// mtg-client/CLAUDE.md § "Capture kit".

/**
 * Playwright's `test`, with `api`: the context is cut off from the network from the start
 * (mock-api.ts), and when the test ends, any /api call nobody answered fails it, naming the
 * call. `openRoute` returns the same ledger, so a spec never has to remember the check.
 */
export const test = base.extend<{ api: ApiLedger }>({
  api: [
    async ({ context }, use) => {
      const ledger = await isolate(context);
      await use(ledger);
      noUnansweredApi(ledger);
    },
    { auto: true },
  ],
});
export { expect } from '@playwright/test';

export { capture, tokenDump, type ElementTokens } from './capture';
export { COMMANDER_PAGE, COMMANDER_ROUTE, routeCommanderPage } from './commander-page';
export {
  DIALOG_NAMES,
  dialogScreen,
  openDialog,
  openEveryDialog,
  openScreen,
  type DialogName,
  type Screen,
} from './dialogs';
export { faintInks, findContrast, readInk, type Ink } from './ink';
export { findInteractions } from './interaction-checks';
export {
  findClippedControls,
  findCutText,
  findHorizontalScroll,
  findOverlappingText,
  findSmallText,
  findTextLayout,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  noSmallText,
} from './layout-checks';
export { LIFE_TABLE, seedTable, type TableOptions } from './life-table';
export { ctlHeight, fonts, textScale, wideFace, type Face, type TextScale } from './look';
export { openRoute } from './open-route';
export { routeFixtures, sweepFixtures, WORST_CASE } from './route-fixtures';
export { settle, settleLayout } from './settle';
export { resize, sweep, type SweepStep } from './sweep';
