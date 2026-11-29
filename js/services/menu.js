// Menu: categories and items.
// Rules: names must be unique inside their group, prices are whole paise, GST rate is one of the
// standard rates, and an item that was ever sold is hidden instead of deleted so old bills stay correct.
import { AppError } from '../core/errors.js';
import { newId } from '../core/ids.js';

export const TAX_RATES = [0, 5, 12, 18, 28];

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function createMenuService(db) {
  // ----- categories -----
  async function listCategories() {
    const all = await db.tx(['categories'], 'readonly', (s) => s.categories.getAll());
    return all.filter((c) => !c.deleted).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  // sectionId: where this category's items are sent for printing (Kitchen, Bar...). Empty = the default section.
  async function addCategory(name, sectionId = null) {
    const clean = String(name || '').trim();
    if (!clean) throw new AppError('Please type a category name.');
    return db.tx(['categories', 'sections'], 'readwrite', async (s) => {
      const all = (await s.categories.getAll()).filter((c) => !c.deleted);
      if (all.some((c) => same(c.name, clean))) throw new AppError('This category already exists.');
      const sections = (await s.sections.getAll()).filter((x) => !x.deleted);
      const chosen = sectionId ? sections.find((x) => x.id === sectionId) : sections.find((x) => x.isDefault);
      if (sectionId && !chosen) throw new AppError('This section was not found.', 'not_found');
      const now = Date.now();
      const cat = {
        id: newId(),
        name: clean,
        sortOrder: all.reduce((m, c) => Math.max(m, c.sortOrder), 0) + 1,
        sectionId: chosen ? chosen.id : null,
        deleted: false,
        createdAt: now,
        updatedAt: now,
      };
      await s.categories.put(cat);
      return cat;
    });
  }

  async function renameCategory(id, name) {
    const clean = String(name || '').trim();
    if (!clean) throw new AppError('Please type a category name.');
    return db.tx(['categories'], 'readwrite', async (s) => {
      const cat = await s.categories.get(id);
      if (!cat || cat.deleted) throw new AppError('This category was not found.', 'not_found');
      const all = (await s.categories.getAll()).filter((c) => !c.deleted && c.id !== id);
      if (all.some((c) => same(c.name, clean))) throw new AppError('This category already exists.');
      const next = { ...cat, name: clean, updatedAt: Date.now() };
      await s.categories.put(next);
      return next;
    });
  }

  async function deleteCategory(id) {
    return db.tx(['categories', 'menu_items'], 'readwrite', async (s) => {
      const cat = await s.categories.get(id);
      if (!cat || cat.deleted) throw new AppError('This category was not found.', 'not_found');
      const items = (await s.menu_items.getAllByIndex('categoryId', id)).filter((i) => !i.deleted);
      if (items.length > 0) {
        throw new AppError('This category still has items. Move or delete those items first.');
      }
      await s.categories.put({ ...cat, deleted: true, updatedAt: Date.now() });
    });
  }

  // ----- items -----
  function validateItem(input) {
    const name = String(input.name || '').trim();
    if (!name) throw new AppError('Please type the item name.');
    if (!input.categoryId) throw new AppError('Please choose a category.');
    if (!Number.isInteger(input.pricePaise) || input.pricePaise < 0) {
      throw new AppError('Please enter a valid price.');
    }
    const taxRate = input.taxRate === undefined ? 5 : input.taxRate;
    if (!TAX_RATES.includes(taxRate)) throw new AppError('Please choose a valid GST rate.');
    return { name, categoryId: input.categoryId, pricePaise: input.pricePaise, taxRate };
  }

  async function listItems({ categoryId = null, includeUnavailable = true } = {}) {
    const all = await db.tx(['menu_items'], 'readonly', (s) => s.menu_items.getAll());
    return all
      .filter((i) => !i.deleted)
      .filter((i) => (categoryId ? i.categoryId === categoryId : true))
      .filter((i) => (includeUnavailable ? true : i.available))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async function addItem(input) {
    const v = validateItem(input);
    return db.tx(['menu_items', 'categories'], 'readwrite', async (s) => {
      const cat = await s.categories.get(v.categoryId);
      if (!cat || cat.deleted) throw new AppError('This category was not found.', 'not_found');
      const inCat = (await s.menu_items.getAllByIndex('categoryId', v.categoryId)).filter((i) => !i.deleted);
      if (inCat.some((i) => same(i.name, v.name))) {
        throw new AppError('An item with this name already exists in this category.');
      }
      const now = Date.now();
      const item = { id: newId(), ...v, available: true, deleted: false, createdAt: now, updatedAt: now };
      await s.menu_items.put(item);
      return item;
    });
  }

  async function updateItem(id, changes) {
    return db.tx(['menu_items', 'categories'], 'readwrite', async (s) => {
      const item = await s.menu_items.get(id);
      if (!item || item.deleted) throw new AppError('This item was not found.', 'not_found');
      const v = validateItem({ ...item, ...changes });
      const cat = await s.categories.get(v.categoryId);
      if (!cat || cat.deleted) throw new AppError('This category was not found.', 'not_found');
      const inCat = (await s.menu_items.getAllByIndex('categoryId', v.categoryId)).filter(
        (i) => !i.deleted && i.id !== id,
      );
      if (inCat.some((i) => same(i.name, v.name))) {
        throw new AppError('An item with this name already exists in this category.');
      }
      const next = { ...item, ...v, updatedAt: Date.now() };
      await s.menu_items.put(next);
      return next;
    });
  }

  async function setAvailable(id, available) {
    return db.tx(['menu_items'], 'readwrite', async (s) => {
      const item = await s.menu_items.get(id);
      if (!item || item.deleted) throw new AppError('This item was not found.', 'not_found');
      const next = { ...item, available: !!available, updatedAt: Date.now() };
      await s.menu_items.put(next);
      return next;
    });
  }

  // Items are never erased: they are hidden, so old orders and bills keep their names and prices.
  async function deleteItem(id) {
    return db.tx(['menu_items'], 'readwrite', async (s) => {
      const item = await s.menu_items.get(id);
      if (!item || item.deleted) throw new AppError('This item was not found.', 'not_found');
      await s.menu_items.put({ ...item, deleted: true, available: false, updatedAt: Date.now() });
    });
  }

  return {
    listCategories,
    addCategory,
    renameCategory,
    deleteCategory,
    listItems,
    addItem,
    updateItem,
    setAvailable,
    deleteItem,
  };
}
