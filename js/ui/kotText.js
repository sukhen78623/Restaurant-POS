// Plain-text lines of a kitchen ticket. The on-screen preview uses it now; the printer layer will use the same lines.
import { ORDER_TYPE_LABEL } from '../services/orders.js';
import { timeText } from './format.js';

export function ticketHeading(t) {
  return `KOT #${t.kotNo} · ${t.sectionName}`;
}

export function ticketInfo(t) {
  const place = t.orderType === 'dine_in' && t.tableNo ? ` · Table ${t.tableNo}` : '';
  return `Order #${t.orderNo} · ${ORDER_TYPE_LABEL[t.orderType]}${place}`;
}

export function ticketTime(t) {
  return timeText(t.createdAt);
}
