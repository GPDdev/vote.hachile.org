import { byId, icon, element, button, dialog, modal, confirmAction, ballotHeader, choicesForm } from './ui.js';

const templates = [
  { icon: 'MapPin', name: '团建去向', title: '周末团建去哪里？', options: ['户外露营', '桌游派对', '密室逃脱'] },
  { icon: 'CalendarDays', name: '时间征集', title: '哪几个时段方便开会？', options: ['周五晚上', '周六上午', '周六下午', '周日晚上'], multiple: true },
  { icon: 'Utensils', name: '聚餐选择', title: '今天聚餐吃什么？', options: ['火锅', '烧烤', '家常菜'] },
  { icon: 'Vote', name: '提案表决', title: '是否通过本次社群提案？', options: ['赞成', '反对', '弃权'] }
];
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
  control.replaceChildren(icon(open ? 'ChevronDown' : 'Plus'), open ? '收起描述' : desc.value ? '编辑描述' : '添加描述');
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
  const options = filled.length >= 2 ? filled : data.options.map((value, i) => value.trim() || '选项 ' + (i + 1));
  const poll = {
    ...data,
    title: example ? templates[0].title : data.title.trim() || '投票标题',
    options: example ? templates[0].options : options,
    maxChoices: Math.min(data.maxChoices || options.length, options.length),
    endsAt: deadlineISO(data)
  };
  function show(selected) {
    const form = choicesForm(poll, picks => {
      const note = element('p', 'ballot-note', '试投成功，未计入正式结果');
      const reset = button('重新试投', 'link', () => show(picks), 'RotateCcw');
      container.replaceChildren(ballotHeader(poll), note, reset);
    }, selected);
    container.replaceChildren(ballotHeader(poll), form);
    if (poll.hideResults) container.append(element('p', 'small', '投票结束后公布结果'));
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
    input.placeholder = '选项 ' + (index + 1);
    input.setAttribute('aria-label', input.placeholder);
    row.querySelector('.handle').setAttribute('aria-label', '拖动或用方向键调整' + input.placeholder);
    const remove = row.querySelector('.delete-option');
    remove.setAttribute('aria-label', '删除' + input.placeholder);
    remove.disabled = count <= 2;
  }
  byId('add-option').disabled = count >= 20;
  limit.replaceChildren(new Option('不限项数', ''));
  for (let i = 2; i < count; i++) limit.add(new Option(i + ' 项', String(i)));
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
  handle.title = '拖动排序，也可使用上下方向键';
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
  if (!question) return showError('请输入投票标题。', title);
  const options = [];
  for (const input of inputs()) {
    const value = clean(input.value);
    if (!value) continue;
    if (options.includes(value)) return showError('选项不能重复，请修改相同的内容。', input);
    options.push(value);
  }
  if (options.length < 2) return showError('请填写至少两个不同的选项。', inputs().find(input => !input.value.trim()));
  const endsAt = deadlineISO(data);
  if (data.deadline !== '0' && (!endsAt || Date.parse(endsAt) <= Date.now())) {
    return showError('请选择晚于当前时间的截止时间。', time);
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
  area.placeholder = '每行一个选项，最多 20 项';
  area.setAttribute('aria-label', '批量选项');
  const hint = element('p', 'small', '已有内容会保留，空行和重复项会自动跳过。');
  const message = element('p', 'error');
  message.setAttribute('role', 'alert');
  const submit = button('添加选项', 'primary', () => {
    const existing = inputs().map(input => clean(input.value)).filter(Boolean);
    const values = [...new Set([...existing, ...area.value.split(/\r?\n/).map(clean).filter(Boolean)])];
    if (values.length <= new Set(existing).size) message.textContent = '请输入新选项。';
    else if (values.length > 20) message.textContent = '合计最多可添加 20 项。';
    else if (values.some(value => value.length > 100)) message.textContent = '每个选项最多 100 个字符。';
    else {
      list.replaceChildren();
      values.forEach(appendOption);
      if (values.length < 2) appendOption();
      updateRows();
      modal.close();
    }
  });
  const actions = element('div', 'actions');
  actions.append(button('取消', 'secondary', () => modal.close()), submit);
  dialog('批量添加选项', area, hint, message, actions);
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
        if (hasDraft()) confirmAction('使用模板？', '当前内容和设置将被模板替换。', '使用模板', apply);
        else apply();
      }, template.icon);
      const copy = element('span', '', template.name);
      copy.append(element('small', '', template.title));
      control.append(copy);
      return control;
    });
    dialog('选择模板', ...items);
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
    if (hasDraft()) confirmAction('重置投票？', '将清空已填写的内容并恢复默认设置。', '确认重置', () => load());
    else title.focus();
  };
  byId('expand').onclick = () => {
    const card = element('div', 'ballot');
    preview(card);
    dialog('投票预览', card, element('p', 'small', '试投不会计入结果。'));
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
    publish.textContent = '正在创建…';
    try {
      await create(data, deadline.value);
      load();
    } catch (err) {
      showError(err.message);
    } finally {
      composer.inert = false;
      publish.disabled = false;
      publish.replaceChildren(icon('Send'), '创建并分享');
    }
  };
}
