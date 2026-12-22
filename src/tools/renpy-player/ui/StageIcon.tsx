const PATHS = {
  // Not three lines: the app's own menu button can be right next to it.
  menu: 'M8.5 5v14M15.5 5v14',
  expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  shrink: 'M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7',
  close: 'M6 6l12 12M18 6L6 18',
};

/** Drawn rather than typed: text symbols come out thin and tiny in some system fonts. */
export function StageIcon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path
        d={PATHS[name]}
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}
