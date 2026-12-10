/** Stand-in tools for previews. None of these are real. */
import { useState } from 'preact/hooks';
import type { MenuItem } from '../../motion/HoloRows';

export const simulatedTools: MenuItem[] = [
  { id: 'collage', name: 'Photo Collage', icon: '🖼️' },
  { id: 'disk', name: 'Disk Space Analyzer', icon: '💾' },
  { id: 'palette', name: 'Color Palette', icon: '🎨' },
  { id: 'expenses', name: 'Expense Splitter', icon: '🧾' },
  { id: 'calendar', name: 'Calendar / ICS Editor', icon: '📅' },
  { id: 'map', name: 'Map Explorer', icon: '🗺️' },
];

const colors = ['#2563eb', '#0f766e', '#e0a458', '#8478aa', '#be5b6b', '#3b6956', '#64748b'];

export function SampleWorkspace({ index }: { index: number }) {
  const [count, setCount] = useState(0);
  const name = simulatedTools[index]?.name ?? 'Settings';
  const color = colors[index % colors.length]!;
  return (
    <div class="brand-sample">
      <p>Simulated workspace: {name}</p>
      <div class="brand-tiles">
        {Array.from({ length: 4 + (index % 3) }, (_, i) => (
          <div key={i} style={{ background: color, opacity: 1 - i * 0.12 }} />
        ))}
      </div>
      <button type="button" class="brand-button" onClick={() => setCount(count + 1)}>
        Kept state: {count}
      </button>
      <p class="brand-muted">Scroll down: the header stays put.</p>
      {[1, 2, 3, 4].map((n) => (
        <div key={n} class="brand-card">
          Row {n}
        </div>
      ))}
    </div>
  );
}
