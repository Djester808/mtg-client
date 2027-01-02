// Karma test entry point — required by @angular-devkit/build-angular:karma
import 'zone.js/testing';
import { getTestBed } from '@angular/core/testing';
import {
  BrowserDynamicTestingModule,
  platformBrowserDynamicTesting,
} from '@angular/platform-browser-dynamic/testing';
import { forgetWaits } from './app/utils/http-error.utils';
import { endPress } from './app/utils/held-while-pressed';
import { hideRunReport, keepPage } from './testing/page-left-clean';

getTestBed().initTestEnvironment(BrowserDynamicTestingModule, platformBrowserDynamicTesting());
// A visible browser shows no report during a run: press DEBUG in Karma's page to read it.
hideRunReport(document, location.pathname);

// TestBed can destroy a fixture after the spec's own afterEach. Its exit copy
// then loses its scoped positioning and pushes the next fixture down the page.
// Finish the real exit so its timer, pending entry and any wrapper go too.
// A reporter hears of the end after every afterEach and TestBed's teardown, so the page is
// put back last.
let restorePage: () => void;
jasmine.getEnv().addReporter({
  specStarted() {
    restorePage = keepPage(document);
  },
  specDone() {
    forgetWaits();
    // A spec that presses and never releases would hold the next one's sentences back.
    endPress();
    // Karma has one history for every spec. A mark left on it would open the drawer in the next.
    if (history.state?.deckCommander)
      history.replaceState({ ...history.state, deckCommander: undefined }, '');
    // A spec that stubs history.back leaves BackEntry waiting for a popstate that never comes.
    dispatchEvent(new PopStateEvent('popstate'));
    try {
      for (const copy of Array.from(document.querySelectorAll('[data-leaving]'))) {
        const panel = copy.matches('[data-panel]') ? copy : copy.querySelector('[data-panel]')!;
        const animationName = getComputedStyle(panel).animationName;
        panel.dispatchEvent(new AnimationEvent('animationend', { animationName }));
      }
      if (document.querySelector('[data-leaving]')) throw new Error('Exit copy leaked after spec');
    } finally {
      restorePage();
    }
  },
});
