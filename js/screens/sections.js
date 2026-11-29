// Print sections: Kitchen, Bar, Juice counter... and which menu categories belong to each.
import { h, guarded, openModal, modalButton, cancelButton, askText, confirmBox } from '../ui/dom.js';

export async function sectionsScreen({ svc, go, rerender }) {
  const sections = await svc.sections.listSectionsWithCategories();

  const addSection = guarded(async () => {
    const name = await askText({ title: 'New section', label: 'Section name', placeholder: 'e.g. Bar, Juice counter, Tandoor', confirm: 'Add section', required: true });
    if (name === null) return;
    await svc.sections.addSection(name);
    await rerender();
  });

  const renameSection = (sec) => guarded(async () => {
    const name = await askText({ title: 'Rename section', label: 'Section name', initial: sec.name, required: true });
    if (name === null) return;
    await svc.sections.renameSection(sec.id, name);
    await rerender();
  });

  const deleteSection = (sec) => guarded(async () => {
    const ok = await confirmBox({ title: `Delete ${sec.name}?`, message: 'Only a section with no categories can be deleted.', confirm: 'Delete', danger: true });
    if (!ok) return;
    await svc.sections.deleteSection(sec.id);
    await rerender();
  });

  function moveCategory(cat, current) {
    const select = h('select', { class: 't' }, sections.map((x) => h('option', { value: x.id, selected: x.id === current.id }, x.name)));
    openModal({
      title: cat.name,
      body: h('div', null, h('label', { class: 'f' }, 'Print this category in'), select, h('div', { class: 'muted', style: 'margin-top:6px;font-size:12px' }, 'All items of this category go to this section.')),
      actions: [
        modalButton('Save', async () => {
          await svc.sections.setCategorySection(cat.id, select.value);
          await rerender();
        }),
        cancelButton(),
      ],
    });
  }

  const small = 'font-size:13px;min-height:36px;padding:0;margin-left:14px';
  const card = (sec) =>
    h(
      'div',
      { class: 'card', style: 'margin-bottom:12px' },
      h(
        'div',
        { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px' },
        h('div', null, h('div', { class: 'name', style: 'font-size:17px;font-weight:700' }, sec.name), h('div', { class: 'meta muted', style: 'font-size:13px' }, `${sec.categories.length} categor${sec.categories.length === 1 ? 'y' : 'ies'}${sec.isDefault ? ' · default' : ''}`)),
        h('div', null, h('button', { class: 'back', style: small, onclick: renameSection(sec) }, 'Rename'), sec.isDefault ? null : h('button', { class: 'back', style: small, onclick: deleteSection(sec) }, 'Delete')),
      ),
      sec.categories.length
        ? h('div', { class: 'chips' }, sec.categories.map((c) => h('button', { type: 'button', class: 'chip', onclick: () => moveCategory(c, sec) }, c.name)))
        : h('div', { class: 'muted', style: 'font-size:14px' }, 'No categories here yet.'),
    );

  return h(
    'div',
    { style: 'display:flex;flex-direction:column;flex:1;min-height:0' },
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => go('#/settings') }, '‹ Settings')),
    h(
      'div',
      { class: 'screen' },
      h('div', { class: 'title' }, 'Print sections'),
      h('div', { class: 'muted', style: 'margin-bottom:12px' }, 'Each section gets its own kitchen ticket. Tap a category to move it to another section. New categories go to the first section unless you choose one in Menu › Edit categories.'),
      sections.map(card),
      h('button', { class: 'btn big full', style: 'margin-top:8px', onclick: addSection }, '+ Add section'),
    ),
  );
}
