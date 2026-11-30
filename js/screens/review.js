// Order summary: items, notes, discount, totals, cancel. Settled and cancelled orders are read-only.
import { h, guarded, openModal, modalButton, cancelButton, askText, askAuth, confirmBox, toast, setKids } from '../ui/dom.js';
import { PAY_METHODS } from '../services/bills.js';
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
  let bill = await svc.bills.getActiveBillForOrder(orderId);
  let billInfo = bill ? await svc.reprints.info('bill', bill.id) : null;
  let payKey = newId(); // one key per payment tap: a double tap can only record one payment
  let sendKey = newId(); // one key per Send tap: a double tap can only make one set of tickets
  const root = h('div', { style: 'display:flex;flex-direction:column;flex:1;min-height:0' });
  const body = h('div', { class: 'screen' });

  const refresh = async () => {
    order = await svc.orders.getOrder(orderId);
    kots = await svc.kots.listForOrder(orderId);
    bill = await svc.bills.getActiveBillForOrder(orderId);
    billInfo = bill ? await svc.reprints.info('bill', bill.id) : null;
    render();
  };

  // Asks for the password when the owner turned it on, then makes a reprint. Returns false to keep the window open.
  async function doReprint(docType, docId, info) {
    if (info.used >= info.max) return false;
    let password = '';
    if (info.passwordOn) {
      const a = await askAuth({ title: 'Password needed', message: 'Type the authorization password to reprint.', needPassword: true, confirm: 'Reprint' });
      if (!a) return false;
      password = a.password;
    }
    toast('Reprinting…');
    const r = await svc.reprints.reprint(docType, docId, { password });
    toast(`REPRINT ${r.seq} printed (${r.used} of ${r.max} used).`);
    await refresh();
  }

  async function showTicket(t) {
    const info = t.printStatus === 'printed' ? await svc.reprints.info('kot', t.id) : null;
    const preview = h('div', { class: 'preview-wrap' });
    openModal({
      title: ticketHeading(t),
      body: h(
        'div',
        null,
        h('div', { class: 'muted', style: 'font-size:14px' }, `${ticketInfo(t)} · ${ticketTime(t)}`),
        h('div', { class: 'list', style: 'margin-top:10px' }, t.items.map((i) => h('div', { class: 'row', style: 'min-height:48px' }, h('div', null, h('div', { class: 'name' }, `${i.qty} × ${i.name}`), t.kind === 'master' ? h('div', { class: 'meta' }, i.sectionName) : null, i.note ? h('div', { class: 'meta' }, `Note: ${i.note}`) : null)))),
        t.orderNote ? h('div', { class: 'card muted', style: 'margin-top:10px' }, `Order note: ${t.orderNote}`) : null,
        t.printStatus === 'printed' ? null : h('div', { class: 'note-box' }, t.printError || 'This ticket is saved but not printed yet.'),
        info && !info.enabled ? h('div', { class: 'note-box' }, 'KOT reprints are switched off in Security settings.') : null,
        h('div', { class: 'muted', style: 'margin:12px 0 6px;font-size:13px' }, 'Preview of the printed paper'),
        preview,
      ),
      actions: [
        t.printStatus === 'printed'
          ? null
          : modalButton(t.printStatus === 'failed' ? 'Retry print' : 'Print', async () => {
              toast('Sending to printer…');
              const r = await svc.printing.printKot(t.id, { interactive: true });
              toast(r.message, r.ok ? 'ok' : 'bad');
              await refresh();
            }),
        info && info.enabled
          ? modalButton(info.used >= info.max ? `Reprint limit reached (${info.used} of ${info.max})` : `Reprint KOT (${info.used} of ${info.max} used${info.passwordOn ? ' · password' : ''})`, () => doReprint('kot', t.id, info), 'outline')
          : null,
        cancelButton('Close'),
      ].filter(Boolean),
    });
    svc.printing.previewKot(t.id).then((canvas) => preview.append(canvas)).catch(() => preview.append(h('div', { class: 'muted' }, 'Preview is not available.')));
  }

  const sendToKitchen = guarded(async () => {
    const result = await svc.kots.createKots({ orderId, requestKey: sendKey });
    sendKey = newId();
    toast(`KOT #${result.kotNo} saved. Printing…`);
    const results = await svc.printing.printTickets(result.tickets.map((t) => t.id));
    const bad = results.filter((r) => !r.ok);
    if (bad.length === 0) toast(`KOT #${result.kotNo} printed (${results.length} ticket${results.length === 1 ? '' : 's'}).`);
    else toast(`KOT #${result.kotNo} saved. ${bad.length} of ${results.length} not printed: ${bad[0].message}`, 'bad');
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
    const a = await askAuth({ title: 'Cancel this order?', reasonLabel: 'Reason (required)', reasonPlaceholder: 'For example: customer left', needPassword: await svc.security.needsPassword('cancel'), confirm: 'Cancel order', danger: true });
    if (!a) return;
    await svc.orders.cancelOrder(orderId, a.reason, { password: a.password });
    toast('Order cancelled. It stays in your order history.');
    await refresh();
  });

  const printBill = guarded(async () => {
    const b = await svc.bills.createBill(orderId);
    toast('Printing bill…');
    const r = await svc.printing.printBill(b.id, { interactive: true });
    toast(r.message, r.ok || r.code === 'already' ? 'ok' : 'bad');
    await refresh();
  });

  // Shows the bill exactly as it would print, so it can be checked without a printer.
  const previewBill = guarded(async () => {
    const wrap = h('div', { class: 'preview-wrap' });
    wrap.append(await svc.printing.previewBill(bill.id));
    openModal({ title: `Bill #${bill.billNo} preview`, body: wrap, actions: [cancelButton('Close')] });
  });

  const reprintBill = guarded(async () => {
    await doReprint('bill', bill.id, billInfo);
  });

  const refund = (p) => guarded(async () => {
    const a = await askAuth({ title: `Refund ${PAY_METHODS[p.method]} ${formatPaise(p.amountPaise, { decimals: 'always' })}?`, reasonLabel: 'Reason (required)', reasonPlaceholder: 'For example: wrong order', needPassword: await svc.security.needsPassword('refund'), confirm: 'Refund', danger: true });
    if (!a) return;
    await svc.bills.refundPayment(p.id, a.reason, { password: a.password });
    toast('Refund recorded.');
    await refresh();
  });

  function paymentModal(b) {
    const defaultMethod = order.type === 'zomato' || order.type === 'swiggy' ? order.type : 'cash';
    const rupees = (p) => String(p / 100);
    const inputs = {};
    const summary = h('div', { class: 'muted', style: 'margin-top:8px;font-size:14px' });
    const parts = () => Object.entries(inputs).map(([method, el]) => ({ method, paise: el.value.trim() ? parseRupees(el.value) : 0 }));
    const paint = () => {
      const ps = parts();
      if (ps.some((x) => x.paise === null)) {
        summary.textContent = 'Please type amounts as numbers, for example 250 or 250.50.';
        return;
      }
      const entered = ps.reduce((a, x) => a + x.paise, 0);
      const left = b.duePaise - entered;
      summary.textContent = left >= 0 ? `Entered ${formatPaise(entered, { decimals: 'always' })} · Left to pay ${formatPaise(left, { decimals: 'always' })}` : `That is ${formatPaise(-left, { decimals: 'always' })} more than the amount due.`;
    };
    const rows = Object.entries(PAY_METHODS).map(([method, label]) => {
      inputs[method] = h('input', { class: 't', type: 'text', inputmode: 'decimal', placeholder: '0', value: method === defaultMethod && b.duePaise > 0 ? rupees(b.duePaise) : '', oninput: paint });
      return h('div', { style: 'display:grid;grid-template-columns:90px 1fr;gap:10px;align-items:center;margin-top:8px' }, h('div', { class: 'name', style: 'font-size:16px' }, label), inputs[method]);
    });
    paint();
    openModal({
      title: `Take payment · Bill #${b.billNo}`,
      body: h('div', null,
        h('div', { class: 'muted' }, `Amount due`),
        h('div', { class: 'title', style: 'margin:0' }, formatPaise(b.duePaise, { decimals: 'always' })),
        b.duePaise === 0 ? h('div', { class: 'note-box' }, 'This bill has nothing to pay. Tap Settle to finish the order.') : h('div', null, rows, summary, h('div', { class: 'muted', style: 'font-size:12px;margin-top:6px' }, 'To split a payment, type amounts in more than one box.')),
      ),
      actions: [
        modalButton(b.duePaise === 0 ? 'Settle order' : 'Save payment', async () => {
          const ps = parts();
          if (ps.some((x) => x.paise === null)) throw new AppError('Please type amounts as numbers.');
          const real = ps.filter((x) => x.paise > 0).map((x) => ({ method: x.method, amountPaise: x.paise }));
          if (real.length === 0 && b.duePaise > 0) throw new AppError('Please type the amount received.');
          const after = await svc.bills.addPayments(b.id, real, { requestKey: payKey });
          payKey = newId();
          toast(after.paymentStatus === 'paid' ? 'Paid in full. The order is settled.' : `Part payment saved. ${formatPaise(after.duePaise, { decimals: 'always' })} left.`);
          await refresh();
        }),
        cancelButton(),
      ],
    });
  }

  const takePayment = guarded(async () => {
    const b = await svc.bills.createBill(orderId);
    paymentModal(b);
  });

  function lineRow(l) {
    const open = order.status === 'open' && !order.paymentStarted;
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

  const PAY_TAG = { paid: ['ok', 'Paid'], partial: ['open', 'Part paid'], refunded: ['bad', 'Refunded'], unpaid: ['open', 'Unpaid'] };

  function billingBlock() {
    if (order.status === 'cancelled' || order.items.length === 0) return null;
    const open = order.status === 'open';
    const parts = [];
    if (open) {
      parts.push(
        h('div', { style: 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px' },
          h('button', { class: 'btn outline', onclick: printBill }, 'Print Bill'),
          h('button', { class: 'btn dark', onclick: takePayment }, 'Take payment')),
      );
    }
    if (bill) {
      const [cls, text] = PAY_TAG[bill.paymentStatus] || PAY_TAG.unpaid;
      const money = (p) => formatPaise(p, { decimals: 'always' });
      parts.push(
        h('div', { class: 'card', style: 'margin-top:12px' },
          h('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, h('div', { class: 'name', style: 'font-size:17px;font-weight:700' }, `Bill #${bill.billNo}`), h('div', { class: `tag ${cls}` }, text)),
          h('div', { class: 'muted', style: 'font-size:14px;margin:2px 0 8px' }, `Paid ${money(bill.paidPaise)} of ${money(bill.totals.total)}`),
          bill.payments.length
            ? h('div', { class: 'list' }, bill.payments.map((p) => h('div', { class: 'row', style: 'min-height:48px' },
                h('div', null, h('div', { class: 'name', style: 'font-size:15px' }, `${PAY_METHODS[p.method]} ${money(p.amountPaise)}`), h('div', { class: 'meta' }, timeText(p.createdAt))),
                p.refunded ? h('div', { class: 'tag bad' }, 'Refunded') : h('button', { class: 'back', style: 'font-size:13px;min-height:36px;padding:0', onclick: refund(p) }, 'Refund'))))
            : null,
          h('button', { class: 'back', style: 'font-size:13px;min-height:36px;padding:0', onclick: previewBill }, 'Preview bill'),
          h('div', { style: 'margin-top:6px' },
            bill.printStatus === 'printed'
              ? billInfo && !billInfo.enabled
                ? h('div', { class: 'muted', style: 'font-size:14px' }, 'Bill reprints are switched off in Security settings.')
                : h('div', null,
                    h('button', { class: 'btn outline full', disabled: !billInfo || billInfo.used >= billInfo.max, onclick: reprintBill }, 'Reprint Bill'),
                    billInfo ? h('div', { class: 'muted', style: 'font-size:13px;text-align:center;margin-top:4px' }, `${billInfo.used} of ${billInfo.max} used${billInfo.passwordOn ? ' · password needed' : ''}`) : null)
              : h('div', null,
                  h('div', { class: 'tag ' + (bill.printStatus === 'failed' ? 'bad' : 'open'), style: 'margin-bottom:6px' }, bill.printStatus === 'failed' ? `Not printed: ${bill.printError || 'failed'}` : 'Bill not printed yet'),
                  open ? null : h('button', { class: 'btn outline full', onclick: printBill }, 'Print Bill')),
          ),
        ),
      );
    }
    return h('div', null, parts);
  }

  function render() {
    const t = order.totals;
    const open = order.status === 'open';
    const editable = open && !order.paymentStarted;
    const tag = statusTag(order);
    const unsentCount = order.items.filter((l) => !l.kotId).length;
    const taxLabel = t.taxBreakdown.length === 0 ? 'GST' : t.taxBreakdown.map((g) => `GST ${g.rate}%`).join(', ');
    setKids(body,
      h('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, h('div', { class: 'muted' }, `${orderTitle(order)} · ${timeText(order.createdAt)}`), h('div', { class: `tag ${tag.cls}` }, tag.text)),
      order.status === 'cancelled' ? h('div', { class: 'card', style: 'margin-top:8px;background:var(--bad-bg);border-color:var(--bad-bg);color:var(--bad);font-weight:600' }, `Cancelled: ${order.cancelReason}`) : null,
      h('div', { style: 'margin-top:10px' }, order.items.length === 0 ? h('div', { class: 'card muted' }, 'No items in this order.') : h('div', { class: 'list' }, order.items.map(lineRow))),
      editable ? h('button', { class: 'btn outline full', style: 'margin-top:10px', onclick: () => go(`#/order/${orderId}`) }, '+ Add more items') : null,
      editable && unsentCount > 0 ? h('button', { class: 'btn big full', style: 'margin-top:10px', onclick: sendToKitchen }, `Print KOT (${unsentCount} new item${unsentCount === 1 ? '' : 's'})`) : null,
      kots.length
        ? h('div', { style: 'margin-top:14px' },
            h('h2', null, 'Kitchen tickets'),
            h('div', { class: 'list' }, kots.map((k) => h('button', { class: 'row tap', onclick: () => showTicket(k) },
              h('div', null, h('div', { class: 'name', style: 'font-size:15px' }, ticketHeading(k)), h('div', { class: 'meta' }, `${k.items.length} item${k.items.length === 1 ? '' : 's'} · ${ticketTime(k)}`)),
              h('div', { class: 'tag ' + (k.printStatus === 'printed' ? 'ok' : k.printStatus === 'failed' ? 'bad' : 'open') }, k.printStatus === 'printed' ? 'Printed' : k.printStatus === 'failed' ? 'Failed · tap' : 'Not printed · tap')))))
        : null,
      order.note ? h('div', { class: 'card muted', style: 'margin-top:10px' }, `Order note: ${order.note}`) : null,
      h('div', { class: 'card totals', style: 'margin-top:12px' },
        h('div', null, h('span', { class: 'muted', style: 'font-size:15px' }, 'Subtotal'), h('span', { style: 'font-weight:600' }, formatPaise(t.subtotal, { decimals: 'always' }))),
        h('div', null, h('span', { class: 'muted', style: 'font-size:15px' }, order.discount ? `Discount (${order.discount.type === 'percent' ? order.discount.value + '%' : 'amount'})` : 'Discount'), h('span', { style: 'font-weight:600' }, (t.discount ? '− ' : '') + formatPaise(t.discount, { decimals: 'always' }))),
        h('div', null, h('span', { class: 'muted', style: 'font-size:15px' }, `${taxLabel} ${order.taxMode === 'inclusive' ? '(included in prices)' : '(added)'}`), h('span', { style: 'font-weight:600' }, formatPaise(t.tax, { decimals: 'always' }))),
        h('div', { class: 'grand' }, h('span', null, 'Total'), h('span', null, formatPaise(t.total, { decimals: 'always' })))),
      editable
        ? h('div', { style: 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px' },
            h('button', { class: 'btn outline small', disabled: order.items.length === 0, onclick: editDiscount }, order.discount ? 'Change discount' : 'Add discount'),
            h('button', { class: 'btn outline small', onclick: editOrderNote }, order.note ? 'Edit order note' : 'Add order note'))
        : null,
      billingBlock(),
      order.paymentStarted && open ? h('div', { class: 'note-box' }, 'Payment has started, so the items are locked. Take the rest of the payment, or refund the payments to cancel.') : null,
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
