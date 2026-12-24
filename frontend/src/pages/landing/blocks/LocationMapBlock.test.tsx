import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import LocationMapBlock from './LocationMapBlock';
import { getRegistryDefaultsMap, useI18nStore } from '../../../i18n';

const contactState = vi.hoisted(() => ({
  supportEmail: '',
  supportPhone: '',
  address: '123 Example Street, Cairo',
  latitude: '30.0444',
  longitude: '31.2357',
  mapUrl: 'https://maps.example.test/place',
  loaded: true,
  loading: false,
  fetch: vi.fn(),
  reset: vi.fn(),
}));

vi.mock('../../../store/platform-contact.store', () => ({
  usePlatformContactStore: (selector?: (state: typeof contactState) => unknown) =>
    selector ? selector(contactState) : contactState,
}));

beforeEach(() => {
  useI18nStore.setState({ locale: 'en', bundle: getRegistryDefaultsMap('en'), loading: false });
  contactState.address = '123 Example Street, Cairo';
  contactState.latitude = '30.0444';
  contactState.longitude = '31.2357';
  contactState.mapUrl = 'https://maps.example.test/place';
});

describe('LocationMapBlock', () => {
  it('renders the block title and subtitle from CMS data', () => {
    render(<LocationMapBlock title="Our Location" subtitle="Visit our office" />);
    expect(screen.getByText('Our Location')).toBeTruthy();
    expect(screen.getByText('Visit our office')).toBeTruthy();
  });

  it('renders canonical address, coordinates and safe external map link', () => {
    render(<LocationMapBlock />);
    expect(screen.getByText('123 Example Street, Cairo')).toBeTruthy();
    expect(screen.getByText('Coordinates: 30.0444, 31.2357')).toBeTruthy();
    const anchor = screen.getByRole('link', { name: /Open map/ });
    expect(anchor.getAttribute('href')).toBe('https://maps.example.test/place');
    expect(anchor.getAttribute('target')).toBe('_blank');
    expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.queryByTitle('Location Map')).toBeNull();
  });

  it('renders translated coordinates label and map link in Arabic', () => {
    useI18nStore.setState({ locale: 'ar', bundle: getRegistryDefaultsMap('ar'), loading: false });
    render(<LocationMapBlock />);
    expect(screen.getByText('الإحداثيات: 30.0444, 31.2357')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'فتح الخريطة' })).toBeTruthy();
  });

  it('renders the Arabic empty state when no map information is configured', () => {
    useI18nStore.setState({ locale: 'ar', bundle: getRegistryDefaultsMap('ar'), loading: false });
    contactState.address = '';
    contactState.latitude = '';
    contactState.longitude = '';
    contactState.mapUrl = '';
    render(<LocationMapBlock />);
    expect(screen.getByText('لم يتم إعداد الخريطة بعد.')).toBeTruthy();
    expect(screen.getByText('قم بإعداد موقع الخريطة من إعدادات الاتصال والموقع للمنصة.')).toBeTruthy();
  });

  it('ignores stale CMS map content and never renders an iframe for external URLs', () => {
    render(
      <LocationMapBlock
        data={{
          address: 'Old CMS Address',
          mapEmbedUrl: 'https://maps.google.com/maps?q=old&output=embed',
          mapLink: 'https://maps.google.com/?q=old',
        }}
      />,
    );
    expect(screen.getByText('123 Example Street, Cairo')).toBeTruthy();
    expect(screen.queryByText('Old CMS Address')).toBeNull();
    expect(screen.queryByRole('link', { name: /Google Maps/ })).toBeNull();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('does not render unsafe map URLs as links', () => {
    contactState.mapUrl = 'javascript:alert(1)';
    render(<LocationMapBlock />);
    expect(screen.queryByRole('link', { name: /Open map/ })).toBeNull();
    expect(screen.getByText('123 Example Street, Cairo')).toBeTruthy();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('shows an empty state when no map information is configured, even with stale CMS data', () => {
    contactState.address = '';
    contactState.latitude = '';
    contactState.longitude = '';
    contactState.mapUrl = '';
    render(
      <LocationMapBlock
        data={{ address: 'Old CMS Address', mapEmbedUrl: 'https://maps.google.com/maps?q=old&output=embed' }}
      />,
    );
    expect(screen.getByText(/Map not configured yet/)).toBeTruthy();
    expect(screen.queryByText('Old CMS Address')).toBeNull();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('omits the map link when no safe URL is configured but still shows address', () => {
    contactState.mapUrl = '';
    render(<LocationMapBlock />);
    expect(screen.getByText('123 Example Street, Cairo')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Open map/ })).toBeNull();
  });
});
