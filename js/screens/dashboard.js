import { h, guarded } from '../ui/dom.js';
import { formatPaise } from '../core/money.js';
import { orderTitle, statusTag, timeText, startOfToday } from '../ui/format.js';

export async function dashboardScreen({ svc, go }) {
  const [settings, today, recent, pay] = await Promise.all([
    svc.settings.get(),
    svc.orders.listOrders({ fromMs: startOfToday() }),
    svc.orders.listOrders({ limit: 6 }),
    svc.bills.paymentSummary({ fromMs: startOfToday() }),
  ]);
  const counted = today.filter((o) => o.status !== 'cancelled');
  const open = counted.filter((o) => o.status === 'open');
  const methodCard = (label, key) => h('div', { class: 'stat' }, h('div', { class: 'k' }, label), h('div', { class: 'v', style: 'font-size:22px' }, formatPaise(pay.byMethod[key])));

  return h(
    'div',
    { class: 'screen' },
    h(
      'div',
      { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:8px' },
      h('div', { style: 'display:flex;gap:10px;align-items:center;min-width:0' },
        settings.logo ? h('img', { src: settings.logo, alt: '', class: 'brand-logo' }) : null,
        h('div', null, h('div', { class: 'muted', style: 'font-weight:500' }, settings.restaurantName), h('div', { class: 'title', style: 'margin:0' }, 'Today'))),
      h('div', { class: 'pill' }, h('i'), 'Saved on this device'),
    ),
    h('button', { class: 'btn big full', style: 'margin-top:12px', onclick: () => go('#/new') }, '+ New Order'),
    h(
      'div',
      { class: 'stats' },
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Orders today'), h('div', { class: 'v' }, String(counted.length))),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Open orders'), h('div', { class: 'v' }, String(open.length))),
      h('div', { class: 'stat', style: 'grid-column:1 / -1' }, h('div', { class: 'k' }, 'Sales received today'), h('div', { class: 'v' }, formatPaise(pay.total))),
      methodCard('Cash', 'cash'),
      methodCard('UPI', 'upi'),
      methodCard('Zomato', 'zomato'),
      methodCard('Swiggy', 'swiggy'),
    ),
    h('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, h('h2', null, 'Recent orders'), h('a', { href: '#/orders', style: 'color:var(--brand);font-weight:600;font-size:14px' }, 'See all')),
    recent.length === 0
      ? h('div', { class: 'card muted' }, 'No orders yet. Tap “New Order” to start.')
      : h(
          'div',
          { class: 'list' },
          recent.map((o) => {
            const tag = statusTag(o);
            return h(
              'button',
              { class: 'row tap', onclick: () => go(`#/order/${o.id}`) },
              h('div', null, h('div', { class: 'name', style: 'font-size:15px' }, orderTitle(o)), h('div', { class: 'meta' }, timeText(o.createdAt))),
              h('div', { class: 'right' }, h('div', { class: 'price' }, formatPaise(o.totals.total)), h('div', { class: `tag ${tag.cls}` }, tag.text)),
            );
          }),
        ),
  );
}
