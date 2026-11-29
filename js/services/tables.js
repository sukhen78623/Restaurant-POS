// Areas (AC Hall, Garden, Rooftop...) and the tables inside them.
// An order only copies the table's name (order.tableNo), so renaming or deleting a table never changes old orders.
import { AppError } from '../core/errors.js';
import { newId } from '../core/ids.js';
import { DEFAULT_SETTINGS, SETTINGS_ID } from './settings.js';

const MAX_LABEL = 10; // same limit the order service uses
const MAX_PER_ADD = 100;
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const byName = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

// "T1-T10" gives T1..T10, "AC1, AC2, Window" gives three names.
export function parseTableLabels(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  let labels;
  const range = raw.match(/^(.*?)(\d+)\s*-\s*\1?(\d+)$/);
  if (range && !raw.includes(',')) {
    const prefix = range[1].trim();
    const from = Number(range[2]);
    const to = Number(range[3]);
    if (to < from) throw new AppError('The last number must be bigger than the first number.');
    if (to - from + 1 > MAX_PER_ADD) throw new AppError(`Please add at most ${MAX_PER_ADD} tables at a time.`);
    labels = Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);
  } else {
    labels = raw.split(',').map((x) => x.trim()).filter(Boolean);
    if (labels.length > MAX_PER_ADD) throw new AppError(`Please add at most ${MAX_PER_ADD} tables at a time.`);
  }
  for (const l of labels) {
    if (l.length > MAX_LABEL) throw new AppError(`"${l}" is too long. Table names can have up to ${MAX_LABEL} letters.`);
  }
  const seen = new Set();
  for (const l of labels) {
    const k = l.toLowerCase();
    if (seen.has(k)) throw new AppError(`"${l}" is typed twice.`);
    seen.add(k);
  }
  return labels;
}

export function createTablesService(db) {
  const live = (list) => list.filter((x) => !x.deleted);

  async function listAreas() {
    const all = await db.tx(['areas'], 'readonly', (s) => s.areas.getAll());
    return live(all).sort((a, b) => a.sortOrder - b.sortOrder || byName(a.name, b.name));
  }

  async function listAreasWithTables() {
    return db.tx(['areas', 'tables'], 'readonly', async (s) => {
      const areas = live(await s.areas.getAll()).sort((a, b) => a.sortOrder - b.sortOrder || byName(a.name, b.name));
      const tables = live(await s.tables.getAll());
      return areas.map((a) => ({
        ...a,
        tables: tables.filter((t) => t.areaId === a.id).sort((x, y) => x.sortOrder - y.sortOrder || byName(x.label, y.label)),
      }));
    });
  }

  async function addArea(name) {
    const clean = String(name || '').trim();
    if (!clean) throw new AppError('Please type an area name.');
    if (clean.length > 30) throw new AppError('Area name is too long.');
    return db.tx(['areas'], 'readwrite', async (s) => {
      const all = live(await s.areas.getAll());
      if (all.some((a) => same(a.name, clean))) throw new AppError('This area already exists.');
      const now = Date.now();
      const area = { id: newId(), name: clean, sortOrder: all.reduce((m, a) => Math.max(m, a.sortOrder), 0) + 1, deleted: false, createdAt: now, updatedAt: now };
      await s.areas.put(area);
      return area;
    });
  }

  async function renameArea(id, name) {
    const clean = String(name || '').trim();
    if (!clean) throw new AppError('Please type an area name.');
    if (clean.length > 30) throw new AppError('Area name is too long.');
    return db.tx(['areas'], 'readwrite', async (s) => {
      const area = await s.areas.get(id);
      if (!area || area.deleted) throw new AppError('This area was not found.', 'not_found');
      const others = live(await s.areas.getAll()).filter((a) => a.id !== id);
      if (others.some((a) => same(a.name, clean))) throw new AppError('This area already exists.');
      const next = { ...area, name: clean, updatedAt: Date.now() };
      await s.areas.put(next);
      return next;
    });
  }

  async function deleteArea(id) {
    return db.tx(['areas', 'tables'], 'readwrite', async (s) => {
      const area = await s.areas.get(id);
      if (!area || area.deleted) throw new AppError('This area was not found.', 'not_found');
      const inside = live(await s.tables.getAllByIndex('areaId', id));
      if (inside.length > 0) throw new AppError('This area still has tables. Delete those tables first.');
      await s.areas.put({ ...area, deleted: true, updatedAt: Date.now() });
    });
  }

  // Adds many tables in one save; if any name already exists nothing is added.
  async function addTables(areaId, labels) {
    if (!Array.isArray(labels) || labels.length === 0) throw new AppError('Please type at least one table name.');
    return db.tx(['areas', 'tables'], 'readwrite', async (s) => {
      const area = await s.areas.get(areaId);
      if (!area || area.deleted) throw new AppError('This area was not found.', 'not_found');
      const existing = live(await s.tables.getAll());
      for (const l of labels) {
        if (existing.some((t) => same(t.label, l))) throw new AppError(`Table "${l}" already exists.`);
      }
      let order = existing.filter((t) => t.areaId === areaId).reduce((m, t) => Math.max(m, t.sortOrder), 0);
      const now = Date.now();
      const out = [];
      for (const l of labels) {
        const t = { id: newId(), areaId, label: l, sortOrder: ++order, deleted: false, createdAt: now, updatedAt: now };
        await s.tables.put(t);
        out.push(t);
      }
      return out;
    });
  }

  async function renameTable(id, label) {
    const clean = String(label || '').trim();
    if (!clean) throw new AppError('Please type a table name.');
    if (clean.length > MAX_LABEL) throw new AppError(`Table names can have up to ${MAX_LABEL} letters.`);
    return db.tx(['tables'], 'readwrite', async (s) => {
      const t = await s.tables.get(id);
      if (!t || t.deleted) throw new AppError('This table was not found.', 'not_found');
      const others = live(await s.tables.getAll()).filter((x) => x.id !== id);
      if (others.some((x) => same(x.label, clean))) throw new AppError(`Table "${clean}" already exists.`);
      const next = { ...t, label: clean, updatedAt: Date.now() };
      await s.tables.put(next);
      return next;
    });
  }

  async function deleteTable(id) {
    return db.tx(['tables'], 'readwrite', async (s) => {
      const t = await s.tables.get(id);
      if (!t || t.deleted) throw new AppError('This table was not found.', 'not_found');
      await s.tables.put({ ...t, deleted: true, updatedAt: Date.now() });
    });
  }

  // Runs once. Restaurants that used "Number of tables" before this update get area "Main" with tables 1..N.
  async function ensureSeeded() {
    return db.tx(['settings', 'areas', 'tables'], 'readwrite', async (s) => {
      const settings = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
      if (settings.tablesSeeded) return false;
      const existing = await s.areas.getAll();
      if (existing.length === 0) {
        const now = Date.now();
        const area = { id: newId(), name: 'Main', sortOrder: 1, deleted: false, createdAt: now, updatedAt: now };
        await s.areas.put(area);
        for (let i = 1; i <= settings.tableCount; i++) {
          await s.tables.put({ id: newId(), areaId: area.id, label: String(i), sortOrder: i, deleted: false, createdAt: now, updatedAt: now });
        }
      }
      await s.settings.put({ ...settings, tablesSeeded: true });
      return true;
    });
  }

  return { listAreas, listAreasWithTables, addArea, renameArea, deleteArea, addTables, renameTable, deleteTable, ensureSeeded };
}
