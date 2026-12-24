import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ContactInfoBlock from './ContactInfoBlock';
import { getRegistryDefaultsMap, useI18nStore } from '../../../i18n';

const contactState = vi.hoisted(() => ({
  supportEmail: 'support@example.com',
  supportPhone: '+20 100 000 0000',
  address: '123 Example Street, Cairo',
  latitude: '',
  longitude: '',
  mapUrl: '',
  loaded: true,
  loading: false,
  fetch: vi.fn(),
  reset: vi.fn(),
}));

vi.mock('../../../store/platform-contact.store', () => ({
  usePlatformContactStore: (selector?: (state: typeof contactState) => unknown) =>
    selector ? selector(contactState) : contactState,
}));

const staleCmsItems = [
  { type: 'email' as const, title: 'Old Email', value: 'stale@courtzon.com', link: 'mailto:stale@courtzon.com' },
  { type: 'phone' as const, title: 'Old Phone', value: '+1 123 456 7890', link: 'tel:+11234567890' },
  { type: 'location' as const, title: 'Old Location', value: 'Old Address', link: '' },
];

beforeEach(() => {
  useI18nStore.setState({ locale: 'en', bundle: getRegistryDefaultsMap('en'), loading: false });
  contactState.supportEmail = 'support@example.com';
  contactState.supportPhone = '+20 100 000 0000';
  contactState.address = '123 Example Street, Cairo';
});

describe('ContactInfoBlock', () => {
  it('renders the block title and subtitle from CMS data', () => {
    render(<ContactInfoBlock title="Get in Touch" subtitle="We would love to hear from you" />);
    expect(screen.getByText('Get in Touch')).toBeTruthy();
    expect(screen.getByText('We would love to hear from you')).toBeTruthy();
  });

  it('renders canonical platform contact settings and ignores stale CMS items', () => {
    render(<ContactInfoBlock data={{ items: staleCmsItems }} />);
    expect(screen.getByText('Email')).toBeTruthy();
    expect(screen.getByText('Phone')).toBeTruthy();
    expect(screen.getByText('Location')).toBeTruthy();
    expect(screen.getByText('support@example.com')).toBeTruthy();
    expect(screen.getByText('+20 100 000 0000')).toBeTruthy();
    expect(screen.getByText('123 Example Street, Cairo')).toBeTruthy();
    expect(screen.queryByText('stale@courtzon.com')).toBeNull();
    expect(screen.queryByText('+1 123 456 7890')).toBeNull();
    expect(screen.queryByText('Old Address')).toBeNull();
  });

  it('renders translated contact labels in Arabic', () => {
    useI18nStore.setState({ locale: 'ar', bundle: getRegistryDefaultsMap('ar'), loading: false });
    render(<ContactInfoBlock />);
    expect(screen.getByText('البريد الإلكتروني')).toBeTruthy();
    expect(screen.getByText('الهاتف')).toBeTruthy();
    expect(screen.getByText('الموقع')).toBeTruthy();
  });

  it('renders the Arabic empty state when canonical settings are empty', () => {
    useI18nStore.setState({ locale: 'ar', bundle: getRegistryDefaultsMap('ar'), loading: false });
    contactState.supportEmail = '';
    contactState.supportPhone = '';
    contactState.address = '';
    render(<ContactInfoBlock />);
    expect(screen.getByText('لم يتم إعداد معلومات الاتصال بعد.')).toBeTruthy();
  });

  it('wraps email/phone items in mailto/tel anchors and leaves location as plain content', () => {
    render(<ContactInfoBlock />);
    const mail = screen.getByRole('link', { name: /support@example\.com/ });
    expect(mail.getAttribute('href')).toBe('mailto:support@example.com');
    const tel = screen.getByRole('link', { name: /\+20 100 000 0000/ });
    expect(tel.getAttribute('href')).toBe('tel:+201000000000');
    expect(screen.getByText('123 Example Street, Cairo').closest('a')).toBeNull();
  });

  it('omits phone/address when not configured', () => {
    contactState.supportPhone = '';
    contactState.address = '';
    render(<ContactInfoBlock />);
    expect(screen.getByText('support@example.com')).toBeTruthy();
    expect(screen.queryByText('Phone')).toBeNull();
    expect(screen.queryByText('Location')).toBeNull();
  });

  it('shows an empty state when canonical settings are all empty, even with stale CMS data', () => {
    contactState.supportEmail = '';
    contactState.supportPhone = '';
    contactState.address = '';
    render(<ContactInfoBlock data={{ items: staleCmsItems }} />);
    expect(screen.getByText(/No contact information configured yet/)).toBeTruthy();
    expect(screen.queryByText('stale@courtzon.com')).toBeNull();
  });
});
