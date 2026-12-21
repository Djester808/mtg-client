import {
  closesDrawer,
  DECK_DRAWERS,
  DeckDrawer,
  focusIsInDrawer,
  returnFocusFromDrawer,
} from './deck-drawer-focus';

// MtgEngine#660: focus that was in a closing deck drawer fell to <body>.

describe('deck drawer focus', () => {
  let host: HTMLElement;

  /** A page with the five drawer buttons, the five drawers (each with a close button) and a heading. */
  beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'));
    host.innerHTML = `
      <h1>My deck</h1>
      <button class="tool-btn" title="Stats">Stats</button>
      <button class="tool-btn tool-btn--cmdr" title="Commander">Commander</button>
      <button class="tool-btn tool-btn--mana" title="Mana analysis">Mana</button>
      <button class="tool-btn tool-btn--suggest" title="Card suggestions">Suggest</button>
      <button class="tool-btn tool-btn--refine" title="Refine deck">Refine</button>
      <button id="outside">Outside</button>
      <aside class="side-panel"><button class="close">x</button></aside>
      <div class="mana-panel-wrap"><button class="close">x</button></div>
      <div class="suggestions-panel-wrap"><button class="close">x</button></div>
      <div class="refine-panel-wrap"><button class="close">x</button></div>`;
  });

  afterEach(() => host.remove());

  const q = <T extends HTMLElement = HTMLElement>(selector: string) =>
    host.querySelector<T>(selector)!;
  const closeIn = (region: string) => q(`${region} .close`);
  const key = (name: string, target: Element, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, ...init });
    target.dispatchEvent(event);
    return event;
  };

  const ALL: DeckDrawer[] = ['stats', 'commander', 'mana', 'suggest', 'refine'];

  describe('returnFocusFromDrawer', () => {
    for (const drawer of ALL)
      it(`${drawer}: focuses the button that opened it`, () => {
        returnFocusFromDrawer(host, drawer);
        expect(document.activeElement).toBe(q(DECK_DRAWERS[drawer].opener));
      });

    it('names a different button for every drawer', () => {
      const openers = ALL.map((drawer) => {
        returnFocusFromDrawer(host, drawer);
        return (document.activeElement as HTMLElement).title;
      });
      expect(openers).toEqual([
        'Stats',
        'Commander',
        'Mana analysis',
        'Card suggestions',
        'Refine deck',
      ]);
    });

    it('goes to the first drawer button that can take focus when the opener cannot', () => {
      q<HTMLButtonElement>('.tool-btn--mana').disabled = true;
      returnFocusFromDrawer(host, 'mana');
      expect(document.activeElement).toBe(q('.tool-btn[title="Stats"]'));
    });

    it('skips a button the screen does not draw', () => {
      q('.tool-btn--suggest').style.display = 'none';
      returnFocusFromDrawer(host, 'suggest');
      expect(document.activeElement).toBe(q('.tool-btn[title="Stats"]'));
    });

    it('takes the opener that is drawn when the page holds two (the rail and the board row)', () => {
      const hidden = document.createElement('div');
      hidden.style.display = 'none';
      hidden.appendChild(q('.tool-btn--refine').cloneNode(true));
      host.insertBefore(hidden, host.firstChild);
      returnFocusFromDrawer(host, 'refine');
      const [first, second] = Array.from(host.querySelectorAll('.tool-btn--refine'));
      expect(document.activeElement).toBe(second);
      expect(document.activeElement).not.toBe(first);
    });

    it('ends on the page heading when no drawer button can take focus', () => {
      host.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach((b) => (b.disabled = true));
      returnFocusFromDrawer(host, 'stats');
      expect(document.activeElement).toBe(q('h1'));
      expect(q('h1').getAttribute('tabindex')).toBe('-1');
    });

    it('keeps a tabindex the heading already has', () => {
      host.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach((b) => (b.disabled = true));
      q('h1').setAttribute('tabindex', '0');
      returnFocusFromDrawer(host, 'stats');
      expect(q('h1').getAttribute('tabindex')).toBe('0');
    });

    it('does nothing, quietly, when there is nowhere to go', () => {
      host.innerHTML = '';
      const outside = document.body.appendChild(document.createElement('button'));
      outside.focus();
      try {
        expect(() => returnFocusFromDrawer(host, 'stats')).not.toThrow();
        expect(document.activeElement).toBe(outside);
      } finally {
        outside.remove();
      }
    });
  });

  describe('focusIsInDrawer', () => {
    const REGIONS: [DeckDrawer, string][] = [
      ['stats', '.side-panel'],
      ['commander', '.side-panel'],
      ['mana', '.mana-panel-wrap'],
      ['suggest', '.suggestions-panel-wrap'],
      ['refine', '.refine-panel-wrap'],
    ];
    for (const [drawer, region] of REGIONS) {
      it(`${drawer}: is true for focus inside ${region} and false anywhere else`, () => {
        closeIn(region).focus();
        expect(focusIsInDrawer(host, drawer)).toBeTrue();
        q('#outside').focus();
        expect(focusIsInDrawer(host, drawer)).toBeFalse();
      });
    }

    it('is false for another drawer, and for the page body', () => {
      closeIn('.mana-panel-wrap').focus();
      expect(focusIsInDrawer(host, 'refine')).toBeFalse();
      (document.activeElement as HTMLElement).blur();
      expect(focusIsInDrawer(host, 'mana')).toBeFalse();
    });

    it('is false when the drawer is not on the page', () => {
      q('.mana-panel-wrap').remove();
      expect(focusIsInDrawer(host, 'mana')).toBeFalse();
    });
  });

  describe('closesDrawer', () => {
    it('is true for Escape on a button in the drawer', () => {
      expect(closesDrawer(key('Escape', closeIn('.side-panel')))).toBeTrue();
    });

    it('is false for any other key', () => {
      expect(closesDrawer(key('Enter', closeIn('.side-panel')))).toBeFalse();
    });

    it('is false once something has handled the Escape', () => {
      const button = closeIn('.side-panel');
      button.addEventListener('keydown', (e) => e.preventDefault());
      expect(closesDrawer(key('Escape', button, { cancelable: true }))).toBeFalse();
    });

    for (const [name, html] of [
      ['a text field', '<input />'],
      ['a text area', '<textarea></textarea>'],
      ['a select', '<select></select>'],
      ['a dialog opened from the drawer', '<div role="dialog"><button>ok</button></div>'],
      ['a menu', '<div role="menu"><button>item</button></div>'],
      ['a confirm (alertdialog)', '<div role="alertdialog"><button>cancel</button></div>'],
      ['a list box', '<div role="listbox"><button role="option">one</button></div>'],
      [
        'an open select menu, on its trigger',
        '<button role="combobox" aria-haspopup="listbox" aria-expanded="true">x</button>',
      ],
    ] as const)
      it(`is false for Escape in ${name}`, () => {
        const holder = q('.side-panel').appendChild(document.createElement('div'));
        holder.innerHTML = html;
        const target = holder.querySelector<HTMLElement>('input,textarea,select,button')!;
        expect(closesDrawer(key('Escape', target))).toBeFalse();
      });

    // An expanded section is not a popup: only a trigger whose popup is open keeps Escape.
    for (const [name, attrs] of [
      ['a closed select menu', 'aria-haspopup="listbox" aria-expanded="false"'],
      ['an expanded disclosure', 'aria-expanded="true"'],
    ] as const)
      it(`is true for Escape on ${name}`, () => {
        const holder = q('.side-panel').appendChild(document.createElement('div'));
        holder.innerHTML = `<button ${attrs}>x</button>`;
        expect(closesDrawer(key('Escape', holder.querySelector('button')!))).toBeTrue();
      });

    it('is true when the target is not an element', () => {
      const event = new KeyboardEvent('keydown', { key: 'Escape' });
      expect(closesDrawer(event)).toBeTrue();
    });
  });
});
