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
  use.setAttribute('href', 'icons.svg#' + name);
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
  const cancel = button('取消', 'secondary', () => modal.close());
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
  return new Date(iso).toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
  });
}

export function ballotHeader(poll) {
  const part = document.createDocumentFragment();
  part.append(element('h2', '', poll.title));
  if (poll.description) part.append(element('p', 'description', poll.description));
  const meta = element('div', 'meta');
  const type = poll.multiple ? '多选，最多 ' + poll.maxChoices + ' 项' : '单选';
  const time = element('span');
  time.append(icon('Clock3'), poll.endsAt ? formatTime(poll.endsAt) + ' 截止' : '不限时间');
  const privacy = element('span');
  privacy.append(icon('ShieldCheck'), '匿名投票');
  meta.append(element('span', 'tag', type), privacy, time);
  part.append(meta);
  return part;
}

// The same choice controls power the preview and the shared ballot.
export function choicesForm(poll, onSubmit, initial = []) {
  const form = element('form');
  const answers = element('div', 'answers');
  const submit = element('button', 'primary', '提交投票');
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
      if (tooMany) error.textContent = '最多可选 ' + poll.maxChoices + ' 项';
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
  const toggle = byId('theme');
  function update() {
    const dark = document.documentElement.dataset.theme === 'dark';
    toggle.replaceChildren(icon(dark ? 'Sun' : 'Moon'));
    toggle.title = dark ? '切换到浅色模式' : '切换到深色模式';
    toggle.setAttribute('aria-label', toggle.title);
  }
  update();
  toggle.onclick = () => {
    const html = document.documentElement;
    html.dataset.theme = html.dataset.theme === 'dark' ? 'light' : 'dark';
    update();
    try { localStorage.setItem('vote:theme', html.dataset.theme); } catch {}
  };
  const help = [
    ['怎样发起投票？', '填写标题和至少两个不同的选项，选择单选或多选。创建后，复制投票链接发给朋友。拿到链接的人都可以打开投票并转发。'],
    ['投票需要登录吗？', '无需登录或填写姓名。每个浏览器凭据在同一场投票中只能提交一次，提交后无法修改。换设备、使用隐私窗口或清除浏览器数据后，系统会视为新的参与者。'],
    ['谁能看到结果？', '实时可见时，持有链接的人都可查看汇总票数。选择结束后可见时，投票结束前所有人只能看到参与人数，包括发起人。多选题按参与人数计算各项比例。'],
    ['如何找回或管理投票？', '在创建时使用的浏览器中打开“我的投票”，可以复制链接、提前结束或永久删除投票。管理凭据仅保存在该浏览器中，清除网站数据后会失去管理权限。'],
    ['截止时间怎么计算？', '自定义时间按你的设备时区设置，每位参与者看到的是自己的本地时间。不设截止时间时，发起人可以手动结束。']
  ];
  byId('help').onclick = () => {
    dialog('使用帮助', ...help.map(([question, answer], index) => {
      const item = element('details');
      item.open = index === 0;
      item.append(element('summary', '', question), element('p', '', answer));
      return item;
    }));
  };
}
