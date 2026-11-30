// Reports (first version): orders and item sales for a chosen period.
// Payments, cash/UPI split and GST reports arrive with the payment phase; this screen only uses orders.
import { h, setKids } from '../ui/dom.js';
import { formatPaise } from '../core/money.js';
import { ORDER_TYPES, ORDER_TYPE_LABEL } from '../services/orders.js';

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const PERIODS = [
  { key: 'today', label: 'Today', range: () => [startOfDay(Date.now()), Date.now()] },
  { key: 'yesterday', label: 'Yesterday', range: () => [startOfDay(Date.now() - DAY), startOfDay(Date.now()) - 1] },
  { key: 'week', label: 'Last 7 days', range: () => [startOfDay(Date.now() - 6 * DAY), Date.now()] },
  { key: 'month', label: 'This month', range: () => { const d = new Date(); return [new Date(d.getFullYear(), d.getMonth(), 1).getTime(), Date.now()]; } },
];

const pad = (n) => String(n).padStart(2, '0');
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayStart = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const dayEnd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d + 1).getTime() - 1; };
const niceDate = (s) => new Date(dayStart(s)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export async function reportsScreen({ svc }) {
  const wrap = h('div', { class: 'screen' });
  let period = reportsScreen.lastPeriod || 'today';
  const custom = reportsScreen.lastCustom || { from: ymd(Date.now()), to: ymd(Date.now()) }; // the person's own dates, remembered while the app is open
  reportsScreen.lastCustom = custom;

  async function paint() {
    const isCustom = period === 'custom';
    const badRange = isCustom && (!custom.from || !custom.to || custom.from > custom.to);
    const p = PERIODS.find((x) => x.key === period) || PERIODS[0];
    const [fromMs, toMs] = isCustom ? (badRange ? [0, 0] : [dayStart(custom.from), dayEnd(custom.to)]) : p.range();
    const [orders, pay] = await Promise.all([svc.orders.listOrders({ fromMs, toMs, limit: 100000 }), svc.bills.paymentSummary({ fromMs, toMs })]);
    const counted = orders.filter((o) => o.status !== 'cancelled');
    const cancelled = orders.length - counted.length;
    const value = counted.reduce((a, o) => a + o.totals.total, 0);

    const byType = ORDER_TYPES.map((t) => {
      const list = counted.filter((o) => o.type === t);
      return { label: ORDER_TYPE_LABEL[t], count: list.length, value: list.reduce((a, o) => a + o.totals.total, 0) };
    });

    const items = new Map();
    for (const o of counted) {
      for (const l of o.items) {
        const row = items.get(l.name) || { name: l.name, qty: 0, value: 0 };
        row.qty += l.qty;
        row.value += l.pricePaise * l.qty;
        items.set(l.name, row);
      }
    }
    const top = [...items.values()].sort((a, b) => b.qty - a.qty || b.value - a.value).slice(0, 10);

    setKids(wrap,
      h('div', { class: 'title' }, 'Reports'),
      h('div', { class: 'chips' },
        PERIODS.map((x) => h('button', { class: 'chip' + (x.key === period ? ' on' : ''), onclick: () => { period = x.key; reportsScreen.lastPeriod = x.key; paint(); } }, x.label)),
        h('button', { class: 'chip' + (isCustom ? ' on' : ''), onclick: () => { period = 'custom'; reportsScreen.lastPeriod = 'custom'; paint(); } }, 'Custom dates')),
      isCustom
        ? h('div', { class: 'card', style: 'margin-top:10px' },
            h('div', { style: 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px' },
              h('div', null, h('label', { class: 'f' }, 'From'), h('input', { class: 't', type: 'date', value: custom.from, max: ymd(Date.now()), onchange: (e) => { custom.from = e.target.value; paint(); } })),
              h('div', null, h('label', { class: 'f' }, 'To'), h('input', { class: 't', type: 'date', value: custom.to, max: ymd(Date.now()), onchange: (e) => { custom.to = e.target.value; paint(); } }))),
            h('div', { class: badRange ? 'err' : 'muted', style: 'margin-top:8px;font-size:14px' }, badRange ? 'Please choose both dates. "From" cannot be after "To".' : custom.from === custom.to ? niceDate(custom.from) : `${niceDate(custom.from)} – ${niceDate(custom.to)}`))
        : null,
      h('div', { class: 'stats' },
        h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Orders'), h('div', { class: 'v' }, String(counted.length))),
        h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Cancelled'), h('div', { class: 'v' }, String(cancelled))),
        h('div', { class: 'stat', style: 'grid-column:1 / -1' }, h('div', { class: 'k' }, 'Order value'), h('div', { class: 'v' }, formatPaise(value))),
      ),
      h('h2', null, 'Payments received'),
      h('div', { class: 'list' },
        [['Cash', 'cash'], ['UPI', 'upi'], ['Zomato', 'zomato'], ['Swiggy', 'swiggy']].map(([label, key]) => h('div', { class: 'row' }, h('div', { class: 'name', style: 'font-size:15px' }, label), h('div', { class: 'price' }, formatPaise(pay.byMethod[key])))),
        h('div', { class: 'row' }, h('div', { class: 'name', style: 'font-size:15px;font-weight:700' }, 'Total received'), h('div', { class: 'price' }, formatPaise(pay.total)))),
      pay.refunded ? h('div', { class: 'muted', style: 'font-size:13px;margin-top:4px' }, `Refunds in this period are already taken off: ${formatPaise(pay.refunded)}.`) : null,
      h('h2', { style: 'margin-top:16px' }, 'By order type'),
      h('div', { class: 'list' }, byType.map((t) => h('div', { class: 'row' }, h('div', null, h('div', { class: 'name', style: 'font-size:15px' }, t.label), h('div', { class: 'meta' }, `${t.count} order${t.count === 1 ? '' : 's'}`)), h('div', { class: 'price' }, formatPaise(t.value))))),
      h('h2', { style: 'margin-top:16px' }, 'Top items'),
      top.length === 0
        ? h('div', { class: 'card muted' }, 'No orders in this period.')
        : h('div', { class: 'list' }, top.map((i) => h('div', { class: 'row' }, h('div', null, h('div', { class: 'name', style: 'font-size:15px' }, i.name), h('div', { class: 'meta' }, `${i.qty} sold`)), h('div', { class: 'price' }, formatPaise(i.value))))),
      h('div', { class: 'note-box' }, 'Order value counts open orders at their current value. Payments received are the real money taken, after refunds. GST reports come later.'),
    );
  }
  await paint();
  return wrap;
}
