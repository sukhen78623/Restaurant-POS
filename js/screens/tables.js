// Areas and tables: add areas (AC Hall, Garden...), add many tables at once, rename or delete.
import { h, guarded, openModal, modalButton, cancelButton, askText, confirmBox } from '../ui/dom.js';
import { parseTableLabels } from '../services/tables.js';

export async function tablesScreen({ svc, go, rerender }) {
  const areas = await svc.tables.listAreasWithTables();

  const addArea = guarded(async () => {
    const name = await askText({ title: 'New area', label: 'Area name', placeholder: 'e.g. AC Hall, Garden, Rooftop', confirm: 'Add area', required: true });
    if (name === null) return;
    await svc.tables.addArea(name);
    await rerender();
  });

  const renameArea = (a) => guarded(async () => {
    const name = await askText({ title: 'Rename area', label: 'Area name', initial: a.name, required: true });
    if (name === null) return;
    await svc.tables.renameArea(a.id, name);
    await rerender();
  });

  const deleteArea = (a) => guarded(async () => {
    const ok = await confirmBox({ title: `Delete ${a.name}?`, message: 'The area is removed. Old orders are not changed.', confirm: 'Delete', danger: true });
    if (!ok) return;
    await svc.tables.deleteArea(a.id);
    await rerender();
  });

  const addTables = (a) => guarded(async () => {
    const text = await askText({
      title: `Add tables to ${a.name}`,
      label: 'Table names',
      placeholder: 'T1-T10   or   AC1, AC2, AC3',
      confirm: 'Add tables',
      required: true,
    });
    if (text === null) return;
    await svc.tables.addTables(a.id, parseTableLabels(text));
    await rerender();
  });

  function editTable(t) {
    const input = h('input', { class: 't', type: 'text', value: t.label, maxlength: '10' });
    openModal({
      title: `Table ${t.label}`,
      body: h('div', null, h('label', { class: 'f' }, 'Table name'), input, h('div', { class: 'muted', style: 'margin-top:6px;font-size:12px' }, 'Old orders keep the name they had.')),
      actions: [
        modalButton('Save', async () => {
          await svc.tables.renameTable(t.id, input.value);
          await rerender();
        }),
        modalButton('Delete table', async () => {
          await svc.tables.deleteTable(t.id);
          await rerender();
        }, 'danger'),
        cancelButton(),
      ],
    });
  }

  const small = 'font-size:13px;min-height:36px;padding:0;margin-left:14px';
  const card = (a) =>
    h(
      'div',
      { class: 'card', style: 'margin-bottom:12px' },
      h(
        'div',
        { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px' },
        h('div', null, h('div', { class: 'name', style: 'font-size:17px;font-weight:700' }, a.name), h('div', { class: 'meta muted', style: 'font-size:13px' }, `${a.tables.length} table${a.tables.length === 1 ? '' : 's'}`)),
        h('div', null, h('button', { class: 'back', style: small, onclick: renameArea(a) }, 'Rename'), h('button', { class: 'back', style: small, onclick: deleteArea(a) }, 'Delete')),
      ),
      a.tables.length
        ? h('div', { class: 'tables' }, a.tables.map((t) => h('button', { type: 'button', onclick: () => editTable(t) }, t.label)))
        : h('div', { class: 'muted', style: 'font-size:14px' }, 'No tables in this area yet.'),
      h('button', { class: 'btn outline full', style: 'margin-top:12px', onclick: addTables(a) }, '+ Add tables'),
    );

  return h(
    'div',
    { style: 'display:flex;flex-direction:column;flex:1;min-height:0' },
    h('div', { class: 'bar' }, h('button', { class: 'back', onclick: () => go('#/settings') }, '‹ Settings')),
    h(
      'div',
      { class: 'screen' },
      h('div', { class: 'title' }, 'Areas and tables'),
      h('div', { class: 'muted', style: 'margin-bottom:12px' }, 'Group tables by area. Tap a table to rename or delete it.'),
      areas.length === 0 ? h('div', { class: 'card muted' }, 'No areas yet. Add your first area below.') : areas.map(card),
      h('button', { class: 'btn big full', style: 'margin-top:8px', onclick: addArea }, '+ Add area'),
    ),
  );
}
