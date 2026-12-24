import { create } from 'zustand';
import api from '../services/api';

export interface PlatformContactData {
  supportEmail: string;
  supportPhone: string;
  address: string;
  latitude: string;
  longitude: string;
  mapUrl: string;
}

export const EMPTY_PLATFORM_CONTACT: PlatformContactData = {
  supportEmail: '',
  supportPhone: '',
  address: '',
  latitude: '',
  longitude: '',
  mapUrl: '',
};

interface PlatformContactState extends PlatformContactData {
  loaded: boolean;
  loading: boolean;
  fetch: () => Promise<void>;
  reset: () => void;
}

function pickText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export const usePlatformContactStore = create<PlatformContactState>((set, get) => ({
  ...EMPTY_PLATFORM_CONTACT,
  loaded: false,
  loading: false,
  fetch: async () => {
    if (get().loading) return;
    set({ loading: true });
    try {
      const res = await api.get('/public/platform-contact');
      const data = (res.data?.data ?? {}) as Record<string, unknown>;
      set({
        supportEmail: pickText(data.supportEmail),
        supportPhone: pickText(data.supportPhone),
        address: pickText(data.address),
        latitude: pickText(data.latitude),
        longitude: pickText(data.longitude),
        mapUrl: pickText(data.mapUrl),
        loaded: true,
        loading: false,
      });
    } catch {
      set({ loaded: true, loading: false });
    }
  },
  reset: () => set({ ...EMPTY_PLATFORM_CONTACT, loaded: false, loading: false }),
}));
