// All money in this app is a whole number of paise (100 paise = 1 rupee).
// No decimals are ever used for calculations, so totals are always exact.

// "220", "220.5", "₹1,220.50" -> paise. Returns null if the text is not a valid amount.
export function parseRupees(input) {
  if (input === null || input === undefined) return null;
  const s = String(input).replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [rupees, paise = ''] = s.split('.');
  const total = Number(rupees) * 100 + Number((paise + '00').slice(0, 2));
  return Number.isSafeInteger(total) ? total : null;
}

// paise -> "₹1,234.50". Whole-rupee amounts drop the ".00" unless decimals: 'always'.
export function formatPaise(paise, { decimals = 'auto' } = {}) {
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.trunc(abs / 100);
  const rest = abs % 100;
  let text = rupees.toLocaleString('en-IN');
  if (decimals === 'always' || rest !== 0) text += '.' + String(rest).padStart(2, '0');
  return (negative ? '−' : '') + '₹' + text;
}

// Integer division that rounds halves up. Both numbers must be whole and non-negative.
export function roundDiv(n, d) {
  return Math.floor((2 * n + d) / (2 * d));
}

// lines:    [{ pricePaise, qty, taxRate }]   (taxRate is a percent such as 5)
// discount: null | { type: 'amount', value: paise } | { type: 'percent', value: 10 }
// taxMode:  'inclusive' (menu prices already contain GST) | 'exclusive' (GST added on top)
//
// Rules (fixed, tested):
//  1. Discount is taken off the subtotal and shared across lines in proportion to line value.
//     Any leftover paise go to the first lines, one paisa each, so the shares add up exactly.
//  2. GST is worked out per line on the line's value after discount, rounded to the nearest paisa.
//  3. Total = sum of line totals. Nothing else is rounded.
export function calculateTotals({ lines, discount = null, taxMode = 'inclusive' }) {
  const gross = lines.map((l) => l.pricePaise * l.qty);
  const subtotal = gross.reduce((a, b) => a + b, 0);

  let discountPaise = 0;
  if (discount && subtotal > 0) {
    if (discount.type === 'percent') {
      discountPaise = roundDiv(subtotal * Math.round(discount.value * 100), 10000);
    } else if (discount.type === 'amount') {
      discountPaise = discount.value;
    }
    discountPaise = Math.max(0, Math.min(discountPaise, subtotal));
  }

  // Share the discount across lines.
  const shares = gross.map((g) => (subtotal > 0 ? Math.floor((discountPaise * g) / subtotal) : 0));
  let leftover = discountPaise - shares.reduce((a, b) => a + b, 0);
  for (let i = 0; leftover > 0 && i < shares.length; i++) {
    if (shares[i] < gross[i]) {
      shares[i] += 1;
      leftover -= 1;
    }
    if (i === shares.length - 1 && leftover > 0) i = -1; // go round again (rare)
  }

  const groups = new Map();
  let tax = 0;
  let total = 0;
  const lineResults = lines.map((l, i) => {
    const net = gross[i] - shares[i];
    let lineTax;
    let taxable;
    let lineTotal;
    if (taxMode === 'exclusive') {
      lineTax = roundDiv(net * l.taxRate, 100);
      taxable = net;
      lineTotal = net + lineTax;
    } else {
      lineTax = roundDiv(net * l.taxRate, 100 + l.taxRate);
      taxable = net - lineTax;
      lineTotal = net;
    }
    tax += lineTax;
    total += lineTotal;
    const g = groups.get(l.taxRate) || { rate: l.taxRate, taxable: 0, tax: 0 };
    g.taxable += taxable;
    g.tax += lineTax;
    groups.set(l.taxRate, g);
    return { gross: gross[i], discount: shares[i], net, taxable, tax: lineTax, total: lineTotal };
  });

  return {
    subtotal,
    discount: discountPaise,
    tax,
    total,
    taxBreakdown: [...groups.values()].sort((a, b) => a.rate - b.rate),
    lines: lineResults,
  };
}
