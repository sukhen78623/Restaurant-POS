// One place that creates every service from a database.
import { createSettingsService } from './settings.js';
import { createMenuService } from './menu.js';
import { createOrderService } from './orders.js';
import { createTablesService } from './tables.js';
import { createSectionsService } from './sections.js';
import { createKotService } from './kots.js';

export function createServices(db) {
  return {
    db,
    settings: createSettingsService(db),
    menu: createMenuService(db),
    orders: createOrderService(db),
    tables: createTablesService(db),
    sections: createSectionsService(db),
    kots: createKotService(db),
  };
}
