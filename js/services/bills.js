// Bills and payments.
// A bill is a frozen copy of the order at the moment it is made: later menu or price changes never alter it.
// Rules:
//  - if the order changes before any payment, the unpaid bill is marked "void" and a new bill is made (nothing is deleted)
//  - once money is taken, the order is locked; it only changes through a recorded refund
//  - paid in full => the order becomes "settled"
//  - a refund is its own record with a reason; sales = payments minus refunds
import { AppError } from '../core/errors.js';
import { newId } from '../core/ids.js';
import { calculateTotals, formatPaise } from '../core/money.js';
import { nextNumber } from './counters.js';
import { DEFAULT_SETTINGS, SETTINGS_ID } from './settings.js';

export const PAY_METHODS = { cash: 'Cash', upi: 'UPI', zomato: 'Zomato', swiggy: 'Swiggy' };

const sum = (list, key) => list.reduce((a, x) => a + x[key], 0);

export async function loadBill(s, bill) {
  const items = (await s.bill_items.getAllByIndex('billId', bill.id)).sort((a, b) => a.position - b.position);
  const payments = (await s.payments.getAllByIndex('billId', bill.id)).sort((a, b) => a.createdAt - b.createdAt);
  const refunds = await s.refunds.getAllByIndex('billId', bill.id);
  const refunded = new Set(refunds.map((r) => r.paymentId));
  const paid = sum(payments, 'amountPaise') - sum(refunds, 'amountPaise');
  return {
    ...bill,
    items,
    payments: payments.map((p) => ({ ...p, refunded: refunded.has(p.id) })),
    refunds,
    paidPaise: paid,
    duePaise: Math.max(0, bill.totals.total - paid),
  };
}

function statusOf(total, paid, hadRefund) {
  if (total > 0 && paid >= total) return 'paid';
  if (paid > 0) return 'partial';
  return hadRefund ? 'refunded' : 'unpaid';
}

export function createBillService(db, { security } = {}) {
  const STORES = ['orders', 'order_items', 'bills', 'bill_items', 'payments', 'refunds', 'counters', 'settings'];

  async function createBill(orderId) {
    return db.tx(STORES, 'readwrite', async (s) => {
      const order = await s.orders.get(orderId);
      if (!order) throw new AppError('This order was not found.', 'not_found');
      if (order.status === 'cancelled') throw new AppError('This order is cancelled.', 'locked');
      const lines = (await s.order_items.getAllByIndex('orderId', orderId)).filter((l) => !l.removed).sort((a, b) => a.createdAt - b.createdAt);
      if (lines.length === 0) throw new AppError('Add items before making a bill.');
      const totals = calculateTotals({
        lines: lines.map((l) => ({ pricePaise: l.pricePaise, qty: l.qty, taxRate: l.taxRate })),
        discount: order.discount,
        taxMode: order.taxMode,
      });
      const signature = JSON.stringify([lines.map((l) => [l.name, l.pricePaise, l.qty, l.taxRate]), order.discount, order.taxMode]);
      const active = (await s.bills.getAllByIndex('orderId', orderId)).find((b) => b.status === 'active');
      if (active) {
        if (active.signature === signature) return loadBill(s, active);
        const paid = await s.payments.getAllByIndex('billId', active.id);
        if (paid.length > 0) throw new AppError('Money was already taken on the earlier bill, so it cannot be replaced.', 'locked');
        await s.bills.put({ ...active, status: 'void', voidReason: 'The order changed after this bill was made.', updatedAt: Date.now() });
      }
      const settings = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
      const now = Date.now();
      const bill = {
        id: newId(),
        billNo: await nextNumber(s, 'bill'),
        orderId,
        orderNo: order.orderNo,
        orderType: order.type,
        tableNo: order.tableNo,
        taxMode: order.taxMode,
        discount: order.discount,
        totals: { subtotal: totals.subtotal, discount: totals.discount, tax: totals.tax, total: totals.total, taxBreakdown: totals.taxBreakdown },
        signature,
        restaurant: { name: settings.restaurantName, address: settings.address, phone: settings.phone, gstin: settings.gstin, fssai: settings.fssai, footer: settings.footerText },
        status: 'active',
        paymentStatus: 'unpaid',
        printStatus: 'not_printed',
        issuedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      await s.bills.put(bill);
      let pos = 0;
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        const t = totals.lines[i];
        await s.bill_items.put({ id: newId(), billId: bill.id, position: pos++, name: l.name, qty: l.qty, pricePaise: l.pricePaise, taxRate: l.taxRate, note: l.note || '', gross: t.gross, discount: t.discount, taxable: t.taxable, tax: t.tax, total: t.total });
      }
      return loadBill(s, bill);
    });
  }

  async function getBill(billId) {
    return db.tx(STORES, 'readonly', async (s) => {
      const bill = await s.bills.get(billId);
      return bill ? loadBill(s, bill) : null;
    });
  }

  async function getActiveBillForOrder(orderId) {
    return db.tx(STORES, 'readonly', async (s) => {
      const bill = (await s.bills.getAllByIndex('orderId', orderId)).find((b) => b.status === 'active');
      return bill ? loadBill(s, bill) : null;
    });
  }

  // parts: [{ method, amountPaise }]  (more than one part = a split payment)
  async function addPayments(billId, parts, { requestKey } = {}) {
    if (!requestKey) throw new AppError('Missing request key.');
    if (!Array.isArray(parts)) throw new AppError('Please enter the payment.');
    for (const p of parts) {
      if (!PAY_METHODS[p.method]) throw new AppError('Please choose a payment method.');
      if (!Number.isInteger(p.amountPaise) || p.amountPaise <= 0) throw new AppError('Please enter a valid amount.');
    }
    return db.tx(STORES, 'readwrite', async (s) => {
      const again = await s.payments.getAllByIndex('requestKey', requestKey);
      if (again.length > 0) return loadBill(s, await s.bills.get(billId));
      const bill = await s.bills.get(billId);
      if (!bill || bill.status !== 'active') throw new AppError('This bill is not active. Please make a new bill.', 'locked');
      const order = await s.orders.get(bill.orderId);
      if (order.status === 'cancelled') throw new AppError('This order is cancelled.', 'locked');
      const before = await loadBill(s, bill);
      const entered = sum(parts, 'amountPaise');
      if (entered > before.duePaise) throw new AppError(`That is more than the amount due (${formatPaise(before.duePaise, { decimals: 'always' })}).`);
      if (parts.length === 0 && bill.totals.total !== 0) throw new AppError('Please enter the payment.');
      const now = Date.now();
      for (const p of parts) await s.payments.put({ id: newId(), billId, orderId: bill.orderId, method: p.method, amountPaise: p.amountPaise, requestKey, createdAt: now });
      const paid = before.paidPaise + entered;
      const status = bill.totals.total === 0 ? 'paid' : statusOf(bill.totals.total, paid, before.refunds.length > 0);
      await s.bills.put({ ...bill, paymentStatus: status, updatedAt: now });
      await s.orders.put({ ...order, paymentStarted: true, status: status === 'paid' ? 'settled' : order.status, settledAt: status === 'paid' ? now : order.settledAt || null, updatedAt: now });
      return loadBill(s, await s.bills.get(billId));
    });
  }

  // Refunds one payment in full. The order stays settled (locked); the refund is its own record with a reason.
  async function refundPayment(paymentId, reason, { password } = {}) {
    const clean = String(reason || '').trim();
    if (!clean) throw new AppError('Please give a reason for the refund.');
    if (security) await security.authorize('refund', password);
    const result = await db.tx(STORES, 'readwrite', async (s) => {
      const pay = await s.payments.get(paymentId);
      if (!pay) throw new AppError('This payment was not found.', 'not_found');
      const refunds = await s.refunds.getAllByIndex('billId', pay.billId);
      if (refunds.some((r) => r.paymentId === paymentId)) throw new AppError('This payment was already refunded.', 'locked');
      const now = Date.now();
      await s.refunds.put({ id: newId(), paymentId, billId: pay.billId, orderId: pay.orderId, method: pay.method, amountPaise: pay.amountPaise, reason: clean.slice(0, 200), createdAt: now });
      const bill = await s.bills.get(pay.billId);
      const after = await loadBill(s, bill);
      await s.bills.put({ ...bill, paymentStatus: statusOf(bill.totals.total, after.paidPaise, true), updatedAt: now });
      return { bill: await loadBill(s, await s.bills.get(pay.billId)), amount: pay.amountPaise };
    });
    if (security) await security.audit({ action: 'refund', target: paymentId, result: 'allowed', detail: `refund ${formatPaise(result.amount)}` });
    return result.bill;
  }

  // Sales by payment method for a period: payments minus refunds (refunds count against the original payment).
  async function paymentSummary({ fromMs = null, toMs = null } = {}) {
    return db.tx(['payments', 'refunds'], 'readonly', async (s) => {
      const inRange = (t) => (fromMs === null || t >= fromMs) && (toMs === null || t <= toMs);
      const pays = (await s.payments.getAll()).filter((p) => inRange(p.createdAt));
      const ids = new Set(pays.map((p) => p.id));
      const refunds = (await s.refunds.getAll()).filter((r) => ids.has(r.paymentId));
      const byMethod = Object.fromEntries(Object.keys(PAY_METHODS).map((k) => [k, 0]));
      for (const p of pays) byMethod[p.method] += p.amountPaise;
      for (const r of refunds) byMethod[r.method] -= r.amountPaise;
      return { byMethod, total: Object.values(byMethod).reduce((a, b) => a + b, 0), refunded: sum(refunds, 'amountPaise') };
    });
  }

  return { createBill, getBill, getActiveBillForOrder, addPayments, refundPayment, paymentSummary };
}
