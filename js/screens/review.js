// Order summary: items, notes, discount, totals, cancel. Settled and cancelled orders are read-only.
import { h, guarded, openModal, modalButton, cancelButton, askText, confirmBox, toast, setKids } from '../ui/dom.js';
import { formatPaise, parseRupees } from '../core/money.js';
import { orderTitle, statusTag, timeText } from '../ui/format.js';
import { AppError } from '../core/errors.js';
import { newId } from '../core/ids.js';
import { ticketHeading, ticketInfo, ticketTime } from '../ui/kotText.js';

export async function reviewScreen({ svc, go, params }) {
  const orderId = params[0];
  let order = await svc.orders.getOrder(orderId);
  if (!order) return h('div', { class: 'screen' }, h('div', { class: 'card' }, 'This order was not found.'), h('button', { class: 'btn full', style: 'margin-top:12px', onclick: () => go('#/') }, 'Home'));
  const settings = await svc.settings.get();
  let kots = await svc.kots.listForOrder(orderId);
  let sendKey = newId(); // one key per Send tap: a double tap can only make one set of tickets
  const root = h('div', { style: 'display:flex;flex-direction:column;flex:1;min-height:0' });
  const body = h('div', { class: 'screen' });

  const refresh = async () => {
    order = await svc.orders.getOrder(orderId);
    kots = await svc.kots.listForOrder(orderId);
    render();
  };

  function showTicket(t) {
    openModal({
      title: ticketHeading(t),
      body: h(
        'div',
        null,
        h('div', { class: 'muted', style: 'font-size:14px' }, `${ticketInfo(t)} · ${ticketTime(t)}`),
        h('div', { class: 'list', style: 'margin-top:10px' }, t.items.map((i) => h('div', { class: 'row', style: 'min-height:48px' }, h('div', null, h('div', { class: 'name' }, `${i.qty} × ${i.name}`), t.kind === 'master' ? h('div', { class: 'meta' }, i.sectionName) : null, i.note ? h('div', { class: 'meta' }, `Note: ${i.note}`) : null)))),
        t.orderNote ? h('div', { class: 'card muted', style: 'margin-top:10px' }, `Order note: ${t.orderNote}`) : null,
        h('div', { class: 'note-box' }, 'This ticket is saved. Printing is connected in the printer step.'),
      ),
      actions: [cancelButton('Close')],
    });
  }

  const sendToKitchen = guarded(async () => {
    const result = await svc.kots.createKots({ orderId, requestKey: sendKey });
    sendKey = newId();
    const names = result.tickets.filter((t) => t.kind === 'section').map((t) => t.sectionName).join(', ');
    toast(`KOT #${result.kotNo} saved for ${names}.`);
    await refresh();
  });

  const setQty = (lineId, qty) => guarded(async () => {
    await svc.orders.changeQty(orderId, lineId, qty);
    await refresh();
  });

  const editNote = guarded(async (e) => {
    const lineId = e.currentTarget.dataset.line;
    const line = order.items.find((l) => l.id === lineId);
    const v = await askText({ title: `Note for ${line.name}`, label: 'Special instruction', initial: line.note, placeholder: 'For example: less spicy', confirm: 'Save note' });
    if (v === null) return;
    await svc.orders.setLineNote(orderId, lineId, v);
    await refresh();
  });

  const editDiscount = guarded(async () => {
    let kind = order.discount ? order.discount.type : 'percent';
    const input = h('input', { class: 't', type: 'text', inputmode: 'decimal', placeholder: kind === 'percent' ? 'For example: 10' : 'For example: 50' });
    if (order.discount) input.value = order.discount.type === 'percent' ? String(order.discount.value) : String(order.discount.value / 100);
    const seg = h('div', { class: 'seg', style: 'grid-template-columns:repeat(2,minmax(0,1fr))' });
    const paint = () => {
      setKids(seg, 
        h('button', { type: 'button', class: kind === 'percent' ? 'on' : '', onclick: () => { kind = 'percent'; paint(); } }, 'Percent %'),
        h('button', { type: 'button', class: kind === 'amount' ? 'on' : '', onclick: () => { kind = 'amount'; paint(); } }, 'Amount ₹'),
      );
    };
    paint();
    openModal({
      title: 'Discount',
      body: h('div', null, seg, h('label', { class: 'f' }, 'Value'), input),
      actions: [
        modalButton('Apply discount', async () => {
          const text = input.value.trim();
          if (!text) throw new AppError('Please enter the discount.');
          let discount;
          if (kind === 'percent') {
            const n = Number(text);
            if (!Number.isFinite(n)) throw new AppError('Please enter a valid number.');
            discount = { type: 'percent', value: n };
          } else {
            const paise = parseRupees(text);
            if (paise === null) throw new AppError('Please enter a valid amount.');
            discount = { type: 'amount', value: paise };
          }
          await svc.orders.setDiscount(orderId, discount);
          await refresh();
        }),
        order.discount
          ? (close) => h('button', { class: 'btn full danger', type: 'button', onclick: guarded(async () => { await svc.orders.setDiscount(orderId, null); await refresh(); close(); }) }, 'Remove discount')
          : () => h('span'),
        cancelButton(),
      ],
    });
  });

  const editOrderNote = guarded(async () => {
    const v = await askText({ title: 'Order note', label: 'Note for this order', initial: order.note, multiline: true, confirm: 'Save note' });
    if (v === null) return;
    await svc.orders.setOrderNote(orderId, v);
    await refresh();
  });

  const cancel = guarded(async () => {
    const reason = await askText({ title: 'Cancel this order?', label: 'Reason (required)', placeholder: 'For example: customer left', confirm: 'Cancel order', required: true });
    if (reason === null) return;
    await svc.orders.cancelOrder(orderId, reason);
    toast('Order cancelled. It stays in your order history.');
    await refresh();
  });

  function lineRow(l) {
    const open = order.status === 'open';
    return h(
      'div',
      { class: 'row', style: 'align-items:flex-start' },
      h(
        'div',
        { style: 'flex:1;min-width:0' },
        h('div', { class: 'name' }, `${l.name} × ${l.qty}`),
        h('div', { class: 'meta' }, `${formatPaise(l.pricePaise)} each`),
        l.kotId ? h('div', { class: 'tag ok' }, 'Sent to kitchen') : open ? h('div', { class: 'tag open' }, 'Not sent to kitchen yet') : null,
        l.note ? h('div', { class: 'meta' }, `Note: ${l.note}`) : null,
        open && !l.kotId ? h('button', { class: 'back', style: 'font-size:13px;min-height:36px;padding:0', 'data-line': l.id, onclick: editNote }, l.note ? 'Edit note' : 'Add note') : null,
      ),
      h(
        'div',
        { class: 'right' },
        h('div', { class: 'price' }, formatPaise(l.pricePaise * l.qty)),
        open
          ? h(
              'div',
              { class: 'qty', style: 'margin-top:6px' },
              h('button', { 'aria-label': `Less ${l.name}`, onclick: setQty(l.id, l.qty - 1) }, '−'),
              h('button', { class: 'plus', 'aria-label': `More ${l.name}`, onclick: setQty(l.id, l.qty + 1) }, '+'),
            )
          : null,
      ),
    );
  }

  function render() {
    const t = order.totals;
    const open = order.status === 'open';
    const tag = statusTag(order);
    const unsentCount = order.items.filter((l) => !l.kotId).length;
    const taxLabel = t.taxBreakdown.length === 0 ? 'GST' : t.taxBreakdown.map((g) => `GST ${g.rate}%`).join(', ');
    setKids(body, 
      h('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, h('div', { class: 'muted' }, `${orderTitle(order)} · ${timeText(order.createdAt)}`), h('div', { class: `tag ${tag.cls}` }, tag.text)),
      order.status === 'cancelled' ? h('div', { class: 'card', style: 'margin-top:8px;background:var(--bad-bg);border-color:var(--bad-bg);color:var(--bad);font-weight:600' }, `Cancelled: ${order.cancelReason}`) : null,
      h('div', { style: 'margin-top:10px' }, order.items.length === 0 ? h('div', { class: 'card muted' }, 'No items in this order.') : h('div', { class: 'list' }, order.items.map(lineRow))),
      open ? h('button', { class: 'btn outline full', style: 'margin-top:10px', onclick: () => go(`#/order/${orderId}`) }, '+ Add more items') : null,
      open && unsentCount > 0 ? h('button', { class: 'btn big full', style: 'margin-top:10px', onclick: sendToKitchen }, `Send to kitchen (${unsentCount} new item${unsentCount === 1 ? '' : 's'})`) : null,
      kots.length
        ? h('div', { style: 'margin-top:14px' },
            h('h2', null, 'Kitchen tickets'),
            h('div', { class: 'list' }, kots.map((t) => h('button', { class: 'row tap', onclick: () => showTicket(t) },
              h('div', null, h('div', { class: 'name', style: 'font-size:15px' }, ticketHeading(t)), h('div', { class: 'meta' }, `${t.items.length} item${t.items.length === 1 ? '' : 's'} · ${ticketTime(t)}`)),
              h('div', { class: 'tag ' + (t.printStatus === 'printed' ? 'ok' : 'open') }, t.printStatus === 'printed' ? 'Printed' : 'Not printed'))))) 
        : null,
      order.note ? h('div', { class: 'card muted', style: 'margin-top:10px' }, `Order note: ${order.note}`) : null,
      h(
        'div',
        { class: 'card totals', style: 'margin-top:12px' },
        h('div', null, h('span', { class: 'muted', style: 'font-size:15px' }, 'Subtotal'), h('span', { style: 'font-weight:600' }, formatPaise(t.subtotal, { decimals: 'always' }))),
        h('div', null, h('span', { class: 'muted', style: 'font-size:15px' }, order.discount ? `Discount (${order.discount.type === 'percent' ? order.discount.value + '%' : 'amount'})` : 'Discount'), h('span', { style: 'font-weight:600' }, (t.discount ? '− ' : '') + formatPaise(t.discount, { decimals: 'always' }))),
        h('div', null, h('span', { class: 'muted', style: 'font-size:15px' }, `${taxLabel} ${order.taxMode === 'inclusive' ? '(included in prices)' : '(added)'}`), h('span', { style: 'font-weight:600' }, formatPaise(t.tax, { decimals: 'always' }))),
        h('div', { class: 'grand' }, h('span', null, 'Total'), h('span', null, formatPaise(t.total, { decimals: 'always' }))),
      ),
      open
        ? h(
            'div',
            { style: 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px' },
            h('button', { class: 'btn outline small', disabled: order.items.length === 0, onclick: editDiscount }, order.discount ? 'Change discount' : 'Add discount'),
            h('button', { class: 'btn outline small', onclick: editOrderNote }, order.note ? 'Edit order note' : 'Add order note'),
          )
        : null,
      open ? h('div', { class: 'note-box' }, 'Bill printing and payments are coming in the next phases. Orders stay open until then.') : null,
      open ? h('button', { class: 'btn danger full', style: 'margin-top:14px', onclick: cancel }, 'Cancel order') : null,
    );
  }

  render();
  root.append(
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => go(order.status === 'open' ? `#/order/${orderId}` : '#/orders') }, order.status === 'open' ? '‹ Add items' : '‹ Orders'), h('h1', null, `Order #${order.orderNo}`), h('div', { style: 'width:70px' })),
    body,
  );
  return root;
}
