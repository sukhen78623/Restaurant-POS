import { h, guarded, setKids } from '../ui/dom.js';
import { newId } from '../core/ids.js';
import { ORDER_TYPES, ORDER_TYPE_LABEL } from '../services/orders.js';

export async function newOrderScreen({ svc, go }) {
  const settings = await svc.settings.get();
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
            h(
              'div',
              { class: 'tables' },
              h('button', { type: 'button', class: 'wide' + (tableNo === null ? ' on' : ''), onclick: () => { tableNo = null; render(); } }, 'No table'),
              Array.from({ length: settings.tableCount }, (_, i) => String(i + 1)).map((n) =>
                h('button', { type: 'button', class: tableNo === n ? 'on' : '', onclick: () => { tableNo = n; render(); } }, n),
              ),
            ),
          )
        : null,
      h('button', { class: 'btn big full', style: 'margin-top:24px', onclick: start }, 'Start order'),
    );
  }
  render();
  return h('div', { style: 'display:flex;flex-direction:column;flex:1;min-height:0' }, h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => go('#/') }, '‹ Back')), wrap);
}
