// Fallback: opens the phone's own print dialog with the ticket picture. Slower, no auto-cut. Last resort.
import { AppError } from '../core/errors.js';

export function systemPrint(canvas, paperWidthMm) {
  return new Promise((resolve, reject) => {
    const url = canvas.toDataURL('image/png');
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
    document.body.append(frame);
    const doc = frame.contentDocument;
    doc.open();
    doc.write(`<!doctype html><html><head><style>@page{margin:0;size:${paperWidthMm}mm auto}html,body{margin:0}img{width:${paperWidthMm}mm;display:block}</style></head><body><img src="${url}"></body></html>`);
    doc.close();
    const img = doc.querySelector('img');
    const go = () => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch (e) {
        frame.remove();
        reject(new AppError('The print dialog could not open.', 'print_failed'));
        return;
      }
      setTimeout(() => {
        frame.remove();
        resolve({});
      }, 1500);
    };
    if (img.complete) go();
    else {
      img.onload = go;
      img.onerror = () => {
        frame.remove();
        reject(new AppError('The ticket picture could not be prepared.', 'print_failed'));
      };
    }
  });
}
