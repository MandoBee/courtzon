import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../../services/api';
import { useTranslation } from '../../../i18n';
import { useToast } from '../../../components/ui/Toast';
import { Can } from '../../../permissions/Can';
import { useCan } from '../../../hooks/useCan';
import {
  EMPTY_PLATFORM_CONTACT,
  usePlatformContactStore,
  type PlatformContactData,
} from '../../../store/platform-contact.store';
import {
  validatePlatformContactForm,
  type PlatformContactErrors,
  type PlatformContactFormValues,
} from '../../../utils/platformContactValidation';

const EMPTY_FORM: PlatformContactFormValues = { ...EMPTY_PLATFORM_CONTACT };

function formFromData(data: PlatformContactData): PlatformContactFormValues {
  return {
    supportEmail: data.supportEmail ?? '',
    supportPhone: data.supportPhone ?? '',
    address: data.address ?? '',
    latitude: data.latitude ?? '',
    longitude: data.longitude ?? '',
    mapUrl: data.mapUrl ?? '',
  };
}

export default function PlatformContactPage() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { can } = useCan();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<PlatformContactFormValues>(EMPTY_FORM);
  const [errors, setErrors] = useState<PlatformContactErrors>({});

  const { data, isLoading, isError, refetch } = useQuery<PlatformContactData>({
    queryKey: ['platform-contact'],
    queryFn: () => api.get('/admin/platform-contact').then((r) => r.data.data as PlatformContactData),
    enabled: can('platform-contact.view'),
    retry: false,
  });

  useEffect(() => {
    if (data) setForm(formFromData(data));
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: (payload: PlatformContactFormValues) =>
      api.put('/admin/platform-contact', payload).then((r) => r.data.data as PlatformContactData),
    onSuccess: (updated) => {
      if (updated) setForm(formFromData(updated));
      void queryClient.invalidateQueries({ queryKey: ['platform-contact'] });
      void usePlatformContactStore.getState().fetch();
      showToast(t('admin.platform_contact.saved'));
    },
    onError: (error: any) => {
      showToast(
        error?.response?.data?.message || t('admin.platform_contact.save_error'),
        'error',
      );
    },
  });

  const setField = (field: keyof PlatformContactFormValues, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (saveMutation.isPending) return;
    const nextErrors = validatePlatformContactForm(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    saveMutation.mutate({
      supportEmail: form.supportEmail.trim(),
      supportPhone: form.supportPhone.trim(),
      address: form.address.trim(),
      latitude: form.latitude.trim(),
      longitude: form.longitude.trim(),
      mapUrl: form.mapUrl.trim(),
    });
  };

  const inputClass =
    'w-full px-3 py-2 text-sm bg-[var(--color-bg)] border border-[var(--color-border)] rounded-xl text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/30 disabled:opacity-60';

  const renderError = (field: keyof PlatformContactFormValues) =>
    errors[field] ? (
      <p role="alert" className="mt-1 text-xs text-red-600">
        {t(errors[field]!)}
      </p>
    ) : null;

  if (!can('platform-contact.view')) {
    return (
      <div
        role="alert"
        className="bg-[var(--color-surface)] border border-red-300 rounded-xl p-6 text-sm text-red-600"
      >
        {t('admin.platform_contact.permission_denied')}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--color-text)]">
          {t('admin.platform_contact.title')}
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          {t('admin.platform_contact.subtitle')}
        </p>
      </div>

      {isLoading && (
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-6 text-sm text-[var(--color-text-muted)]">
          {t('admin.platform_contact.loading')}
        </div>
      )}

      {isError && (
        <div
          role="alert"
          className="bg-[var(--color-surface)] border border-red-300 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <p className="text-sm text-red-600">{t('admin.platform_contact.load_error')}</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="px-4 py-2 text-sm font-medium rounded-xl border border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-bg)]"
          >
            {t('admin.platform_contact.retry')}
          </button>
        </div>
      )}

      {!isLoading && !isError && !can('platform-contact.edit') && (
        <div
          role="status"
          className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 text-sm text-[var(--color-text-muted)]"
        >
          {t('admin.platform_contact.read_only')}
        </div>
      )}

      {!isLoading && !isError && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <Can permission="platform-contact.edit">
            <Can permission="platform-contact.edit.support-email">
              <div>
                <label htmlFor="platform-contact-support-email" className="block text-sm font-medium text-[var(--color-text)] mb-1">
                  {t('admin.platform_contact.support_email')}
                </label>
                <input
                  id="platform-contact-support-email"
                  name="supportEmail"
                  type="email"
                  autoComplete="email"
                  value={form.supportEmail}
                  onChange={(e) => setField('supportEmail', e.target.value)}
                  disabled={saveMutation.isPending}
                  aria-invalid={Boolean(errors.supportEmail)}
                  className={inputClass}
                />
                {renderError('supportEmail')}
              </div>
            </Can>
          </Can>

          <Can permission="platform-contact.edit">
            <Can permission="platform-contact.edit.phone">
              <div>
                <label htmlFor="platform-contact-support-phone" className="block text-sm font-medium text-[var(--color-text)] mb-1">
                  {t('admin.platform_contact.support_phone')}
                </label>
                <input
                  id="platform-contact-support-phone"
                  name="supportPhone"
                  type="tel"
                  autoComplete="tel"
                  value={form.supportPhone}
                  onChange={(e) => setField('supportPhone', e.target.value)}
                  disabled={saveMutation.isPending}
                  aria-invalid={Boolean(errors.supportPhone)}
                  className={inputClass}
                />
                {renderError('supportPhone')}
              </div>
            </Can>
          </Can>

          <Can permission="platform-contact.edit">
            <Can permission="platform-contact.edit.address">
              <div>
                <label htmlFor="platform-contact-address" className="block text-sm font-medium text-[var(--color-text)] mb-1">
                  {t('admin.platform_contact.address')}
                </label>
                <textarea
                  id="platform-contact-address"
                  name="address"
                  rows={3}
                  value={form.address}
                  onChange={(e) => setField('address', e.target.value)}
                  disabled={saveMutation.isPending}
                  aria-invalid={Boolean(errors.address)}
                  className={inputClass}
                />
                {renderError('address')}
              </div>
            </Can>
          </Can>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Can permission="platform-contact.edit">
              <Can permission="platform-contact.edit.latitude">
                <div>
                  <label htmlFor="platform-contact-latitude" className="block text-sm font-medium text-[var(--color-text)] mb-1">
                    {t('admin.platform_contact.latitude')}
                  </label>
                  <input
                    id="platform-contact-latitude"
                    name="latitude"
                    type="text"
                    inputMode="decimal"
                    value={form.latitude}
                    onChange={(e) => setField('latitude', e.target.value)}
                    disabled={saveMutation.isPending}
                    aria-invalid={Boolean(errors.latitude)}
                    className={inputClass}
                  />
                  {renderError('latitude')}
                </div>
              </Can>
            </Can>

            <Can permission="platform-contact.edit">
              <Can permission="platform-contact.edit.longitude">
                <div>
                  <label htmlFor="platform-contact-longitude" className="block text-sm font-medium text-[var(--color-text)] mb-1">
                    {t('admin.platform_contact.longitude')}
                  </label>
                  <input
                    id="platform-contact-longitude"
                    name="longitude"
                    type="text"
                    inputMode="decimal"
                    value={form.longitude}
                    onChange={(e) => setField('longitude', e.target.value)}
                    disabled={saveMutation.isPending}
                    aria-invalid={Boolean(errors.longitude)}
                    className={inputClass}
                  />
                  {renderError('longitude')}
                </div>
              </Can>
            </Can>
          </div>

          <Can permission="platform-contact.edit">
            <Can permission="platform-contact.edit.map-url">
              <div>
                <label htmlFor="platform-contact-map-url" className="block text-sm font-medium text-[var(--color-text)] mb-1">
                  {t('admin.platform_contact.map_url')}
                </label>
                <input
                  id="platform-contact-map-url"
                  name="mapUrl"
                  type="url"
                  value={form.mapUrl}
                  onChange={(e) => setField('mapUrl', e.target.value)}
                  disabled={saveMutation.isPending}
                  aria-invalid={Boolean(errors.mapUrl)}
                  placeholder={t('admin.platform_contact.map_url_placeholder')}
                  className={inputClass}
                />
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  {t('admin.platform_contact.map_url_help')}
                </p>
                {renderError('mapUrl')}
              </div>
            </Can>
          </Can>

          <div className="pt-2">
            <Can permission="platform-contact.edit">
              <button
                type="submit"
                disabled={saveMutation.isPending}
                className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold rounded-xl bg-[var(--color-primary)] text-white hover:opacity-90 disabled:opacity-60"
              >
                {saveMutation.isPending
                  ? t('admin.platform_contact.saving')
                  : t('admin.platform_contact.save')}
              </button>
            </Can>
          </div>
        </form>
      )}
    </div>
  );
}
