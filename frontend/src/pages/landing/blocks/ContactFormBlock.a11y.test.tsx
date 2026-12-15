import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../../../components/ui/Toast';
import ContactFormBlock from './ContactFormBlock';
import { useI18nStore } from '../../../i18n';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn() },
}));

function renderContactForm() {
  (api.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
    if (url === '/public/countries') {
      return Promise.resolve({
        data: { data: [{ id: 1, name: 'Egypt', iso_code: 'EG', flag_emoji: '' }] },
      });
    }
    if (url === '/public/contact/options') {
      return Promise.resolve({
        data: {
          data: {
            generalSubjects: [{ value: 'general', label: 'General' }],
            referralSources: [{ value: 'friend', label: 'Friend' }],
            acceptedFileTypesLabel: 'JPEG, PNG or PDF (max 5 files)',
            maxFiles: 5,
          },
        },
      });
    }
    return Promise.resolve({ data: { data: {} } });
  });

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ContactFormBlock title="Send Us a Message" />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function expectExplicitLabel(control: HTMLElement): HTMLLabelElement {
  expect(control.id).toBeTruthy();
  const label = document.querySelector(`label[for="${control.id}"]`);
  expect(label).toBeInstanceOf(HTMLLabelElement);
  return label as HTMLLabelElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  useI18nStore.setState({ locale: 'en', bundle: {}, loading: false });
});

afterEach(() => {
  useI18nStore.setState({ locale: 'en', bundle: {}, loading: false });
});

describe('ContactFormBlock accessibility labels (A11Y6-03)', () => {
  it('gives the three selects, file input, and message explicit label associations and accessible names', async () => {
    renderContactForm();

    const country = screen.getByRole('combobox', { name: 'Country *' }) as HTMLSelectElement;
    const subject = screen.getByRole('combobox', { name: 'Subject *' }) as HTMLSelectElement;
    const referral = screen.getByRole('combobox', { name: 'How did you hear about us? *' }) as HTMLSelectElement;
    const message = screen.getByLabelText('Message *') as HTMLTextAreaElement;
    const attachments = screen.getByLabelText('Attachments (optional)') as HTMLInputElement;

    expect(country).toHaveAccessibleName('Country *');
    expect(subject).toHaveAccessibleName('Subject *');
    expect(referral).toHaveAccessibleName('How did you hear about us? *');
    expect(message).toHaveAccessibleName('Message *');
    expect(attachments).toHaveAccessibleName('Attachments (optional)');
    expect(attachments.type).toBe('file');

    for (const control of [country, subject, referral, message, attachments]) {
      const label = expectExplicitLabel(control);
      expect(label).toBeVisible();
      expect(screen.getByLabelText(label.textContent || '')).toBe(control);
    }
    expect(screen.getAllByRole('combobox')).toHaveLength(3);
  });

  it('keeps localized labels associated with the controls in Arabic', async () => {
    useI18nStore.setState({
      locale: 'ar',
      bundle: {
        'auth.register.country': 'الدولة',
        'landing.contact.subject': 'الموضوع *',
        'landing.contact.referral_source': 'كيف سمعت عنا؟',
        'landing.contact.message': 'الرسالة *',
        'landing.contact.attachments': 'المرفقات (اختياري)',
      },
      loading: false,
    });

    renderContactForm();

    const country = screen.getByRole('combobox', { name: 'الدولة *' }) as HTMLSelectElement;
    const subject = screen.getByRole('combobox', { name: 'الموضوع *' }) as HTMLSelectElement;
    const referral = screen.getByRole('combobox', { name: 'كيف سمعت عنا؟ *' }) as HTMLSelectElement;
    const message = screen.getByLabelText('الرسالة *') as HTMLTextAreaElement;
    const attachments = screen.getByLabelText('المرفقات (اختياري)') as HTMLInputElement;

    expect(country).toHaveAccessibleName('الدولة *');
    expect(subject).toHaveAccessibleName('الموضوع *');
    expect(referral).toHaveAccessibleName('كيف سمعت عنا؟ *');
    expect(message).toHaveAccessibleName('الرسالة *');
    expect(attachments).toHaveAccessibleName('المرفقات (اختياري)');

    for (const control of [country, subject, referral, message, attachments]) {
      expectExplicitLabel(control);
    }
  });

  it('associates validation errors with the selects and textarea', async () => {
    renderContactForm();

    const subject = screen.getByRole('combobox', { name: 'Subject *' }) as HTMLSelectElement;
    const referral = screen.getByRole('combobox', { name: 'How did you hear about us? *' }) as HTMLSelectElement;
    const message = screen.getByLabelText('Message *') as HTMLTextAreaElement;
    const form = screen.getByRole('button', { name: 'Send message' }).closest('form');
    expect(form).toBeTruthy();

    fireEvent.submit(form as HTMLFormElement);

    await waitFor(() => {
      expect(screen.getByText('Subject is required')).toBeInTheDocument();
      expect(subject).toHaveAttribute('aria-invalid', 'true');
      expect(referral).toHaveAttribute('aria-invalid', 'true');
      expect(message).toHaveAttribute('aria-invalid', 'true');
    });

    const subjectError = document.getElementById(subject.getAttribute('aria-describedby') || '');
    const referralError = document.getElementById(referral.getAttribute('aria-describedby') || '');
    const messageError = document.getElementById(message.getAttribute('aria-describedby') || '');
    expect(subjectError?.textContent).toBe('Subject is required');
    expect(referralError?.textContent).toBe('Please select how you heard about us');
    expect(messageError?.textContent).toBe('Message must be at least 10 characters');
    expect(api.post).not.toHaveBeenCalled();
  });
});
