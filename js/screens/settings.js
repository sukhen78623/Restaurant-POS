// Restaurant profile and tax. Only the restaurant name is required; everything else is optional.
import { h, guarded, toast, setKids } from '../ui/dom.js';

export async function settingsScreen({ svc, rerender }) {
  const s = await svc.settings.get();
  const field = (label, key, { optional = true, placeholder = '', type = 'text' } = {}) => {
    const input = h('input', { class: 't', type, value: s[key], placeholder, maxlength: '120', id: `f-${key}` });
    return { input, row: h('div', null, h('label', { class: 'f', for: `f-${key}` }, label, optional ? h('small', null, ' · optional') : null), input) };
  };
  const name = field('Restaurant name', 'restaurantName', { optional: false });
  const address = field('Address', 'address', { placeholder: 'Shop address' });
  const phone = field('Phone', 'phone', { placeholder: 'Phone number', type: 'tel' });
  const fssai = field('FSSAI number', 'fssai');
  const gstin = field('GSTIN', 'gstin');
  const footer = field('Receipt footer message', 'footerMessage', { optional: false });
  const tables = field('Number of tables', 'tableCount', { optional: false, type: 'number' });
  let taxMode = s.taxMode;

  const seg = h('div', { class: 'seg', style: 'grid-template-columns:repeat(2,minmax(0,1fr))' });
  const paint = () =>
    setKids(seg, 
      h('button', { type: 'button', class: taxMode === 'inclusive' ? 'on' : '', onclick: () => { taxMode = 'inclusive'; paint(); } }, 'Include GST'),
      h('button', { type: 'button', class: taxMode === 'exclusive' ? 'on' : '', onclick: () => { taxMode = 'exclusive'; paint(); } }, 'GST added on top'),
    );
  paint();

  const save = guarded(async () => {
    await svc.settings.update({
      restaurantName: name.input.value,
      address: address.input.value,
      phone: phone.input.value,
      fssai: fssai.input.value,
      gstin: gstin.input.value,
      footerMessage: footer.input.value,
      tableCount: Number(tables.input.value),
      taxMode,
    });
    toast('Settings saved.');
    await rerender();
  });

  return h(
    'div',
    { class: 'screen' },
    h('div', { class: 'title' }, 'Settings'),
    h('div', { class: 'muted' }, 'Only the restaurant name is needed to bill.'),
    name.row,
    address.row,
    phone.row,
    h('div', { style: 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px' }, fssai.row, gstin.row),
    h('label', { class: 'f' }, 'Menu prices'),
    seg,
    h('div', { class: 'muted', style: 'margin-top:4px' }, 'This applies to new orders. Existing orders keep the setting they started with.'),
    tables.row,
    footer.row,
    h('button', { class: 'btn big full', style: 'margin-top:20px', onclick: save }, 'Save'),
    h('div', { class: 'note-box' }, 'Logo, printers, reprint limits and password protection arrive in the later phases where they are used.'),
  );
}
