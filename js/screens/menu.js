// Menu management: categories and items (no food images, only names, prices and switches).
import { h, guarded, openModal, modalButton, cancelButton, confirmBox, askText, toast, setKids } from '../ui/dom.js';
import { formatPaise, parseRupees } from '../core/money.js';
import { AppError } from '../core/errors.js';
import { TAX_RATES } from '../services/menu.js';

export async function menuScreen({ svc, rerender }) {
  const [categories, items, sections] = await Promise.all([svc.menu.listCategories(), svc.menu.listItems(), svc.sections.listSections()]);
  const sectionName = (id) => (sections.find((x) => x.id === id) || {}).name || '';
  const catName = (id) => (categories.find((c) => c.id === id) || {}).name || '';
  let filter = menuScreen.lastFilter || null;
  if (filter && !categories.some((c) => c.id === filter)) filter = null;

  const wrap = h('div', { class: 'screen' });

  function itemForm(item) {
    const name = h('input', { class: 't', type: 'text', value: item ? item.name : '', maxlength: '60', placeholder: 'For example: Paneer Tikka' });
    const cat = h('select', { class: 't' }, categories.map((c) => h('option', { value: c.id, selected: item ? item.categoryId === c.id : c.id === filter }, c.name)));
    const price = h('input', { class: 't', type: 'text', inputmode: 'decimal', value: item ? String(item.pricePaise / 100) : '', placeholder: 'For example: 220' });
    const tax = h('select', { class: 't' }, TAX_RATES.map((r) => h('option', { value: String(r), selected: (item ? item.taxRate : 5) === r }, `${r}%`)));
    const body = h('div', null, h('label', { class: 'f' }, 'Item name'), name, h('label', { class: 'f' }, 'Category'), cat, h('label', { class: 'f' }, 'Selling price (₹)'), price, h('label', { class: 'f' }, 'GST rate'), tax);
    const read = () => {
      const paise = parseRupees(price.value);
      if (paise === null) throw new AppError('Please enter a valid price, like 220 or 220.50.');
      return { name: name.value, categoryId: cat.value, pricePaise: paise, taxRate: Number(tax.value) };
    };
    return { body, read };
  }

  const openItem = (item) => {
    if (categories.length === 0) {
      toast('Please add a category first.', 'bad');
      return;
    }
    const form = itemForm(item);
    openModal({
      title: item ? 'Edit item' : 'Add item',
      body: form.body,
      actions: [
        modalButton(item ? 'Save item' : 'Add item', async () => {
          if (item) await svc.menu.updateItem(item.id, form.read());
          else await svc.menu.addItem(form.read());
          await rerender();
        }),
        item
          ? (close) =>
              h(
                'button',
                {
                  class: 'btn full danger',
                  type: 'button',
                  onclick: guarded(async () => {
                    const ok = await confirmBox({ title: 'Delete this item?', message: 'It will disappear from the menu. Old orders keep it.', confirm: 'Delete item', danger: true });
                    if (!ok) return;
                    await svc.menu.deleteItem(item.id);
                    close();
                    await rerender();
                  }),
                },
                'Delete item',
              )
          : () => h('span'),
        cancelButton(),
      ],
    });
  };

  const toggle = (item) => guarded(async () => {
    await svc.menu.setAvailable(item.id, !item.available);
    await rerender();
  });

  const openCategories = () => {
    const list = h('div', { class: 'list', style: 'margin-top:8px' });
    let closeFn;
    const paint = async () => {
      const cats = await svc.menu.listCategories();
      setKids(list, 
        cats.length === 0
          ? h('div', { class: 'row muted' }, 'No categories yet.')
          : cats.map((c) =>
              h(
                'div',
                { class: 'row' },
                h('div', null, h('div', { class: 'name' }, c.name), sections.length > 1 ? h('div', { class: 'meta' }, `Section: ${sectionName(c.sectionId)}`) : null),
                h(
                  'div',
                  { style: 'display:flex;gap:6px' },
                  h('button', { class: 'btn small outline', onclick: guarded(async () => {
                    const v = await askText({ title: 'Rename category', label: 'Category name', initial: c.name, required: true });
                    if (v === null) return;
                    await svc.menu.renameCategory(c.id, v);
                    await paint();
                    await rerender();
                  }) }, 'Rename'),
                  h('button', { class: 'btn small danger', onclick: guarded(async () => {
                    const ok = await confirmBox({ title: `Delete “${c.name}”?`, message: 'Only empty categories can be deleted.', confirm: 'Delete', danger: true });
                    if (!ok) return;
                    await svc.menu.deleteCategory(c.id);
                    await paint();
                    await rerender();
                  }) }, 'Delete'),
                ),
              ),
            ),
      );
    };
    paint();
    const input = h('input', { class: 't', type: 'text', placeholder: 'New category name', maxlength: '40' });
    const secSel = h('select', { class: 't' }, sections.map((x) => h('option', { value: x.id, selected: x.isDefault }, x.name)));
    closeFn = openModal({
      title: 'Categories',
      body: h('div', null, list, h('label', { class: 'f' }, 'Add a category'), input, sections.length > 1 ? h('div', null, h('label', { class: 'f' }, 'Print section'), secSel) : null),
      actions: [
        modalButton('Add category', async () => {
          await svc.menu.addCategory(input.value, secSel.value || null);
          input.value = '';
          await paint();
          await rerender();
          return false; // keep the window open to add more
        }),
        cancelButton('Done'),
      ],
    });
  };

  const shown = items.filter((i) => (filter ? i.categoryId === filter : true));
  wrap.append(
    h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px' }, h('div', { class: 'title', style: 'margin:0' }, 'Menu'), h('button', { class: 'btn', onclick: () => openItem(null) }, '+ Add item')),
    h(
      'div',
      { class: 'chips', style: 'margin-top:12px' },
      h('button', { class: 'chip' + (filter === null ? ' on' : ''), onclick: () => { menuScreen.lastFilter = null; rerender(); } }, 'All'),
      categories.map((c) => h('button', { class: 'chip' + (filter === c.id ? ' on' : ''), onclick: () => { menuScreen.lastFilter = c.id; rerender(); } }, c.name)),
    ),
    h('button', { class: 'back', style: 'padding:0 0 8px', onclick: openCategories }, 'Edit categories'),
    shown.length === 0
      ? h('div', { class: 'card muted' }, categories.length === 0 ? 'Start by adding a category (for example Starters), then add items.' : 'No items here yet. Tap “+ Add item”.')
      : h(
          'div',
          { class: 'list' },
          shown.map((i) =>
            h(
              'div',
              { class: 'row' + (i.available ? '' : ' off') },
              h('div', { style: 'min-width:0' }, h('div', { class: 'name' }, i.name), h('div', { class: 'meta' }, `${catName(i.categoryId)} · ${formatPaise(i.pricePaise)} · GST ${i.taxRate}%`)),
              h(
                'div',
                { style: 'display:flex;align-items:center;gap:6px;flex:none' },
                h('button', { class: 'btn small', style: `min-width:56px;background:${i.available ? '#d1fae5' : '#e5e7eb'};color:${i.available ? '#065f46' : '#374151'}`, 'aria-label': `${i.name} is ${i.available ? 'on' : 'off'}. Tap to switch`, onclick: toggle(i) }, i.available ? 'On' : 'Off'),
                h('button', { class: 'back', onclick: () => openItem(i) }, 'Edit'),
              ),
            ),
          ),
        ),
  );
  return wrap;
}
