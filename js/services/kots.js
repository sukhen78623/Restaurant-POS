// Kitchen tickets (KOT).
// Tapping "Send to kitchen" takes only the NEW items of an order (items not sent before) and makes:
//  - one ticket per print section (Kitchen, Bar...), and
//  - if the owner switched it on, one extra MASTER ticket with every new item together.
// All tickets of one tap share the same KOT number, so staff can match them. Items are copied into the
// ticket, so later menu changes never alter an old ticket. Reprints (Phase 4 step) will point at a ticket and never create a sale.
import { AppError } from '../core/errors.js';
import { newId } from '../core/ids.js';
import { nextNumber } from './counters.js';
import { DEFAULT_SETTINGS, SETTINGS_ID } from './settings.js';

const KOT_STORES = ['orders', 'order_items', 'menu_items', 'categories', 'sections', 'kots', 'kot_items', 'counters', 'settings'];

export function createKotService(db) {
  async function loadTickets(s, rows) {
    const out = [];
    for (const k of rows) {
      const items = (await s.kot_items.getAllByIndex('kotId', k.id)).sort((a, b) => a.position - b.position);
      out.push({ ...k, items });
    }
    return out;
  }

  const ticketOrder = (a, b) => a.createdAt - b.createdAt || (a.kind === 'master') - (b.kind === 'master') || (a.sectionSort || 0) - (b.sectionSort || 0);

  async function createKots({ orderId, requestKey }) {
    if (!requestKey) throw new AppError('Missing request key.');
    return db.tx(KOT_STORES, 'readwrite', async (s) => {
      // A repeated tap with the same key returns the tickets already made.
      const already = await s.kots.getAllByIndex('sendKey', requestKey);
      if (already.length > 0) {
        const tickets = (await loadTickets(s, already)).sort(ticketOrder);
        return { kotNo: tickets[0].kotNo, tickets, repeated: true };
      }

      const order = await s.orders.get(orderId);
      if (!order) throw new AppError('This order was not found.', 'not_found');
      if (order.status !== 'open') throw new AppError('Only an open order can be sent to the kitchen.', 'locked');
      if (order.paymentStarted) throw new AppError('Payment has started on this order, so no more items can be sent.', 'locked');

      const lines = (await s.order_items.getAllByIndex('orderId', orderId))
        .filter((l) => !l.removed && !l.kotId)
        .sort((a, b) => a.createdAt - b.createdAt);
      if (lines.length === 0) throw new AppError('There are no new items to send to the kitchen.');

      const sections = (await s.sections.getAll()).filter((x) => !x.deleted).sort((a, b) => a.sortOrder - b.sortOrder);
      const fallback = sections.find((x) => x.isDefault) || sections[0];
      if (!fallback) throw new AppError('Print sections are not set up yet. Open Settings › Print sections.');
      const categories = new Map((await s.categories.getAll()).map((c) => [c.id, c]));
      const sectionById = new Map(sections.map((x) => [x.id, x]));

      // Which section does each new item belong to? Item → its category → the category's section.
      const placed = [];
      for (const l of lines) {
        const menu = await s.menu_items.get(l.menuItemId);
        const cat = menu ? categories.get(menu.categoryId) : null;
        const sec = (cat && sectionById.get(cat.sectionId)) || fallback;
        placed.push({ line: l, section: sec });
      }

      const settings = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
      const kotNo = await nextNumber(s, 'kot');
      const now = Date.now();
      const base = { kotNo, sendKey: requestKey, orderId, orderNo: order.orderNo, orderType: order.type, tableNo: order.tableNo, orderNote: order.note || '', printStatus: 'not_printed', createdAt: now };
      const made = [];

      for (const sec of sections) {
        const mine = placed.filter((p) => p.section.id === sec.id);
        if (mine.length === 0) continue;
        const kot = { ...base, id: newId(), kind: 'section', sectionId: sec.id, sectionName: sec.name, sectionSort: sec.sortOrder };
        await s.kots.put(kot);
        let pos = 0;
        for (const p of mine) {
          await s.kot_items.put({ id: newId(), kotId: kot.id, orderItemId: p.line.id, name: p.line.name, qty: p.line.qty, note: p.line.note || '', sectionName: sec.name, position: pos++ });
          await s.order_items.put({ ...p.line, kotId: kot.id, updatedAt: now });
        }
        made.push(kot);
      }

      if (settings.masterKotEnabled) {
        const master = { ...base, id: newId(), kind: 'master', sectionId: null, sectionName: 'MASTER', sectionSort: 9999 };
        await s.kots.put(master);
        let pos = 0;
        for (const p of placed) {
          await s.kot_items.put({ id: newId(), kotId: master.id, orderItemId: p.line.id, name: p.line.name, qty: p.line.qty, note: p.line.note || '', sectionName: p.section.name, position: pos++ });
        }
        made.push(master);
      }

      await s.orders.put({ ...order, updatedAt: now });
      const tickets = (await loadTickets(s, made)).sort(ticketOrder);
      return { kotNo, tickets, repeated: false };
    });
  }

  // All tickets of an order, oldest first (tickets of one tap stay together).
  async function listForOrder(orderId) {
    return db.tx(['kots', 'kot_items'], 'readonly', async (s) => {
      const rows = await s.kots.getAllByIndex('orderId', orderId);
      return (await loadTickets(s, rows)).sort(ticketOrder);
    });
  }

  return { createKots, listForOrder };
}
