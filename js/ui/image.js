// Turns a picture chosen by the user into a small image saved as text, so the logo needs no internet and no extra file.
import { AppError } from '../core/errors.js';

export function resizeImageToDataUrl(file, maxSide = 300) {
  return new Promise((resolve, reject) => {
    if (!file || !String(file.type).startsWith('image/')) {
      reject(new AppError('Please choose a picture file.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const hgt = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = hgt;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, hgt);
      let out = canvas.toDataURL('image/png'); // keeps a see-through background
      if (out.length > 300000) {
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, hgt);
        out = canvas.toDataURL('image/jpeg', 0.85); // photos are smaller as JPEG
      }
      resolve(out);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new AppError('This picture could not be opened. Please try another one.'));
    };
    img.src = url;
  });
}
