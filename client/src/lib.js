import { io } from 'socket.io-client';

export const API_URL = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? window.location.origin : '');
export const socket = io(API_URL || window.location.origin, { autoConnect: false, reconnection: true });
export const hostStorageKey = (code) => `livequiz-host-${code}`;
export const participantStorageKey = (code) => `livequiz-player-${code}`;

export async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
  } catch {
    throw new Error('Could not reach the quiz server. Restart the backend and frontend with npm run dev.');
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'Something went wrong.');
  return body;
}

export function emitAck(event, payload = {}) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ error: 'Server response timed out.' }), 10000);
    socket.emit(event, payload, (result) => {
      clearTimeout(timer);
      resolve(result || { error: 'No response from server.' });
    });
  });
}

export function resolveImageUrl(url) {
  if (!url) return '';
  if (url.startsWith('/api/')) return `${API_URL}${url}`;
  return url;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
}

async function compressImageToDataUrl(file) {
  const original = await readFileAsDataUrl(file);
  if (file.type === 'image/gif' || file.size <= 350 * 1024) return original;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(original);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const outputType = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
      const compressed = canvas.toDataURL(outputType, 0.84);
      resolve(compressed.length < original.length ? compressed : original);
    };
    img.onerror = () => resolve(original);
    img.src = original;
  });
}

export async function uploadQuestionImage(file) {
  if (!file || !/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
    throw new Error('Choose a PNG, JPG, WebP, or GIF image.');
  }
  const dataUrl = await compressImageToDataUrl(file);
  if (dataUrl.length > 2.8 * 1024 * 1024) {
    throw new Error('Image is too large. Choose an image smaller than 2 MB.');
  }
  const result = await request('/api/uploads/image', {
    method: 'POST',
    body: JSON.stringify({ dataUrl }),
  });
  return result.imageUrl;
}
