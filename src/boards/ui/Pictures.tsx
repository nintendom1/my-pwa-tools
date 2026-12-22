import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { session } from '../../account/client';
import { reducedMotion } from '../../motion/reducedMotion';
import { isFor, usePane } from '../../shell/panes';
import { addPicture, imageUrl, isPicture, type PictureSize } from '../images';
import type { Card, CardImage } from '../model/types';
import { dispatch, refused } from '../store';
import { Confirm, Icon } from './parts';

/** A picture that is read, or fetched, only once it is near the screen. */
export function Picture({
  image,
  size,
  alt,
}: {
  image: CardImage;
  size: PictureSize;
  alt: string;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  /** undefined: not looked up yet; null: not on this device and not to be had now */
  const [url, setUrl] = useState<string | null>();

  useEffect(() => {
    const watch = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        setNear(true);
        watch.disconnect();
      },
      { scrollMargin: '200px' },
    );
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  // Tries again when signing in, or the other device having sent it, may have made it available.
  const stored = size === 'full' ? image.file : image.thumb;
  const signedIn = session.value;
  useEffect(() => {
    if (!near || url) return;
    let gone = false;
    void imageUrl(image, size).then((found) => !gone && setUrl(found));
    return () => {
      gone = true;
    };
  }, [near, stored, signedIn]);

  return (
    <span ref={box} class="kb-picture">
      {url && <img src={url} alt={alt} width={image.w} height={image.h} draggable={false} />}
      {url === null && <span>Picture not on this device</span>}
    </span>
  );
}

/** The card's pictures in its panel. Adds by button, paste or drop. */
export function Pictures({ card }: { card: Card }) {
  const { uid: cardUid, images } = card;
  const root = useRef<HTMLDivElement>(null);
  const pane = usePane();
  const [adding, setAdding] = useState(0);
  const [viewing, setViewing] = useState<number | null>(null);

  const add = async (files: File[]) => {
    const pictures = files.filter(isPicture);
    if (!pictures.length) {
      if (files.length) refused.value = "That isn't a picture";
      return;
    }
    setAdding((n) => n + pictures.length);
    let left = pictures.length;
    try {
      // One at a time: several full-size photos at once can be too much for a phone.
      for (const file of pictures) {
        const image = await addPicture(file);
        if (!dispatch({ type: 'image.add', cardUid, image })) break;
        setAdding((n) => n - 1);
        left--;
      }
    } catch (e) {
      refused.value = (e as Error).message;
    }
    setAdding((n) => n - left);
  };
  const latest = useRef(add);
  latest.current = add;

  useEffect(() => {
    const sheet = root.current!.closest('dialog')!;
    const off = new AbortController();
    const { signal } = off;
    const mark = (on: boolean) => root.current?.toggleAttribute('data-dropping', on);
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    document.addEventListener(
      'paste',
      (e) => {
        if (!isFor(pane, e)) return;
        const files = [...(e.clipboardData?.files ?? [])].filter(isPicture);
        // Text copied with a preview picture, as from a spreadsheet, is still meant as text.
        if (!files.length || e.clipboardData?.types.includes('text/plain')) return;
        e.preventDefault();
        void latest.current(files);
      },
      { signal },
    );
    sheet.addEventListener(
      'dragover',
      (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        mark(true);
      },
      { signal },
    );
    sheet.addEventListener('dragleave', (e) => !e.relatedTarget && mark(false), { signal });
    sheet.addEventListener(
      'drop',
      (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault(); // or the browser would leave the app to show the file
        mark(false);
        void latest.current([...e.dataTransfer!.files]);
      },
      { signal },
    );
    return () => off.abort();
  }, []);

  return (
    <div ref={root} class="kb-field kb-pictures">
      <span class="kb-label">Pictures {images.length > 0 && images.length}</span>
      <ul>
        {images.map((image, i) => (
          <li key={image.id}>
            <button
              type="button"
              aria-label={`Open picture ${i + 1} of ${images.length}`}
              onClick={() => setViewing(i)}
            >
              <Picture image={image} size="thumb" alt="" />
            </button>
          </li>
        ))}
        <li>
          <label class="kb-add-picture">
            <input
              type="file"
              accept="image/*,.heic,.heif"
              multiple
              aria-label="Add pictures"
              onChange={(e) => {
                void add([...(e.currentTarget.files ?? [])]);
                e.currentTarget.value = ''; // so the same file can be picked again
              }}
            />
            <Icon name="plus" />
            <span role="status">{adding > 0 ? `Adding ${adding}` : 'Add'}</span>
          </label>
        </li>
      </ul>
      {viewing !== null && images.length > 0 && (
        <Viewer card={card} start={viewing} onClose={() => setViewing(null)} />
      )}
    </div>
  );
}

/** All pictures side by side in a snapping strip, so a swipe is the browser's own scrolling. */
function Viewer({ card, start, onClose }: { card: Card; start: number; onClose: () => void }) {
  const { images } = card;
  const dialog = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(start);
  const at = Math.min(index, images.length - 1); // the last one may just have been removed

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    strip.current!.scrollLeft = start * strip.current!.clientWidth;
    return () => el.close(); // gives the focus back
  }, []);

  const go = (to: number) =>
    strip.current!.scrollTo({
      left: to * strip.current!.clientWidth,
      behavior: reducedMotion.value ? 'auto' : 'smooth',
    });

  return (
    <dialog
      ref={dialog}
      class="kb-viewer"
      aria-label="Pictures"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (!step) return;
        e.preventDefault();
        go(Math.max(0, Math.min(images.length - 1, at + step)));
      }}
    >
      <div
        ref={strip}
        class="kb-strip"
        onScroll={(e) => {
          const { scrollLeft, clientWidth } = e.currentTarget;
          setIndex(Math.round(scrollLeft / clientWidth));
        }}
      >
        {images.map((image, i) => (
          <Picture key={image.id} image={image} size="full" alt={`Picture ${i + 1}`} />
        ))}
      </div>
      <div class="kb-viewer-bar">
        <button type="button" class="kb-icon-button" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
        {images.length > 1 && (
          <>
            <button
              type="button"
              class="kb-icon-button"
              aria-label="Previous picture"
              disabled={at === 0}
              onClick={() => go(at - 1)}
            >
              <Icon name="left" />
            </button>
            <span role="status">
              {at + 1} of {images.length}
            </span>
            <button
              type="button"
              class="kb-icon-button"
              aria-label="Next picture"
              disabled={at === images.length - 1}
              onClick={() => go(at + 1)}
            >
              <Icon name="right" />
            </button>
          </>
        )}
        <Confirm
          key={images[at]!.id}
          danger
          label="Remove"
          question="Remove this picture?"
          yes="Remove"
          onYes={() => {
            const only = images.length === 1;
            dispatch({ type: 'image.remove', cardUid: card.uid, id: images[at]!.id });
            if (only) onClose();
          }}
        />
      </div>
    </dialog>
  );
}
