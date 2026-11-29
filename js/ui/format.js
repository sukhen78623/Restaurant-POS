import { ORDER_TYPE_LABEL } from '../services/orders.js';

export function timeText(ms) {
  const d = new Date(ms);
  const now = new Date();
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return time;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ', ' + time;
}

export function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function orderTitle(o) {
  const place = o.type === 'dine_in' && o.tableNo ? ` · Table ${o.tableNo}` : '';
  return `#${o.orderNo} · ${ORDER_TYPE_LABEL[o.type]}${place}`;
}

export function statusTag(o) {
  if (o.status === 'open') return { text: 'Open', cls: 'open' };
  if (o.status === 'cancelled') return { text: 'Cancelled', cls: 'bad' };
  return { text: 'Settled', cls: 'ok' };
}
