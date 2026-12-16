import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fs from 'node:fs';
import path from 'node:path';
import PricingPlansBlock from './PricingPlansBlock';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({
  default: { get: vi.fn() },
}));

const PLANS = [
  {
    id: 1,
    planName: 'Starter',
    priceMonthly: 250,
    priceYearly: 2500,
    features: [
      { featureKey: 'courts', label: 'courts', valueType: 'numeric', value: '2', unit: 'courts', sortOrder: 1 },
    ],
    commissionRates: [{ entity: 'booking', rate: 5, type: 'percentage' }],
    applicableOrgTypes: [10],
  },
  {
    id: 2,
    planName: 'Growth',
    priceMonthly: 500,
    priceYearly: 5000,
    features: [
      { featureKey: 'courts', label: 'courts', valueType: 'numeric', value: '5', unit: 'courts', sortOrder: 1 },
      { featureKey: 'analytics', label: 'Analytics', valueType: 'boolean', value: 'true', unit: null, sortOrder: 2 },
    ],
    commissionRates: [{ entity: 'booking', rate: 3, type: 'percentage' }],
    applicableOrgTypes: [10],
  },
  {
    id: 3,
    planName: 'Elite',
    priceMonthly: 900,
    priceYearly: 9000,
    features: [
      { featureKey: 'courts', label: 'courts', valueType: 'numeric', value: '-1', unit: 'courts', sortOrder: 1 },
    ],
    commissionRates: [{ entity: 'booking', rate: 2, type: 'percentage' }],
    applicableOrgTypes: [10],
  },
];

function renderBlock() {
  return render(
    <MemoryRouter>
      <PricingPlansBlock title="Plans" subtitle="Choose a plan" />
    </MemoryRouter>,
  );
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (channel: number) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

beforeEach(() => {
  vi.clearAllMocks();
  (api.get as ReturnType<typeof vi.fn>).mockResolvedValue({ data: { data: PLANS } });
});

describe('PricingPlansBlock featured card contrast (A11Y6-16)', () => {
  it('renders the middle plan as the featured card while secondary text keeps the muted token hook', async () => {
    renderBlock();

    const featuredBadge = await screen.findByText('Most Popular');
    const featuredCard = featuredBadge.closest('.cz-landing-pricing-featured') as HTMLElement | null;
    expect(featuredCard).toBeTruthy();
    expect(featuredCard!.textContent).toContain('Growth');

    const mutedNodes = Array.from(featuredCard!.querySelectorAll<HTMLElement>('.text-\\[var\\(--color-text-muted\\)\\]'));
    expect(mutedNodes.length).toBeGreaterThanOrEqual(5);
    for (const node of mutedNodes) {
      expect(node.textContent?.trim().length).toBeGreaterThan(0);
    }

    // The featured card is the only card that opts into the scoped token;
    // neighbouring cards retain the standard site-wide muted token.
    expect(document.querySelectorAll('.cz-landing-pricing-featured')).toHaveLength(1);
    expect(featuredCard!.className).toContain('cz-landing-pricing-featured');
    const otherCards = Array.from(document.querySelectorAll('.cz-landing-card--flat'));
    expect(otherCards).toHaveLength(2);
    for (const card of otherCards) {
      expect((card as HTMLElement).className).not.toContain('cz-landing-pricing-featured');
    }
  });

  it('scopes the light-theme muted token override to the featured card and keeps dark mode unchanged', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');

    const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('html.dark {'));
    expect(rootBlock).toMatch(
      /--color-text-muted-featured:\s*color-mix\(in srgb,\s*var\(--color-text\)\s+15%,\s*var\(--color-text-muted\)\);/,
    );

    const darkBlock = css.slice(css.indexOf('html.dark {'), css.indexOf('* {'));
    expect(darkBlock).toMatch(/--color-text-muted-featured:\s*var\(--color-text-muted\);/);

    const featuredRuleStart = css.indexOf('.cz-landing-pricing-featured {');
    expect(featuredRuleStart).toBeGreaterThan(-1);
    const featuredRule = css.slice(featuredRuleStart, css.indexOf('}', featuredRuleStart));
    expect(featuredRule).toMatch(/--color-text-muted:\s*var\(--color-text-muted-featured\);/);
  });

  it('keeps the measured light featured-card muted text contrast >= 4.5:1', () => {
    // Production published palette measured before the fix:
    // text #0D1B2A, muted #64748B, featured background #F2FAF8 (4.48:1).
    // 15% mix toward text yields rgb(87, 103, 124).
    const text = hexToRgb('#0D1B2A');
    const muted = hexToRgb('#64748B');
    const featuredBg = hexToRgb('#F2FAF8');
    const mixed: [number, number, number] = [
      Math.round(text[0] * 0.15 + muted[0] * 0.85),
      Math.round(text[1] * 0.15 + muted[1] * 0.85),
      Math.round(text[2] * 0.15 + muted[2] * 0.85),
    ];

    expect(mixed).toEqual([87, 103, 124]);
    expect(contrast(muted, featuredBg)).toBeLessThan(4.5);
    expect(contrast(mixed, featuredBg)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the dark-theme muted text contrast passing on the dark featured card', () => {
    // Dark palette keeps --color-text-muted unchanged (#CBD5E1 on the dark
    // featured card background measured as ~#142F37).
    expect(contrast(hexToRgb('#CBD5E1'), hexToRgb('#142F37'))).toBeGreaterThanOrEqual(4.5);
  });
});
