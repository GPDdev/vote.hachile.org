import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../index.js';

const token = 'a'.repeat(64);
const other = 'b'.repeat(64);
const ownerToken = 'c'.repeat(64);
const frontend = 'https://vote.hachile.org';
const api = 'https://vote-api.hachile.org';
const draft = {
  id: crypto.randomUUID(), title: 'Pick a day', description: 'One weekly meeting',
  options: ['Monday', 'Friday', 'Sunday'], multiple: false, maxChoices: 1, endsAt: null,
  hideResults: false, voterToken: token, ownerToken,
};
const collection = '/api/polls';
const pollPath = collection + '/' + draft.id;
const ballots = pollPath + '/votes';
const owner = { ownerToken, voterToken: token };
const headers = { 'X-Voter-Token': token, 'X-Owner-Token': ownerToken };

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../migrations/0001_polls.sql', import.meta.url), 'utf8'));
  const pass = { limit: () => ({ success: true }) };
  const env = {
    CREATIONS: pass, WRITES: pass,
    DB: {
      prepare(sql) {
        const stmt = db.prepare(sql);
        return {
          first: () => stmt.get(),
          bind: (...args) => ({ first: () => stmt.get(...args), run: () => ({ meta: stmt.run(...args) }) }),
        };
      },
    },
  };
  async function call(method, path, data, extra = {}, origin = frontend, host = api) {
    const headers = new Headers({ 'Content-Type': 'application/json', ...extra });
    if (origin) headers.set('Origin', origin);
    const resp = await worker.fetch(new Request(host + path, {
      method, headers, body: JSON.stringify(data),
    }), env);
    const body = resp.status === 204 ? null : await resp.json();
    assert.notEqual(resp.status, 500, JSON.stringify(body));
    return { status: resp.status, headers: resp.headers, body };
  }
  return { db, env, call };
}

test('link-only poll creation is idempotent, credentials stay private and owner controls are enforced', async t => {
  const { db, call } = fixture(t);
  const created = await call('POST', collection, draft);
  assert.equal(created.status, 201);
  assert.equal(created.body.owner, true);
  assert.equal(created.body.closed, false);
  assert.deepEqual(created.body.counts, [0, 0, 0]);
  assert.deepEqual(created.body.myChoices, []);
  assert.equal((await call('POST', collection, draft)).status, 200);
  assert.equal((await call('POST', collection, { ...draft, title: 'New title' })).body.error, 'id_conflict');
  assert.equal((await call('POST', collection, { ...draft, ownerToken: other })).body.error, 'id_conflict');
  assert.equal((await call('GET', collection)).status, 405);
  const visitor = await call('GET', pollPath);
  assert.equal(visitor.body.owner, false);
  assert.equal(visitor.headers.get('Cache-Control'), 'no-store');
  assert.equal((await call('GET', pollPath, undefined, headers)).body.owner, true);
  const stored = db.prepare('SELECT owner_hash FROM polls').get();
  assert.notEqual(stored.owner_hash, ownerToken);
  assert.ok(!JSON.stringify(visitor.body).includes(stored.owner_hash));
  assert.ok(!JSON.stringify(created.body).includes(ownerToken));
  assert.equal((await call('POST', pollPath + '/close', { ...owner, ownerToken: other })).status, 403);
  assert.equal((await call('DELETE', pollPath, { ownerToken: other })).status, 403);
  assert.equal((await call('GET', pollPath)).body.closed, false);
  await call('POST', ballots, { choices: [0], voterToken: token });
  assert.equal((await call('DELETE', pollPath, owner)).body.ok, true);
  assert.equal((await call('GET', pollPath)).status, 404);
  assert.equal(db.prepare('SELECT count(*) AS n FROM ballots').get().n, 0);
  assert.equal((await call('DELETE', pollPath, owner)).status, 200);
});

test('a browser has one immutable ballot, retries do not change or double-count it', async t => {
  const { db, call } = fixture(t);
  await call('POST', collection, draft);
  const vote = choices => call('POST', ballots, { choices, voterToken: token }, headers);
  for (const choices of [[], [0, 1], [3], [0, 0], [-1], [1.5], [null], ['0'], [5e80]]) {
    assert.equal((await vote(choices)).body.error, 'invalid_choices');
  }
  const responses = await Promise.all([vote([2]), vote([2]), vote([2])]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 200, 201]);
  assert.ok(responses.every(r => r.body.owner && r.body.totalVotes === 1));
  assert.equal((await vote([0])).body.error, 'already_voted');
  const second = await call('POST', ballots, { choices: [0], voterToken: other });
  assert.deepEqual(second.body.counts, [1, 0, 1]);
  assert.equal(second.body.totalVotes, 2);
  assert.deepEqual(second.body.myChoices, [0]);
  assert.deepEqual((await call('GET', pollPath)).body.myChoices, []);
  assert.deepEqual((await call('GET', pollPath, undefined, headers)).body.myChoices, [2]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM ballots WHERE voter_hash IN (?, ?)').get(token, other).n, 0);
});

test('hidden multi-choice results only appear after closing, including for the owner', async t => {
  const { call } = fixture(t);
  const config = { ...draft, multiple: true, maxChoices: 2, hideResults: true };
  assert.equal((await call('POST', collection, config)).body.counts, null);
  const submit = (choices, voterToken) => call('POST', ballots, { choices, voterToken });
  assert.equal((await submit([1, 0, 2], token)).body.error, 'invalid_choices');
  const first = await submit([2, 0], token);
  assert.equal(first.body.counts, null);
  assert.deepEqual(first.body.myChoices, [0, 2]);
  assert.equal((await submit([0, 2], token)).status, 200);
  assert.equal((await submit([1, 2], other)).body.totalVotes, 2);
  assert.equal((await call('GET', pollPath, undefined, headers)).body.counts, null);
  const closed = await call('POST', pollPath + '/close', owner);
  assert.equal(closed.body.closed, true);
  assert.deepEqual(closed.body.counts, [1, 1, 2]);
  assert.deepEqual((await call('GET', pollPath)).body.counts, [1, 1, 2]);
  assert.equal((await submit([0], 'd'.repeat(64))).body.error, 'poll_closed');
  assert.equal((await submit([2, 0], token)).status, 200);
});

test('an expired poll rejects new ballots and exposes totals without a scheduled job', async t => {
  const { call, db } = fixture(t);
  const future = '2099-04-02T08:30:00+08:00';
  const response = await call('POST', collection, { ...draft, hideResults: true, endsAt: future });
  assert.equal(response.body.endsAt, '2099-04-02T00:30:00.000Z');
  await call('POST', ballots, { choices: [1], voterToken: other });
  db.exec("UPDATE polls SET ends_at='2000-01-01T00:00:00.000Z'");
  assert.equal((await call('POST', ballots, { choices: [0], voterToken: token })).body.error, 'poll_closed');
  const ended = await call('GET', pollPath);
  assert.equal(ended.body.closed, true);
  assert.deepEqual(ended.body.counts, [0, 1, 0]);
});

test('validates content, limits, identifiers and timezone-aware dates', async t => {
  const { call } = fixture(t);
  const invalid = [
    [{ id: '123' }, 'invalid_poll'], [{ multiple: 0 }, 'invalid_poll'],
    [{ ownerToken: '123' }, 'invalid_token'], [{ voterToken: [token] }, 'invalid_token'],
    [{ title: '  ' }, 'invalid_title'], [{ title: 'a'.repeat(101) }, 'invalid_title'],
    [{ description: 'a'.repeat(1001) }, 'invalid_description'],
    [{ options: ['a'] }, 'invalid_options'], [{ options: ['a', ' a '] }, 'invalid_options'],
    [{ options: ['a', '\x01'] }, 'invalid_options'], [{ options: ['a', 'b'.repeat(101)] }, 'invalid_options'],
    [{ options: Array.from({ length: 21 }, (_, i) => String(i)) }, 'invalid_options'],
    [{ multiple: true, maxChoices: 1 }, 'invalid_max_choices'], [{ maxChoices: 2 }, 'invalid_max_choices'],
    [{ multiple: true, maxChoices: 4 }, 'invalid_max_choices'],
    [{ endsAt: '2000-01-01T00:00:00Z' }, 'invalid_deadline'],
    [{ endsAt: '2099-02-30T00:00:00Z' }, 'invalid_deadline'],
    [{ endsAt: '2099-01-02T00:00:00' }, 'invalid_deadline'],
    [{ title: 'a'.repeat(30_000) }, 'body_too_large'],
  ];
  for (const [fields, code] of invalid) {
    const result = await call('POST', collection, { ...draft, ...fields });
    assert.equal(result.body.error, code);
  }
});

test('CORS is restricted to the site, with loopback allowed only for local development', async t => {
  const { env, call } = fixture(t);
  const local = 'http://127.0.0.1:8076';
  assert.equal((await call('GET', '/api/health')).body.ok, true);
  const preflight = await call('OPTIONS', collection);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), frontend);
  assert.match(preflight.headers.get('access-control-allow-headers'), /X-Voter-Token/);
  assert.equal((await call('POST', collection, draft, {}, '')).status, 403);
  assert.equal((await call('OPTIONS', collection, undefined, {}, local)).status, 403);
  assert.equal((await call('OPTIONS', collection, undefined, {}, local, 'http://localhost:8787')).status, 204);
  env.LOCAL_DEV = '1';
  assert.equal((await call('OPTIONS', collection, undefined, {}, local)).status, 204);
  assert.equal((await call('OPTIONS', collection, undefined, {}, 'http://localhost.example:8076')).status, 403);
  env.CREATIONS = { limit: () => ({ success: false }) };
  assert.equal((await call('POST', collection, draft)).status, 429);
});
