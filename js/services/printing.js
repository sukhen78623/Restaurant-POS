// Prints saved kitchen tickets (KOT), bills and test pages, and records what happened.
// A ticket or bill is saved first and printed second, so a failed print never loses it: it stays "Not printed" or "Failed"
// and can be printed again with one tap. Printing an original that never printed is NOT a reprint.
// A reprint (printCopy) never changes the original's print status and never creates a sale.
// The real printing parts (canvas, Bluetooth) are passed in as `deps`, so this logic can be tested without a printer.
import { AppError } from '../core/errors.js';
import { DEFAULT_SETTINGS, SETTINGS_ID } from './settings.js';
import { WIDTH_DOTS, buildPrintJob } from '../print/escpos.js';
import { kotBlocks, billBlocks, testBlocks } from '../print/templates.js';
import { renderBlocks } from '../print/render.js';
import { bluetoothSend, pairPrinter, bluetoothSupported } from '../print/bluetooth.js';
import { systemPrint } from '../print/systemPrint.js';
import { loadBill } from './bills.js';

const defaultDeps = { renderBlocks, bluetoothSend, pairPrinter, bluetoothSupported, systemPrint };
const liveOrNull = (p) => (p && !p.deleted ? p : null);

export function createPrintService(db, deps = {}) {
  const d = { ...defaultDeps, ...deps };
  const queues = new Map();

  // One job at a time per printer, so two tickets never mix on the same paper.
  function enqueue(key, fn) {
    const next = (queues.get(key) || Promise.resolve()).catch(() => {}).then(fn);
    queues.set(key, next);
    return next;
  }

  async function loadTicket(kotId) {
    return db.tx(['kots', 'kot_items', 'sections', 'printers', 'settings'], 'readonly', async (s) => {
      const kot = await s.kots.get(kotId);
      if (!kot) throw new AppError('This ticket was not found.', 'not_found');
      const items = (await s.kot_items.getAllByIndex('kotId', kotId)).sort((a, b) => a.position - b.position);
      let printerId = null;
      if (kot.kind === 'master') {
        const settings = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
        printerId = settings.masterPrinterId;
      } else {
        const sec = await s.sections.get(kot.sectionId);
        printerId = sec && !sec.deleted ? sec.printerId : null;
      }
      return { ticket: { ...kot, items }, printer: printerId ? liveOrNull(await s.printers.get(printerId)) : null };
    });
  }

  async function loadBillForPrint(billId) {
    return db.tx(['bills', 'bill_items', 'payments', 'refunds', 'printers', 'settings'], 'readonly', async (s) => {
      const bill = await s.bills.get(billId);
      if (!bill) throw new AppError('This bill was not found.', 'not_found');
      const settings = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
      const printer = settings.billPrinterId ? liveOrNull(await s.printers.get(settings.billPrinterId)) : null;
      return { bill: await loadBill(s, bill), printer, logo: settings.logo || '' };
    });
  }

  const recordIn = (store) => async (id, patch) =>
    db.tx([store], 'readwrite', async (s) => {
      const row = await s[store].get(id);
      if (!row) return;
      await s[store].put({ ...row, ...patch, printAttempts: (row.printAttempts || 0) + 1, lastPrintAt: Date.now() });
    });
  const recordKot = recordIn('kots');
  const recordBill = recordIn('bills');

  async function deliver(printer, blocks, { interactive }) {
    const { canvas, bitmap } = await d.renderBlocks(blocks, WIDTH_DOTS[printer.paperWidth] || 384);
    if (printer.method === 'system') {
      await d.systemPrint(canvas, printer.paperWidth);
      return null;
    }
    const bytes = buildPrintJob(bitmap, { feedLines: 4, cut: !!printer.autoCut });
    return enqueue(printer.id, () => d.bluetoothSend(printer, bytes, { interactive }));
  }

  async function rememberDevice(printer, device) {
    if (!device || (device.deviceId === printer.deviceId && device.deviceName === printer.deviceName)) return;
    await db.tx(['printers'], 'readwrite', async (s) => {
      const p = await s.printers.get(printer.id);
      if (p) await s.printers.put({ ...p, deviceId: device.deviceId, deviceName: device.deviceName });
    });
  }

  // Runs one print and turns any problem into a result. needs_tap means "tap Print to choose the printer".
  async function attempt(printer, blocks, interactive) {
    try {
      await rememberDevice(printer, await deliver(printer, blocks, { interactive }));
      return { ok: true, status: 'printed', message: `Printed on ${printer.name}.`, printerId: printer.id };
    } catch (e) {
      const message = e instanceof AppError ? e.message : 'Printing failed. Please try again.';
      if (e && e.code === 'needs_tap') return { ok: false, status: 'not_printed', code: 'needs_tap', message };
      return { ok: false, status: 'failed', code: e && e.code, message };
    }
  }

  // Result: { ok, status: 'printed' | 'not_printed' | 'failed', code, message }
  async function printKot(kotId, { interactive = false } = {}) {
    const { ticket, printer } = await loadTicket(kotId);
    if (!printer) {
      const message = `No printer is set for ${ticket.sectionName}. Open Settings › Printers.`;
      await recordKot(kotId, { printStatus: 'not_printed', printError: message });
      return { ok: false, status: 'not_printed', code: 'no_printer', message };
    }
    const r = await attempt(printer, kotBlocks(ticket), interactive);
    await recordKot(kotId, r.ok ? { printStatus: 'printed', printError: null, printerId: printer.id, printedAt: Date.now() } : { printStatus: r.status, printError: r.message });
    return r;
  }

  // Prints several tickets of one tap. Only the first may open the Bluetooth picker (a tap allows one picker).
  async function printTickets(kotIds) {
    const results = [];
    for (let i = 0; i < kotIds.length; i++) results.push(await printKot(kotIds[i], { interactive: i === 0 }));
    return results;
  }

  async function printBill(billId, { interactive = false } = {}) {
    const { bill, printer, logo } = await loadBillForPrint(billId);
    if (bill.status !== 'active') return { ok: false, status: 'not_printed', code: 'void', message: 'This bill is no longer valid.' };
    if (bill.printStatus === 'printed') return { ok: false, status: 'printed', code: 'already', message: `Bill #${bill.billNo} is already printed. Use Reprint if you need another copy.` };
    if (!printer) {
      const message = 'No printer is set for the bill. Open Settings › Printers.';
      await recordBill(billId, { printStatus: 'not_printed', printError: message });
      return { ok: false, status: 'not_printed', code: 'no_printer', message };
    }
    const r = await attempt(printer, billBlocks(bill, { logo }), interactive);
    await recordBill(billId, r.ok ? { printStatus: 'printed', printError: null, printerId: printer.id, printedAt: Date.now() } : { printStatus: r.status, printError: r.message });
    return r;
  }

  // A reprint: another paper copy of something already printed. Does not touch the original's status.
  async function printCopy(docType, docId, seq, { interactive = false } = {}) {
    if (docType === 'kot') {
      const { ticket, printer } = await loadTicket(docId);
      if (!printer) return { ok: false, status: 'not_printed', code: 'no_printer', message: `No printer is set for ${ticket.sectionName}.` };
      return attempt(printer, kotBlocks(ticket, { reprint: seq }), interactive);
    }
    const { bill, printer, logo } = await loadBillForPrint(docId);
    if (!printer) return { ok: false, status: 'not_printed', code: 'no_printer', message: 'No printer is set for the bill.' };
    return attempt(printer, billBlocks(bill, { logo, reprint: seq }), interactive);
  }

  async function printTest(printerId, { interactive = false } = {}) {
    const printer = liveOrNull(await db.tx(['printers'], 'readonly', (s) => s.printers.get(printerId)));
    if (!printer) throw new AppError('This printer was not found.', 'not_found');
    await rememberDevice(printer, await deliver(printer, testBlocks(printer), { interactive }));
    return { ok: true, message: `Test page sent to ${printer.name}.` };
  }

  async function pair(printerId) {
    const printer = liveOrNull(await db.tx(['printers'], 'readonly', (s) => s.printers.get(printerId)));
    if (!printer) throw new AppError('This printer was not found.', 'not_found');
    const device = await d.pairPrinter();
    await rememberDevice(printer, device);
    return device;
  }

  // Pictures of the paper for the screen (no printer needed).
  async function previewKot(kotId) {
    const { ticket, printer } = await loadTicket(kotId);
    return (await d.renderBlocks(kotBlocks(ticket), WIDTH_DOTS[(printer && printer.paperWidth) || 58])).canvas;
  }

  async function previewBill(billId) {
    const { bill, printer, logo } = await loadBillForPrint(billId);
    return (await d.renderBlocks(billBlocks(bill, { logo }), WIDTH_DOTS[(printer && printer.paperWidth) || 58])).canvas;
  }

  async function previewTest(printer) {
    return (await d.renderBlocks(testBlocks(printer), WIDTH_DOTS[printer.paperWidth] || 384)).canvas;
  }

  return { printKot, printTickets, printBill, printCopy, printTest, pair, previewKot, previewBill, previewTest, bluetoothAvailable: () => d.bluetoothSupported() };
}
