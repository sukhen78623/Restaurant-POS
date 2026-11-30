// Password protection and the audit trail.
// The password is never saved as text: only a salted PBKDF2-SHA256 hash. It is never written to the audit trail either.
// Protection is OFF by default. The owner switches it on per action in Security settings.
// IMPORTANT: the password check runs BEFORE a service opens its database transaction (the browser's crypto must not run inside one).
import { AppError } from '../core/errors.js';
import { newId } from '../core/ids.js';

export const PROTECTED_ACTIONS = {
  kotReprint: 'Reprint KOT',
  billReprint: 'Reprint bill',
  cancel: 'Cancel an order',
  refund: 'Refund a payment',
  settings: 'Open Settings',
};

const ID = 'main';
const ITERATIONS = 150000;
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;

const DEFAULTS = {
  id: ID,
  passwordHash: null,
  salt: null,
  iterations: 0,
  protect: { kotReprint: false, billReprint: false, cancel: false, refund: false, settings: false },
  kotReprintEnabled: true,
  kotReprintMax: 2,
  billReprintEnabled: true,
  billReprintMax: 2,
  failedAttempts: 0,
  lockedUntil: 0,
};

const enc = new TextEncoder();
const toB64 = (u8) => {
  let s = '';
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s);
};
const fromB64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

async function derive(password, salt, iterations) {
  const key = await globalThis.crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await globalThis.crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function readRow(s) {
  const row = (await s.security.get(ID)) || {};
  return { ...DEFAULTS, ...row, protect: { ...DEFAULTS.protect, ...(row.protect || {}) } };
}

export function createSecurityService(db) {
  const row = () => db.tx(['security'], 'readonly', (s) => readRow(s));

  async function audit({ action, target = null, result, detail = '' }) {
    return db.tx(['audit_log'], 'readwrite', (s) => s.audit_log.put({ id: newId(), createdAt: Date.now(), action, target, result, detail }));
  }

  async function getConfig() {
    const r = await row();
    return {
      passwordSet: !!r.passwordHash,
      protect: r.protect,
      kotReprintEnabled: r.kotReprintEnabled,
      kotReprintMax: r.kotReprintMax,
      billReprintEnabled: r.billReprintEnabled,
      billReprintMax: r.billReprintMax,
      lockedUntil: r.lockedUntil,
    };
  }

  async function updateConfig(changes) {
    const max = (v, name) => {
      if (!Number.isInteger(v) || v < 1 || v > 10) throw new AppError(`${name} must be between 1 and 10.`);
      return v;
    };
    return db.tx(['security'], 'readwrite', async (s) => {
      const cur = await readRow(s);
      const next = { ...cur };
      if (changes.protect) {
        next.protect = { ...cur.protect };
        for (const k of Object.keys(PROTECTED_ACTIONS)) {
          if (k in changes.protect) next.protect[k] = !!changes.protect[k];
        }
        if (Object.values(next.protect).some(Boolean) && !cur.passwordHash) {
          throw new AppError('Set a password first, then switch protection on.');
        }
      }
      if ('kotReprintEnabled' in changes) next.kotReprintEnabled = !!changes.kotReprintEnabled;
      if ('billReprintEnabled' in changes) next.billReprintEnabled = !!changes.billReprintEnabled;
      if ('kotReprintMax' in changes) next.kotReprintMax = max(changes.kotReprintMax, 'Most reprints per KOT');
      if ('billReprintMax' in changes) next.billReprintMax = max(changes.billReprintMax, 'Most reprints per bill');
      await s.security.put(next);
    });
  }

  // Throws if the password is wrong or the screen is locked after too many wrong tries.
  async function verify(action, password) {
    const r = await row();
    if (!r.passwordHash) return true;
    if (r.lockedUntil > Date.now()) {
      await audit({ action, result: 'blocked', detail: 'locked after wrong passwords' });
      const mins = Math.ceil((r.lockedUntil - Date.now()) / 60000);
      throw new AppError(`Too many wrong tries. Please wait ${mins} minute${mins === 1 ? '' : 's'}.`, 'locked_out');
    }
    const ok = typeof password === 'string' && password.length > 0 && sameBytes(await derive(password, fromB64(r.salt), r.iterations), fromB64(r.passwordHash));
    await db.tx(['security'], 'readwrite', async (s) => {
      const cur = await readRow(s);
      let failed = ok ? 0 : cur.failedAttempts + 1;
      let locked = ok ? 0 : cur.lockedUntil;
      if (!ok && failed >= MAX_FAILS) {
        locked = Date.now() + LOCK_MS;
        failed = 0;
      }
      await s.security.put({ ...cur, failedAttempts: failed, lockedUntil: locked });
    });
    await audit({ action, result: ok ? 'allowed' : 'blocked', detail: ok ? 'password correct' : 'wrong password' });
    if (!ok) throw new AppError('Wrong password.', 'bad_password');
    return true;
  }

  async function needsPassword(action) {
    const r = await row();
    return !!(r.passwordHash && r.protect[action]);
  }

  // Called by other services before they do a protected action.
  async function authorize(action, password) {
    if (!PROTECTED_ACTIONS[action]) throw new AppError('Unknown protected action.');
    if (!(await needsPassword(action))) return { required: false };
    await verify(action, password);
    return { required: true };
  }

  async function setPassword(newPassword, oldPassword) {
    const pw = String(newPassword || '');
    if (pw.length < 4) throw new AppError('The password must have at least 4 characters.');
    if (pw.length > 40) throw new AppError('The password is too long.');
    const r = await row();
    if (r.passwordHash) await verify('changePassword', oldPassword);
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const hash = await derive(pw, salt, ITERATIONS);
    await db.tx(['security'], 'readwrite', async (s) => {
      const cur = await readRow(s);
      await s.security.put({ ...cur, passwordHash: toB64(hash), salt: toB64(salt), iterations: ITERATIONS, failedAttempts: 0, lockedUntil: 0 });
    });
    await audit({ action: 'changePassword', result: 'allowed', detail: r.passwordHash ? 'password changed' : 'password set' });
  }

  async function listAudit(limit = 30) {
    const all = await db.tx(['audit_log'], 'readonly', (s) => s.audit_log.getAll());
    return all.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  }

  return { getConfig, updateConfig, setPassword, authorize, needsPassword, audit, listAudit };
}
