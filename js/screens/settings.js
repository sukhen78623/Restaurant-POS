// Restaurant profile and tax. Only the restaurant name is required; everything else is optional.
import { h, guarded, toast, setKids } from '../ui/dom.js';
import { resizeImageToDataUrl } from '../ui/image.js';

export async function settingsScreen({ svc, go, rerender }) {
  const s = await svc.settings.get();
  const areas = await svc.tables.listAreasWithTables();
  const sections = await svc.sections.listSections();
  const printers = await svc.printers.listPrinters();
  const tableTotal = areas.reduce((a, x) => a + x.tables.length, 0);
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
  let logo = s.logo || '';
  const preview = h('div', { class: 'logo-box' });
  const logoButtons = h('div', { style: 'display:flex;gap:8px;flex-direction:column;flex:1' });
  const paintLogo = () => {
    setKids(preview, logo ? h('img', { src: logo, alt: 'Restaurant logo', class: 'logo-img' }) : h('div', { class: 'muted', style: 'font-size:12px;text-align:center' }, 'No logo'));
    setKids(logoButtons,
      h('button', { type: 'button', class: 'btn outline', onclick: () => picker.click() }, logo ? 'Change logo' : 'Choose logo'),
      logo ? h('button', { type: 'button', class: 'btn outline', onclick: () => { logo = ''; paintLogo(); } }, 'Remove logo') : null,
    );
  };
  const picker = h('input', {
    type: 'file',
    accept: 'image/*',
    style: 'display:none',
    onchange: guarded(async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      logo = await resizeImageToDataUrl(f);
      e.target.value = '';
      paintLogo();
      toast('Logo ready. Tap Save to keep it.');
    }),
  });
  paintLogo();
  let taxMode = s.taxMode;
  let masterKot = !!s.masterKotEnabled;
  const masterSeg = h('div', { class: 'seg', style: 'grid-template-columns:repeat(2,minmax(0,1fr))' });
  const paintMaster = () =>
    setKids(masterSeg,
      h('button', { type: 'button', class: !masterKot ? 'on' : '', onclick: () => { masterKot = false; paintMaster(); } }, 'Off'),
      h('button', { type: 'button', class: masterKot ? 'on' : '', onclick: () => { masterKot = true; paintMaster(); } }, 'On'),
    );
  paintMaster();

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
      logo,
      masterKotEnabled: masterKot,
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
    h('label', { class: 'f' }, 'Logo', h('small', null, ' · optional')),
    h('div', { style: 'display:flex;gap:12px;align-items:center' }, preview, logoButtons, picker),
    name.row,
    address.row,
    phone.row,
    h('div', { style: 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px' }, fssai.row, gstin.row),
    h('label', { class: 'f' }, 'Menu prices'),
    seg,
    h('div', { class: 'muted', style: 'margin-top:4px' }, 'This applies to new orders. Existing orders keep the setting they started with.'),
    footer.row,
    h('label', { class: 'f' }, 'Print sections'),
    h('button', { type: 'button', class: 'row tap card', style: 'min-height:56px', onclick: () => go('#/sections') },
      h('div', null, h('div', { class: 'name' }, 'Sections (Kitchen, Bar...)'), h('div', { class: 'meta' }, sections.map((x) => x.name).join(', '))),
      h('div', { class: 'muted' }, '›')),
    h('label', { class: 'f' }, 'Security'),
    h('button', { type: 'button', class: 'row tap card', style: 'min-height:56px', onclick: () => go('#/security') },
      h('div', null, h('div', { class: 'name' }, 'Security and reprints'), h('div', { class: 'meta' }, 'Password, reprint limits, activity')),
      h('div', { class: 'muted' }, '›')),
    h('label', { class: 'f' }, 'Printers'),
    h('button', { type: 'button', class: 'row tap card', style: 'min-height:56px', onclick: () => go('#/printers') },
      h('div', null, h('div', { class: 'name' }, 'Printers'), h('div', { class: 'meta' }, printers.length ? printers.map((x) => x.name).join(', ') : 'No printer added yet')),
      h('div', { class: 'muted' }, '›')),
    h('label', { class: 'f' }, 'Master KOT'),
    masterSeg,
    h('div', { class: 'muted', style: 'margin-top:4px' }, 'On: every time you send items to the kitchen, one extra ticket with all the items together is also made, for the master printer.'),
    h('label', { class: 'f' }, 'Tables'),
    h('button', { type: 'button', class: 'row tap card', style: 'min-height:56px', onclick: () => go('#/tables') },
      h('div', null, h('div', { class: 'name' }, 'Areas and tables'), h('div', { class: 'meta' }, `${areas.length} area${areas.length === 1 ? '' : 's'} · ${tableTotal} table${tableTotal === 1 ? '' : 's'}`)),
      h('div', { class: 'muted' }, '›')),
    h('button', { class: 'btn big full', style: 'margin-top:20px', onclick: save }, 'Save'),
    
  );
}
