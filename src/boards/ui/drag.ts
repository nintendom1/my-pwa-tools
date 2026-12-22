/**
 * Dragging cards. Works on the DOM directly, so nothing re-renders until the drop: a copy of the
 * tile follows the pointer and a line shows where it will land.
 *
 * A mouse drags after a few pixels. A finger has to hold first, so a swipe still scrolls.
 */
const HOLD_MS = 350;
const MOUSE_PX = 5;
const TOUCH_PX = 8;
const EDGE_PX = 56;
const MAX_SPEED = 14;

/** Pixels to scroll this frame when the pointer is near either end of a scrolling area. */
function edgeSpeed(at: number, start: number, end: number): number {
  const depth = at < start + EDGE_PX ? at - start - EDGE_PX : Math.max(0, at - end + EDGE_PX);
  return Math.max(-1, Math.min(1, depth / EDGE_PX)) * MAX_SPEED;
}

/**
 * `area` holds `[data-column]` elements, each with a scrolling `[data-list]` of `[data-card]`
 * tiles. `onDrop` gets the card to land in front of, or null for the end of the column.
 */
export function attachDrag(
  area: HTMLElement,
  onDrop: (cardUid: string, columnId: string, nextUid: string | null) => void,
): () => void {
  let tile: HTMLElement | null = null;
  let ghost: HTMLElement | null = null; // set while a card is lifted
  let line: HTMLElement | null = null;
  let column: HTMLElement | null = null;
  let next: HTMLElement | null = null;
  let pointer = -1;
  let touch = false;
  let startX = 0;
  let startY = 0;
  let x = 0;
  let y = 0;
  let timer = 0;
  let frame = 0;
  let endedAt = 0;

  const over = (el: HTMLElement | null) => {
    if (el === column) return;
    column?.removeAttribute('data-over');
    el?.setAttribute('data-over', '');
    column = el;
  };

  const lift = () => {
    if (!tile) return;
    clearTimeout(timer);
    const box = tile.getBoundingClientRect();
    ghost = tile.cloneNode(true) as HTMLElement;
    ghost.classList.add('kb-ghost');
    ghost.inert = true;
    Object.assign(ghost.style, {
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });
    line = document.createElement('div');
    line.className = 'kb-drop-line';
    document.body.append(line, ghost);
    tile.setAttribute('data-lifted', '');
    area.setAttribute('data-dragging', '');
    area.setPointerCapture(pointer);
    if (touch) navigator.vibrate?.(10);
    follow();
  };

  /** Once a frame while lifted: scrolls near the edges, then finds the landing place. */
  const follow = () => {
    if (!ghost || !line) return;
    if (!tile?.isConnected) return finish(false); // changed elsewhere meanwhile
    const bounds = area.getBoundingClientRect();
    area.scrollLeft += edgeSpeed(x, bounds.left, bounds.right);
    ghost.style.transform = `translate(${x - startX}px, ${y - startY}px) rotate(1.5deg)`;

    const columns = [...area.querySelectorAll<HTMLElement>('[data-column]')];
    const distance = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return Math.max(r.left - x, x - r.right, 0);
    };
    over(columns.reduce((a, b) => (distance(b) < distance(a) ? b : a)));
    const list = column!.querySelector<HTMLElement>('[data-list]')!;
    const box = list.getBoundingClientRect();
    list.scrollTop += edgeSpeed(y, box.top, box.bottom);

    const tiles = [...list.querySelectorAll<HTMLElement>('[data-card]')].filter((t) => t !== tile);
    const rects = tiles.map((t) => t.getBoundingClientRect());
    const index = rects.findIndex((r) => y < r.top + r.height / 2);
    next = tiles[index] ?? null;
    const last = rects.at(-1);
    const lineY = index >= 0 ? rects[index]!.top - 5 : last ? last.bottom + 5 : box.top + 5;
    line.style.width = `${box.width - 24}px`;
    line.style.transform = `translate(${box.left + 12}px, ${
      Math.max(box.top, Math.min(box.bottom, lineY)) - 1
    }px)`;
    frame = requestAnimationFrame(follow);
  };

  const finish = (drop: boolean) => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    const from = tile;
    tile = null;
    if (!ghost || !from) return;
    ghost.remove();
    line?.remove();
    ghost = line = null;
    from.removeAttribute('data-lifted');
    area.removeAttribute('data-dragging');
    if (area.hasPointerCapture(pointer)) area.releasePointerCapture(pointer);
    endedAt = Date.now();
    const to = column;
    over(null);
    const stays =
      from.closest('[data-column]') === to &&
      next === (from.nextElementSibling?.closest('[data-card]') ?? null);
    if (drop && to && !stays)
      onDrop(from.dataset.card!, to.dataset.column!, next?.dataset.card ?? null);
  };

  const onDown = (e: PointerEvent) => {
    if (ghost || !e.isPrimary || e.button !== 0) return;
    tile = (e.target as Element).closest<HTMLElement>('[data-card]');
    if (!tile) return;
    pointer = e.pointerId;
    touch = e.pointerType !== 'mouse';
    startX = x = e.clientX;
    startY = y = e.clientY;
    if (touch) timer = window.setTimeout(lift, HOLD_MS);
  };
  const onMove = (e: PointerEvent) => {
    if (!tile || e.pointerId !== pointer) return;
    x = e.clientX;
    y = e.clientY;
    if (ghost) return;
    const moved = Math.hypot(x - startX, y - startY);
    if (touch && moved > TOUCH_PX) finish(false);
    else if (!touch && moved > MOUSE_PX) lift();
  };
  const onUp = (e: PointerEvent) => e.pointerId === pointer && finish(true);
  const onCancel = (e: PointerEvent) => e.pointerId === pointer && finish(false);
  /** Keeps the browser from scrolling, and the shell from pulling out the menu, once lifted. */
  const onTouchMove = (e: TouchEvent) => {
    if (!ghost) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const onMenu = (e: Event) => tile && e.preventDefault(); // a hold opens it on Android
  const onNativeDrag = (e: Event) => e.preventDefault();
  /** The release after a drag is not a tap on the card. */
  const onClick = (e: Event) => {
    if (Date.now() - endedAt > 350) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !ghost) return;
    e.stopPropagation();
    finish(false);
  };

  const off = new AbortController();
  const { signal } = off;
  area.addEventListener('pointerdown', onDown, { signal });
  area.addEventListener('pointermove', onMove, { signal });
  area.addEventListener('pointerup', onUp, { signal });
  area.addEventListener('pointercancel', onCancel, { signal });
  area.addEventListener('touchmove', onTouchMove, { signal, passive: false });
  area.addEventListener('contextmenu', onMenu, { signal });
  area.addEventListener('dragstart', onNativeDrag, { signal });
  area.addEventListener('click', onClick, { signal, capture: true });
  window.addEventListener('keydown', onKey, { signal, capture: true });
  return () => {
    finish(false);
    off.abort();
  };
}
