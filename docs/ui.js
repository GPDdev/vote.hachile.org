import { m, fmt, locale } from './i18n.js';
export const byId = id => document.getElementById(id);

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '/icons.svg#' + name);
  svg.append(use);
  return svg;
}

export function button(label, className, action, glyph) {
  const control = element('button', className);
  control.type = 'button';
  if (glyph) control.append(icon(glyph));
  if (label) control.append(label);
  control.onclick = action;
  return control;
}

export const modal = byId('dialog');
export function dialog(title, ...items) {
  byId('dialog-title').textContent = title;
  byId('dialog-body').replaceChildren(...items);
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  return byId('dialog-body');
}

byId('dismiss').onclick = () => modal.close();
modal.addEventListener('click', event => {
  if (event.target !== modal) return;
  const box = modal.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right ||
      event.clientY < box.top || event.clientY > box.bottom) modal.close();
});

export function confirmAction(title, text, label, action) {
  const buttons = element('div', 'actions');
  const cancel = button(m.cancel, 'secondary', () => modal.close());
  buttons.append(cancel, button(label, 'primary', () => {
    modal.close();
    action();
  }));
  dialog(title, element('p', '', text), buttons);
  cancel.focus();
}

let timer;
export function notify(text) {
  clearTimeout(timer);
  byId('notice').textContent = text;
  timer = setTimeout(() => { byId('notice').textContent = ''; }, 3200);
}

export function formatTime(iso) {
  return new Date(iso).toLocaleString(locale, {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
  });
}

export function ballotHeader(poll) {
  const part = document.createDocumentFragment();
  part.append(element('h2', '', poll.title));
  if (poll.description) part.append(element('p', 'description', poll.description));
  const meta = element('div', 'meta');
  const type = poll.multiple ? fmt('multiLimit', { n: poll.maxChoices }) : m.single;
  const time = element('span');
  time.append(icon('Clock3'), poll.endsAt ? fmt('ends', { time: formatTime(poll.endsAt) }) : m.noEnd);
  const privacy = element('span');
  privacy.append(icon('ShieldCheck'), m.anonymous);
  meta.append(element('span', 'tag', type), privacy, time);
  part.append(meta);
  return part;
}

// The same choice controls power the preview and the shared ballot.
export function choicesForm(poll, onSubmit, initial = []) {
  const form = element('form');
  const answers = element('div', 'answers');
  const submit = element('button', 'primary', m.submit);
  const error = element('p', 'error');
  error.hidden = true;
  error.setAttribute('role', 'alert');
  const selected = () => [...answers.querySelectorAll('input:checked')].map(input => Number(input.value));
  for (const [i, option] of poll.options.entries()) {
    const answer = element('label', 'answer');
    const input = element('input');
    input.type = poll.multiple ? 'checkbox' : 'radio';
    input.name = 'choice';
    input.value = i;
    input.checked = initial.includes(i);
    input.onchange = () => {
      const tooMany = selected().length > poll.maxChoices;
      if (tooMany) input.checked = false;
      error.hidden = !tooMany;
      if (tooMany) error.textContent = fmt('maxError', { n: poll.maxChoices });
      submit.disabled = !selected().length;
    };
    answer.append(input, element('span', '', option));
    answers.append(answer);
  }
  submit.disabled = !selected().length;
  form.append(answers, error, submit);
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled || !selected().length) return;
    submit.disabled = true;
    answers.inert = true;
    error.hidden = true;
    try {
      await onSubmit(selected());
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    } finally {
      submit.disabled = false;
      answers.inert = false;
    }
  };
  return form;
}

export function initHeader() {
  document.querySelectorAll('[data-icon]').forEach(node => node.replaceWith(icon(node.dataset.icon)));
  byId('vote-notice').onclick = () => {
    const terms = byId('vote-terms');
    terms.open = true;
    terms.querySelector('summary').focus();
    terms.scrollIntoView({ block: 'start' });
  };
  const language = byId('language');
  // The URL, including the current ballot or history fragment, is the language preference.
  language.onchange = () => {
    const target = new URL(location.href);
    target.pathname = language.value;
    language.value = location.pathname;
    location.assign(target);
  };
  const toggle = byId('theme');
  function update() {
    const dark = document.documentElement.dataset.theme === 'dark';
    toggle.replaceChildren(icon(dark ? 'Sun' : 'Moon'));
    toggle.title = dark ? m.light : m.dark;
    toggle.setAttribute('aria-label', toggle.title);
  }
  update();
  toggle.onclick = () => {
    const html = document.documentElement;
    html.dataset.theme = html.dataset.theme === 'dark' ? 'light' : 'dark';
    update();
    try { localStorage.setItem('vote:theme', html.dataset.theme); } catch {}
  };
  byId('help').onclick = () => {
    dialog(m.help, ...m.faq.map(([question, answer], index) => {
      const item = element('details');
      item.open = index === 0;
      item.append(element('summary', '', question), element('p', '', answer));
      return item;
    }));
  };
}
