import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(__dirname, 'CmsPage.tsx'), 'utf8').replace(/\r\n/g, '\n');

describe('CmsPage default examples for platform contact blocks', () => {
  it('uses empty contact items and an empty address instead of fake platform contact values', () => {
    expect(source).toContain("case 'contact_info': return JSON.stringify({ items: [] }, null, 2);");
    expect(source).toContain("case 'location_map': return JSON.stringify({\n        address: '',");
    expect(source).not.toContain('support@courtzon.com');
    expect(source).not.toContain('+1 123 456 7890');
    expect(source).not.toContain('123 Main St, City, Country');
  });

  it('preserves unrelated CMS block defaults', () => {
    expect(source).toContain("case 'hero':");
    expect(source).toContain("case 'contact_form': return '{}';");
    expect(source).toContain("case 'pricing': return '{}';");
  });
});
