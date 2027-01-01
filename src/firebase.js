// @ts-check
/* The account and its documents in Firebase: a SyncBackend. The only file that knows Firebase, loaded when automatic backup is turned on.
   It uses Firebase's REST API, so the app ships none of Firebase's own code.
   Documents: users/{uid}/sessions/{id}, users/{uid}/body/{date} and users/{uid}/profile/plan, each { json, deleted, v, at }.
   `json` is the record as text (Firestore can't hold lists in lists, which sets are) and `at` is when the server stored it. */
import { SyncError } from './core/sync.js';
import { FIREBASE } from './firebase-config.js';
import { now } from './clock.js';
/** @import { Doc, Change, Kind } from './core/sync.js' */

/**
 * @typedef {{ uid: string, email: string, idToken: string, refreshToken: string, expires: number }} Session  A signed-in person, kept on the device between visits.
 * @typedef {{
 *   signIn: (email: string, password: string, isNew: boolean) => Promise<Session>,
 *   resetPassword: (email: string) => Promise<void>,
 *   signOut: () => void,
 *   push: (changes: Change[]) => Promise<string[]|null>,
 *   pull: (since: string|null) => Promise<{ docs: Doc[], next: string, time: number }>,
 *   deleteAccount: (password: string) => Promise<void>,
 * }} SyncBackend  Every call can fail with a SyncError.
 */

const MINUTE = 60e3;
const WAIT = MINUTE; // for an answer
const DELETE_BATCH = 400; // documents; Firestore takes up to 500 at once
/** Firebase's codes for accounts, as ours. Any other is 'other'. */
const CODES = {
  EMAIL_EXISTS: 'exists',
  INVALID_LOGIN_CREDENTIALS: 'password',
  EMAIL_NOT_FOUND: 'password',
  INVALID_PASSWORD: 'password',
  INVALID_EMAIL: 'email',
  MISSING_EMAIL: 'email',
  MISSING_PASSWORD: 'password',
  WEAK_PASSWORD: 'weak',
  PASSWORD_DOES_NOT_MEET_REQUIREMENTS: 'weak',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'attempts',
  RESET_PASSWORD_EXCEED_LIMIT: 'attempts',
  QUOTA_EXCEEDED: 'quota',
  TOKEN_EXPIRED: 'signin',
  INVALID_REFRESH_TOKEN: 'signin',
  INVALID_ID_TOKEN: 'signin',
  OPERATION_NOT_ALLOWED: 'closed', // no email sign-in in this project
  ADMIN_ONLY_OPERATION: 'closed', // no new accounts
  USER_DISABLED: 'signin',
  USER_NOT_FOUND: 'signin',
};

/** @returns {Promise<{ ok: boolean, http: number, body: any, status: string, message: string }>} */
async function request(url, { token = '', body = undefined, form = undefined } = {}) {
  const stop = new AbortController(),
    timer = setTimeout(() => stop.abort(), WAIT);
  try {
    const res = await fetch(url, {
      method: body || form ? 'POST' : 'GET',
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: form ? new URLSearchParams(form) : body && JSON.stringify(body),
      signal: stop.signal,
    });
    const answer = await res.json(),
      error = (Array.isArray(answer) ? answer[0] : answer)?.error || {};
    return { ok: res.ok, http: res.status, body: answer, status: error.status || '', message: error.message || '' };
  } catch (e) {
    throw new SyncError('offline'); // no network, no answer in time, or not from Firebase (a hotel's sign-in page)
  } finally {
    clearTimeout(timer);
  }
}
/** A call to do with accounts. @param {string} path @param {{ body?: any, form?: any }} what */
async function account(path, what) {
  const r = await request(`${path}?key=${encodeURIComponent(FIREBASE.apiKey)}`, what);
  if (r.ok) return r.body;
  if (r.http >= 500) throw new SyncError('later');
  throw new SyncError(CODES[r.message.split(/[ :]/)[0]] || 'other', r.message);
}
/** @param {any} r @param {string} email @returns {Session} */
const sessionOf = (r, email) => ({
  uid: r.localId,
  email: r.email || email,
  idToken: r.idToken,
  refreshToken: r.refreshToken,
  expires: now() + Number(r.expiresIn) * 1000 - MINUTE,
});

/* A document's id can't hold a slash, be one or two dots, or look like __this__. */
const toId = id => encodeURIComponent(id).replace(/\./g, '%2E').replace(/^__/, '%5F%5F');
const fromId = id => decodeURIComponent(id);

/**
 * @param {Session|null} session @param {(session: Session) => void} keep  gets the session when its tokens change
 * @returns {SyncBackend}
 */
export function firebase(session, keep) {
  const root = `projects/${FIREBASE.projectId}/databases/(default)/documents`;
  const mine = () => `${root}/users/${session.uid}`;
  /** @type {Promise<void>|null} */
  let renewing = null;

  const setSession = s => {
    session = s;
    keep(s);
  };
  const renew = () =>
    (renewing ||= account(`${FIREBASE.tokens}/token`, {
      form: { grant_type: 'refresh_token', refresh_token: session.refreshToken },
    })
      .then(r =>
        setSession({
          ...session,
          idToken: r.id_token,
          refreshToken: r.refresh_token,
          expires: now() + Number(r.expires_in) * 1000 - MINUTE,
        }),
      )
      .finally(() => (renewing = null)));

  /** A call to do with documents. Gives back failures listed in `expected`; the others are thrown. @param {string} path @param {any} [body] @param {string[]} [expected] */
  async function documents(path, body, expected = []) {
    if (!session) throw new SyncError('signin');
    if (session.expires < now()) await renew();
    const send = () => request(`${FIREBASE.documents}/${path}`, { token: session.idToken, body });
    let r = await send();
    if (r.http === 401) {
      await renew();
      r = await send();
    }
    if (r.ok || expected.includes(r.status)) return r;
    const code =
      r.http === 401
        ? 'signin'
        : r.http === 403
          ? 'refused'
          : r.http === 429
            ? 'quota'
            : r.http >= 500
              ? 'later'
              : 'other';
    throw new SyncError(code, `${r.status} ${r.message}`);
  }
  /** @param {Kind|'profile'} kind @param {any} query @returns {Promise<{ found: any[], at: string }>} `at`: the server's time of the answer */
  async function find(kind, query) {
    const r = await documents(`${mine()}:runQuery`, { structuredQuery: { from: [{ collectionId: kind }], ...query } });
    return { found: r.body.filter(x => x.document).map(x => x.document), at: r.body[0].readTime };
  }
  /** @param {Kind|'profile'} kind @param {any} d @returns {Doc} */
  const read = (kind, d) => ({
    kind,
    id: fromId(d.name.slice(d.name.lastIndexOf('/') + 1)),
    v: Number(d.fields.v.integerValue),
    deleted: d.fields.deleted.booleanValue,
    json: d.fields.json.stringValue,
    time: d.updateTime,
  });

  return {
    async signIn(email, password, isNew) {
      const r = await account(`${FIREBASE.accounts}/accounts:${isNew ? 'signUp' : 'signInWithPassword'}`, {
        body: { email, password, returnSecureToken: true },
      });
      session = sessionOf(r, email);
      return session;
    },
    async resetPassword(email) {
      await account(`${FIREBASE.accounts}/accounts:sendOobCode`, { body: { requestType: 'PASSWORD_RESET', email } });
    },
    signOut() {
      session = null;
    },

    async pull(since) {
      const changed =
        since === null
          ? {}
          : {
              where: {
                fieldFilter: { field: { fieldPath: 'at' }, op: 'GREATER_THAN', value: { timestampValue: since } },
              },
            };
      const [profile, sessions, body] = await Promise.all([
        find('profile', {}),
        find('sessions', changed),
        find('body', changed),
      ]);
      // An account deleted on another device can leave this one with a token that works for up to an hour: a new one is refused.
      if (!profile.found.length && since !== null) await renew();
      const time = Math.min(Date.parse(sessions.at), Date.parse(body.at));
      return {
        docs: [
          ...profile.found.map(d => read('profile', d)),
          ...sessions.found.map(d => read('sessions', d)),
          ...body.found.map(d => read('body', d)),
        ],
        next: new Date(time - 2 * MINUTE).toISOString(), // some overlap: a change can be stored a moment after its own time
        time,
      };
    },

    async push(changes) {
      const r = await documents(
        `${root}:commit`,
        {
          writes: changes.map(c => ({
            update: {
              name: `${mine()}/${c.kind}/${toId(c.id)}`,
              fields: {
                json: { stringValue: c.json },
                deleted: { booleanValue: c.deleted },
                v: { integerValue: String(c.v) },
              },
            },
            updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: c.time === null ? { exists: false } : { updateTime: c.time },
          })),
        },
        ['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'NOT_FOUND', 'ABORTED'], // changed there meanwhile
      );
      return r.ok ? r.body.writeResults.map(w => w.updateTime) : null;
    },

    async deleteAccount(password) {
      // Firebase deletes an account only soon after signing in, and it makes sure it is the owner who asks.
      setSession(await this.signIn(session.email, password, false));
      for (const kind of /** @type {const} */ (['sessions', 'body', 'profile'])) {
        for (;;) {
          const { found } = await find(kind, { select: { fields: [{ fieldPath: '__name__' }] }, limit: DELETE_BATCH });
          if (!found.length) break;
          await documents(`${root}:commit`, { writes: found.map(d => ({ delete: d.name })) });
        }
      }
      await account(`${FIREBASE.accounts}/accounts:delete`, { body: { idToken: session.idToken } });
      session = null;
    },
  };
}
