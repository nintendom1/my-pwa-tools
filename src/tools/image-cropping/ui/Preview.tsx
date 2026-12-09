import { useEffect, useRef, useState } from 'preact/hooks';
import { useSignal, useSignalEffect } from '@preact/signals';
import { DragGesture, PinchGesture } from '@use-gesture/vanilla';
import {
  photos,
  previews,
  sheet,
  rects,
  grid,
  marginIn,
  gutterIn,
  borderColor,
  cutMarks,
  selected,
  updatePhoto,
  swapPhotos,
  type Photo,
} from '../state';
import { renderSheet } from '../export/render';
import { clampPlacement, computeDraw } from '../layout/fit';
import { effectiveDpi, levelFor } from '../quality/dpi';
import type { Rect } from '../layout/grid';

export function dpiOf(p: Photo, r: Rect): number {
  const d = computeDraw(p.placement, p.w, p.h, r.w, r.h);
  return effectiveDpi(d.sw, d.sh, d.dw, d.dh);
}

function Cell({ photo, rect, scale }: { photo: Photo; rect: Rect; scale: number }) {
  const el = useRef<HTMLDivElement>(null);
  const live = useRef({ photo, rect, scale });
  live.current = { photo, rect, scale };

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const apply = (patch: Partial<Photo['placement']>) => {
      const { photo: p, rect: r } = live.current;
      if (p.placement.mode === 'fit') return;
      const next = clampPlacement({ ...p.placement, ...patch }, p.w, p.h, r.w, r.h);
      updatePhoto(p.id, { placement: next });
    };
    const drag = new DragGesture(
      node,
      ({ delta: [dx = 0, dy = 0], tap }) => {
        const { photo: p, rect: r, scale: s } = live.current;
        if (tap) {
          const cur = selected.value;
          if (cur && cur !== p.id) {
            swapPhotos(cur, p.id);
            selected.value = null;
          } else selected.value = cur === p.id ? null : p.id;
          return;
        }
        const d = computeDraw(p.placement, p.w, p.h, r.w, r.h);
        apply({
          cx: p.placement.cx - (dx / (r.w * s)) * (d.sw / p.w),
          cy: p.placement.cy - (dy / (r.h * s)) * (d.sh / p.h),
        });
      },
      { filterTaps: true, pointer: { touch: true } },
    );
    const pinch = new PinchGesture(node, ({ offset: [z = 1] }) => apply({ zoom: z }), {
      scaleBounds: { min: 1, max: 8 },
      from: () => [live.current.photo.placement.zoom, 0],
    });
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      apply({ zoom: live.current.photo.placement.zoom * Math.exp(-e.deltaY * 0.002) });
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => {
      drag.destroy();
      pinch.destroy();
      node.removeEventListener('wheel', wheel);
    };
  }, []);

  const dpi = dpiOf(photo, rect);
  const level = levelFor(dpi);
  return (
    <div
      ref={el}
      data-gesture="capture"
      class={`cell ${selected.value === photo.id ? 'selected' : ''}`}
      style={{
        left: `${rect.x * scale}px`,
        top: `${rect.y * scale}px`,
        width: `${rect.w * scale}px`,
        height: `${rect.h * scale}px`,
      }}
    >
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
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useSignal({ w: 0, h: 0 });
  // Plain state drives the layout render; the signal drives the canvas effect.
  const [box2, setBox2] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const ro = new ResizeObserver(() => {
      const next = { w: node.clientWidth, h: node.clientHeight };
      size.value = next;
      setBox2(next);
    });
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  const s = sheet.value;
  const scale = Math.min(box2.w / s.w, box2.h / s.h) || 0; // css px per inch

  useSignalEffect(() => {
    const c = canvas.current;
    const sh = sheet.value;
    const sc = Math.min(size.value.w / sh.w, size.value.h / sh.h);
    if (!c || !sc) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = Math.round(sh.w * sc * ratio);
    c.height = Math.round(sh.h * sc * ratio);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    renderSheet(
      ctx,
      {
        sheet: sh,
        rects: rects.value,
        rows: grid.value.rows,
        cols: grid.value.cols,
        margin: marginIn.value,
        gutter: gutterIn.value,
        color: borderColor.value,
        cutMarks: cutMarks.value,
        items: photos.value.flatMap((p) => {
          const source = previews.get(p.id);
          return source ? [{ source, w: p.w, h: p.h, placement: p.placement }] : [];
        }),
      },
      sc * ratio,
    );
  });

  return (
    <div ref={box} class="preview">
      <div class="sheet" style={{ width: `${s.w * scale}px`, height: `${s.h * scale}px` }}>
        <canvas ref={canvas} style={{ width: '100%', height: '100%' }} />
        {photos.value.map((p, i) => {
          const r = rects.value[i];
          return r ? <Cell key={p.id} photo={p} rect={r} scale={scale} /> : null;
        })}
      </div>
    </div>
  );
}
