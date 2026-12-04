import { afterEach, expect, it, vi } from 'vitest';
import { windowTitlebar } from './window-titlebar';

afterEach(() => vi.unstubAllGlobals());

it('keeps window controls usable through nested modal dialogs and restores them on close', () => {
  let sync!: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: () => void) {
        sync = callback;
      }
      observe() {}
      disconnect = disconnect;
    }
  );
  let dialogs: object[] = [];
  let open = false;
  const parent = () => {
    const container = {
      append: vi.fn(() => {
        node.parentElement = container;
      }),
    };
    return container;
  };
  const home = {
    parentElement: null as object | null,
    after: vi.fn(),
    remove: vi.fn(),
  };
  const document = {
    body: {},
    createComment: () => home,
    querySelectorAll: () => dialogs,
  };
  const node = {
    ownerDocument: document,
    parentElement: null as object | null,
    before: vi.fn(),
    matches: () => open,
    showPopover: vi.fn(() => {
      open = true;
    }),
    hidePopover: vi.fn(() => {
      open = false;
    }),
  };
  const workspace = parent(),
    settings = parent(),
    confirmation = parent();
  home.parentElement = workspace;
  node.parentElement = workspace;
  const action = windowTitlebar(node as unknown as HTMLElement);
  expect(node.showPopover).toHaveBeenCalledOnce();
  dialogs = [settings];
  sync();
  expect(node.parentElement).toBe(settings);
  dialogs.push(confirmation);
  sync();
  expect(node.parentElement).toBe(confirmation);
  dialogs.pop();
  sync();
  expect(node.parentElement).toBe(settings);
  dialogs = [];
  sync();
  expect(node.parentElement).toBe(workspace);
  expect(open).toBe(true);
  action.destroy();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(open).toBe(false);
  expect(home.after).toHaveBeenCalledWith(node);
});
