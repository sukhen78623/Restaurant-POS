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
  tableCount: 10, // only used once, to create the first tables; tables are now managed in the tables service
  logo: '', // small picture saved on the device as text (data URL)
  tablesSeeded: false,
  sectionsSeeded: false,
  masterPrinterId: null, // printer for the master KOT
  billPrinterId: null, // printer for the customer bill
  masterKotEnabled: false, // also print one KOT with every item together, on the master printer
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
      next.masterKotEnabled = !!next.masterKotEnabled;
      next.logo = String(next.logo || '');
      if (next.logo && !/^data:image\/(png|jpeg|webp);base64,/.test(next.logo)) {
        throw new AppError('This logo picture is not supported. Please choose another one.');
      }
      if (next.logo.length > 400000) throw new AppError('This logo is too large. Please choose a smaller picture.');
      await s.settings.put(next);
      return next;
    });
  }

  return { get, update };
}
