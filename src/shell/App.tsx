import { useRef } from 'preact/hooks';
import { useSignal, useSignalEffect } from '@preact/signals';
import { type ComponentType } from 'preact';
import { drawerOpen, sidebarCollapsed } from './state';
import { currentToolId, navigate } from './router';
import { tools } from '../tools/registry';
import { useDrawerGesture } from './useDrawerGesture';

function ToolHost({ id }: { id: string }) {
  const Comp = useSignal<ComponentType | null>(null);
  useSignalEffect(() => {
    const def = tools.find((t) => t.id === id);
    Comp.value = null;
    def?.load().then((m) => (Comp.value = m.default));
  });
  const C = Comp.value;
  if (!tools.some((t) => t.id === id))
    return <p style={{ color: 'var(--muted)' }}>No tools yet.</p>;
  return C ? <C /> : <p style={{ color: 'var(--muted)' }}>Loading…</p>;
}

export function App() {
  const shell = useRef<HTMLDivElement>(null);
  const drawer = useRef<HTMLElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  useDrawerGesture(() =>
    shell.current && drawer.current && scrim.current
      ? { shell: shell.current, drawer: drawer.current, scrim: scrim.current }
      : null,
  );

  const pick = (id: string) => {
    navigate(id);
    drawerOpen.value = false;
  };

  return (
    <div ref={shell} class={`shell ${sidebarCollapsed.value ? '' : 'sidebar-open'}`}>
      <button
        class="hamburger"
        aria-label="Open tools menu"
        onClick={() => {
          if (window.matchMedia('(min-width: 1024px)').matches) sidebarCollapsed.value = false;
          else drawerOpen.value = true;
        }}
      >
        <span />
      </button>
      <main class="shell-main">
        <ToolHost key={currentToolId.value} id={currentToolId.value} />
      </main>
      <div ref={scrim} class="scrim" onClick={() => (drawerOpen.value = false)} />
      <nav ref={drawer} class="drawer" aria-label="Tools">
        <h2>
          Tools
          <button
            class="collapse"
            aria-label="Collapse sidebar"
            onClick={() => (sidebarCollapsed.value = true)}
          >
            ‹
          </button>
        </h2>
        {tools.map((t) => (
          <button
            key={t.id}
            class="tool-link"
            aria-current={t.id === currentToolId.value ? 'page' : undefined}
            onClick={() => pick(t.id)}
          >
            <span aria-hidden="true">{t.icon}</span>
            {t.name}
          </button>
        ))}
        <div class="drawer-footer" />
      </nav>
    </div>
  );
}
