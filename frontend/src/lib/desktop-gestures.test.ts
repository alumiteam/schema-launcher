import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
import { beforeAll, expect, it, vi } from 'vitest';
import { desktopColumnWidth } from './instance-desktop-layout';

let createHarness: (env: Record<string, unknown>) => any;
beforeAll(async () => {
  const component = await readFile(
    new URL('./InstanceDesktop.svelte', import.meta.url),
    'utf8'
  );
  const source = component.slice(
    component.indexOf('  function capturePointer('),
    component.indexOf('  function handleStripWheel(')
  );
  const { code } = await transform(
    `export function createHarness(env) {
    let { stripElement, columnOrder, columnFloors, columnWidths, desktopColumnWidth, arranging, overviewMode = false } = env;
    let capturedPointer = null, dragRow = null, panelStartScroll = 0, activePanelDrag = null, activeResizeCol = null;
    let dragStartX = 0, dragStartY = 0, resizeStartWidth = 0, dragStartScroll = 0, activePanRow = null, isDraggingStrip = false;
    let focusedColumn, savedColumnOrder, panelStartScrollTop = 0, layoutMode = 'flow';
    const tick = async () => {}, saveLayoutPrefs = () => {}, captureColumnRects = () => new Map(), playFlipAnimation = () => {}, moveToFloor = async () => {};
    ${source}
    return { startPanelHeaderDrag, movePanelHeaderDrag, stopPanelHeaderDrag, cancelDesktopInteraction, getColumnTransform,
      startColumnResize, moveColumnResize, stopColumnResize,
      get state() { return { activePanelDrag, activeResizeCol, capturedPointer, savedColumnOrder }; } };
  }`,
    { loader: 'ts', format: 'esm' }
  );
  ({ createHarness } = await import(
    /* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  ));
});

function fixture(overviewMode = false, arranging = true) {
  vi.stubGlobal('Element', class {});
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  vi.stubGlobal('document', { elementFromPoint: () => null });
  vi.stubGlobal('getComputedStyle', () => ({ columnGap: '14px' }));
  const panels = ['library', 'inspector', 'resources'].map((id, index) => ({
    id,
    getAnimations: () => [],
    getBoundingClientRect: () => ({
      left: index * 614,
      top: 0,
      width: 600,
      height: 500,
    }),
  }));
  const row = { scrollLeft: 0 };
  let captured = false;
  const handle = {
    closest: (selector: string) =>
      selector === '.workspace-strip' ? row : panels[0],
    setPointerCapture: () => {
      captured = true;
    },
    hasPointerCapture: () => captured,
    releasePointerCapture: vi.fn(() => {
      captured = false;
      harness.cancelDesktopInteraction();
    }),
  };
  const widths = { library: 540, inspector: 334, resources: 360 };
  const harness = createHarness({
    stripElement: {
      querySelector: (selector: string) =>
        panels.find((p) => selector.includes(`"${p.id}"`)),
    },
    columnOrder: panels.map((p) => p.id),
    columnFloors: { library: 0, inspector: 0, resources: 0 },
    columnWidths: widths,
    desktopColumnWidth,
    overviewMode,
    arranging,
  });
  const event = (x = 0, buttons = 1) => ({
    button: 0,
    buttons,
    clientX: x,
    clientY: 0,
    pointerId: 1,
    target: null,
    currentTarget: handle,
    preventDefault() {},
    stopPropagation() {},
  });
  return { harness, event, widths, handle, row };
}

it('locks the workspace during play and ignores a second pointer during arrangement', () => {
  const locked = fixture(false, false);
  locked.harness.startPanelHeaderDrag(locked.event(), 'library');
  locked.harness.startColumnResize(locked.event(), 'library');
  expect(locked.harness.state.capturedPointer).toBeNull();
  const { harness, event } = fixture();
  harness.startPanelHeaderDrag(event(), 'library');
  const other = { ...event(720), pointerId: 2 };
  harness.movePanelHeaderDrag(other);
  harness.stopPanelHeaderDrag(other);
  expect(harness.state.activePanelDrag.targetIdx).toBe(0);
  vi.stubGlobal('document', { elementFromPoint: () => ({ closest: () => ({ dataset: { floorTarget: '2' } }) }) });
  harness.movePanelHeaderDrag(event(40));
  expect(harness.state.activePanelDrag.targetFloor).toBe(2);
});

it('clears a drag and pointer capture when focus or capture is lost', () => {
  const { harness, event, handle } = fixture();
  harness.startPanelHeaderDrag(event(), 'library');
  harness.movePanelHeaderDrag(event(700));
  expect(harness.state.activePanelDrag.targetIdx).toBe(1);
  harness.cancelDesktopInteraction();
  expect(harness.state.activePanelDrag).toBeNull();
  expect(harness.state.capturedPointer).toBeNull();
  expect(handle.releasePointerCapture).toHaveBeenCalledOnce();
  expect(harness.getColumnTransform('library', 0)).toBeUndefined();
});

it('commits the drop once even when releasing capture synchronously dispatches capture loss', async () => {
  const { harness, event } = fixture();
  harness.startPanelHeaderDrag(event(), 'library');
  harness.movePanelHeaderDrag(event(700));
  await harness.stopPanelHeaderDrag(event(700, 0));
  expect(harness.state.savedColumnOrder).toEqual([
    'inspector',
    'library',
    'resources',
  ]);
  expect(harness.state.activePanelDrag).toBeNull();
});

it('stops a stale drag when mouse release was missed and avoids flow transforms in overview', () => {
  const { harness, event } = fixture(true);
  harness.startPanelHeaderDrag(event(), 'library');
  expect(harness.getColumnTransform('library', 0)).toBeUndefined();
  harness.movePanelHeaderDrag(event(20, 0));
  expect(harness.state.activePanelDrag).toBeNull();
});

it('resizes from the visible width instead of jumping to the saved width', () => {
  const { harness, event, widths } = fixture();
  harness.startColumnResize(event(), 'library');
  harness.moveColumnResize(event(20));
  expect(widths.library).toBe(620);
  harness.stopColumnResize(event(20, 0));
  expect(harness.state.activeResizeCol).toBeNull();
});
