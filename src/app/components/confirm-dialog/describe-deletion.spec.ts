import { describeDeletion } from './describe-deletion';

describe('describeDeletion', () => {
  it('counts the cards that go with it', () => {
    expect(describeDeletion('deck', 21)).toBe(
      'This deck and its 21 cards will be deleted. This cannot be undone.',
    );
  });

  it('says "1 card" for one card', () => {
    expect(describeDeletion('collection', 1)).toBe(
      'This collection and its 1 card will be deleted. This cannot be undone.',
    );
  });

  it('calls an empty container empty instead of counting 0 cards', () => {
    expect(describeDeletion('deck', 0)).toBe(
      'This empty deck will be deleted. This cannot be undone.',
    );
  });

  it('names whatever else is deleted with it', () => {
    expect(describeDeletion('deck', 65, 'its forum post and every comment on it')).toBe(
      'This deck and its 65 cards will be deleted, along with its forum post and every comment on it. This cannot be undone.',
    );
  });
});
