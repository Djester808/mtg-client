import { SIGN_IN_LIST, needsSignIn } from '../utils/http-error.utils';

/** What Explore says in place of a request that an ended session refused. */
export const ENDED_OFFERS = {
  '': null,
  decks: needsSignIn(SIGN_IN_LIST),
  add: needsSignIn('Sign in to add this card'),
  copy: needsSignIn('Sign in to copy this deck'),
};
