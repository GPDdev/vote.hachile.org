const SITE = 'https://vote.hachile.org';
const POLL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TOKEN = /^[0-9a-f]{64}$/;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const MAX_BYTES = 24 * 1024;
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

class ApiError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.status = status;
  }
}

async function hash(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

function tokenHash(id, role, token) {
  if (typeof token !== 'string' || !TOKEN.test(token)) throw new ApiError('invalid_token');
  // A browser's voter identifier must not be reusable across polls or as an owner key.
  return hash(`${id}:${role}:${token}`);
}

async function readBody(request) {
  if (!request.body || !/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) {
    throw new ApiError('invalid_json');
  }
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES) throw new ApiError('body_too_large', 413);
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let body = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_BYTES) {
      await reader.cancel();
      throw new ApiError('body_too_large', 413);
    }
    body += decoder.decode(value, { stream: true });
  }
  let parsed;
  try {
    parsed = JSON.parse(body + decoder.decode());
  } catch {
    throw new ApiError('invalid_json');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ApiError('invalid_json');
  return parsed;
}

function cleanText(raw, limit, field) {
  if (typeof raw !== 'string') throw new ApiError('invalid_' + field);
  let text = raw.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ').trim();
  if (field !== 'description') text = text.replace(/\s+/g, ' ');
  if (text.length > limit || (!text && field !== 'description')) throw new ApiError('invalid_' + field);
  return text;
}

function deadline(raw) {
  if (raw == null) return null;
  const format = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/;
  if (typeof raw !== 'string' || !format.test(raw) || !Number.isFinite(Date.parse(raw))) {
    throw new ApiError('invalid_deadline');
  }
  const day = raw.slice(0, 10);
  const iso = new Date(raw).toISOString();
  if (new Date(day).toISOString().slice(0, 10) !== day || iso.length !== 24) {
    throw new ApiError('invalid_deadline');
  }
  return iso;
}

function validatePoll(data) {
  if (typeof data.id !== 'string' || !POLL_ID.test(data.id) ||
      typeof data.multiple !== 'boolean' || typeof data.hideResults !== 'boolean') {
    throw new ApiError('invalid_poll');
  }
  const title = cleanText(data.title, 100, 'title');
  const description = cleanText(data.description ?? '', 1000, 'description');
  if (!Array.isArray(data.options) || data.options.length < 2 || data.options.length > 20) {
    throw new ApiError('invalid_options');
  }
  const options = data.options.map(value => cleanText(value, 100, 'options'));
  if (new Set(options).size !== options.length) throw new ApiError('invalid_options');
  const { maxChoices } = data;
  if (!Number.isInteger(maxChoices) || maxChoices < 1 || maxChoices > options.length ||
      data.multiple !== (maxChoices > 1)) throw new ApiError('invalid_max_choices');
  return { title, description, options, maxChoices, endsAt: deadline(data.endsAt), hideResults: data.hideResults };
}

async function getPoll(db, id, voterHash, ownerHash) {
  const poll = await db.prepare(`
    SELECT title, description, options, max_choices, hide_results, created_at, ends_at,
           (closed OR (ends_at IS NOT NULL AND ends_at <= ${NOW})) AS finished,
           (owner_hash = ?) AS owner, total_votes, counts, b.choices
    FROM polls p
    LEFT JOIN ballots b ON b.poll_id = p.id AND b.voter_hash = ?
    WHERE p.id = ?
  `).bind(ownerHash, voterHash, id).first();
  if (!poll) throw new ApiError('not_found', 404);
  return {
    id, title: poll.title, description: poll.description, options: JSON.parse(poll.options),
    multiple: poll.max_choices > 1, maxChoices: poll.max_choices,
    endsAt: poll.ends_at, hideResults: !!poll.hide_results, createdAt: poll.created_at,
    closed: !!poll.finished, owner: !!poll.owner, totalVotes: poll.total_votes,
    counts: poll.hide_results && !poll.finished ? null : JSON.parse(poll.counts),
    myChoices: poll.choices ? JSON.parse(poll.choices) : [],
  };
}

async function createPoll(db, data) {
  const draft = validatePoll(data);
  const { id } = data;
  const ownerHash = await tokenHash(id, 'owner', data.ownerToken);
  const voterHash = await tokenHash(id, 'voter', data.voterToken);
  const options = JSON.stringify(draft.options);
  const counts = JSON.stringify(draft.options.map(() => 0));
  const result = await db.prepare(`
    INSERT INTO polls (id, title, description, options, max_choices, ends_at, hide_results, owner_hash, counts)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ? IS NULL OR ? > ${NOW}
    ON CONFLICT(id) DO NOTHING
  `).bind(id, draft.title, draft.description, options, draft.maxChoices, draft.endsAt,
    Number(draft.hideResults), ownerHash, counts, draft.endsAt, draft.endsAt).run();
  // A lost response can lead to a retry after the deadline. Only an identical
  // request by the same creator can reuse an existing poll ID.
  if (!result.meta.changes && draft.endsAt && draft.endsAt <= new Date().toISOString()) {
    const found = await db.prepare('SELECT 1 FROM polls WHERE id = ?').bind(id).first();
    if (!found) throw new ApiError('invalid_deadline');
  }
  const poll = await getPoll(db, id, voterHash, ownerHash);
  if (!poll.owner || draft.title !== poll.title || draft.description !== poll.description ||
      options !== JSON.stringify(poll.options) || draft.maxChoices !== poll.maxChoices ||
      draft.endsAt !== poll.endsAt || draft.hideResults !== poll.hideResults) {
    throw new ApiError('id_conflict', 409);
  }
  return { status: result.meta.changes ? 201 : 200, body: poll };
}

async function vote(db, id, data, ownerHash) {
  const voterHash = await tokenHash(id, 'voter', data.voterToken);
  const { choices } = data;
  if (!Array.isArray(choices) || !choices.length || choices.length > 20 ||
      choices.some(index => !Number.isInteger(index) || index < 0) ||
      new Set(choices).size !== choices.length) throw new ApiError('invalid_choices');
  choices.sort((a, b) => a - b);
  const encoded = JSON.stringify(choices);
  // Check the deadline and limits in the same statement as the unique insert.
  const result = await db.prepare(`
    INSERT INTO ballots (poll_id, voter_hash, choices)
    SELECT id, ?, ? FROM polls
    WHERE id = ? AND closed = 0 AND (ends_at IS NULL OR ends_at > ${NOW})
      AND max_choices >= ? AND json_array_length(options) > ?
    ON CONFLICT(poll_id, voter_hash) DO NOTHING
  `).bind(voterHash, encoded, id, choices.length, choices.at(-1)).run();
  const poll = await getPoll(db, id, voterHash, ownerHash);
  if (result.meta.changes) return { status: 201, body: poll };
  if (poll.myChoices.length) {
    if (encoded !== JSON.stringify(poll.myChoices)) throw new ApiError('already_voted', 409);
    return { body: poll };
  }
  if (poll.closed) throw new ApiError('poll_closed', 409);
  throw new ApiError('invalid_choices');
}

async function manage(db, id, data, deleting) {
  const ownerHash = await tokenHash(id, 'owner', data.ownerToken);
  if (deleting) {
    const result = await db.prepare('DELETE FROM polls WHERE id = ? AND owner_hash = ?').bind(id, ownerHash).run();
    if (!result.meta.changes && await db.prepare('SELECT 1 FROM polls WHERE id = ?').bind(id).first()) {
      throw new ApiError('forbidden', 403);
    }
    return { body: { ok: true } };
  }
  const voterHash = await tokenHash(id, 'voter', data.voterToken);
  await db.prepare('UPDATE polls SET closed = 1 WHERE id = ? AND owner_hash = ?').bind(id, ownerHash).run();
  const poll = await getPoll(db, id, voterHash, ownerHash);
  if (!poll.owner) throw new ApiError('forbidden', 403);
  return { body: poll };
}

async function route(request, env, path) {
  const { method, headers } = request;
  const db = env.DB;
  if (method === 'GET' && path === '/api/health') {
    await db.prepare('SELECT 1 FROM polls LIMIT 1').first();
    return { body: { ok: true } };
  }

  const creating = path === '/api/polls';
  const match = path.match(/^\/api\/polls\/([^/]+)(?:\/(votes|close))?$/);
  const id = match?.[1];
  const action = match?.[2];
  if (!creating && !POLL_ID.test(id)) throw new ApiError('not_found', 404);
  if (method === 'GET' && id && !action) {
    const voter = headers.get('X-Voter-Token');
    const owner = headers.get('X-Owner-Token');
    return { body: await getPoll(db, id, voter ? await tokenHash(id, 'voter', voter) : null,
      owner ? await tokenHash(id, 'owner', owner) : null) };
  }
  const deleting = method === 'DELETE' && id && !action;
  if (!deleting && !(method === 'POST' && (creating || action))) throw new ApiError('method_not_allowed', 405);
  if (!headers.has('Origin')) throw new ApiError('forbidden_origin', 403);
  const limiter = creating ? env.CREATIONS : env.WRITES;
  const key = await hash(headers.get('CF-Connecting-IP') || 'local');
  if (!(await limiter.limit({ key })).success) throw new ApiError('rate_limited', 429);
  const data = await readBody(request);
  if (creating) return createPoll(db, data);
  if (action === 'votes') {
    const owner = headers.get('X-Owner-Token');
    return vote(db, id, data, owner ? await tokenHash(id, 'owner', owner) : null);
  }
  return manage(db, id, data, deleting);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin', 'X-Content-Type-Options': 'nosniff' });
    const reply = (body, status = 200) => Response.json(body, { status, headers });
    if (origin !== null) {
      // Wrangler can rewrite the request URL to the production custom domain.
      const local = (env.LOCAL_DEV === '1' || LOCAL_ORIGIN.test(url.origin)) && LOCAL_ORIGIN.test(origin);
      if (origin !== SITE && !local) return reply({ error: 'forbidden_origin' }, 403);
      headers.set('Access-Control-Allow-Origin', origin);
    }
    if (request.method === 'OPTIONS') {
      if (!origin) return reply({ error: 'forbidden_origin' }, 403);
      headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Owner-Token, X-Voter-Token');
      headers.set('Access-Control-Max-Age', '600');
      return new Response(null, { status: 204, headers });
    }
    try {
      const { body, status } = await route(request, env, url.pathname);
      return reply(body, status);
    } catch (error) {
      if (error instanceof ApiError) return reply({ error: error.message }, error.status);
      console.error('Vote API failure', error.name);
      return reply({ error: 'server_error' }, 500);
    }
  },
};
