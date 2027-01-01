// firestore.rules: each person reaches their own log and nobody else's. Straight to the database, as somebody would who leaves the app out.
import { test, expect } from '@playwright/test';
import { person, documents, docName } from './helpers.mjs';

const fields = {
  json: { stringValue: '{}' },
  deleted: { booleanValue: false },
  v: { integerValue: '6' },
};
const write = (path, more = {}, at = [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }]) => ({
  writes: [{ update: { name: docName(path), fields: { ...fields, ...more } }, updateTransforms: at }],
});
const status = async (...args) => (await documents(...args)).status;

test("a person can write, read, list and delete their own log, and nobody can touch another's", async () => {
  const [ann, bob] = [await person(), await person()],
    paths = ['sessions/s1', 'body/2026-12-01', 'profile/plan'].map(p => `users/${ann.uid}/${p}`);
  for (const p of paths) {
    const kind = p.slice(0, p.lastIndexOf('/')),
      query = { structuredQuery: { from: [{ collectionId: kind.split('/').at(-1) }] } },
      remove = { writes: [{ delete: docName(p) }] };
    expect(await status(':commit', write(p), ann.token)).toBe(200);
    expect(await status(`/${p}`, undefined, ann.token)).toBe(200);
    expect(await status(`/users/${ann.uid}:runQuery`, query, ann.token)).toBe(200);
    for (const token of [bob.token, undefined]) {
      expect(await status(`/${p}`, undefined, token)).toBe(403);
      expect(await status(`/${kind}`, undefined, token)).toBe(403);
      expect(await status(`/users/${ann.uid}:runQuery`, query, token)).toBe(403);
      expect(await status(':commit', write(p), token)).toBe(403);
      expect(await status(':commit', remove, token)).toBe(403);
    }
    expect(await status(`/${p}`, undefined, ann.token)).toBe(200); // still there
    expect(await status(':commit', remove, ann.token)).toBe(200);
    expect(await status(`/${p}`, undefined, ann.token)).toBe(404);
  }
});

test('only the documents the app uses, in the shape it uses', async () => {
  const ann = await person(),
    mine = `users/${ann.uid}/sessions/s1`;
  const refused = {
    'another collection': write(`users/${ann.uid}/photos/p1`),
    'deeper down': write(`${mine}/more/x`),
    'the person itself': write(`users/${ann.uid}`),
    'outside users': write('everyone/x'),
    'an extra field': write(mine, { extra: { stringValue: 'x' } }),
    'text that is no text': write(mine, { json: { integerValue: '1' } }),
    'a version that is no number': write(mine, { v: { stringValue: '6' } }),
    'no server time': write(mine, {}, []),
    'a time of their own': write(mine, { at: { timestampValue: '2020-01-01T00:00:00Z' } }, []),
  };
  for (const [what, body] of Object.entries(refused)) expect(await status(':commit', body, ann.token), what).toBe(403);
  expect(await status(':commit', write(mine), ann.token)).toBe(200);
});

test('nobody can list every person, or search all logs at once', async () => {
  const ann = await person();
  expect(await status('/users', undefined, ann.token)).toBe(403);
  const all = { structuredQuery: { from: [{ collectionId: 'sessions', allDescendants: true }] } };
  expect(await status(':runQuery', all, ann.token)).toBe(403);
});
