// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearShortcuts,
  createDispatcher,
  groupedShortcuts,
  listShortcuts,
  registerShortcut,
  SEQUENCE_WINDOW_MS,
} from '../src/lib/shortcuts';

afterEach(clearShortcuts);

interface KeyMods {
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

const key = (k: string, mods: KeyMods = {}) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe('shortcut registry', () => {
  it('registers, unregisters and groups by group label in insertion order', () => {
    const a = vi.fn();
    const b = vi.fn();
    const c = vi.fn();
    const unA = registerShortcut({ keys: 't', description: 'Toggle theme', group: 'Appearance', handler: a });
    registerShortcut({ keys: 'g m', description: 'Go to Memory', group: 'Navigation', handler: b });
    registerShortcut({ keys: 'g c', description: 'Go to Chat', group: 'Navigation', handler: c });

    expect(listShortcuts()).toHaveLength(3);
    const groups = groupedShortcuts();
    expect(groups.map((g) => g.group)).toEqual(['Appearance', 'Navigation']);
    expect(groups[1].items.map((i) => i.keys)).toEqual(['g m', 'g c']);

    unA();
    expect(listShortcuts()).toHaveLength(2);
  });
});

describe('shortcut dispatch', () => {
  it('fires single-key shortcuts, but not while a modifier is held', () => {
    const handler = vi.fn();
    registerShortcut({ keys: 't', description: 'Toggle theme', group: 'Appearance', handler });
    const d = createDispatcher();

    expect(d.dispatch(key('t'))).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);

    expect(d.dispatch(key('t', { ctrlKey: true }))).toBe(false);
    expect(d.dispatch(key('t', { metaKey: true }))).toBe(false);
    expect(d.dispatch(key('t', { altKey: true }))).toBe(false);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('treats ⌘ as the cross-platform mod key: meta and ctrl both fire', () => {
    const handler = vi.fn();
    registerShortcut({ keys: '⌘K', description: 'Open command palette', group: 'Actions', handler });
    const d = createDispatcher();

    expect(d.dispatch(key('k', { metaKey: true }))).toBe(true);
    expect(d.dispatch(key('k', { ctrlKey: true }))).toBe(true);
    expect(d.dispatch(key('k'))).toBe(false);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('runs g-sequences inside the window and expires them after 600ms', () => {
    let now = 1000;
    const memory = vi.fn();
    const chat = vi.fn();
    registerShortcut({ keys: 'g m', description: 'Go to Memory', group: 'Navigation', handler: memory });
    registerShortcut({ keys: 'g c', description: 'Go to Chat', group: 'Navigation', handler: chat });
    const d = createDispatcher(() => now);

    // head is swallowed and arms the window
    expect(d.dispatch(key('g'))).toBe(true);
    now += SEQUENCE_WINDOW_MS - 1;
    expect(d.dispatch(key('m'))).toBe(true);
    expect(memory).toHaveBeenCalledTimes(1);
    expect(chat).not.toHaveBeenCalled();

    // window expired → the tail is just an unbound key
    expect(d.dispatch(key('g'))).toBe(true);
    now += SEQUENCE_WINDOW_MS + 1;
    expect(d.dispatch(key('c'))).toBe(false);
    expect(chat).not.toHaveBeenCalled();

    // unknown tail clears the pending head
    expect(d.dispatch(key('g'))).toBe(true);
    expect(d.dispatch(key('x'))).toBe(false);
    expect(d.dispatch(key('m'))).toBe(false);
    expect(memory).toHaveBeenCalledTimes(1);
  });

  it('silences single keys and sequences while a field has focus; ⌘ chords still fire', () => {
    const theme = vi.fn();
    const memory = vi.fn();
    const palette = vi.fn();
    registerShortcut({ keys: 't', description: 'Toggle theme', group: 'Appearance', handler: theme });
    registerShortcut({ keys: 'g m', description: 'Go to Memory', group: 'Navigation', handler: memory });
    registerShortcut({ keys: '⌘K', description: 'Open command palette', group: 'Actions', handler: palette });
    const d = createDispatcher();

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();

    expect(d.dispatch(key('t'))).toBe(false);
    expect(d.dispatch(key('g'))).toBe(false); // head not armed
    expect(d.dispatch(key('m'))).toBe(false);
    expect(theme).not.toHaveBeenCalled();
    expect(memory).not.toHaveBeenCalled();

    expect(d.dispatch(key('k', { metaKey: true }))).toBe(true);
    expect(palette).toHaveBeenCalledTimes(1);

    input.remove();
    document.body.focus?.();
  });

  it('last registration wins for the same keys', () => {
    const first = vi.fn();
    const second = vi.fn();
    registerShortcut({ keys: 't', description: 'First', group: 'A', handler: first });
    registerShortcut({ keys: 't', description: 'Second', group: 'A', handler: second });
    const d = createDispatcher();

    expect(d.dispatch(key('t'))).toBe(true);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});
