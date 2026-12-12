import {
  byId, element, icon, button, initHeader, dialog, modal, confirmAction,
  notify, formatTime, ballotHeader, choicesForm
} from './ui.js';
import { initEditor } from './editor.js';
import { createPoll, fetchPoll, vote, closePoll, deletePoll, historyEntries } from './api.js?v=unigun';
import { pollBookmark, showBookmarks, saveNotice } from './bookmarks.js';

const detail = byId('poll');
const mine = byId('mine');
const pollLink = id => '#poll/' + id;
const isHere = id => location.hash === pollLink(id);
let updateTimer;
let viewVersion = 0;
let showingResults = false;
let created;
let filter = 'created';

function link(text, href, classes, glyph) {
  const a = element('a', classes);
  a.href = href;
  if (glyph) a.append(icon(glyph));
  a.append(text);
  return a;
}

function share(poll, first = false) {
  const url = new URL(pollLink(poll.id), location.href).href;
  const field = element('input', 'link-input');
  field.value = url;
  field.readOnly = true;
  field.setAttribute('aria-label', '投票链接');
  field.onclick = () => field.select();
  const actions = element('div', 'actions');
  const copy = button('复制链接', 'primary', async () => {
    try {
      await navigator.clipboard.writeText(url);
      modal.close();
      notify('投票链接已复制');
    } catch {
      field.select();
      copy.textContent = '请手动复制上方链接';
    }
  }, 'Copy');
  if (navigator.share) {
    actions.append(button('分享', 'secondary', async () => {
      try { await navigator.share({ title: poll.title, text: poll.title, url }); }
      catch (err) { if (err.name !== 'AbortError') field.select(); }
    }, 'Share2'));
  }
  actions.append(copy);
  const intro = element('p', '', '把链接发给朋友，收到链接的人都可以参与。');
  dialog(first ? '投票已创建' : '分享投票', intro, field, actions);
  copy.focus();
}

function showHistory() {
  const head = element('div', 'form-head');
  const tabs = element('div', 'segment');
  for (const [key, label] of [['created', '我发起的'], ['voted', '我参与的']]) {
    const tab = button(label, '', () => { filter = key; showHistory(); });
    tab.setAttribute('aria-pressed', String(key === filter));
    tabs.append(tab);
  }
  head.append(element('h1', '', '我的投票'), tabs);
  const list = element('div', 'history');
  const entries = historyEntries().filter(record => filter === 'created' ? record.ownerToken : record.voted);
  mine.replaceChildren(head, element('p', 'small', '仅显示此浏览器保存的记录。'), list);
  if (!entries.length) {
    const empty = element('div', 'empty-state');
    const art = element('img');
    art.alt = '';
    art.src = 'ballot.webp';
    empty.append(art, element('h2', '', filter === 'created' ? '还没有发起投票' : '还没有参与投票'),
      link('发起投票', '#create', 'button primary', 'Plus'));
    list.append(empty);
    return;
  }
  for (const record of entries) {
    const row = link('', pollLink(record.id), 'history-row');
    const copy = element('div');
    const closed = record.closed || (record.endsAt && Date.parse(record.endsAt) <= Date.now());
    const pending = !record.createdAt;
    const tag = element('span', closed || pending ? 'status closed' : 'status',
      pending ? '待核实' : closed ? '已结束' : '进行中');
    const date = pending ? '打开以检查创建状态' : '创建于 ' + formatTime(record.createdAt);
    copy.append(element('strong', '', record.title), element('span', 'row-detail', date));
    row.append(copy, tag, icon('ChevronRight'));
    list.append(row);
  }
}

function results(poll) {
  const section = element('div');
  const heading = element('div', 'meta-row result-heading');
  heading.append(element('strong', '', poll.closed ? '最终结果' : '投票结果'),
    element('span', '', poll.totalVotes + ' 人参与'));
  section.append(heading);
  if (!poll.counts) {
    const info = element('p', 'ballot-note', '投票结束后公布结果');
    section.append(info);
    if (poll.myChoices.length) {
      const voted = poll.myChoices.map(i => poll.options[i]).join('、');
      section.append(element('p', 'ballot-note', '你的选择为“' + voted + '”'));
    }
    return section;
  }
  const rows = element('div', 'answers');
  poll.options.forEach((option, i) => {
    const row = element('div', 'result');
    const count = poll.counts[i];
    const percent = poll.totalVotes ? Math.round(1000 * count / poll.totalVotes) / 10 : 0;
    const bar = element('span', 'bar');
    bar.style.width = percent + '%';
    row.append(bar, element('span', '', option));
    if (poll.myChoices.includes(i)) {
      const mark = element('span', 'row-detail');
      mark.title = '你的选择';
      mark.setAttribute('aria-label', '你的选择');
      mark.append(icon('Check'));
      row.append(mark);
    }
    row.append(element('span', 'numbers', count + ' 票 (' + percent + '%)'));
    rows.append(row);
  });
  section.append(rows);
  if (poll.multiple) section.append(element('p', 'small', '比例按参与人数计算，多选时合计可能超过 100%。'));
  return section;
}

function ownerTools(poll) {
  const controls = element('div', 'owner-tools');
  async function manage(remove) {
    controls.inert = true;
    try {
      if (remove) {
        await deletePoll(poll.id);
        if (isHere(poll.id)) {
          filter = 'created';
          location.hash = 'mine';
          notify('投票已删除');
        }
      } else {
        const closed = await closePoll(poll.id);
        if (isHere(poll.id)) renderPoll(closed);
      }
    } catch (err) {
      notify(err.message);
    } finally {
      controls.inert = false;
    }
  }
  if (!poll.closed) {
    controls.append(button('结束投票', '', () => confirmAction(
      '提前结束投票？', '结束后将停止接收新选票，持有链接的人都可以查看最终结果。', '结束投票', () => manage(false)
    ), 'CircleStop'));
  }
  controls.append(button('删除投票', 'danger', () => confirmAction(
    '删除投票？', '投票和全部选票将被永久删除，原有链接也会失效。', '永久删除', () => manage(true)
  ), 'Trash2'));
  return controls;
}

function renderPoll(poll) {
  clearInterval(updateTimer);
  const version = ++viewVersion;
  document.title = poll.title + ' | Hachile Vote';
  const actions = element('div', 'actions');
  actions.append(link('我的投票', '#mine', 'button back', 'ArrowLeft'),
    pollBookmark(poll.id),
    button('分享投票', 'secondary', () => share(poll), 'Link2'));
  const card = element('div', 'panel ballot');
  card.append(ballotHeader(poll));
  const voted = poll.myChoices.length > 0;
  const display = poll.closed || voted || showingResults;
  if (display) {
    const stats = results(poll);
    card.append(stats);
    if (voted) card.append(element('p', 'ballot-note', '你已参与本次投票'));
    if (!poll.closed && !voted) {
      card.append(button('返回投票', 'primary', () => {
        showingResults = false;
        renderPoll(poll);
      }));
    }
  } else {
    const form = choicesForm(poll, async choices => {
      try {
        const saved = await vote(poll.id, choices);
        if (isHere(poll.id)) {
          renderPoll(saved);
          notify('投票成功');
        }
      } catch (err) {
        if (!['poll_closed', 'already_voted'].includes(err.code)) throw err;
        if (isHere(poll.id)) {
          notify(err.message);
          await openPoll(poll.id);
        }
      }
    });
    card.append(form);
    if (poll.hideResults) {
      card.append(element('p', 'ballot-note', poll.totalVotes + ' 人参与，结束后公布结果'));
    } else {
      card.append(button('查看结果（' + poll.totalVotes + ' 人参与）', 'link', async () => {
        showingResults = true;
        await openPoll(poll.id);
      }));
    }
  }
  if (poll.owner) card.append(ownerTools(poll));
  detail.replaceChildren(actions, saveNotice(), card);
  if (poll.closed) return;

  // Keep an in-progress selection intact when other participants vote.
  const refresh = async () => {
    if (document.hidden || version !== viewVersion || modal.open) return;
    try {
      const next = await fetchPoll(poll.id);
      if (version !== viewVersion || !isHere(poll.id) || modal.open) return;
      if (next.closed || next.myChoices.length !== poll.myChoices.length ||
          (display && next.totalVotes !== poll.totalVotes)) {
        renderPoll(next);
      } else if (!display) {
        const count = card.querySelector('.link, .ballot-note');
        count.textContent = next.hideResults ? next.totalVotes + ' 人参与，结束后公布结果'
          : '查看结果（' + next.totalVotes + ' 人参与）';
      }
    } catch (err) {
      if (version === viewVersion && err.code === 'not_found') showFailure(err, poll.id);
    }
  };
  updateTimer = setInterval(refresh, 15000);
}

function showFailure(err, id) {
  clearInterval(updateTimer);
  const card = element('div', 'panel empty-state');
  card.append(element('h2', '', err.message));
  if (err.code !== 'not_found') card.append(button('重新加载', 'secondary', () => openPoll(id), 'RefreshCw'));
  card.append(link('发起新投票', '#create', 'button primary'));
  detail.replaceChildren(card);
}

async function openPoll(id) {
  const version = ++viewVersion;
  try {
    if (!/^[a-f0-9-]{36}$/.test(id)) {
      showFailure({code: 'not_found', message: '投票链接无效'}, id);
      return;
    }
    const data = created?.id === id ? created : await fetchPoll(id);
    if (version !== viewVersion || !isHere(id)) return;
    renderPoll(data);
    if (created?.id === id) {
      created = null;
      share(data, true);
    }
  } catch (err) {
    if (version === viewVersion && isHere(id)) showFailure(err, id);
  }
}

function route() {
  ++viewVersion;
  clearInterval(updateTimer);
  modal.close();
  showingResults = false;
  const hash = location.hash;
  const current = hash.startsWith('#poll/') ? 'poll' : hash === '#mine' ? 'mine' : 'create';
  for (const id of ['create', 'mine', 'poll']) {
    byId(id).hidden = id !== current;
    const nav = byId('nav-' + id);
    if (!nav) continue;
    if (id === current) nav.setAttribute('aria-current', 'page');
    else nav.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
  showBookmarks(current === 'mine');
  if (current === 'poll') {
    detail.replaceChildren(element('p', 'ballot-note', '正在打开投票…'));
    openPoll(hash.slice(6));
  } else if (current === 'mine') {
    document.title = '我的投票 | Hachile Vote';
    showHistory();
  } else {
    document.title = '发起投票 | Hachile Vote';
  }
}

initHeader();
initEditor(async (data, deadline) => {
  created = await createPoll(data, deadline);
  location.hash = pollLink(created.id);
});
window.addEventListener('hashchange', route);
window.addEventListener('storage', () => { if (!mine.hidden) showHistory(); });
route();
