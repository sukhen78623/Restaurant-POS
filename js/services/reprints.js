// Reprints of a KOT or a bill.
// A reprint is a row that points at the original. It never creates a KOT, bill, order or payment, and reports ignore it.
// Order of checks (every blocked try is written to the audit trail):
//  1. reprinting switched on?  2. the original was printed?  3. password (if the owner turned it on)  4. limit not reached
// The sequence number (1, 2, 3...) is saved in one transaction, so a double tap cannot skip the limit.
import { AppError } from '../core/errors.js';
import { newId } from '../core/ids.js';

const KIND = {
  kot: { label: 'KOT', action: 'kotReprint', enabled: 'kotReprintEnabled', max: 'kotReprintMax', store: 'kots' },
  bill: { label: 'bill', action: 'billReprint', enabled: 'billReprintEnabled', max: 'billReprintMax', store: 'bills' },
};

export function createReprintService(db, { security, printing }) {
  const counted = (rows) => rows.filter((r) => r.status !== 'failed'); // a reprint that failed to print does not use up the limit

  async function info(docType, docId) {
    const k = KIND[docType];
    const cfg = await security.getConfig();
    const rows = (await db.tx(['reprints'], 'readonly', (s) => s.reprints.getAllByIndex('docId', docId))).filter((r) => r.docType === docType);
    return {
      enabled: cfg[k.enabled],
      max: cfg[k.max],
      used: counted(rows).length,
      passwordOn: cfg.passwordSet && cfg.protect[k.action],
    };
  }

  async function reprint(docType, docId, { password } = {}) {
    const k = KIND[docType];
    if (!k) throw new AppError('Unknown document type.');
    const cfg = await security.getConfig();
    const block = async (message) => {
      await security.audit({ action: k.action, target: docId, result: 'blocked', detail: message });
      throw new AppError(message, 'blocked');
    };

    if (!cfg[k.enabled]) await block(`Reprinting a ${k.label} is switched off.`);

    const original = await db.tx([k.store], 'readonly', (s) => s[k.store].get(docId));
    if (!original) throw new AppError(`This ${k.label} was not found.`, 'not_found');
    if (docType === 'bill' && original.status !== 'active') await block('This bill is no longer valid.');
    if (original.printStatus !== 'printed') throw new AppError(`This ${k.label} has not been printed yet. Print it first, then you can reprint it.`, 'locked');

    if (cfg.passwordSet && cfg.protect[k.action]) await security.authorize(k.action, password);

    const made = await db.tx(['reprints'], 'readwrite', async (s) => {
      const rows = (await s.reprints.getAllByIndex('docId', docId)).filter((r) => r.docType === docType);
      if (counted(rows).length >= cfg[k.max]) return { blocked: true, used: counted(rows).length };
      const row = { id: newId(), docType, docId, seq: rows.reduce((m, r) => Math.max(m, r.seq), 0) + 1, status: 'pending', createdAt: Date.now() };
      await s.reprints.put(row);
      return { row, used: counted(rows).length + 1 };
    });
    if (made.blocked) await block(`Reprint limit reached (${made.used} of ${cfg[k.max]} used).`);

    const result = await printing.printCopy(docType, docId, made.row.seq, { interactive: true });
    await db.tx(['reprints'], 'readwrite', (s) =>
      s.reprints.put({ ...made.row, status: result.ok ? 'printed' : 'failed', printedAt: result.ok ? Date.now() : null, printerId: result.printerId || null, error: result.ok ? null : result.message }),
    );
    if (!result.ok) throw new AppError(`${result.message} This did not use up a reprint.`, 'print_failed');
    await security.audit({ action: k.action, target: docId, result: 'allowed', detail: `REPRINT ${made.row.seq} of ${k.label}` });
    return { seq: made.row.seq, used: made.used, max: cfg[k.max] };
  }

  return { info, reprint };
}
