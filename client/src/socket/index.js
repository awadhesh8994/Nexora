import { io } from 'socket.io-client';
import { useAuth } from '../store/auth';
import { refreshSession } from '../lib/api';

let socket;

export function getSocket() {
  if (!socket) {
    socket = io({
      autoConnect: false,
      transports: ['websocket'], // websocket-only: no sticky sessions needed behind a load balancer
      auth: (cb) => cb({ token: useAuth.getState().accessToken }),
    });
    // An expired access token is rejected by the server: refresh, then reconnect.
    socket.on('connect_error', async (err) => {
      if (err.message === 'unauthorized') {
        try {
          await refreshSession();
          socket.connect();
        } catch {
          /* signed out */
        }
      }
    });
  }
  return socket;
}

export const connectSocket = () => {
  const s = getSocket();
  if (!s.connected && !s.active) s.connect();
  return s;
};
export const disconnectSocket = () => socket?.disconnect();

/** emit with an acknowledgement; rejects on timeout or server error. */
export function emitAck(event, payload) {
  return new Promise((resolve, reject) => {
    getSocket()
      .timeout(10000)
      .emit(event, payload, (err, res) => {
        if (err) return reject(new Error('No connection. Retry when you are back online.'));
        if (!res?.ok) return reject(new Error(res?.error || 'Something went wrong'));
        resolve(res.data);
      });
  });
}
