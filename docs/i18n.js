export const locale = document.documentElement.lang;
export const m = JSON.parse(document.getElementById('messages').textContent);

// Replace only the template's placeholders. User-entered text stays literal.
export function fmt(key, data) {
  return m[key].replace(/\{(\w+)\}/g, (_, name) => data[name]);
}

const plural = new Intl.PluralRules(locale);
const percentage = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
const countKey = (key, n) => plural.select(n) === 'one' ? key + 'One' : key;

export const participants = n => fmt(countKey('participants', n), { n });
export const voteCount = (n, percent) => fmt(countKey('votes', n), {
  n, percent: percentage.format(percent / 100)
});
