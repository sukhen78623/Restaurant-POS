import { h, guarded, setKids } from '../ui/dom.js';
import { newId } from '../core/ids.js';
import { ORDER_TYPES, ORDER_TYPE_LABEL } from '../services/orders.js';

export async function newOrderScreen({ svc, go }) {
  const [areas, openOrders] = await Promise.all([svc.tables.listAreasWithTables(), svc.orders.listOrders({ status: 'open' })]);
  const busy = new Set(openOrders.filter((o) => o.type === 'dine_in' && o.tableNo).map((o) => o.tableNo));
  let areaId = (areas.find((a) => a.tables.length) || areas[0] || {}).id || null;
  // One key per time this screen is opened: tapping Start twice can only ever make one order.
  const requestKey = newId();
  let type = 'dine_in';
  let tableNo = null;

  const wrap = h('div', { class: 'screen' });

  const start = guarded(async () => {
    const order = await svc.orders.createOrder({ type, tableNo: type === 'dine_in' ? tableNo : null, requestKey });
    go(`#/order/${order.id}`, { replace: true });
  });

  function render() {
    setKids(wrap, 
      h('div', { class: 'title' }, 'New order'),
      h('label', { class: 'f' }, 'Order type'),
      h(
        'div',
        { class: 'seg' },
        ORDER_TYPES.map((t) =>
          h(
            'button',
            {
              type: 'button',
              class: t === type ? 'on' : '',
              onclick: () => {
                type = t;
                if (t !== 'dine_in') tableNo = null;
                render();
              },
            },
            ORDER_TYPE_LABEL[t],
          ),
        ),
      ),
      type === 'dine_in'
        ? h(
            'div',
            null,
            h('label', { class: 'f' }, 'Table ', h('small', null, '· optional')),
            areas.length > 1
              ? h('div', { class: 'chips', style: 'margin-bottom:8px' }, areas.map((a) => h('button', { type: 'button', class: 'chip' + (a.id === areaId ? ' on' : ''), onclick: () => { areaId = a.id; render(); } }, a.name)))
              : null,
            h(
              'div',
              { class: 'tables' },
              h('button', { type: 'button', class: 'wide' + (tableNo === null ? ' on' : ''), onclick: () => { tableNo = null; render(); } }, 'No table'),
              ((areas.find((a) => a.id === areaId) || { tables: [] }).tables).map((t) =>
                h('button', { type: 'button', class: [tableNo === t.label ? 'on' : '', busy.has(t.label) ? 'busy' : ''].filter(Boolean).join(' '), onclick: () => { tableNo = t.label; render(); } }, t.label),
              ),
            ),
            areas.every((a) => a.tables.length === 0)
              ? h('div', { class: 'muted', style: 'margin-top:8px' }, 'No tables yet. Add them in Settings › Areas and tables.')
              : busy.size > 0 ? h('div', { class: 'muted', style: 'margin-top:8px;font-size:12px' }, 'Orange table = already has an open order.') : null,
          )
        : null,
      h('button', { class: 'btn big full', style: 'margin-top:24px', onclick: start }, 'Start order'),
    );
  }
  render();
  return h('div', { style: 'display:flex;flex-direction:column;flex:1;min-height:0' }, h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => go('#/') }, '‹ Back')), wrap);
}
