import { drawItem } from '../export/render';
import { indexAtPoint } from '../layout/hit';
import type { Rect } from '../layout/grid';
import { movePhoto, swapPhotos } from '../actions';
import { refreshHover } from './dom';
import {
  dropTarget,
  geometry,
  hovered,
  lifted,
  photos,
  pressing,
  previews,
  rects,
  type Photo,
} from '../state';

export const LIFT_MS = 700;
const MOVE_CANCEL_PX = 8;

export interface Live {
  photo: Photo;
  index: number;
  rect: Rect;
  scale: number;
  /** True while this cell is lifted; the pan gesture must ignore events then. */
  lifted: boolean;
  ghost: HTMLCanvasElement | null;
}

let liftEndedAt = 0;
/** True for a moment after a lift ends, so the release isn't mistaken for a tap. */
export const justLifted = () => Date.now() - liftEndedAt < 350;

/**
 * Long-press (700 ms) or grip-press lifts a cell; drag it onto another slot to swap or move.
 * Movement beyond a few pixels before the hold completes cancels, so ordinary drags still reframe.
 */
export function attachLift(node: HTMLElement, live: { current: Live }): () => void {
  let state: 'idle' | 'pressing' | 'lifted' = 'idle';
  let timer = 0;
  let pid = -1;
  let sx = 0;
  let sy = 0;
  let lastX = 0;
  let lastY = 0;

  const targetIndex = (): number => {
    const el = geometry.el;
    if (!el || !geometry.scale) return -1;
    const b = el.getBoundingClientRect();
    return indexAtPoint(
      rects.value,
      (lastX - b.left) / geometry.scale,
      (lastY - b.top) / geometry.scale,
    );
  };

  const finish = (drop: boolean) => {
    clearTimeout(timer);
    pressing.value = null;
    node.style.transform = '';
    if (state === 'lifted') {
      const { photo, index } = live.current;
      const idx = targetIndex();
      live.current.lifted = false;
      lifted.value = null;
      dropTarget.value = -1;
      liftEndedAt = Date.now();
      try {
        node.releasePointerCapture(pid);
      } catch {
        /* already released */
      }
      refreshHover(lastX, lastY, (id) => (hovered.value = id));
      if (drop && idx >= 0 && idx !== index) {
        const list = photos.value;
        const other = list[idx];
        if (other) swapPhotos(photo.id, other.id);
        else movePhoto(photo.id, idx);
      }
    }
    state = 'idle';
  };

  const lift = () => {
    const l = live.current;
    state = 'lifted';
    l.lifted = true;
    lifted.value = l.photo.id;
    pressing.value = null;
    navigator.vibrate?.(10);
    try {
      node.setPointerCapture(pid);
    } catch {
      /* pointer already gone */
    }
    const g = l.ghost;
    const src = previews.get(l.photo.id);
    if (g && src) {
      const ratio = window.devicePixelRatio || 1;
      g.width = Math.round(l.rect.w * l.scale * ratio);
      g.height = Math.round(l.rect.h * l.scale * ratio);
      const ctx = g.getContext('2d');
      if (ctx) {
        drawItem(
          ctx,
          { rects: [{ x: 0, y: 0, w: l.rect.w, h: l.rect.h }] },
          0,
          {
            source: src,
            w: l.photo.w,
            h: l.photo.h,
            rotation: l.photo.rotation,
            placement: l.photo.placement,
          },
          l.scale * ratio,
        );
      }
    }
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('.cell-btn:not(.grip)')) return;
    pid = e.pointerId;
    sx = lastX = e.clientX;
    sy = lastY = e.clientY;
    if (t.closest('.grip')) {
      e.preventDefault();
      lift();
      return;
    }
    state = 'pressing';
    pressing.value = live.current.photo.id;
    timer = window.setTimeout(lift, LIFT_MS);
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== pid) return;
    lastX = e.clientX;
    lastY = e.clientY;
    if (state === 'pressing') {
      if (Math.hypot(lastX - sx, lastY - sy) > MOVE_CANCEL_PX) finish(false);
    } else if (state === 'lifted') {
      node.style.transform = `translate3d(${lastX - sx}px, ${lastY - sy}px, 0) scale(1.04)`;
      const idx = targetIndex();
      const t = idx === live.current.index ? -1 : idx;
      if (dropTarget.value !== t) dropTarget.value = t;
    }
  };

  const onUp = (e: PointerEvent) => {
    if (e.pointerId === pid && state !== 'idle') finish(true);
  };
  const onCancel = (e: PointerEvent) => {
    if (e.pointerId === pid && state !== 'idle') finish(false);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && state === 'lifted') finish(false);
  };

  node.addEventListener('pointerdown', onDown);
  node.addEventListener('pointermove', onMove);
  node.addEventListener('pointerup', onUp);
  node.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey);
  return () => {
    finish(false);
    node.removeEventListener('pointerdown', onDown);
    node.removeEventListener('pointermove', onMove);
    node.removeEventListener('pointerup', onUp);
    node.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey);
  };
}
