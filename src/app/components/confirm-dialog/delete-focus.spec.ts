import { focusListCreateButton } from './delete-focus';

describe('delete focus helpers', () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = document.createElement('div');
    root.innerHTML = `
      <div class="list-header"><button class="create-btn">New</button></div>`;
    document.body.appendChild(root);
  });

  afterEach(() => root.remove());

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
