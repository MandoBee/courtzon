import type { ComponentType, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AcademyGroupsPage from './AcademyGroupsPage';
import AcademyEnrollmentsPage from './AcademyEnrollmentsPage';
import AcademyAttendancePage from './AcademyAttendancePage';
import AcademySchedulesPage from './AcademySchedulesPage';

/**
 * CZ-LIVE-07 regression: Academy filter/selector dropdowns must never send
 * limit=200 / limit=500. They use the shared paged loader with limit=100.
 */
const mocks = vi.hoisted(() => ({
  getPrograms: vi.fn(),
  getGroups: vi.fn(),
  getEnrollments: vi.fn(),
  getSessions: vi.fn(),
  getAttendanceList: vi.fn(),
  getSchedules: vi.fn(),
  getScheduleSessions: vi.fn(),
  getStatus: vi.fn(),
  apiGet: vi.fn(),
  showToast: vi.fn(),
  noop: vi.fn(),
}));

vi.mock('../../../services/academy', () => ({
  academyApi: {
    getPrograms: (...args: unknown[]) => mocks.getPrograms(...args),
    getGroups: (...args: unknown[]) => mocks.getGroups(...args),
    getEnrollments: (...args: unknown[]) => mocks.getEnrollments(...args),
    getSessions: (...args: unknown[]) => mocks.getSessions(...args),
    getAttendanceList: (...args: unknown[]) => mocks.getAttendanceList(...args),
    getSchedules: (...args: unknown[]) => mocks.getSchedules(...args),
    getScheduleSessions: (...args: unknown[]) => mocks.getScheduleSessions(...args),
    createGroup: mocks.noop,
    updateGroup: mocks.noop,
    assignCoach: mocks.noop,
    setCompensation: mocks.noop,
    archiveGroup: mocks.noop,
    createEnrollment: mocks.noop,
    cancelEnrollment: mocks.noop,
    confirmEnrollment: mocks.noop,
    completeEnrollment: mocks.noop,
    moveEnrollment: mocks.noop,
    refundEnrollment: mocks.noop,
    recordAttendance: mocks.noop,
    updateAttendance: mocks.noop,
    createSchedule: mocks.noop,
    updateSchedule: mocks.noop,
    previewScheduleChange: mocks.noop,
    regenerateSchedule: mocks.noop,
    resyncSchedule: mocks.noop,
    setScheduleStatus: mocks.noop,
    resolveSession: mocks.noop,
  },
  academyCapacityApi: {
    getStatus: (...args: unknown[]) => mocks.getStatus(...args),
    promote: mocks.noop,
    replace: mocks.noop,
  },
}));

vi.mock('../../../services/api', () => ({
  default: { get: (...args: unknown[]) => mocks.apiGet(...args) },
}));

vi.mock('../../../i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../components/ui/Toast', () => ({
  useToast: () => ({ showToast: mocks.showToast }),
}));

vi.mock('../../../permissions/Can', () => ({
  Can: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('../../../components/ui/Skeleton', () => ({
  SkeletonRow: () => <div data-testid="skeleton" />,
}));

vi.mock('../../../components/ui/Pagination', () => ({
  Pagination: () => <div data-testid="pagination" />,
}));

vi.mock('../../../components/ui/Modal', () => ({
  Modal: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

function pageResult<T>(data: T[], total = data.length) {
  return { data, total, page: 1, limit: 100 };
}

function renderPage(Page: ComponentType) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Page />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  Object.values(mocks).forEach((fn) => fn.mockReset());
  mocks.getPrograms.mockResolvedValue(pageResult([{ id: 1, name: 'Program 1' }]));
  mocks.getGroups.mockResolvedValue(pageResult([{ id: 2, name: 'Group 1' }]));
  mocks.getEnrollments.mockResolvedValue(pageResult([]));
  mocks.getSessions.mockResolvedValue(pageResult([{ id: 3, name: 'Session 1' }]));
  mocks.getAttendanceList.mockResolvedValue(pageResult([]));
  mocks.getSchedules.mockResolvedValue(pageResult([]));
  mocks.getStatus.mockResolvedValue({ data: { data: null } });
  mocks.apiGet.mockResolvedValue({ data: { data: [] } });
});

describe('CZ-LIVE-07 Academy filter pagination', () => {
  it('loads the program filter on Groups with limit=100', async () => {
    renderPage(AcademyGroupsPage);

    await waitFor(() => expect(mocks.getPrograms).toHaveBeenCalledWith({ page: 1, limit: 100 }));
    expect(mocks.getPrograms).toHaveBeenCalledTimes(1);
    expect(mocks.getPrograms).not.toHaveBeenCalledWith(expect.objectContaining({ limit: 200 }));
  });

  it('loads program and group filters on Enrollments with limit=100', async () => {
    renderPage(AcademyEnrollmentsPage);

    await waitFor(() => expect(mocks.getPrograms).toHaveBeenCalledWith({ page: 1, limit: 100 }));
    expect(mocks.getGroups).toHaveBeenCalledWith({ page: 1, limit: 100 });
    expect(mocks.getPrograms).not.toHaveBeenCalledWith(expect.objectContaining({ limit: 200 }));
    expect(mocks.getGroups).not.toHaveBeenCalledWith(expect.objectContaining({ limit: 200 }));
  });

  it('loads the session filter on Attendance with limit=100', async () => {
    renderPage(AcademyAttendancePage);

    await waitFor(() => expect(mocks.getSessions).toHaveBeenCalledWith({ page: 1, limit: 100 }));
    expect(mocks.getSessions).toHaveBeenCalledTimes(1);
    expect(mocks.getSessions).not.toHaveBeenCalledWith(expect.objectContaining({ limit: 200 }));
  });

  it('loads the group selector on Schedules with limit=100', async () => {
    renderPage(AcademySchedulesPage);

    await waitFor(() => expect(mocks.getGroups).toHaveBeenCalledWith({ page: 1, limit: 100 }));
    expect(mocks.getGroups).toHaveBeenCalledTimes(1);
    expect(mocks.getGroups).not.toHaveBeenCalledWith(expect.objectContaining({ limit: 500 }));
  });

  it('renders the populated program options returned by the paged loader', async () => {
    renderPage(AcademyGroupsPage);

    await waitFor(() => expect(mocks.getPrograms).toHaveBeenCalledWith({ page: 1, limit: 100 }));
    await waitFor(() => expect(document.body.textContent).toContain('Program 1'));
  });
});
