import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({
  get: vi.fn(),
}));
vi.mock('../services/api', () => ({ default: apiMock }));

import { usePlatformContactStore } from './platform-contact.store';

beforeEach(() => {
  vi.clearAllMocks();
  usePlatformContactStore.getState().reset();
});

describe('platform-contact store', () => {
  it('loads canonical contact data from the public allowlist endpoint', async () => {
    apiMock.get.mockResolvedValueOnce({
      data: {
        data: {
          supportEmail: '  support@example.com  ',
          supportPhone: ' +20 100 000 0000 ',
          address: ' 123 Example Street ',
          latitude: '30.0444',
          longitude: '31.2357',
          mapUrl: ' https://maps.example.test/place ',
        },
      },
    });

    await usePlatformContactStore.getState().fetch();

    expect(apiMock.get).toHaveBeenCalledWith('/public/platform-contact');
    const state = usePlatformContactStore.getState();
    expect(state).toMatchObject({
      supportEmail: 'support@example.com',
      supportPhone: '+20 100 000 0000',
      address: '123 Example Street',
      latitude: '30.0444',
      longitude: '31.2357',
      mapUrl: 'https://maps.example.test/place',
      loaded: true,
      loading: false,
    });
  });

  it('fails closed to empty values when the public endpoint errors', async () => {
    apiMock.get.mockRejectedValueOnce(new Error('offline'));

    await usePlatformContactStore.getState().fetch();

    expect(usePlatformContactStore.getState()).toMatchObject({
      supportEmail: '',
      supportPhone: '',
      address: '',
      latitude: '',
      longitude: '',
      mapUrl: '',
      loaded: true,
      loading: false,
    });
  });
});
