import type { ComponentChildren, Ref } from 'preact';

/** The one header every tool gets. The menu button sits over the reserved slot. */
export function ToolHeader({
  title,
  headingRef,
  actions,
  level = 1,
}: {
  title: string;
  headingRef?: Ref<HTMLHeadingElement>;
  actions?: ComponentChildren;
  /** previews use 2 so the page keeps a single h1 */
  level?: 1 | 2;
}) {
  const Heading = level === 1 ? 'h1' : 'h2';
  return (
    <header class="tool-header">
      <span class="tool-header-slot" />
      <Heading ref={headingRef} class="tool-title" tabIndex={-1} title={title}>
        {title}
      </Heading>
      {actions && <div class="tool-actions">{actions}</div>}
    </header>
  );
}
