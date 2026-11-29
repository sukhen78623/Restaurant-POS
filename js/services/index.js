// One place that creates every service from a database.
import { createSettingsService } from './settings.js';
import { createMenuService } from './menu.js';
import { createOrderService } from './orders.js';

export function createServices(db) {
  return {
    db,
    settings: createSettingsService(db),
    menu: createMenuService(db),
    orders: createOrderService(db),
  };
}
