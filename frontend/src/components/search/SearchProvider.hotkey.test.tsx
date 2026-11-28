import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { useGlobalSearch, useSearchStore } from './SearchProvider';

function HookProbe() {
  useGlobalSearch();
  return null;
}

function pressKey(key: string, ctrlKey = false) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, metaKey: ctrlKey, bubbles: true }));
  });
}

describe('useGlobalSearch keyboard trigger', () => {
  beforeEach(() => {
    useSearchStore.setState({ isOpen: false, query: '' });
  });

  afterEach(() => {
    useSearchStore.setState({ isOpen: false, query: '' });
  });

  it('opens the palette on Ctrl+K and toggles it closed on a second press', () => {
    render(<HookProbe />);
    pressKey('k', true);
    expect(useSearchStore.getState().isOpen).toBe(true);
    pressKey('k', true);
    expect(useSearchStore.getState().isOpen).toBe(false);
  });

  it('closes the open palette on Escape', () => {
    useSearchStore.setState({ isOpen: true });
    render(<HookProbe />);
    pressKey('Escape');
    expect(useSearchStore.getState().isOpen).toBe(false);
  });
});
