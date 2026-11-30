// Printer setup: add printers, pair a Bluetooth printer, test print, and choose which printer prints what.
import { h, guarded, toast, openModal, modalButton, cancelButton, confirmBox } from '../ui/dom.js';
import { PRINTER_METHODS } from '../services/printers.js';
import { SPEEDS } from '../print/bluetooth.js';

export async function printersScreen({ svc, go, rerender }) {
  const [printers, assign, settings] = await Promise.all([svc.printers.listPrinters(), svc.printers.getAssignments(), svc.settings.get()]);
  const btOk = svc.printing.bluetoothAvailable();

  function printerForm(p) {
    const name = h('input', { class: 't', type: 'text', value: p ? p.name : `Printer ${printers.length + 1}`, maxlength: '30' });
    const method = h('select', { class: 't' }, Object.entries(PRINTER_METHODS).map(([k, v]) => h('option', { value: k, selected: p ? p.method === k : k === 'ble' }, v)));
    const paper = h('select', { class: 't' }, [58, 80].map((w) => h('option', { value: String(w), selected: (p ? p.paperWidth : 58) === w }, `${w} mm${w === 58 ? ' (small, common)' : ' (wide)'}`)));
    const speed = h('select', { class: 't' }, Object.entries(SPEEDS).map(([k, v]) => h('option', { value: k, selected: (p ? p.speed : 'normal') === k }, v.label)));
    const cut = h('input', { type: 'checkbox', checked: p ? !!p.autoCut : false, style: 'width:22px;height:22px' });
    const body = h('div', null,
      h('label', { class: 'f' }, 'Printer name'), name,
      h('label', { class: 'f' }, 'How it connects'), method,
      h('label', { class: 'f' }, 'Paper width'), paper,
      h('label', { class: 'f' }, 'Print speed'), speed,
      h('div', { class: 'muted', style: 'font-size:12px;margin-top:4px' }, 'If the print is garbled or stops halfway, choose Safe.'),
      h('label', { style: 'display:flex;gap:10px;align-items:center;margin-top:12px;font-weight:600' }, cut, 'This printer has an auto-cutter'),
    );
    const read = () => ({ name: name.value, method: method.value, paperWidth: Number(paper.value), speed: speed.value, autoCut: cut.checked });
    return { body, read };
  }

  function addPrinter() {
    const f = printerForm(null);
    openModal({
      title: 'Add printer',
      body: f.body,
      actions: [
        modalButton('Add printer', async () => {
          const p = await svc.printers.addPrinter(f.read());
          toast(p.method === 'ble' ? 'Added. Now tap Pair to connect it.' : 'Printer added.');
          await rerender();
        }),
        cancelButton(),
      ],
    });
  }

  function editPrinter(p) {
    const f = printerForm(p);
    openModal({
      title: 'Edit printer',
      body: f.body,
      actions: [
        modalButton('Save', async () => {
          await svc.printers.updatePrinter(p.id, f.read());
          await rerender();
        }),
        cancelButton(),
      ],
    });
  }

  const pair = (p) => guarded(async () => {
    const d = await svc.printing.pair(p.id);
    toast(`Paired with ${d.deviceName}.`);
    await rerender();
  });

  const testPrint = (p) => guarded(async () => {
    toast('Sending test page…');
    const r = await svc.printing.printTest(p.id, { interactive: true });
    toast(r.message);
    await rerender();
  });

  function previewTest(p) {
    const wrap = h('div', { class: 'preview-wrap' });
    wrap.append(svc.printing.previewTest(p));
    openModal({ title: 'Test page preview', body: wrap, actions: [cancelButton('Close')] });
  }

  const removePrinter = (p) => guarded(async () => {
    const ok = await confirmBox({ title: `Delete ${p.name}?`, message: 'It will no longer be used for any section, master KOT or bill.', confirm: 'Delete', danger: true });
    if (!ok) return;
    await svc.printers.removePrinter(p.id);
    await rerender();
  });

  const small = 'font-size:13px;min-height:36px;padding:0 14px 0 0';
  const card = (p) =>
    h('div', { class: 'card', style: 'margin-bottom:12px' },
      h('div', { class: 'name', style: 'font-size:17px;font-weight:700' }, p.name),
      h('div', { class: 'meta muted', style: 'font-size:13px' }, `${PRINTER_METHODS[p.method]} · ${p.paperWidth} mm${p.autoCut ? ' · auto-cut' : ''}`),
      h('div', { class: 'meta', style: 'font-size:13px;margin:4px 0 8px;color:' + (p.method === 'ble' && !p.deviceName ? 'var(--warn)' : 'var(--ok)') },
        p.method === 'ble' ? (p.deviceName ? `Paired: ${p.deviceName}` : 'Not paired yet. Tap Pair.') : 'Uses the phone print dialog'),
      h('div', { style: 'display:flex;flex-wrap:wrap' },
        p.method === 'ble' ? h('button', { class: 'back', style: small, onclick: pair(p) }, p.deviceName ? 'Pair again' : 'Pair') : null,
        h('button', { class: 'back', style: small, onclick: testPrint(p) }, 'Test print'),
        h('button', { class: 'back', style: small, onclick: () => previewTest(p) }, 'Preview'),
        h('button', { class: 'back', style: small, onclick: () => editPrinter(p) }, 'Edit'),
        h('button', { class: 'back', style: small, onclick: removePrinter(p) }, 'Delete'),
      ),
    );

  const pickPrinter = (current, onPick) => {
    const sel = h('select', { class: 't', onchange: guarded(async () => { await onPick(sel.value || null); toast('Saved.'); }) },
      h('option', { value: '' }, 'No printer'),
      printers.map((p) => h('option', { value: p.id, selected: p.id === current }, p.name)));
    return sel;
  };
  const assignRow = (label, current, onPick) => h('div', { style: 'margin-top:10px' }, h('label', { class: 'f' }, label), pickPrinter(current, onPick));

  return h('div', { style: 'display:flex;flex-direction:column;flex:1;min-height:0' },
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => go('#/settings') }, '‹ Settings')),
    h('div', { class: 'screen' },
      h('div', { class: 'title' }, 'Printers'),
      btOk ? null : h('div', { class: 'note-box', style: 'margin-bottom:12px' }, 'This browser cannot print over Bluetooth. Open the app in Chrome on Android. You can still use "Phone print dialog".'),
      h('div', { class: 'muted', style: 'margin-bottom:12px' }, 'Works with most Bluetooth (BLE) receipt printers of any brand. Keep the phone Bluetooth and Location on when pairing.'),
      printers.length ? printers.map(card) : h('div', { class: 'card muted', style: 'margin-bottom:12px' }, 'No printer yet. Add one below.'),
      h('button', { class: 'btn big full', onclick: addPrinter }, '+ Add printer'),
      printers.length
        ? h('div', { class: 'card', style: 'margin-top:16px' },
            h('div', { class: 'name', style: 'font-size:17px;font-weight:700' }, 'Which printer prints what'),
            assign.sections.map((sec) => assignRow(`${sec.name} tickets`, sec.printerId, (id) => svc.printers.setSectionPrinter(sec.id, id))),
            settings.masterKotEnabled ? assignRow('Master KOT', assign.masterPrinterId, (id) => svc.printers.setMasterPrinter(id)) : null,
            assignRow('Customer bill (used when bill printing is added)', assign.billPrinterId, (id) => svc.printers.setBillPrinter(id)),
          )
        : null,
    ),
  );
}
