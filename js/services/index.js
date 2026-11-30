// One place that creates every service from a database.
import { createSettingsService } from './settings.js';
import { createMenuService } from './menu.js';
import { createOrderService } from './orders.js';
import { createTablesService } from './tables.js';
import { createSectionsService } from './sections.js';
import { createKotService } from './kots.js';
import { createPrinterService } from './printers.js';
import { createPrintService } from './printing.js';
import { createSecurityService } from './security.js';
import { createBillService } from './bills.js';
import { createReprintService } from './reprints.js';

export function createServices(db, deps = {}) {
  const security = createSecurityService(db);
  const printing = createPrintService(db, deps);
  return {
    db,
    security,
    settings: createSettingsService(db),
    menu: createMenuService(db),
    orders: createOrderService(db, { security }),
    bills: createBillService(db, { security }),
    tables: createTablesService(db),
    sections: createSectionsService(db),
    kots: createKotService(db),
    printers: createPrinterService(db),
    printing,
    reprints: createReprintService(db, { security, printing }),
  };
}
