import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function readFrontendFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}

describe('Pinch-zoom accessibility (A11Y6-02)', () => {
  it('registers no application-level gesture handlers that preventDefault pinch zoom', () => {
    const main = readFrontendFile('src/main.tsx');
    expect(main).not.toMatch(/gesturestart|gesturechange|gestureend/);
    expect(main).not.toMatch(/preventPinchZoom/);
    expect(main).not.toMatch(/preventDefault\s*\(/);
  });

  it('ships a viewport meta tag that permits user scaling', () => {
    const html = readFrontendFile('index.html');
    const match = html.match(/<meta\s+name=["']viewport["']\s+content=["']([^"']+)["']/i);
    expect(match).toBeTruthy();
    const viewport = match![1];
    expect(viewport).toMatch(/width=device-width/);
    expect(viewport).not.toMatch(/user-scalable\s*=\s*(no|0)/i);
    expect(viewport).not.toMatch(/maximum-scale\s*=\s*(1(?:\.0+)?|0?\.\d+)(?:\s|,|$)/i);
  });

  it('does not suppress pinch zoom through body touch-action rules', () => {
    const css = readFrontendFile('src/index.css');
    const bodyBlocks = Array.from(css.matchAll(/(?:^|\n)\s*body\s*\{([^}]*)\}/g)).map((m) => m[1]);
    expect(bodyBlocks.length).toBeGreaterThan(0);
    for (const block of bodyBlocks) {
      expect(block).not.toMatch(/touch-action\s*:/);
    }
    expect(css).not.toMatch(/touch-action\s*:\s*(?:none|pan-x\s+pan-y)(?:\s|;)/);
  });
});
