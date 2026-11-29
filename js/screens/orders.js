// Order history with simple filters.
import { h, setKids } from '../ui/dom.js';
import { formatPaise } from '../core/money.js';
import { ORDER_TYPES, ORDER_TYPE_LABEL } from '../services/orders.js';
import { orderTitle, statusTag, timeText, startOfToday } from '../ui/format.js';

export async function ordersScreen({ svc, go }) {
  const f = { status: null, type: null, range: 'all', search: '' };
  const wrap = h('div', { class: 'screen' });
  const listBox = h('div');

  async function loadList() {
    const fromMs = f.range === 'today' ? startOfToday() : null;
    const rows = await svc.orders.listOrders({ status: f.status, type: f.type, fromMs, search: f.search });
    setKids(listBox, 
      rows.length === 0
        ? h('div', { class: 'card muted' }, 'No orders match.')
        : h(
            'div',
            { class: 'list' },
            rows.map((o) => {
              const tag = statusTag(o);
              const count = o.items.reduce((a, l) => a + l.qty, 0);
              return h(
                'button',
                { class: 'row tap', onclick: () => go(`#/order/${o.id}`) },
                h('div', null, h('div', { class: 'name', style: 'font-size:15px' }, orderTitle(o)), h('div', { class: 'meta' }, `${timeText(o.createdAt)} · ${count} item${count === 1 ? '' : 's'}`)),
                h('div', { class: 'right' }, h('div', { class: 'price' }, formatPaise(o.totals.total)), h('div', { class: `tag ${tag.cls}` }, tag.text)),
              );
            }),
          ),
    );
  }

  function chips(options, current, set) {
    return h('div', { class: 'chips' }, options.map(([label, value]) => h('button', { class: 'chip' + (current === value ? ' on' : ''), onclick: () => { set(value); renderControls(); loadList(); } }, label)));
  }

  const controls = h('div');
  function renderControls() {
    setKids(controls, 
      chips([['All', null], ['Open', 'open'], ['Cancelled', 'cancelled'], ['Settled', 'settled']], f.status, (v) => (f.status = v)),
      chips([['Any time', 'all'], ['Today', 'today']], f.range, (v) => (f.range = v)),
      chips([['Every type', null], ...ORDER_TYPES.map((t) => [ORDER_TYPE_LABEL[t], t])], f.type, (v) => (f.type = v)),
    );
  }

  const search = h('input', { class: 't', type: 'search', placeholder: 'Search order number or table', 'aria-label': 'Search orders' });
  search.addEventListener('input', () => {
    f.search = search.value;
    loadList();
  });

  renderControls();
  wrap.append(h('div', { class: 'title' }, 'Orders'), search, h('div', { style: 'height:8px' }), controls, listBox);
  await loadList();
  return wrap;
}
