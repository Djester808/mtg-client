import { radioGroup } from './radio-group';

// The helper the radio-group specs read every host through (MtgEngine#588): it must find a
// group by the name a screen reader gives it, and fail a spec plainly when there is none.
describe('radioGroup', () => {
  const build = (html: string): HTMLElement => {
    const root = document.createElement('div');
    root.innerHTML = html;
    return root;
  };

  it('finds the group named by aria-label', () => {
    const root = build(`
      <div role="radiogroup" aria-label="Board" id="a"></div>
      <div role="radiogroup" aria-label="Layout" id="b"></div>`);
    expect(radioGroup(root, 'Layout').id).toBe('b');
  });

  it('finds the group named by the text of its aria-labelledby, before it is in the document', () => {
    const root = build(`
      <span id="finish-label"> Finish </span>
      <div><div role="radiogroup" aria-labelledby="finish-label" aria-label="ignored" id="g"></div></div>`);
    expect(radioGroup(root.querySelector('div')!, 'Finish').id).toBe('g');
  });

  it('fails naming the groups it did find', () => {
    const root = build(`
      <div role="radiogroup" aria-label="Board"></div>
      <div role="radiogroup" aria-labelledby="missing"></div>`);
    expect(() => radioGroup(root, 'Layout')).toThrowError(
      'No radiogroup named "Layout"; radiogroups found: "Board", ""',
    );
  });

  it('fails saying there are none when no group is there', () => {
    expect(() => radioGroup(build('<div role="group"></div>'), 'Layout')).toThrowError(
      'No radiogroup named "Layout"; radiogroups found: none',
    );
  });
});
