// The 40 tags the seed uses, most popular first. Shared by seed.mjs (Node) and notes.js (k6).
export const TAGS = ['work', 'personal', 'ideas', 'todo', 'reading', 'meeting', 'project', 'recipe', 'travel', 'health',
  'finance', 'books', 'music', 'family', 'learning', 'backend', 'frontend', 'design', 'research', 'shopping',
  'garden', 'fitness', 'movies', 'kids', 'house', 'car', 'gifts', 'writing', 'photos', 'podcasts',
  'taxes', 'insurance', 'birthdays', 'quotes', 'languages', 'history', 'chess', 'hiking', 'coffee', 'astronomy'];

// Picks a tag the way real traffic would: the k-th tag in proportion to 1/k.
const weights = TAGS.map((_, k) => 1 / (k + 1));
const total = weights.reduce((a, b) => a + b, 0);
export function pickTag(random = Math.random()) {
  let r = random * total;
  for (let k = 0; k < TAGS.length; k++) if ((r -= weights[k]) <= 0) return TAGS[k];
  return TAGS.at(-1);
}
