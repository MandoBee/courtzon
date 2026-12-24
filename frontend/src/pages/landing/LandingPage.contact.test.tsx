import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../../components/ui/Toast';
import LandingPage from './LandingPage';

vi.mock('../../services/api', () => ({
  default: { get: vi.fn() },
}));

const contactState = vi.hoisted(() => ({
  supportEmail: 'support@example.com',
  supportPhone: '+20 100 000 0000',
  address: '123 Example Street, Cairo',
  latitude: '30.0444',
  longitude: '31.2357',
  mapUrl: 'https://maps.example.test/place',
  loaded: true,
  loading: false,
  fetch: vi.fn(),
  reset: vi.fn(),
}));

vi.mock('../../store/platform-contact.store', () => ({
  usePlatformContactStore: (selector?: (slice: typeof contactState) => unknown) =>
    selector ? selector(contactState) : contactState,
}));

import api from '../../services/api';

type Block = {
  id: number;
  block_type: string;
  title: string | null;
  subtitle: string | null;
  content: string | null;
};

function makePage(blocks: Block[]) {
  return { title: 'Contact Us', blocks };
}

function renderPage(blocks: Block[]) {
  (api.get as any).mockImplementation((url: string) => {
    if (url.startsWith('/public/pages/')) return Promise.resolve({ data: makePage(blocks) });
    if (url.startsWith('/public/countries')) return Promise.resolve({ data: { data: [] } });
    if (url.startsWith('/public/contact/options')) return Promise.resolve({ data: { data: {} } });
    return Promise.resolve({ data: {} });
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <MemoryRouter initialEntries={['/contact']}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <LandingPage />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  contactState.supportEmail = 'support@example.com';
  contactState.supportPhone = '+20 100 000 0000';
  contactState.address = '123 Example Street, Cairo';
  contactState.latitude = '30.0444';
  contactState.longitude = '31.2357';
  contactState.mapUrl = 'https://maps.example.test/place';
});

describe('LandingPage (contact blocks use canonical platform settings)', () => {
  it('renders canonical contact details and ignores stale CMS contact_info items', async () => {
    renderPage([
      {
        id: 1,
        block_type: 'contact_info',
        title: 'Contact Information',
        subtitle: 'Reach us any time',
        content: JSON.stringify({
          items: [
            { type: 'email', title: 'Email', value: 'stale@courtzon.com', link: 'mailto:stale@courtzon.com' },
            { type: 'phone', title: 'Phone', value: '+1 123 456 7890', link: 'tel:+11234567890' },
            { type: 'location', title: 'Location', value: 'Old CMS Address', link: '' },
          ],
        }),
      },
    ]);
    expect(await screen.findByText('Contact Information')).toBeTruthy();
    expect(screen.getByText('Reach us any time')).toBeTruthy();
    expect(screen.getByText('support@example.com')).toBeTruthy();
    expect(screen.getByText('+20 100 000 0000')).toBeTruthy();
    expect(screen.getByText('123 Example Street, Cairo')).toBeTruthy();
    expect(screen.queryByText('stale@courtzon.com')).toBeNull();
    expect(screen.queryByText('+1 123 456 7890')).toBeNull();
    expect(screen.queryByText('Old CMS Address')).toBeNull();
  });

  it('renders canonical location details/link and never uses the legacy CMS iframe', async () => {
    renderPage([
      {
        id: 2,
        block_type: 'location_map',
        title: 'Find Us',
        subtitle: null,
        content: JSON.stringify({
          address: '10 CMS Street, Dubai',
          mapEmbedUrl: 'https://maps.google.com/maps?q=dubai&output=embed',
          mapLink: 'https://maps.google.com/?q=dubai',
        }),
      },
    ]);
    expect(await screen.findByText('Find Us')).toBeTruthy();
    expect(screen.getByText('123 Example Street, Cairo')).toBeTruthy();
    expect(screen.getByText(/Coordinates: 30\.0444, 31\.2357/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open map/ }).getAttribute('href')).toBe(
      'https://maps.example.test/place',
    );
    expect(screen.queryByText('10 CMS Street, Dubai')).toBeNull();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('renders blocks in the CMS sort order (reorderable)', async () => {
    renderPage([
      { id: 3, block_type: 'location_map', title: 'Map First', subtitle: null, content: JSON.stringify({ address: 'A' }) },
      { id: 1, block_type: 'contact_info', title: 'Info Second', subtitle: null, content: JSON.stringify({ items: [] }) },
      { id: 2, block_type: 'text', title: 'Text Third', subtitle: null, content: JSON.stringify({ html: '<p>Body</p>' }) },
    ]);
    await screen.findByText('Map First');
    expect(screen.getByText('Info Second')).toBeTruthy();
    expect(screen.getByText('Text Third')).toBeTruthy();
    const headings = Array.from(document.querySelectorAll('h2')).map((h) => h.textContent);
    expect(headings).toEqual(['Map First', 'Info Second', 'Text Third']);
  });

  it('shows "No content yet." when the CMS page has no blocks', async () => {
    renderPage([]);
    expect(await screen.findByText('No content yet.')).toBeTruthy();
  });

  it('arranges contact_info + location_map on the left and the whole form on the right', async () => {
    const { container } = renderPage([
      {
        id: 1,
        block_type: 'contact_info',
        title: 'Contact Information',
        subtitle: null,
        content: JSON.stringify({ items: [] }),
      },
      {
        id: 2,
        block_type: 'location_map',
        title: 'Our Location',
        subtitle: null,
        content: JSON.stringify({ address: 'Old CMS Address' }),
      },
      { id: 3, block_type: 'contact_form', title: 'Send Us a Message', subtitle: null, content: '{}' },
    ]);

    await screen.findByText('Send Us a Message');

    expect(container.querySelectorAll('.cz-landing-cols').length).toBe(1);
    const cols = container.querySelectorAll('.cz-landing-col');
    expect(cols.length).toBe(2);

    expect(cols[0].textContent).toContain('Contact Information');
    expect(cols[0].textContent).toContain('Our Location');
    expect(cols[0].textContent).toContain('support@example.com');
    expect(cols[0].textContent).toContain('123 Example Street, Cairo');
    expect(cols[0].querySelector('iframe')).toBeNull();
    expect(cols[0].querySelector('a[href="https://maps.example.test/place"]')).toBeTruthy();

    expect(cols[1].textContent).toContain('Send Us a Message');
    expect(cols[1].querySelector('form')).toBeTruthy();
    expect(cols[1].querySelector('textarea')).toBeTruthy();
    expect(cols[1].querySelector('button[type="submit"]')).toBeTruthy();
  });

  it('keeps the plain full-width stack when there is no form to pair with', async () => {
    const { container } = renderPage([
      {
        id: 1,
        block_type: 'contact_info',
        title: 'Contact Information',
        subtitle: null,
        content: JSON.stringify({ items: [] }),
      },
    ]);
    await screen.findByText('Contact Information');
    expect(container.querySelector('.cz-landing-cols')).toBeNull();
  });
});
