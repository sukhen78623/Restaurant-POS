// Numbers for orders (and later KOTs and bills). Always called inside a database transaction,
// so two quick taps can never receive the same number.

export const COUNTER_START = { order: 1, kot: 1, bill: 1 };

export async function nextNumber(stores, type) {
  const id = `counter-${type}`;
  const row = (await stores.counters.get(id)) || { id, next: COUNTER_START[type] ?? 1 };
  const number = row.next;
  await stores.counters.put({ id, next: number + 1 });
  return number;
}
