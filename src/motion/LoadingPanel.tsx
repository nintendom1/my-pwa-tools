import type { NavStatus } from '../shell/navigation';
import type { Clock } from './clock';
import { DualRingLoader } from './DualRingLoader';
import type { MotionTokens } from './tokens';

/** What sits on top of the blurred workspace: progress and Cancel, or the failure choices. */
export function LoadingPanel({
  name,
  status,
  progress,
  failures,
  simulated,
  tokens,
  clock,
  reduced,
  onCancel,
  onRetry,
  onReload,
}: {
  name: string;
  status: NavStatus;
  progress: number | null;
  failures: number;
  simulated?: boolean;
  tokens: MotionTokens;
  clock: Clock;
  reduced: boolean;
  /** omitted when there is no previous workspace to go back to */
  onCancel?: () => void;
  onRetry: () => void;
  onReload?: () => void;
}) {
  const button = { minHeight: `${tokens.loading.cancelMinTargetPx}px` };
  const cancel = onCancel && (
    <button type="button" class="overlay-button" style={button} onClick={onCancel}>
      Cancel
    </button>
  );
  if (status === 'error') {
    return (
      <div class="loading-panel">
        <div role="alert">
          <p class="loading-name">Could not load {name}</p>
          <p class="loading-detail">
            {failures > 1
              ? 'It failed again. Your browser may be remembering the failed download: reloading the app fetches it fresh. Saved work is kept.'
              : 'Check your connection, then try again.'}
          </p>
        </div>
        <div class="overlay-actions">
          <button type="button" class="overlay-button primary" style={button} onClick={onRetry}>
            Retry
          </button>
          {failures > 1 && onReload && (
            <button type="button" class="overlay-button" style={button} onClick={onReload}>
              Reload app
            </button>
          )}
          {cancel}
        </div>
      </div>
    );
  }
  return (
    <div class="loading-panel">
      <DualRingLoader
        progress={progress}
        tokens={tokens}
        clock={clock}
        reduced={reduced}
        spinning={status === 'loading'}
        label={`Loading ${name}`}
      />
      <div role="status">
        <p class="loading-name">Loading {name}</p>
        <p class="loading-detail">
          {progress === null
            ? 'Preparing tool…'
            : simulated
              ? 'Simulated progress'
              : 'Downloading…'}
        </p>
      </div>
      {cancel}
    </div>
  );
}
