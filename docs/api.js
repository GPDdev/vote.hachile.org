const local = ['localhost', '127.0.0.1'].includes(location.hostname);
const endpoint = local ? 'http://' + location.hostname + ':8787' : 'https://vote-api.hachile.org';
const storageKey = id => 'vote:poll:' + id;
const messages = {
  invalid_title: '标题长度应为 1 至 100 个字符。',
  invalid_description: '描述最多 1000 个字符。',
  invalid_options: '请填写 2 至 20 个不同的选项，每项最多 100 个字符。',
  invalid_choices: '请选择有效的投票选项。',
  invalid_deadline: '截止时间已过，请重新设置。',
  already_voted: '此浏览器已经参与过本次投票。',
  poll_closed: '投票已结束。',
  forbidden: '管理凭据无效，请在创建投票的浏览器中操作。',
  not_found: '这场投票不存在或已被删除。',
  rate_limited: '操作过于频繁，请稍后再试。',
  storage: '请开启浏览器的网站存储权限，以保存投票凭据。',
  id_conflict: '创建信息有变化，请重新提交。'
};

function failure(code) {
  const error = new Error(messages[code] || '暂时无法连接投票服务，请稍后重试。');
  error.code = code;
  return error;
}

function token() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
}

function stored(id) {
  try {
    return JSON.parse(localStorage.getItem(storageKey(id))) || {};
  } catch {
    return {};
  }
}

function save(id, record) {
  try {
    localStorage.setItem(storageKey(id), JSON.stringify(record));
  } catch {
    throw failure('storage');
  }
}

function voterToken() {
  try {
    const key = 'vote:voter';
    if (!localStorage.getItem(key)) localStorage.setItem(key, token());
    return localStorage.getItem(key);
  } catch {
    throw failure('storage');
  }
}

export function historyEntries() {
  try {
    return Object.keys(localStorage).filter(key => key.startsWith('vote:poll:'))
      .map(key => stored(key.slice('vote:poll:'.length)))
      .filter(entry => entry.id && entry.title && (entry.ownerToken || entry.voted))
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

function remember(poll) {
  if (poll.owner || poll.myChoices.length) {
    const record = stored(poll.id);
    save(poll.id, {
      id: poll.id, ownerToken: poll.owner ? record.ownerToken : undefined,
      title: poll.title, savedAt: record.savedAt || Date.now(),
      voted: !!poll.myChoices.length, closed: poll.closed, endsAt: poll.endsAt,
      createdAt: poll.createdAt
    });
  }
  return poll;
}

async function request(path, method = 'GET', data, headers = {}) {
  if (data) headers['Content-Type'] = 'application/json';
  let response, body;
  try {
    response = await fetch(endpoint + '/api/polls' + path, {
      method, body: data ? JSON.stringify(data) : undefined, headers,
      signal: AbortSignal.timeout(18000), cache: 'no-store', credentials: 'omit'
    });
    body = await response.json();
  } catch {
    throw failure('network');
  }
  if (!response.ok) throw failure(body.error);
  return body;
}

// Keep credentials before sending, so a lost response cannot orphan a new poll.
export async function createPoll(data, deadline) {
  const voter = voterToken();
  const attemptKey = 'vote:pending';
  let attempt;
  try { attempt = JSON.parse(sessionStorage.getItem(attemptKey)); } catch {}
  const signature = JSON.stringify({ ...data, endsAt: deadline === 'custom' ? data.endsAt : deadline });
  if (!attempt || attempt.signature !== signature) {
    attempt = { id: crypto.randomUUID(), ownerToken: token(), signature, endsAt: data.endsAt };
    try { sessionStorage.setItem(attemptKey, JSON.stringify(attempt)); } catch { throw failure('storage'); }
  }
  const { id, ownerToken, endsAt } = attempt;
  save(id, { id, ownerToken, title: data.title, savedAt: Date.now() });
  try {
    const poll = await request('', 'POST', { ...data, endsAt, id, ownerToken, voterToken: voter });
    sessionStorage.removeItem(attemptKey);
    return remember(poll);
  } catch (err) {
    if (!['network', 'server_error', 'storage'].includes(err.code)) {
      localStorage.removeItem(storageKey(id));
      sessionStorage.removeItem(attemptKey);
    }
    throw err;
  }
}

// A saved link must not create a voter token, read local credentials or change history.
export async function previewPoll(id) {
  const { title, closed, createdAt } = await request('/' + id);
  return { title, closed, createdAt };
}

export async function fetchPoll(id) {
  const headers = {};
  try { headers['X-Voter-Token'] = voterToken(); } catch {}
  const { ownerToken } = stored(id);
  if (ownerToken) headers['X-Owner-Token'] = ownerToken;
  try {
    return remember(await request('/' + id, 'GET', null, headers));
  } catch (err) {
    if (err.code === 'not_found') {
      try { localStorage.removeItem(storageKey(id)); } catch {}
    }
    throw err;
  }
}

export async function vote(id, choices) {
  const { ownerToken } = stored(id);
  const headers = ownerToken ? { 'X-Owner-Token': ownerToken } : {};
  return remember(await request('/' + id + '/votes', 'POST', { choices, voterToken: voterToken() }, headers));
}

export async function closePoll(id) {
  const { ownerToken } = stored(id);
  return remember(await request('/' + id + '/close', 'POST', { ownerToken, voterToken: voterToken() }));
}

export async function deletePoll(id) {
  await request('/' + id, 'DELETE', { ownerToken: stored(id).ownerToken });
  localStorage.removeItem(storageKey(id));
}
