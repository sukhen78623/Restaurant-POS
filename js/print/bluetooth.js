// Sends bytes to a Bluetooth Low Energy (BLE) printer from Chrome (Web Bluetooth).
// Works only in Chrome on Android/desktop over https. Most cheap BLE receipt printers use one of the services below.
import { AppError } from '../core/errors.js';

const SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ffb0-0000-1000-8000-00805f9b34fb',
  '0000ff12-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
];

// How fast we push data. Slower is safer for printers with small buffers.
export const SPEEDS = {
  safe: { label: 'Safe (slowest)', size: 20, delay: 40 },
  normal: { label: 'Normal', size: 100, delay: 20 },
  fast: { label: 'Fast', size: 180, delay: 8 },
};

const connections = new Map(); // device id -> { device, characteristic }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function bluetoothSupported() {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth;
}

function ensureSupported() {
  if (!bluetoothSupported()) {
    throw new AppError('Bluetooth printing needs Chrome on Android, opened from the https address. This browser cannot do it.', 'unsupported');
  }
}

function friendly(err) {
  if (err instanceof AppError) return err;
  const name = err && err.name;
  if (name === 'NotFoundError') return new AppError('No printer was chosen. Switch the printer on, keep it close, and try again.', 'cancelled');
  if (name === 'SecurityError' || name === 'NotAllowedError') return new AppError('Tap the Print button again to choose the printer.', 'needs_tap');
  if (name === 'NetworkError' || name === 'InvalidStateError') return new AppError('Could not connect to the printer. Switch it on, keep it close, and try again.', 'connect_failed');
  return new AppError('Printing failed: ' + ((err && err.message) || 'unknown problem'), 'print_failed');
}

async function findWritable(server) {
  const services = await server.getPrimaryServices();
  let fallback = null;
  for (const svc of services) {
    const chars = await svc.getCharacteristics();
    for (const c of chars) {
      if (c.properties.write || c.properties.writeWithoutResponse) {
        if (SERVICES.includes(svc.uuid)) return c;
        fallback = fallback || c;
      }
    }
  }
  return fallback;
}

async function connect(device) {
  const server = await device.gatt.connect();
  const characteristic = await findWritable(server);
  if (!characteristic) throw new AppError('This Bluetooth device does not look like a receipt printer.', 'not_a_printer');
  const entry = { device, characteristic };
  connections.set(device.id, entry);
  if (!device.__posWatch) {
    device.__posWatch = true;
    device.addEventListener('gattserverdisconnected', () => connections.delete(device.id));
  }
  return entry;
}

async function choose() {
  return navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
}

// Lets the person pick the printer once. Must be called from a tap.
export async function pairPrinter() {
  ensureSupported();
  try {
    const device = await choose();
    await connect(device);
    return { deviceId: device.id, deviceName: device.name || 'Bluetooth printer' };
  } catch (e) {
    throw friendly(e);
  }
}

async function writeAll(characteristic, bytes, speed) {
  const { size, delay } = SPEEDS[speed] || SPEEDS.normal;
  for (let i = 0; i < bytes.length; i += size) {
    const chunk = bytes.subarray(i, i + size);
    if (characteristic.properties.writeWithoutResponse && characteristic.writeValueWithoutResponse) await characteristic.writeValueWithoutResponse(chunk);
    else await characteristic.writeValue(chunk);
    await sleep(delay);
  }
  await sleep(150);
}

// interactive = true when the person just tapped a button, so we may open the Bluetooth picker if needed.
export async function bluetoothSend(printer, bytes, { interactive = false } = {}) {
  ensureSupported();
  try {
    let entry = printer.deviceId ? connections.get(printer.deviceId) : null;
    if (!entry || !entry.device.gatt.connected) {
      let device = entry && entry.device;
      if (!device && printer.deviceId && navigator.bluetooth.getDevices) {
        const known = await navigator.bluetooth.getDevices().catch(() => []);
        device = known.find((d) => d.id === printer.deviceId) || null;
      }
      if (!device) {
        if (!interactive) throw new AppError('Tap Print on this ticket to connect the printer.', 'needs_tap');
        device = await choose();
      }
      entry = await connect(device);
    }
    await writeAll(entry.characteristic, bytes, printer.speed);
    return { deviceId: entry.device.id, deviceName: entry.device.name || 'Bluetooth printer' };
  } catch (e) {
    throw friendly(e);
  }
}
