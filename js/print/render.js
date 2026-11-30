// Draws a ticket (a list of blocks) onto a canvas and also gives the black-and-white version for the printer.
// Blocks: { type:'text', text, size:'sm'|'md'|'lg'|'xl', bold, align:'left'|'center'|'right' }
//         { type:'pair', left, right, size, bold }   (left text with a right-aligned value)
//         { type:'rule' }   { type:'gap', px }
// It needs a browser (canvas), so it is only called when printing or previewing.

const SIZES = { sm: 20, md: 24, lg: 30, xl: 42 };
const FONT = '"Noto Sans Bengali","Noto Sans Devanagari","Roboto","Helvetica Neue",Arial,sans-serif';
const PAD = 6;

function fontOf(block) {
  const px = SIZES[block.size] || SIZES.md;
  return { px, font: `${block.bold === false ? 400 : 700} ${px}px ${FONT}` };
}

function wrap(ctx, text, maxWidth) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth) {
        line = test;
        continue;
      }
      if (line) out.push(line);
      line = '';
      let piece = word;
      while (ctx.measureText(piece).width > maxWidth && piece.length > 1) {
        let n = piece.length - 1;
        while (n > 1 && ctx.measureText(piece.slice(0, n)).width > maxWidth) n--;
        out.push(piece.slice(0, n));
        piece = piece.slice(n);
      }
      line = piece;
    }
    out.push(line);
  }
  return out;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null); // a broken logo must never stop a bill from printing
    img.src = src;
  });
}

export async function renderBlocks(blocks, widthPx) {
  const images = new Map();
  for (const b of blocks) if (b.type === 'image' && b.src && !images.has(b.src)) images.set(b.src, await loadImage(b.src));
  const probe = document.createElement('canvas').getContext('2d');
  const inner = widthPx - PAD * 2;
  const ops = [];
  let y = PAD;

  for (const b of blocks) {
    if (b.type === 'gap') {
      y += b.px || 10;
    } else if (b.type === 'image') {
      const img = images.get(b.src);
      if (!img) continue;
      const scale = Math.min((b.maxWidth || widthPx * 0.6) / img.width, (b.maxHeight || 120) / img.height, 1);
      const w = Math.max(1, Math.round(img.width * scale));
      const hh = Math.max(1, Math.round(img.height * scale));
      ops.push({ kind: 'image', img, x: Math.round((widthPx - w) / 2), y, w, h: hh });
      y += hh + 8;
    } else if (b.type === 'rule') {
      ops.push({ kind: 'rule', y: y + 6 });
      y += 14;
    } else if (b.type === 'pair') {
      const { px, font } = fontOf(b);
      probe.font = font;
      const rightW = Math.ceil(probe.measureText(b.right).width);
      const lines = wrap(probe, b.left, inner - rightW - 12);
      lines.forEach((t, i) => {
        ops.push({ kind: 'text', text: t, x: PAD, y, font, px, align: 'left' });
        if (i === 0) ops.push({ kind: 'text', text: b.right, x: widthPx - PAD, y, font, px, align: 'right' });
        y += Math.round(px * 1.3);
      });
    } else {
      const { px, font } = fontOf(b);
      probe.font = font;
      const align = b.align || 'left';
      for (const t of wrap(probe, b.text, inner)) {
        const x = align === 'center' ? widthPx / 2 : align === 'right' ? widthPx - PAD : PAD;
        ops.push({ kind: 'text', text: t, x, y, font, px, align });
        y += Math.round(px * 1.3);
      }
    }
  }

  const height = Math.max(40, Math.ceil(y + PAD));
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, widthPx, height);
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  ctx.textBaseline = 'top';
  for (const op of ops) {
    if (op.kind === 'image') {
      ctx.drawImage(op.img, op.x, op.y, op.w, op.h);
    } else if (op.kind === 'rule') {
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(PAD, op.y);
      ctx.lineTo(widthPx - PAD, op.y);
      ctx.stroke();
    } else {
      ctx.font = op.font;
      ctx.textAlign = op.align;
      ctx.fillText(op.text, op.x, op.y);
    }
  }

  const img = ctx.getImageData(0, 0, widthPx, height).data;
  const pixels = new Uint8Array(widthPx * height);
  for (let i = 0; i < pixels.length; i++) {
    const r = img[i * 4];
    const g = img[i * 4 + 1];
    const bl = img[i * 4 + 2];
    pixels[i] = 0.299 * r + 0.587 * g + 0.114 * bl < 150 ? 1 : 0;
  }
  return { canvas, bitmap: { width: widthPx, height, pixels } };
}
