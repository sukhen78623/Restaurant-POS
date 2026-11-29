// Pick items for an order: categories, item names with prices, add and quantity buttons.
import { h, guarded, setKids } from '../ui/dom.js';
import { formatPaise } from '../core/money.js';
import { orderTitle } from '../ui/format.js';

export async function orderScreen({ svc, go, params }) {
  const orderId = params[0];
  let order = await svc.orders.getOrder(orderId);
  if (!order) return h('div', { class: 'screen' }, h('div', { class: 'card' }, 'This order was not found.'), h('button', { class: 'btn full', style: 'margin-top:12px', onclick: () => go('#/') }, 'Home'));
  if (order.status !== 'open') {
    go(`#/order/${orderId}/review`, { replace: true });
    return h('div');
  }
  const [categories, items] = await Promise.all([svc.menu.listCategories(), svc.menu.listItems()]);
  let categoryId = null; // null = All
  const root = h('div', { style: 'display:flex;flex-direction:column;flex:1;min-height:0' });
  const body = h('div', { class: 'screen' });
  const footer = h('div', { class: 'bottom' });

  const lineFor = (menuItemId) => order.items.find((l) => l.menuItemId === menuItemId && !l.kotId);

  const refresh = async () => {
    order = await svc.orders.getOrder(orderId);
    render();
  };
  const add = (menuItemId) => guarded(async () => {
    await svc.orders.addItem(orderId, menuItemId, 1);
    await refresh();
  });
  const setQty = (lineId, qty) => guarded(async () => {
    await svc.orders.changeQty(orderId, lineId, qty);
    await refresh();
  });

  function itemRow(item) {
    const line = lineFor(item.id);
    return h(
      'div',
      { class: 'row' + (item.available ? '' : ' off') },
      h('div', null, h('div', { class: 'name' }, item.name), h('div', { class: 'meta' }, formatPaise(item.pricePaise))),
      !item.available
        ? h('div', { class: 'tag', style: 'color:#6b7280' }, 'Unavailable')
        : line
          ? h(
              'div',
              { class: 'qty' },
              h('button', { 'aria-label': `Less ${item.name}`, onclick: setQty(line.id, line.qty - 1) }, '−'),
              h('div', { class: 'n' }, String(line.qty)),
              h('button', { class: 'plus', 'aria-label': `More ${item.name}`, onclick: add(item.id) }, '+'),
            )
          : h('button', { class: 'addbtn', onclick: add(item.id) }, 'Add'),
    );
  }

  function render() {
    const shown = items.filter((i) => (categoryId ? i.categoryId === categoryId : true));
    const count = order.items.reduce((a, l) => a + l.qty, 0);
    setKids(body, 
      categories.length
        ? h(
            'div',
            { class: 'chips' },
            h('button', { class: 'chip' + (categoryId === null ? ' on' : ''), onclick: () => { categoryId = null; render(); } }, 'All'),
            categories.map((c) => h('button', { class: 'chip' + (categoryId === c.id ? ' on' : ''), onclick: () => { categoryId = c.id; render(); } }, c.name)),
          )
        : null,
      shown.length === 0
        ? h(
            'div',
            { class: 'card' },
            h('div', { style: 'font-weight:600' }, 'No menu items yet'),
            h('div', { class: 'muted', style: 'margin:4px 0 12px' }, 'Add your items in Menu first, then come back to this order.'),
            h('button', { class: 'btn outline', onclick: () => go('#/menu') }, 'Go to Menu'),
          )
        : h('div', { class: 'list' }, shown.map(itemRow)),
    );
    setKids(footer, 
      h(
        'button',
        { class: 'btn big full', style: 'justify-content:space-between', disabled: count === 0, onclick: () => go(`#/order/${orderId}/review`) },
        h('span', null, `${count} item${count === 1 ? '' : 's'} · ${formatPaise(order.totals.total)}`),
        h('span', null, 'View order ›'),
      ),
    );
  }

  render();
  root.append(
    h(
      'div',
      { class: 'bar' },
      h('button', { class: 'back', onclick: () => go('#/') }, '‹ Home'),
      h('div', { class: 'right' }, h('h1', null, `Order #${order.orderNo}`), h('div', { class: 'sub' }, orderTitle(order).split(' · ').slice(1).join(' · '))),
    ),
    body,
    footer,
  );
  return root;
}
