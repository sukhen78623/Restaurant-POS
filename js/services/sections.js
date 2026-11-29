// Print sections: Kitchen, Bar, Juice counter... Each category belongs to one section.
// Later, a kitchen ticket (KOT) is split by section and each section prints on its own printer.
import { AppError } from '../core/errors.js';
import { newId } from '../core/ids.js';
import { DEFAULT_SETTINGS, SETTINGS_ID } from './settings.js';

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const live = (list) => list.filter((x) => !x.deleted);
const bySort = (a, b) => a.sortOrder - b.sortOrder || String(a.name).localeCompare(String(b.name));

function cleanName(name) {
  const clean = String(name || '').trim();
  if (!clean) throw new AppError('Please type a section name.');
  if (clean.length > 30) throw new AppError('Section name is too long.');
  return clean;
}

export function createSectionsService(db) {
  async function listSections() {
    return live(await db.tx(['sections'], 'readonly', (s) => s.sections.getAll())).sort(bySort);
  }

  async function listSectionsWithCategories() {
    return db.tx(['sections', 'categories'], 'readonly', async (s) => {
      const sections = live(await s.sections.getAll()).sort(bySort);
      const cats = live(await s.categories.getAll()).sort(bySort);
      return sections.map((sec) => ({ ...sec, categories: cats.filter((c) => c.sectionId === sec.id) }));
    });
  }

  async function addSection(name) {
    const clean = cleanName(name);
    return db.tx(['sections'], 'readwrite', async (s) => {
      const all = live(await s.sections.getAll());
      if (all.some((x) => same(x.name, clean))) throw new AppError('This section already exists.');
      const now = Date.now();
      const sec = { id: newId(), name: clean, isDefault: false, sortOrder: all.reduce((m, x) => Math.max(m, x.sortOrder), 0) + 1, deleted: false, createdAt: now, updatedAt: now };
      await s.sections.put(sec);
      return sec;
    });
  }

  async function renameSection(id, name) {
    const clean = cleanName(name);
    return db.tx(['sections'], 'readwrite', async (s) => {
      const sec = await s.sections.get(id);
      if (!sec || sec.deleted) throw new AppError('This section was not found.', 'not_found');
      const others = live(await s.sections.getAll()).filter((x) => x.id !== id);
      if (others.some((x) => same(x.name, clean))) throw new AppError('This section already exists.');
      const next = { ...sec, name: clean, updatedAt: Date.now() };
      await s.sections.put(next);
      return next;
    });
  }

  async function deleteSection(id) {
    return db.tx(['sections', 'categories'], 'readwrite', async (s) => {
      const sec = await s.sections.get(id);
      if (!sec || sec.deleted) throw new AppError('This section was not found.', 'not_found');
      if (sec.isDefault) throw new AppError('The first section cannot be deleted. You can rename it.');
      const inside = live(await s.categories.getAll()).filter((c) => c.sectionId === id);
      if (inside.length > 0) throw new AppError('This section still has categories. Move them to another section first.');
      await s.sections.put({ ...sec, deleted: true, updatedAt: Date.now() });
    });
  }

  async function setCategorySection(categoryId, sectionId) {
    return db.tx(['categories', 'sections'], 'readwrite', async (s) => {
      const cat = await s.categories.get(categoryId);
      if (!cat || cat.deleted) throw new AppError('This category was not found.', 'not_found');
      const sec = await s.sections.get(sectionId);
      if (!sec || sec.deleted) throw new AppError('This section was not found.', 'not_found');
      const next = { ...cat, sectionId, updatedAt: Date.now() };
      await s.categories.put(next);
      return next;
    });
  }

  // Runs once: creates the first section "Kitchen" and puts every existing category in it.
  async function ensureSeeded() {
    return db.tx(['settings', 'sections', 'categories'], 'readwrite', async (s) => {
      const settings = { ...DEFAULT_SETTINGS, ...((await s.settings.get(SETTINGS_ID)) || {}) };
      const sections = live(await s.sections.getAll());
      let def = sections.find((x) => x.isDefault);
      if (!def) {
        const now = Date.now();
        def = { id: newId(), name: 'Kitchen', isDefault: true, sortOrder: 0, deleted: false, createdAt: now, updatedAt: now };
        await s.sections.put(def);
      }
      let moved = 0;
      for (const c of await s.categories.getAll()) {
        if (!c.sectionId) {
          await s.categories.put({ ...c, sectionId: def.id, updatedAt: Date.now() });
          moved++;
        }
      }
      if (!settings.sectionsSeeded) await s.settings.put({ ...settings, sectionsSeeded: true });
      return { created: sections.length === 0, moved };
    });
  }

  return { listSections, listSectionsWithCategories, addSection, renameSection, deleteSection, setCategorySection, ensureSeeded };
}
