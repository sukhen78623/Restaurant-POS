// Restaurant settings. Only the restaurant name is needed to bill; everything else is optional.
import { AppError } from '../core/errors.js';

export const SETTINGS_ID = 'main';

export const DEFAULT_SETTINGS = {
  id: SETTINGS_ID,
  restaurantName: 'Your Restaurant',
  address: '',
  phone: '',
  fssai: '',
  gstin: '',
  taxMode: 'inclusive', // 'inclusive' = menu prices already contain GST, 'exclusive' = GST added on top
  footerMessage: 'Thank you! Visit again.',
  tableCount: 10,
};

export function createSettingsService(db) {
  async function get() {
    const saved = await db.tx(['settings'], 'readonly', (s) => s.settings.get(SETTINGS_ID));
    return { ...DEFAULT_SETTINGS, ...(saved || {}) };
  }

  async function update(changes) {
    return db.tx(['settings'], 'readwrite', async (s) => {
      const current = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
      const next = { ...current, ...changes, id: SETTINGS_ID };
      next.restaurantName = String(next.restaurantName || '').trim();
      if (!next.restaurantName) throw new AppError('Please type the restaurant name.');
      if (next.taxMode !== 'inclusive' && next.taxMode !== 'exclusive') {
        throw new AppError('Please choose how menu prices handle GST.');
      }
      const tables = Number(next.tableCount);
      if (!Number.isInteger(tables) || tables < 0 || tables > 200) {
        throw new AppError('Number of tables must be between 0 and 200.');
      }
      next.tableCount = tables;
      for (const k of ['address', 'phone', 'fssai', 'gstin', 'footerMessage']) {
        next[k] = String(next[k] ?? '').trim();
      }
      await s.settings.put(next);
      return next;
    });
  }

  return { get, update };
}
