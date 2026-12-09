import { useEffect, useRef, useState } from 'preact/hooks';
import { useSignal, useSignalEffect } from '@preact/signals';
import { DragGesture, PinchGesture } from '@use-gesture/vanilla';
import {
  photos,
  previews,
  previewTick,
  sheet,
  rects,
  grid,
  marginIn,
  gutterIn,
  borderColor,
  cutMarks,
  selected,
  hovered,
  lifted,
  pressing,
  dropTarget,
  geometry,
  photoSize,
  type Photo,
} from '../state';
import { beginEdit, editPhoto, patchPhoto, pickPhotos, removePhoto, rotatePhoto } from '../actions';
import { renderSheet, type RenderInput } from '../export/render';
import { clampPlacement, computeDraw } from '../layout/fit';
import { effectiveDpi, levelFor } from '../quality/dpi';
import type { Rect } from '../layout/grid';
import { attachLift, justLifted, type Live } from './lift';

export function dpiOf(p: Photo, r: Rect): number {
  const s = photoSize(p);
  const d = computeDraw(p.placement, s.w, s.h, r.w, r.h);
  return effectiveDpi(d.sw, d.sh, d.dw, d.dh);
}

function Cell({
  photo,
  index,
  rect,
  scale,
}: {
  photo: Photo;
  index: number;
  rect: Rect;
  scale: number;
}) {
  const el = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLCanvasElement>(null);
  const live = useRef<Live>({ photo, index, rect, scale, lifted: false, ghost: null });
  live.current.photo = photo;
  live.current.index = index;
  live.current.rect = rect;
  live.current.scale = scale;
  live.current.ghost = ghost.current;

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const detachLift = attachLift(node, live);
    const apply = (patch: Partial<Photo['placement']>) => {
      const { photo: p, rect: r } = live.current;
      if (p.placement.mode === 'fit') return;
      const s = photoSize(p);
      patchPhoto(p.id, {
        placement: clampPlacement({ ...p.placement, ...patch }, s.w, s.h, r.w, r.h),
      });
    };
    let recorded = false; // one undo step per gesture
    const startEdit = () => {
      if (!recorded) {
        beginEdit();
        recorded = true;
      }
    };
    const drag = new DragGesture(
      node,
      ({ delta: [dx = 0, dy = 0], tap, last, event, cancel }) => {
        const l = live.current;
        if (l.lifted) return;
        if ((event.target as HTMLElement | null)?.closest('.cell-btn')) return cancel();
        if (tap) {
          if (justLifted()) return;
          selected.value = selected.value === l.photo.id ? null : l.photo.id;
          return;
        }
        const s = photoSize(l.photo);
        const d = computeDraw(l.photo.placement, s.w, s.h, l.rect.w, l.rect.h);
        if (l.photo.placement.mode === 'fill' && (dx || dy)) startEdit();
        apply({
          cx: l.photo.placement.cx - (dx / (l.rect.w * l.scale)) * (d.sw / s.w),
          cy: l.photo.placement.cy - (dy / (l.rect.h * l.scale)) * (d.sh / s.h),
        });
        if (last) recorded = false;
      },
      { filterTaps: true, pointer: { touch: true } },
    );
    const pinch = new PinchGesture(
      node,
      ({ offset: [z = 1], last }) => {
        if (live.current.lifted) return;
        startEdit();
        apply({ zoom: z });
        if (last) recorded = false;
      },
      { scaleBounds: { min: 1, max: 8 }, from: () => [live.current.photo.placement.zoom, 0] },
    );
    let lastWheel = 0;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (Date.now() - lastWheel > 600) beginEdit();
      lastWheel = Date.now();
      apply({ zoom: live.current.photo.placement.zoom * Math.exp(-e.deltaY * 0.002) });
    };
    node.addEventListener('wheel', wheel, { passive: false });
    const enter = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') hovered.value = live.current.photo.id;
    };
    const leave = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && hovered.value === live.current.photo.id)
        hovered.value = null;
    };
    node.addEventListener('pointerenter', enter);
    node.addEventListener('pointermove', enter);
    node.addEventListener('pointerleave', leave);
    return () => {
      node.removeEventListener('pointerenter', enter);
      node.removeEventListener('pointermove', enter);
      node.removeEventListener('pointerleave', leave);
      detachLift();
      drag.destroy();
      pinch.destroy();
      node.removeEventListener('wheel', wheel);
    };
  }, []);

  const dpi = dpiOf(photo, rect);
  const level = levelFor(dpi);
  const cls = [
    'cell',
    selected.value === photo.id && 'selected',
    hovered.value === photo.id && 'hovered',
    pressing.value === photo.id && 'pressing',
    lifted.value === photo.id && 'lifted',
    dropTarget.value === index && 'drop-target',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      ref={el}
      data-gesture="capture"
      data-photo-id={photo.id}
      class={cls}
      style={{
        left: `${rect.x * scale}px`,
        top: `${rect.y * scale}px`,
        width: `${rect.w * scale}px`,
        height: `${rect.h * scale}px`,
      }}
    >
      <canvas ref={ghost} class="ghost" />
      <button class="cell-btn grip" aria-label="Move photo" tabIndex={-1}>
        ⠿
      </button>
      <button
        class="cell-btn remove"
        aria-label="Remove photo"
        onClick={() => removePhoto(photo.id)}
      >
        ×
      </button>
      <button
        class="cell-btn fit"
        aria-label={
          photo.placement.mode === 'fill' ? 'Fit photo inside slot' : 'Fill slot with photo'
        }
        onClick={() =>
          editPhoto(photo.id, {
            placement: {
              ...photo.placement,
              mode: photo.placement.mode === 'fill' ? 'fit' : 'fill',
            },
          })
        }
      >
        {photo.placement.mode === 'fill' ? '\u2921' : '\u2922'}
      </button>
      <button
        class="cell-btn rotate"
        aria-label="Rotate photo"
        onClick={() => rotatePhoto(photo.id)}
      >
        ↻
      </button>
      {level !== 'ok' && (
        <span class={`badge ${level}`}>
          {level === 'low' ? '⚠ Low res' : 'Soft'} · {Math.round(dpi)} dpi
        </span>
      )}
    </div>
  );
}

export function Preview() {
  const box = useRef<HTMLDivElement>(null);
  const sheetEl = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useSignal({ w: 0, h: 0 });
  // Plain state drives the layout render; the signal drives the canvas effect.
  const [box2, setBox2] = useState({ w: 0, h: 0 });
  const raf = useRef(0);
  const pending = useRef<(() => void) | null>(null);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const ro = new ResizeObserver(() => {
      const next = { w: node.clientWidth, h: node.clientHeight };
      size.value = next;
      setBox2(next);
    });
    ro.observe(node);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf.current);
    };
  }, []);

  const s = sheet.value;
  const scale = Math.min(box2.w / s.w, box2.h / s.h) || 0; // css px per inch
  geometry.el = sheetEl.current;
  geometry.scale = scale;

  // Redraws are coalesced to one per animation frame: pans fire up to 120 times a second.
  useSignalEffect(() => {
    const sh = sheet.value;
    const sz = size.value;
    const rs = rects.value;
    const g = grid.value;
    const margin = marginIn.value;
    const gutter = gutterIn.value;
    const color = borderColor.value;
    const marks = cutMarks.value;
    const list = photos.value;
    const lid = lifted.value;
    void previewTick.value; // subscribe: redraw when a preview arrives
    const sc = Math.min(sz.w / sh.w, sz.h / sh.h);
    if (!canvas.current || !sc) return;
    pending.current = () => {
      const c = canvas.current;
      const ctx = c?.getContext('2d');
      if (!c || !ctx) return;
      const ratio = window.devicePixelRatio || 1;
      const w = Math.round(sh.w * sc * ratio);
      const h = Math.round(sh.h * sc * ratio);
      if (c.width !== w) c.width = w; // assigning size clears the canvas, so only when it changed
      if (c.height !== h) c.height = h;
      const input: RenderInput = {
        sheet: sh,
        rects: rs,
        rows: g.rows,
        cols: g.cols,
        margin,
        gutter,
        color,
        cutMarks: marks,
        items: list.map((p) => {
          const source = previews.get(p.id);
          return source
            ? {
                source,
                w: p.w,
                h: p.h,
                rotation: p.rotation,
                placement: p.placement,
                hidden: p.id === lid,
              }
            : null;
        }),
      };
      renderSheet(ctx, input, sc * ratio);
    };
    if (!raf.current) {
      raf.current = requestAnimationFrame(() => {
        raf.current = 0;
        pending.current?.();
      });
    }
  });

  const cells = rects.value;
  const empty = cells.slice(photos.value.length);
  return (
    <div ref={box} class="preview">
      <div
        ref={sheetEl}
        class="sheet"
        style={{ width: `${s.w * scale}px`, height: `${s.h * scale}px` }}
      >
        <canvas ref={canvas} style={{ width: '100%', height: '100%' }} />
        {photos.value.map((p, i) => {
          const r = cells[i];
          return r ? <Cell key={p.id} photo={p} index={i} rect={r} scale={scale} /> : null;
        })}
        {empty.map((r, k) => (
          <button
            key={`empty-${k}`}
            class="slot-empty"
            aria-label="Add photos"
            onClick={pickPhotos}
            style={{
              left: `${r.x * scale}px`,
              top: `${r.y * scale}px`,
              width: `${r.w * scale}px`,
              height: `${r.h * scale}px`,
            }}
          >
            +
          </button>
        ))}
      </div>
    </div>
  );
}
