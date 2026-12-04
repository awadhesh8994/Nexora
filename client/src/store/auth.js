import { create } from 'zustand';

export const useAuth = create((set) => ({
  user: null,
  accessToken: null,
  ready: false, // becomes true once we know whether a session exists
  setAuth: (user, accessToken) => set({ user, accessToken, ready: true }),
  setUser: (user) => set({ user }),
  clear: () => set({ user: null, accessToken: null, ready: true }),
}));
