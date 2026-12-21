import type { ExtrasState } from './useExtras';

function size(bytes: number): string {
  return bytes >= 1e6
    ? `${Math.round(bytes / 1e6)} MB`
    : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** "<label> not downloaded (~size)" with a Download now button; renders nothing when complete. */
export function ExtrasPrompt({ extras }: { extras: ExtrasState }) {
  const { missing, online, busy, error, download } = extras;
  if (missing.length === 0) return null;
  const text = missing
    .map((e) => `${e.label}${e.approxBytes ? ` (~${size(e.approxBytes)})` : ''}`)
    .join(', ');
  return (
    <div class="extras-prompt" role="status">
      <span>{text} not downloaded.</span>
      <button class="extras-prompt-button" disabled={!online || busy} onClick={download}>
        {busy ? 'Downloading…' : 'Download now'}
      </button>
      {!online && <span class="extras-prompt-note">Connect to the internet to download.</span>}
      {error && (
        <span class="extras-prompt-note extras-prompt-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
