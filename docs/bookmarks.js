import { byId, button, element, formatTime, notify } from './ui.js';
import { mountUniGun } from './unigun.js';
import { previewPoll } from './api.js?v=unigun';
import { text, locale } from './bookmark-labels.js';

// Only IDs explicitly starred here are eligible. Poll history has a separate storage key.
const storageKey = 'vote:favorites:v1';
const pollId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const root = element('div');
root.id = 'unigun';
document.querySelector('.masthead .head').append(root);
byId('vote-terms')?.querySelector('p:last-child')?.before(element('p', '', text.privacy));
const panel = element('section', 'panel narrow saved-links');
panel.hidden = true;
const head = element('div', 'form-head');
const count = element('span', 'tag');
const heading = element('h2');
const glyph = element('span', '', '★');
glyph.setAttribute('aria-hidden', 'true');
heading.append(glyph, ' ', text.heading);
head.append(heading, count);
const hint = element('p', 'small');
const list = element('div', 'saved-list');
panel.append(head, hint, list);
byId('mine').before(panel);
let saved = new Set();
const account = mountUniGun({
  site: 'vote', root, lang: locale,
  read: () => JSON.parse(localStorage.getItem(storageKey) || '[]'),
  write: ids => localStorage.setItem(storageKey, JSON.stringify(ids)),
  valid: id => pollId.test(id),
  onChange(ids, user) {
    saved = ids;
    hint.textContent = user ? text.synced : text.guest;
    const star = byId('poll-bookmark');
    if (star) updateStar(star);
    showBookmarks(!byId('mine').hidden);
  }
});

root.addEventListener('click', event => {
  if (event.target.matches('.ug-import') && !window.confirm(text.confirm)) {
    event.stopPropagation();
  }
}, true);

function updateStar(control) {
  const active = saved.has(control.dataset.poll);
  const glyph = element('span', '', active ? '★' : '☆');
  glyph.setAttribute('aria-hidden', 'true');
  control.replaceChildren(glyph, active ? text.saved : text.save);
  control.title = active ? text.remove : text.save;
  control.setAttribute('aria-pressed', String(active));
}

async function toggle(id, control) {
  control.disabled = true;
  try {
    if (await account.toggle(id)) notify(saved.has(id) ? text.saved : text.removed);
    else notify(root.querySelector('.ug-status')?.textContent || text.error);
  } finally {
    control.disabled = false;
  }
}

export function pollBookmark(id) {
  const star = button('', 'secondary', () => toggle(id, star));
  star.id = 'poll-bookmark';
  star.dataset.poll = id;
  star.setAttribute('aria-describedby', 'save-notice');
  updateStar(star);
  return star;
}

export function saveNotice() {
  const note = element('p', 'small save-notice', text.notice);
  note.id = 'save-notice';
  return note;
}

function savedRow(id) {
  const row = element('div', 'history-row saved-row');
  const link = element('a');
  link.href = '#poll/' + id;
  const title = element('strong', '', text.loading);
  const info = element('span', 'row-detail', '#' + id.slice(0, 8));
  link.append(title, info);
  const remove = button(text.remove, 'text-action', () => toggle(id, remove));
  row.append(link, remove);
  previewPoll(id).then(poll => {
    title.textContent = poll.title;
    info.replaceChildren(element('span', poll.closed ? 'status closed' : 'status', poll.closed ? text.closed : text.open),
      element('time', '', formatTime(poll.createdAt)));
    remove.setAttribute('aria-label', text.remove + ' ' + poll.title);
  }).catch(err => {
    title.textContent = err.code === 'not_found' ? text.gone : text.retry;
  });
  return row;
}

export function showBookmarks(visible) {
  panel.hidden = !visible;
  list.replaceChildren();
  if (!visible) return;
  count.textContent = String(saved.size);
  if (!saved.size) {
    list.append(element('p', 'saved-empty', text.empty));
    return;
  }
  const ids = [...saved].reverse();
  const more = button(text.more, 'text-action', load);
  function load() {
    more.remove();
    for (const id of ids.splice(0, 8)) list.append(savedRow(id));
    if (ids.length) list.append(more);
  }
  load();
}
