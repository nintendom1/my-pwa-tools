import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { categories } from './categories';
import { loadPencil, PencilBox, useWobble } from './pencil';
import { PhraseScreen } from './PhraseScreen';
import type { Category } from './phrases';
import './fill-in-the-blank.css';

function CategoryScreen({
  from,
  onOpen,
}: {
  /** the category just left */
  from: Category | null;
  onOpen: (category: Category) => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => back.current?.focus({ preventScroll: true }), []);
  return (
    <div class="fitb-page">
      <h2 class="fitb-heading">Pick a category</h2>
      <div class="fitb-cards">
        {categories.map((c) => (
          <button key={c.id} ref={c === from ? back : null} type="button" onClick={() => onOpen(c)}>
            <PencilBox />
            {c.name}
            <small>
              {c.phrases.length} {c.phrases.length === 1 ? 'phrase' : 'phrases'}
            </small>
          </button>
        ))}
      </div>
    </div>
  );
}

export const prepare = loadPencil;

export default function FillInTheBlank() {
  const [open, setOpen] = useState<Category | null>(null);
  const [from, setFrom] = useState<Category | null>(null);
  /** The hint on the tape is gone for good once a tape came off, until the tool is opened again. */
  const [hint, setHint] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  useWobble(root);
  return (
    <div ref={root} class="workspace-fill fitb">
      {open ? (
        <PhraseScreen
          category={open}
          hint={hint}
          onReveal={() => setHint(false)}
          onBack={() => {
            setFrom(open);
            setOpen(null);
          }}
        />
      ) : (
        <CategoryScreen from={from} onOpen={setOpen} />
      )}
    </div>
  );
}
