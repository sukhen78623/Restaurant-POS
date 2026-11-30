// What is written on each kind of printed paper. Pure data (no printing code), so it is easy to change.
import { ORDER_TYPE_LABEL } from '../services/orders.js';
import { PAY_METHODS } from '../services/bills.js';
import { formatPaise } from '../core/money.js';

const when = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function kotBlocks(t, { reprint = 0 } = {}) {
  const b = [];
  b.push({ type: 'text', text: `KOT #${t.kotNo}`, size: 'xl', align: 'center' });
  b.push({ type: 'text', text: String(t.sectionName).toUpperCase(), size: 'lg', align: 'center' });
  if (reprint) b.push({ type: 'text', text: `REPRINT ${reprint}`, size: 'xl', align: 'center' });
  b.push({ type: 'rule' });
  b.push({ type: 'text', text: `Order #${t.orderNo} · ${ORDER_TYPE_LABEL[t.orderType] || ''}`, size: 'md' });
  if (t.orderType === 'dine_in' && t.tableNo) b.push({ type: 'text', text: `TABLE ${t.tableNo}`, size: 'xl' });
  b.push({ type: 'text', text: when(t.createdAt), size: 'md', bold: false });
  b.push({ type: 'rule' });
  for (const i of t.items) {
    b.push({ type: 'text', text: `${i.qty} x ${i.name}`, size: 'lg' });
    if (t.kind === 'master' && i.sectionName) b.push({ type: 'text', text: `[${i.sectionName}]`, size: 'sm', bold: false });
    if (i.note) b.push({ type: 'text', text: `  Note: ${i.note}`, size: 'md', bold: false });
  }
  b.push({ type: 'rule' });
  if (t.orderNote) b.push({ type: 'text', text: `Order note: ${t.orderNote}`, size: 'md' });
  b.push({ type: 'text', text: `${t.items.length} item line${t.items.length === 1 ? '' : 's'}`, size: 'sm', align: 'center', bold: false });
  return b;
}

export function testBlocks(printer) {
  return [
    { type: 'text', text: 'TEST PRINT', size: 'xl', align: 'center' },
    { type: 'text', text: printer.name, size: 'lg', align: 'center' },
    { type: 'rule' },
    { type: 'text', text: `Paper: ${printer.paperWidth} mm`, size: 'md' },
    { type: 'text', text: when(Date.now()), size: 'md', bold: false },
    { type: 'text', text: 'ABC abc 0123456789 ₹', size: 'md' },
    { type: 'text', text: 'Bengali: বাংলা পরীক্ষা', size: 'md' },
    { type: 'rule' },
    { type: 'text', text: 'If you can read this fully, the printer works.', size: 'md', bold: false },
  ];
}

const money = (p) => formatPaise(p, { decimals: 'always' });

export function billBlocks(bill, { logo = '', reprint = 0 } = {}) {
  const r = bill.restaurant || {};
  const t = bill.totals;
  const b = [];
  if (logo) b.push({ type: 'image', src: logo, maxWidth: 240, maxHeight: 110 });
  b.push({ type: 'text', text: r.name || 'Restaurant', size: 'xl', align: 'center' });
  if (r.address) b.push({ type: 'text', text: r.address, size: 'sm', align: 'center', bold: false });
  if (r.phone) b.push({ type: 'text', text: `Ph: ${r.phone}`, size: 'sm', align: 'center', bold: false });
  if (r.gstin) b.push({ type: 'text', text: `GSTIN: ${r.gstin}`, size: 'sm', align: 'center' });
  if (r.fssai) b.push({ type: 'text', text: `FSSAI: ${r.fssai}`, size: 'sm', align: 'center' });
  b.push({ type: 'rule' });
  b.push({ type: 'text', text: r.gstin ? 'TAX INVOICE' : 'BILL', size: 'lg', align: 'center' });
  if (reprint) b.push({ type: 'text', text: `REPRINT ${reprint}`, size: 'xl', align: 'center' });
  b.push({ type: 'pair', left: `Bill #${bill.billNo}`, right: when(bill.issuedAt), size: 'sm' });
  b.push({ type: 'text', text: `Order #${bill.orderNo} · ${ORDER_TYPE_LABEL[bill.orderType] || ''}${bill.orderType === 'dine_in' && bill.tableNo ? ` · Table ${bill.tableNo}` : ''}`, size: 'sm', bold: false });
  b.push({ type: 'rule' });
  for (const i of bill.items) {
    b.push({ type: 'pair', left: i.name, right: money(i.gross), size: 'md' });
    b.push({ type: 'text', text: `  ${i.qty} x ${money(i.pricePaise)}`, size: 'sm', bold: false });
  }
  b.push({ type: 'rule' });
  b.push({ type: 'pair', left: 'Subtotal', right: money(t.subtotal), size: 'md', bold: false });
  if (t.discount) b.push({ type: 'pair', left: 'Discount', right: `- ${money(t.discount)}`, size: 'md', bold: false });
  for (const g of t.taxBreakdown) {
    const cgst = Math.floor(g.tax / 2);
    b.push({ type: 'pair', left: `CGST ${g.rate / 2}%`, right: money(cgst), size: 'sm', bold: false });
    b.push({ type: 'pair', left: `SGST ${g.rate / 2}%`, right: money(g.tax - cgst), size: 'sm', bold: false });
  }
  if (t.taxBreakdown.length) b.push({ type: 'text', text: bill.taxMode === 'inclusive' ? 'GST is included in the prices above.' : 'GST is added to the amount.', size: 'sm', bold: false });
  b.push({ type: 'rule' });
  b.push({ type: 'pair', left: 'TOTAL', right: money(t.total), size: 'xl' });
  for (const p of bill.payments || []) {
    if (p.refunded) continue;
    b.push({ type: 'pair', left: `Paid · ${PAY_METHODS[p.method]}`, right: money(p.amountPaise), size: 'sm', bold: false });
  }
  if (bill.duePaise > 0 && (bill.payments || []).length) b.push({ type: 'pair', left: 'Balance due', right: money(bill.duePaise), size: 'md' });
  b.push({ type: 'rule' });
  if (r.footer) b.push({ type: 'text', text: r.footer, size: 'md', align: 'center' });
  return b;
}
