import { m, fmt } from './i18n.js';
import { byId, icon, element, button, dialog, modal, confirmAction, ballotHeader, choicesForm } from './ui.js';

const templates = m.templates.map((template, i) => ({
  ...template, icon: ['MapPin', 'CalendarDays', 'Utensils', 'Vote'][i], multiple: i === 1
}));
const composer = byId('composer');
const title = byId('title');
const desc = byId('description');
const list = byId('options');
const limit = byId('limit');
const deadline = byId('deadline');
const time = byId('custom-time');
const error = byId('form-error');
const publish = byId('publish');
const inputs = () => [...list.querySelectorAll('input')];
const clean = text => text.normalize('NFC').trim().replace(/\s+/g, ' ');
let multiple = false;

function showError(message, field) {
  error.textContent = message;
  error.hidden = false;
  if (field) field.focus();
  else error.scrollIntoView({block: 'nearest'});
}

function descriptionExpanded(open) {
  desc.hidden = !open;
  const control = byId('add-description');
  control.setAttribute('aria-expanded', String(open));
  control.replaceChildren(icon(open ? 'ChevronDown' : 'Plus'), open ? m.hideDesc : desc.value ? m.editDesc : m.addDesc);
}

function draft() {
  return {
    title: title.value,
    description: desc.value,
    options: inputs().map(input => input.value),
    multiple,
    maxChoices: Number(limit.value) || null,
    deadline: deadline.value,
    time: time.value,
    hideResults: byId('visibility').value === 'end'
  };
}

function deadlineISO(data) {
  if (data.deadline === '0') return null;
  const end = data.deadline === 'custom'
    ? Date.parse(data.time)
    : Date.now() + Number(data.deadline) * 3600000;
  return Number.isFinite(end) ? new Date(end).toISOString() : null;
}

function preview(container) {
  const data = draft();
  const example = !data.title.trim() && !data.description.trim() && data.options.every(text => !text.trim()) && data.options.length === 3;
  const filled = data.options.filter(text => text.trim());
  const options = filled.length >= 2 ? filled : data.options.map((value, i) => value.trim() || fmt('option', { n: i + 1 }));
  const poll = {
    ...data,
    title: example ? templates[0].title : data.title.trim() || m.title,
    options: example ? templates[0].options : options,
    maxChoices: Math.min(data.maxChoices || options.length, options.length),
    endsAt: deadlineISO(data)
  };
  function show(selected) {
    const form = choicesForm(poll, picks => {
      const note = element('p', 'ballot-note', m.trialDone);
      const reset = button(m.trialAgain, 'link', () => show(picks), 'RotateCcw');
      container.replaceChildren(ballotHeader(poll), note, reset);
    }, selected);
    container.replaceChildren(ballotHeader(poll), form);
    if (poll.hideResults) container.append(element('p', 'small', m.hidden));
  }
  show(example ? [0] : []);
}

function sync() {
  error.hidden = true;
  byId('title-length').textContent = title.value.length + ' / 100';
  time.hidden = deadline.value !== 'custom';
  preview(byId('sample'));
  try { sessionStorage.setItem('vote:draft', JSON.stringify(draft())); } catch {}
}

function updateRows(max = limit.value) {
  const count = list.children.length;
  for (const [index, row] of [...list.children].entries()) {
    const input = row.querySelector('input');
    input.placeholder = fmt('option', { n: index + 1 });
    input.setAttribute('aria-label', input.placeholder);
    row.querySelector('.handle').setAttribute('aria-label', fmt('reorder', { n: index + 1 }));
    const remove = row.querySelector('.delete-option');
    remove.setAttribute('aria-label', fmt('remove', { n: index + 1 }));
    remove.disabled = count <= 2;
  }
  byId('add-option').disabled = count >= 20;
  limit.replaceChildren(new Option(m.anyLimit, ''));
  for (let i = 2; i < count; i++) limit.add(new Option(fmt('limitCount', { n: i }), String(i)));
  limit.value = Number(max) < count && Number(max) >= 2 ? String(max) : '';
  sync();
}

function appendOption(value = '') {
  const row = element('div', 'input-row');
  const input = element('input');
  input.maxLength = 100;
  input.autocomplete = 'off';
  input.value = value;
  const handle = button('', 'icon-btn handle', null, 'GripVertical');
  handle.title = m.drag;
  handle.onkeydown = event => {
    const up = event.key === 'ArrowUp';
    if (!up && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const neighbor = up ? row.previousElementSibling : row.nextElementSibling;
    if (neighbor) {
      if (up) neighbor.before(row);
      else neighbor.after(row);
      handle.focus();
      updateRows();
    }
  };
  handle.onpointerdown = event => {
    if (event.button !== 0) return;
    handle.setPointerCapture(event.pointerId);
    row.classList.add('dragging');
    handle.onpointermove = move => {
      const other = document.elementFromPoint(move.clientX, move.clientY)?.closest('#options .input-row');
      if (!other || other === row) return;
      const above = other.offsetTop < row.offsetTop;
      if (above) other.before(row);
      else other.after(row);
      handle.setPointerCapture(move.pointerId);
    };
    handle.onlostpointercapture = () => {
      row.classList.remove('dragging');
      handle.onpointermove = null;
      updateRows();
    };
  };
  const remove = button('', 'icon-btn delete-option', () => {
    if (list.children.length <= 2) return;
    row.remove();
    updateRows();
  }, 'X');
  row.append(handle, input, remove);
  list.append(row);
  return input;
}

function setMode(multi) {
  multiple = multi;
  byId('single').setAttribute('aria-pressed', String(!multi));
  byId('multiple').setAttribute('aria-pressed', String(multi));
  byId('limit-row').hidden = !multi;
}

function load(data = {}) {
  title.value = data.title || '';
  desc.value = data.description || '';
  descriptionExpanded(!!desc.value);
  list.replaceChildren();
  for (const value of data.options || ['', '', '']) appendOption(value);
  setMode(!!data.multiple);
  deadline.value = data.deadline || '0';
  time.value = data.time || '';
  byId('visibility').value = data.hideResults ? 'end' : 'live';
  updateRows(data.maxChoices || '');
}

function hasDraft() {
  const data = draft();
  return data.title || data.description || data.options.some(Boolean) || data.options.length !== 3 ||
    data.multiple || data.deadline !== '0' || data.hideResults;
}

function validPoll() {
  const data = draft();
  const question = clean(data.title);
  if (!question) return showError(m.noTitle, title);
  const options = [];
  for (const input of inputs()) {
    const value = clean(input.value);
    if (!value) continue;
    if (options.includes(value)) return showError(m.duplicate, input);
    options.push(value);
  }
  if (options.length < 2) return showError(m.tooFew, inputs().find(input => !input.value.trim()));
  const endsAt = deadlineISO(data);
  if (data.deadline !== '0' && (!endsAt || Date.parse(endsAt) <= Date.now())) {
    return showError(m.future, time);
  }
  return {
    title: question, description: desc.value.trim(), options, multiple, endsAt,
    maxChoices: multiple ? Math.min(options.length, data.maxChoices || options.length) : 1,
    hideResults: data.hideResults
  };
}

function bulkAdd() {
  const area = element('textarea');
  area.rows = 7;
  area.maxLength = 2200;
  area.placeholder = m.bulkHint;
  area.setAttribute('aria-label', m.bulkLabel);
  const hint = element('p', 'small', m.bulkInfo);
  const message = element('p', 'error');
  message.setAttribute('role', 'alert');
  const submit = button(m.addOption, 'primary', () => {
    const existing = inputs().map(input => clean(input.value)).filter(Boolean);
    const values = [...new Set([...existing, ...area.value.split(/\r?\n/).map(clean).filter(Boolean)])];
    if (values.length <= new Set(existing).size) message.textContent = m.bulkEmpty;
    else if (values.length > 20) message.textContent = m.tooMany;
    else if (values.some(value => value.length > 100)) message.textContent = m.tooLong;
    else {
      list.replaceChildren();
      values.forEach(appendOption);
      if (values.length < 2) appendOption();
      updateRows();
      modal.close();
    }
  });
  const actions = element('div', 'actions');
  actions.append(button(m.cancel, 'secondary', () => modal.close()), submit);
  dialog(m.bulkTitle, area, hint, message, actions);
  area.focus();
}

export function initEditor(create) {
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem('vote:draft')); } catch {}
  load(saved || {});
  byId('templates').onclick = () => {
    const items = templates.map(template => {
      const control = button('', 'template', () => {
        const apply = () => { load(template); modal.close(); title.focus(); };
        if (hasDraft()) confirmAction(m.useTemplate, m.replaceDraft, m.templateBtn, apply);
        else apply();
      }, template.icon);
      const copy = element('span', '', template.name);
      copy.append(element('small', '', template.title));
      control.append(copy);
      return control;
    });
    dialog(m.chooseTemplate, ...items);
  };
  byId('add-description').onclick = () => {
    descriptionExpanded(desc.hidden);
    if (!desc.hidden) desc.focus();
  };
  byId('add-option').onclick = () => {
    if (list.children.length >= 20) return;
    const input = appendOption();
    updateRows();
    input.focus();
  };
  byId('bulk').onclick = bulkAdd;
  byId('reset').onclick = () => {
    if (hasDraft()) confirmAction(m.resetPoll, m.resetInfo, m.resetConfirm, () => load());
    else title.focus();
  };
  byId('expand').onclick = () => {
    const card = element('div', 'ballot');
    preview(card);
    dialog(m.pollPreview, card, element('p', 'small', m.trialInfo));
  };
  byId('single').onclick = () => { setMode(false); sync(); };
  byId('multiple').onclick = () => { setMode(true); sync(); };
  composer.addEventListener('input', sync);
  composer.onsubmit = async event => {
    event.preventDefault();
    if (publish.disabled) return;
    const data = validPoll();
    if (!data) return;
    composer.inert = true;
    publish.disabled = true;
    publish.textContent = m.creating;
    try {
      await create(data, deadline.value);
      load();
    } catch (err) {
      showError(err.message);
    } finally {
      composer.inert = false;
      publish.disabled = false;
      publish.replaceChildren(icon('Send'), m.publish);
    }
  };
}
