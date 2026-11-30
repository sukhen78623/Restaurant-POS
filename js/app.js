// App start: opens the local database, shows the right screen for the address in the browser bar.
import { openIndexedDb } from './core/db.js';
import { createServices } from './services/index.js';
import { h, setKids, showError } from './ui/dom.js';
import { dashboardScreen } from './screens/dashboard.js';
import { newOrderScreen } from './screens/newOrder.js';
import { orderScreen } from './screens/order.js';
import { reviewScreen } from './screens/review.js';
import { ordersScreen } from './screens/orders.js';
import { menuScreen } from './screens/menu.js';
import { settingsScreen } from './screens/settings.js';
import { tablesScreen } from './screens/tables.js';
import { sectionsScreen } from './screens/sections.js';
import { reportsScreen } from './screens/reports.js';
import { printersScreen } from './screens/printers.js';
import { securityScreen } from './screens/security.js';
import { lockScreen } from './screens/lock.js';

const app = document.getElementById('app');
let svc = null;
let renderToken = 0;
let settingsUnlockedUntil = 0; // after the owner types the password, Settings stays open for 10 minutes

const NAV = [
  ['#/', 'Home'],
  ['#/orders', 'Orders'],
  ['#/menu', 'Menu'],
  ['#/reports', 'Reports'],
  ['#/settings', 'Settings'],
];

const ROUTES = [
  { re: /^#\/?$/, screen: dashboardScreen, nav: '#/' },
  { re: /^#\/orders$/, screen: ordersScreen, nav: '#/orders' },
  { re: /^#\/menu$/, screen: menuScreen, nav: '#/menu' },
  { re: /^#\/reports$/, screen: reportsScreen, nav: '#/reports' },
  { re: /^#\/settings$/, screen: settingsScreen, nav: '#/settings' },
  { re: /^#\/security$/, screen: securityScreen, nav: '#/settings' },
  { re: /^#\/printers$/, screen: printersScreen, nav: '#/settings' },
  { re: /^#\/sections$/, screen: sectionsScreen, nav: '#/settings' },
  { re: /^#\/tables$/, screen: tablesScreen, nav: '#/settings' },
  { re: /^#\/new$/, screen: newOrderScreen, nav: null },
  { re: /^#\/order\/([^/]+)$/, screen: orderScreen, nav: null },
  { re: /^#\/order\/([^/]+)\/review$/, screen: reviewScreen, nav: null },
];

export function go(hash, { replace = false } = {}) {
  if (replace) {
    history.replaceState(null, '', hash);
    render();
  } else if (location.hash !== hash) {
    location.hash = hash; // the browser then tells us the address changed, and we draw the screen
  } else {
    render();
  }
}

async function render() {
  if (!svc) return;
  const token = ++renderToken;
  const hash = location.hash || '#/';
  const route = ROUTES.find((r) => r.re.test(hash)) || ROUTES[0];
  const params = (hash.match(route.re) || []).slice(1);
  try {
    const rerender = () => render();
    const locked = route.nav === '#/settings' && Date.now() > settingsUnlockedUntil && (await svc.security.needsPassword('settings'));
    const content = locked
      ? lockScreen({ svc, go, onUnlock: () => { settingsUnlockedUntil = Date.now() + 10 * 60 * 1000; render(); } })
      : await route.screen({ svc, go, params, rerender });
    if (token !== renderToken) return; // a newer screen was requested meanwhile
    const parts = [content];
    if (route.nav !== null) {
      parts.push(h('nav', { class: 'nav', 'aria-label': 'Main' }, NAV.map(([href, label]) => h('a', { href, class: route.nav === href ? 'on' : '' }, label))));
    }
    setKids(app, ...parts);
  } catch (err) {
    showError(err);
  }
}

async function start() {
  try {
    const db = await openIndexedDb();
    svc = createServices(db);
    await svc.sections.ensureSeeded(); // makes the first section "Kitchen" and puts existing categories in it
    await svc.tables.ensureSeeded(); // first run after this update: turns the old "number of tables" into real tables
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    window.addEventListener('hashchange', render);
    await render();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  } catch (err) {
    console.error(err);
    setKids(app, 
      h('div', { class: 'fatal' }, h('div', { class: 'title' }, 'This app cannot start'), h('div', { class: 'muted', style: 'font-size:15px' }, (err && err.message) || 'Please use an up-to-date Chrome or Safari and make sure private browsing is off.')),
    );
  }
}

start();
