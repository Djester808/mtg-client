import { focusListCreateButton, focusTileMenuButton } from './delete-focus';

describe('delete focus helpers', () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = document.createElement('div');
    root.innerHTML = `
      <div class="list-header"><button class="create-btn">New</button></div>
      <div class="deck-actions">
        <button class="menu-btn">Options</button>
        <div class="deck-menu"><button class="menu-item-danger">Delete</button></div>
      </div>
      <div class="deck-actions"><button class="no-menu">Tile without a menu button</button></div>
      <button class="outside">Elsewhere</button>`;
    document.body.appendChild(root);
  });

  afterEach(() => root.remove());

  /** A click event whose currentTarget is `el`, as Angular's (click) binding hands it over. */
  function clickFrom(el: Element | null): Event {
    const event = new Event('click');
    Object.defineProperty(event, 'currentTarget', { value: el });
    return event;
  }

  it("focuses the tile's menu button without scrolling the list", () => {
    const menuBtn = root.querySelector<HTMLElement>('.menu-btn')!;
    const focus = spyOn(menuBtn, 'focus').and.callThrough();
    const event = clickFrom(root.querySelector<HTMLElement>('.menu-item-danger'));

    focusTileMenuButton(event, '.deck-actions');

    expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
    expect(document.activeElement).toBe(menuBtn);
  });

  it('leaves focus alone when there is no tile menu button to move it to', () => {
    const outside = root.querySelector<HTMLElement>('.outside')!;
    outside.focus();

    expect(() => focusTileMenuButton(clickFrom(outside), '.deck-actions')).not.toThrow();
    expect(() =>
      focusTileMenuButton(clickFrom(root.querySelector('.no-menu')), '.deck-actions'),
    ).not.toThrow();
    expect(() => focusTileMenuButton(clickFrom(null), '.deck-actions')).not.toThrow();
    expect(document.activeElement).toBe(outside);
  });

  it('focuses the header create button and lets it scroll into view', () => {
    const create = root.querySelector<HTMLElement>('.create-btn')!;
    const focus = spyOn(create, 'focus').and.callThrough();

    focusListCreateButton(root);

    expect(focus).toHaveBeenCalledOnceWith();
    expect(document.activeElement).toBe(create);
  });

  it('does nothing when the list has no header create button', () => {
    root.querySelector('.list-header')!.remove();
    expect(() => focusListCreateButton(root)).not.toThrow();
  });
});
