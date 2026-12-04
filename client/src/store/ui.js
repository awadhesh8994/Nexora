import { create } from 'zustand';

export const useUi = create((set) => ({
  panel: null, // { type: 'thread' | 'info', id?: string, tab?: string }
  sidebarOpen: false,
  modal: null, // { name, props }
  openPanel: (panel) => set({ panel }),
  closePanel: () => set({ panel: null }),
  setSidebar: (sidebarOpen) => set({ sidebarOpen }),
  openModal: (name, props = {}) => set({ modal: { name, props } }),
  closeModal: () => set({ modal: null }),
}));

// Tiny toast store
export const useToasts = create((set) => ({
  items: [],
  push: (text, kind = 'info') => {
    const id = Math.random().toString(36).slice(2);
    set((s) => ({ items: [...s.items.slice(-3), { id, text, kind }] }));
    setTimeout(() => set((s) => ({ items: s.items.filter((t) => t.id !== id) })), 4200);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((t) => t.id !== id) })),
}));
export const toast = (text, kind) => useToasts.getState().push(text, kind);
