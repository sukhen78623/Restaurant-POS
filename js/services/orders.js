// Orders: create, add and change items, discount, cancel, history.
// Rules enforced here (never in screens):
//  - every order gets a unique number, and a repeated tap with the same request key returns the same order
//  - item name, price and GST rate are copied into the order, so later menu changes never alter it
//  - a settled or cancelled order cannot be edited
//  - an item already sent to the kitchen (Phase 4) cannot be removed or reduced silently
import { AppError } from '../core/errors.js';
import { newId } from '../core/ids.js';
import { calculateTotals } from '../core/money.js';
import { nextNumber } from './counters.js';
import { DEFAULT_SETTINGS, SETTINGS_ID } from './settings.js';

export const ORDER_TYPES = ['dine_in', 'takeaway', 'zomato', 'swiggy'];
export const ORDER_TYPE_LABEL = {
  dine_in: 'Dine-in',
  takeaway: 'Takeaway',
  zomato: 'Zomato',
  swiggy: 'Swiggy',
};

export function createOrderService(db, { security } = {}) {
  async function loadEditable(s, orderId) {
    const order = await s.orders.get(orderId);
    if (!order) throw new AppError('This order was not found.', 'not_found');
    if (order.status !== 'open') {
      throw new AppError(
        order.status === 'cancelled'
          ? 'This order is cancelled and cannot be changed.'
          : 'This order is settled and cannot be changed.',
        'locked',
      );
    }
    if (order.paymentStarted) throw new AppError('Payment has started on this order, so it cannot be changed.', 'locked');
    return order;
  }

  function validateTable(type, tableNo) {
    if (type !== 'dine_in') return null;
    if (tableNo === null || tableNo === undefined || tableNo === '') return null;
    const t = String(tableNo).trim();
    if (t.length > 10) throw new AppError('Table number is too long.');
    return t || null;
  }

  // requestKey: made once per "New Order" tap by the screen; a second tap with the same key gives the same order.
  async function createOrder({ type, tableNo = null, requestKey }) {
    if (!ORDER_TYPES.includes(type)) throw new AppError('Please choose the order type.');
    if (!requestKey) throw new AppError('Missing request key.');
    const table = validateTable(type, tableNo);
    return db.tx(['orders', 'counters', 'settings'], 'readwrite', async (s) => {
      const existing = await s.orders.getByIndex('requestKey', requestKey);
      if (existing) return existing;
      const settings = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
      const now = Date.now();
      const order = {
        id: newId(),
        orderNo: await nextNumber(s, 'order'),
        type,
        tableNo: table,
        status: 'open',
        taxMode: settings.taxMode,
        discount: null,
        note: '',
        requestKey,
        createdAt: now,
        updatedAt: now,
        cancelledAt: null,
        cancelReason: null,
      };
      await s.orders.put(order);
      return order;
    });
  }

  async function addItem(orderId, menuItemId, qty = 1) {
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw new AppError('Quantity must be between 1 and 99.');
    return db.tx(['orders', 'order_items', 'menu_items'], 'readwrite', async (s) => {
      const order = await loadEditable(s, orderId);
      const menu = await s.menu_items.get(menuItemId);
      if (!menu || menu.deleted) throw new AppError('This item was not found.', 'not_found');
      if (!menu.available) throw new AppError(`${menu.name} is not available right now.`);
      const lines = await s.order_items.getAllByIndex('orderId', orderId);
      const now = Date.now();
      const open = lines.find((l) => l.menuItemId === menuItemId && !l.kotId && !l.note && !l.removed);
      let line;
      if (open) {
        if (open.qty + qty > 99) throw new AppError('Quantity cannot be more than 99.');
        line = { ...open, qty: open.qty + qty, updatedAt: now };
      } else {
        line = {
          id: newId(),
          orderId,
          menuItemId,
          name: menu.name,
          pricePaise: menu.pricePaise,
          taxRate: menu.taxRate,
          qty,
          note: '',
          kotId: null,
          removed: false,
          createdAt: now,
          updatedAt: now,
        };
      }
      await s.order_items.put(line);
      await s.orders.put({ ...order, updatedAt: now });
      return line;
    });
  }

  async function changeQty(orderId, lineId, qty) {
    if (!Number.isInteger(qty) || qty < 0 || qty > 99) throw new AppError('Quantity must be between 0 and 99.');
    return db.tx(['orders', 'order_items'], 'readwrite', async (s) => {
      const order = await loadEditable(s, orderId);
      const line = await s.order_items.get(lineId);
      if (!line || line.orderId !== orderId || line.removed) throw new AppError('This item was not found.', 'not_found');
      if (line.kotId && qty < line.qty) {
        throw new AppError('This item was already sent to the kitchen. Use cancel with a reason instead.', 'locked');
      }
      const now = Date.now();
      if (line.kotId) {
        // More of an item already sent: the extra quantity becomes its own new line, so the next kitchen ticket carries only the extra.
        if (qty === line.qty) return line;
        const extra = qty - line.qty;
        const all = await s.order_items.getAllByIndex('orderId', orderId);
        const waiting = all.find((l) => l.id !== line.id && l.menuItemId === line.menuItemId && !l.kotId && !l.note && !l.removed);
        let extraLine;
        if (waiting) {
          if (waiting.qty + extra > 99) throw new AppError('Quantity cannot be more than 99.');
          extraLine = { ...waiting, qty: waiting.qty + extra, updatedAt: now };
        } else {
          extraLine = { ...line, id: newId(), qty: extra, note: '', kotId: null, createdAt: now, updatedAt: now };
        }
        await s.order_items.put(extraLine);
        await s.orders.put({ ...order, updatedAt: now });
        return extraLine;
      }
      const next = qty === 0 ? { ...line, qty: 0, removed: true, updatedAt: now } : { ...line, qty, updatedAt: now };
      await s.order_items.put(next);
      await s.orders.put({ ...order, updatedAt: now });
      return next;
    });
  }

  async function setLineNote(orderId, lineId, note) {
    const clean = String(note || '').trim().slice(0, 120);
    return db.tx(['orders', 'order_items'], 'readwrite', async (s) => {
      const order = await loadEditable(s, orderId);
      const line = await s.order_items.get(lineId);
      if (!line || line.orderId !== orderId || line.removed) throw new AppError('This item was not found.', 'not_found');
      if (line.kotId) throw new AppError('This item was already sent to the kitchen.', 'locked');
      const now = Date.now();
      const next = { ...line, note: clean, updatedAt: now };
      await s.order_items.put(next);
      await s.orders.put({ ...order, updatedAt: now });
      return next;
    });
  }

  // discount: null | { type: 'amount', value: paise } | { type: 'percent', value: 0-100 }
  async function setDiscount(orderId, discount) {
    if (discount) {
      if (discount.type === 'percent') {
        if (!(discount.value > 0 && discount.value <= 100)) throw new AppError('Discount must be between 0 and 100 percent.');
      } else if (discount.type === 'amount') {
        if (!Number.isInteger(discount.value) || discount.value <= 0) throw new AppError('Please enter a valid discount amount.');
      } else {
        throw new AppError('Please choose a discount type.');
      }
    }
    return db.tx(['orders', 'order_items'], 'readwrite', async (s) => {
      const order = await loadEditable(s, orderId);
      if (discount && discount.type === 'amount') {
        const lines = (await s.order_items.getAllByIndex('orderId', orderId)).filter((l) => !l.removed);
        const subtotal = lines.reduce((a, l) => a + l.pricePaise * l.qty, 0);
        if (discount.value > subtotal) throw new AppError('Discount cannot be more than the order amount.');
      }
      const next = { ...order, discount: discount || null, updatedAt: Date.now() };
      await s.orders.put(next);
      return next;
    });
  }

  async function setOrderNote(orderId, note) {
    return db.tx(['orders'], 'readwrite', async (s) => {
      const order = await loadEditable(s, orderId);
      const next = { ...order, note: String(note || '').trim().slice(0, 200), updatedAt: Date.now() };
      await s.orders.put(next);
      return next;
    });
  }

  // Cancelling keeps the order and its items in history, with the reason.
  async function cancelOrder(orderId, reason, { password } = {}) {
    const clean = String(reason || '').trim();
    if (!clean) throw new AppError('Please give a reason for cancelling.');
    if (security) await security.authorize('cancel', password);
    return db.tx(['orders', 'bills', 'payments', 'refunds'], 'readwrite', async (s) => {
      const order = await s.orders.get(orderId);
      if (!order) throw new AppError('This order was not found.', 'not_found');
      if (order.status === 'cancelled') throw new AppError('This order is already cancelled.', 'locked');
      if (order.status !== 'open') throw new AppError('This order is settled. Use a refund to change it.', 'locked');
      const pays = await s.payments.getAllByIndex('orderId', orderId);
      const refs = await s.refunds.getAllByIndex('orderId', orderId);
      if (pays.reduce((a, p) => a + p.amountPaise, 0) - refs.reduce((a, r) => a + r.amountPaise, 0) > 0) {
        throw new AppError('Money was taken on this order. Refund the payments first, then cancel.', 'locked');
      }
      const now = Date.now();
      for (const b of await s.bills.getAllByIndex('orderId', orderId)) {
        if (b.status === 'active') await s.bills.put({ ...b, status: 'void', voidReason: 'The order was cancelled.', updatedAt: now });
      }
      const next = { ...order, status: 'cancelled', cancelReason: clean.slice(0, 200), cancelledAt: now, updatedAt: now };
      await s.orders.put(next);
      return next;
    });
  }

  function withTotals(order, lines) {
    const live = lines.filter((l) => !l.removed).sort((a, b) => a.createdAt - b.createdAt);
    const totals = calculateTotals({
      lines: live.map((l) => ({ pricePaise: l.pricePaise, qty: l.qty, taxRate: l.taxRate })),
      discount: order.discount,
      taxMode: order.taxMode,
    });
    return { ...order, items: live, totals };
  }

  async function getOrder(orderId) {
    return db.tx(['orders', 'order_items'], 'readonly', async (s) => {
      const order = await s.orders.get(orderId);
      if (!order) return null;
      return withTotals(order, await s.order_items.getAllByIndex('orderId', orderId));
    });
  }

  // History, newest first. Filters: status, type, fromMs, toMs (inclusive), search (order number or table).
  async function listOrders({ status = null, type = null, fromMs = null, toMs = null, search = '', limit = 200 } = {}) {
    return db.tx(['orders', 'order_items'], 'readonly', async (s) => {
      let orders = await s.orders.getAll();
      if (status) orders = orders.filter((o) => o.status === status);
      if (type) orders = orders.filter((o) => o.type === type);
      if (fromMs !== null) orders = orders.filter((o) => o.createdAt >= fromMs);
      if (toMs !== null) orders = orders.filter((o) => o.createdAt <= toMs);
      const q = String(search || '').trim().toLowerCase();
      if (q) {
        orders = orders.filter(
          (o) => String(o.orderNo) === q.replace('#', '') || (o.tableNo && o.tableNo.toLowerCase() === q),
        );
      }
      orders.sort((a, b) => b.createdAt - a.createdAt || b.orderNo - a.orderNo);
      const out = [];
      for (const o of orders.slice(0, limit)) {
        out.push(withTotals(o, await s.order_items.getAllByIndex('orderId', o.id)));
      }
      return out;
    });
  }

  return { createOrder, addItem, changeQty, setLineNote, setDiscount, setOrderNote, cancelOrder, getOrder, listOrders };
}
