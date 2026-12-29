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
    socket.emit(event, payload, (result) => resolve(result || { error: 'No response from server.' }));
  });
}
