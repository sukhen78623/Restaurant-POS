// Printer setup: which printers exist, and which printer prints what (each section, the master KOT, the bill).
// Rules: a printer that is deleted is also removed from every place it was used. The first printer you add is used for everything.
import { AppError } from '../core/errors.js';
import { newId } from '../core/ids.js';
import { DEFAULT_SETTINGS, SETTINGS_ID } from './settings.js';

export const PRINTER_METHODS = { ble: 'Bluetooth (BLE)', system: 'Phone print dialog' };
export const PAPER_WIDTHS = [58, 80];
export const PRINTER_SPEEDS = ['safe', 'normal', 'fast'];

const live = (l) => l.filter((x) => !x.deleted);
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

function validate(input) {
  const name = String(input.name || '').trim();
  if (!name) throw new AppError('Please type a printer name.');
  if (name.length > 30) throw new AppError('Printer name is too long.');
  if (!PRINTER_METHODS[input.method]) throw new AppError('Please choose how the printer connects.');
  const paperWidth = Number(input.paperWidth);
  if (!PAPER_WIDTHS.includes(paperWidth)) throw new AppError('Paper width must be 58 mm or 80 mm.');
  const speed = input.speed || 'normal';
  if (!PRINTER_SPEEDS.includes(speed)) throw new AppError('Please choose a print speed.');
  return { name, method: input.method, paperWidth, speed, autoCut: !!input.autoCut };
}

export function createPrinterService(db) {
  async function listPrinters() {
    const all = await db.tx(['printers'], 'readonly', (s) => s.printers.getAll());
    return live(all).sort((a, b) => a.createdAt - b.createdAt);
  }

  async function getPrinter(id) {
    const p = await db.tx(['printers'], 'readonly', (s) => s.printers.get(id));
    return p && !p.deleted ? p : null;
  }

  async function addPrinter(input) {
    const v = validate(input);
    return db.tx(['printers', 'sections', 'settings'], 'readwrite', async (s) => {
      const all = live(await s.printers.getAll());
      if (all.some((p) => same(p.name, v.name))) throw new AppError('A printer with this name already exists.');
      const now = Date.now();
      const printer = { id: newId(), ...v, deviceId: null, deviceName: null, deleted: false, createdAt: now, updatedAt: now };
      await s.printers.put(printer);
      if (all.length === 0) {
        // First printer: use it for everything, so a one-printer restaurant has nothing more to set up.
        for (const sec of live(await s.sections.getAll())) await s.sections.put({ ...sec, printerId: printer.id, updatedAt: now });
        const settings = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
        await s.settings.put({ ...settings, masterPrinterId: printer.id, billPrinterId: printer.id });
      }
      return printer;
    });
  }

  async function updatePrinter(id, changes) {
    return db.tx(['printers'], 'readwrite', async (s) => {
      const p = await s.printers.get(id);
      if (!p || p.deleted) throw new AppError('This printer was not found.', 'not_found');
      const v = validate({ ...p, ...changes });
      const others = live(await s.printers.getAll()).filter((x) => x.id !== id);
      if (others.some((x) => same(x.name, v.name))) throw new AppError('A printer with this name already exists.');
      const next = { ...p, ...v, updatedAt: Date.now() };
      await s.printers.put(next);
      return next;
    });
  }

  async function setDevice(id, { deviceId, deviceName }) {
    return db.tx(['printers'], 'readwrite', async (s) => {
      const p = await s.printers.get(id);
      if (!p || p.deleted) throw new AppError('This printer was not found.', 'not_found');
      const next = { ...p, deviceId, deviceName, updatedAt: Date.now() };
      await s.printers.put(next);
      return next;
    });
  }

  async function removePrinter(id) {
    return db.tx(['printers', 'sections', 'settings'], 'readwrite', async (s) => {
      const p = await s.printers.get(id);
      if (!p || p.deleted) throw new AppError('This printer was not found.', 'not_found');
      const now = Date.now();
      await s.printers.put({ ...p, deleted: true, updatedAt: now });
      for (const sec of live(await s.sections.getAll())) {
        if (sec.printerId === id) await s.sections.put({ ...sec, printerId: null, updatedAt: now });
      }
      const settings = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
      await s.settings.put({
        ...settings,
        masterPrinterId: settings.masterPrinterId === id ? null : settings.masterPrinterId,
        billPrinterId: settings.billPrinterId === id ? null : settings.billPrinterId,
      });
    });
  }

  async function getAssignments() {
    return db.tx(['sections', 'settings', 'printers'], 'readonly', async (s) => {
      const printers = live(await s.printers.getAll());
      const ok = (id) => (id && printers.some((p) => p.id === id) ? id : null);
      const settings = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
      const sections = live(await s.sections.getAll()).sort((a, b) => a.sortOrder - b.sortOrder);
      return {
        sections: sections.map((x) => ({ id: x.id, name: x.name, printerId: ok(x.printerId) })),
        masterPrinterId: ok(settings.masterPrinterId),
        billPrinterId: ok(settings.billPrinterId),
      };
    });
  }

  async function checkPrinter(s, printerId) {
    if (!printerId) return null;
    const p = await s.printers.get(printerId);
    if (!p || p.deleted) throw new AppError('This printer was not found.', 'not_found');
    return printerId;
  }

  async function setSectionPrinter(sectionId, printerId) {
    return db.tx(['sections', 'printers'], 'readwrite', async (s) => {
      const sec = await s.sections.get(sectionId);
      if (!sec || sec.deleted) throw new AppError('This section was not found.', 'not_found');
      await s.sections.put({ ...sec, printerId: await checkPrinter(s, printerId), updatedAt: Date.now() });
    });
  }

  async function setSetting(key, printerId) {
    return db.tx(['settings', 'printers'], 'readwrite', async (s) => {
      const settings = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
      await s.settings.put({ ...settings, [key]: await checkPrinter(s, printerId) });
    });
  }

  return {
    listPrinters,
    getPrinter,
    addPrinter,
    updatePrinter,
    setDevice,
    removePrinter,
    getAssignments,
    setSectionPrinter,
    setMasterPrinter: (id) => setSetting('masterPrinterId', id),
    setBillPrinter: (id) => setSetting('billPrinterId', id),
  };
}
