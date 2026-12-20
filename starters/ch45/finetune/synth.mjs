// Synthetic notes for the form task (Chapter 45): short free-text notes, made from templates with a
// seeded random, so each comes with its true answer: the tags it should get, the dates it mentions,
// and the words its title must name. They're public and made up, so they can go to any model.
export const TAGS = ['work', 'health', 'family', 'finance', 'travel', 'home', 'errands', 'learning', 'ideas', 'urgent'];

// What each tag is for, as the user would describe it: the generator's own rules (TOPICS, below), in
// words a model can follow. Without them, which tags "fit" is a guess: a teacher that guessed tagged a
// note urgent whenever it had a deadline.
export const TAG_ABOUT = {
  work: 'your job, such as reviews, design docs and on-call',
  health: "doctors, the dentist, the gym, and a pet's visits to the vet",
  family: "family members, birthdays, children's school, and pets, the vet included",
  finance: 'money, such as bills, rent, tax and insurance',
  travel: 'trips, such as trains, flights and hotels, and passports, renewals included',
  home: 'the home, such as rent and repairs',
  errands: 'chores and shopping, such as groceries, car service, dry cleaning and passport renewal or photos',
  learning: 'courses, reading and book club',
  ideas: 'ideas for later',
  urgent: "only when the note itself says it's urgent or ASAP",
};

// mulberry32, as Chapter 40's seededRandom: the same seed gives the same notes on every machine.
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const CITIES = ['Lisbon', 'Denver', 'Osaka', 'Toronto', 'Nairobi', 'Austin', 'Prague', 'Melbourne'];
const TIMES = ['9am', '10:30', '2pm', '4:15pm', 'noon', '8 in the morning'];

export const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86_400_000);
export const weekdayOf = (isoDate) => DAYS[new Date(`${isoDate}T00:00:00Z`).getUTCDay()];

// A date phrase, and the date it means, from today: `on` for when something happens ("tomorrow", "on
// March 14"), `by` for a deadline ("by tomorrow", "within three days"), and `bare` for a date alone,
// after "from" or "to" ("March 14"). Every phrase here has one meaning: no "next Friday", which people
// read two ways.
function datePhrase(today, pick, rand, slot) {
  const ahead = (n) => addDays(today, n);
  const kinds = slot === 'bare' ? ['monthDay', 'dayMonth', 'iso'] : ['today', 'tomorrow', 'after', 'inDays', 'inWeeks', 'monthDay', 'dayMonth', 'weekdayDate', 'iso', 'monthDay'];
  const kind = pick(kinds);
  const by = slot === 'by';
  if (kind === 'today') return { text: by ? 'by the end of today' : 'today', date: today };
  if (kind === 'tomorrow') return { text: by ? 'by tomorrow' : 'tomorrow', date: ahead(1) };
  if (kind === 'after') return { text: by ? 'by the day after tomorrow' : 'the day after tomorrow', date: ahead(2) };
  if (kind === 'inDays') {
    const n = 3 + Math.floor(rand() * 8);
    return { text: `${by ? 'within' : 'in'} ${rand() < 0.5 ? NUMBERS[n] : n} days`, date: ahead(n) };
  }
  if (kind === 'inWeeks') {
    const n = 1 + Math.floor(rand() * 3);
    return { text: `${by ? 'within' : 'in'} ${n === 1 ? 'a week' : `${rand() < 0.5 ? NUMBERS[n] : n} weeks`}`, date: ahead(7 * n) };
  }
  const date = ahead(1 + Math.floor(rand() * 120));
  const month = MONTHS[date.getUTCMonth()];
  const day = date.getUTCDate();
  let text;
  if (kind === 'monthDay') text = `${rand() < 0.3 ? month.slice(0, 3) : month} ${day}`;
  else if (kind === 'dayMonth') text = `${day} ${month}`;
  else if (kind === 'weekdayDate') text = `${DAYS[date.getUTCDay()]}, ${month} ${day}`;
  else text = iso(date);
  if (slot === 'bare') return { text, date };
  return { text: `${by ? pick(['by', 'before']) : 'on'} ${text}`, date };
}

// Topics: each with the tags it earns, the words its title must name, and sentences, where {on} is
// when something happens, {by} a deadline, {from} and {to} a stay, {city} a city and {time} a time of
// day.
export const TOPICS = [
  { tags: ['health'], keywords: ['dentist'], lines: ['Dentist appointment {on} at {time}, ask about the crown.', 'Book a cleaning with the dentist {by}.', 'The dentist moved my appointment to {on}.'] },
  { tags: ['travel'], keywords: ['flight'], lines: ['Flight to {city} {on}, check in online the night before.', 'Book the flight to {city} {by}, before prices go up.', 'Flight to {city} leaves {on} at {time}.'] },
  { tags: ['finance', 'home'], keywords: ['rent'], lines: ['Rent is due {on}, move $1,450 from savings first.', 'Pay the rent {by}.'] },
  { tags: ['finance'], keywords: ['tax'], lines: ['File the tax return {by}; the receipts are in the blue folder.', 'Tax documents from the bank arrive {on}, then file.'] },
  { tags: ['work'], keywords: ['review'], lines: ['Performance review with my manager {on}. Write the self-assessment first.', 'Ask two peers for review feedback {by}.'] },
  { tags: ['work'], keywords: ['design doc'], lines: ['Finish the design doc for the search service {by}.', 'Design doc review {on} at {time}; send it out a day early.'] },
  { tags: ['family'], keywords: ['birthday'], lines: ["Mom's birthday is {on}, order flowers.", "Plan a surprise for Sam's birthday {on}."] },
  { tags: ['family'], keywords: ['teacher'], lines: ['Parent-teacher meeting {on} at {time}.', 'Email the teacher about the school trip {by}.'] },
  { tags: ['errands'], keywords: ['groceries'], lines: ['Pick up groceries: milk, eggs, spinach and 2 lemons.', 'Groceries for the week, about $80: rice, beans, coffee.'] },
  { tags: ['errands'], keywords: ['car'], lines: ["Take the car in for service {on}, it's making a noise again.", 'Car wash and oil change {on}.'] },
  { tags: ['home'], keywords: ['plumber'], lines: ['Plumber comes {on} between 9 and 11 to fix the kitchen sink.', 'Call the plumber back about the leak under the sink.'] },
  { tags: ['learning'], keywords: ['course'], lines: ['Start the distributed systems course {on}, 6 hours a week.', 'Finish week 3 of the course {by}.'] },
  { tags: ['learning'], keywords: ['book club'], lines: ['Read chapters 5 to 7 for book club {on}.', 'Book club meets {on} at {time}; bring the second book.'] },
  { tags: ['health'], keywords: ['gym'], lines: ['Gym 3 times a week, starting {on}.', 'Cancel the gym membership {by}, before it renews.'] },
  { tags: ['finance'], keywords: ['insurance'], lines: ['Car insurance renews {on}, compare 3 quotes first.', 'Insurance claim for the broken window: send photos {by}.'] },
  { tags: ['travel'], keywords: ['hotel'], lines: ['Hotel in {city} booked from {from} to {to}.', 'Cancel the hotel in {city} {by} for a full refund.'] },
  { tags: ['family', 'health'], keywords: ['vet'], lines: ['Take Biscuit to the vet {on} for her shots.', 'Vet called: the test results come back {on}.'] },
  { tags: ['work'], keywords: ['on-call'], lines: ['On-call starts {on}; update the runbook first.', 'Ask Priya to swap on-call shifts {by}.'] },
  { tags: ['travel', 'errands'], keywords: ['passport'], lines: ['Renew my passport {by}.', 'Passport photos at the pharmacy {on}.'] },
  { tags: ['ideas'], keywords: ['app'], lines: ['Idea: an app that splits grocery bills between roommates.', 'App idea: a timer that dims the screen after 25 minutes.'] },
];

const URGENT = [(s) => `URGENT: ${s}`, (s) => `${s} ASAP!`, (s) => `${s} This one is urgent.`];

// Makes `count` notes from `seed`, each { id, today, text, truth: { tags, dates, keywords } }: tags in
// TAGS' order, dates sorted without repeats, and keywords the words the title must name (those of the
// note's first topic). Today is a date in 2027.
export function makeNotes({ seed, count, prefix = 'n' }) {
  const rand = seededRandom(seed);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const notes = [];
  for (let i = 0; i < count; i++) {
    const today = addDays(new Date(Date.UTC(2027, 0, 1)), Math.floor(rand() * 365));
    const topics = [pick(TOPICS)];
    if (rand() < 0.35) {
      const second = pick(TOPICS);
      if (second !== topics[0]) topics.push(second);
    }
    const dates = [];
    const tags = new Set(topics.flatMap((t) => t.tags));
    const sentences = topics.map((topic) => {
      let line = pick(topic.lines);
      for (const slot of ['on', 'by']) {
        if (!line.includes(`{${slot}}`)) continue;
        const phrase = datePhrase(today, pick, rand, slot);
        line = line.replace(`{${slot}}`, phrase.text);
        dates.push(iso(phrase.date));
      }
      if (line.includes('{from}')) {
        const from = datePhrase(today, pick, rand, 'bare');
        const until = addDays(from.date, 2 + Math.floor(rand() * 6));
        line = line.replace('{from}', from.text).replace('{to}', `${MONTHS[until.getUTCMonth()]} ${until.getUTCDate()}`);
        dates.push(iso(from.date), iso(until));
      }
      return line.replace('{city}', pick(CITIES)).replace('{time}', pick(TIMES));
    });
    if (rand() < 0.2) {
      sentences[0] = pick(URGENT)(sentences[0]);
      tags.add('urgent');
    }
    const style = rand();
    let text = style < 0.2 ? sentences.map((s) => `- ${s}`).join('\n') : sentences.join(' ');
    if (style > 0.85) text = text.toLowerCase().replace(/[.]/g, '');
    notes.push({
      id: `${prefix}${String(i + 1).padStart(4, '0')}`,
      today: iso(today),
      text,
      truth: { tags: TAGS.filter((t) => tags.has(t)), dates: [...new Set(dates)].sort(), keywords: topics[0].keywords },
    });
  }
  return notes;
}
