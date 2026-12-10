import { useState } from 'preact/hooks';
import { Download, RefreshCw, Trash2, Upload } from 'lucide-preact';
import {
  exportReport,
  forgetRoot,
  importHelperFile,
  importReportFile,
  rescanRoot,
  say,
  updateSettings,
  wipeEverything,
} from '../actions';
import { CUSTOM_RULES_EXAMPLE, parseCustomRules } from '../detect/customRules';
import { roots, scanning, settings, snapshot } from '../state';
import { Info } from './parts';

const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
const exts = (s: string) =>
  s
    .split(/[\s,]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
    .map((x) => (x.startsWith('.') ? x : `.${x}`));

export function Settings() {
  const s = settings.value;
  const [rules, setRules] = useState(s.customRules);
  const [confirm, setConfirm] = useState(false);
  const parsed = parseCustomRules(rules);
  return (
    <div class="main settings">
      <section>
        <h3 class="sec">Folders</h3>
        {roots.value.length === 0 && (
          <p class="muted small">
            No remembered folders. Folders you add are remembered on this device (Chromium browsers)
            so you can rescan them without picking again.
          </p>
        )}
        <ul class="orows">
          {roots.value.map((r) => (
            <li class="orow" key={r.id}>
              <span class="orow-main static">
                <span class="orow-name">{r.name}</span>
              </span>
              <button
                class="btn small"
                disabled={!!scanning.value}
                onClick={() => void rescanRoot(r.id)}
              >
                <RefreshCw size={13} /> Rescan
              </button>
              <button class="btn small" onClick={() => void forgetRoot(r.id)}>
                Forget
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section class="form">
        <h3 class="sec">Scanning</h3>
        <label>
          Excluded folders (one name or path per line)
          <textarea
            rows={3}
            value={s.exclusions.join('\n')}
            placeholder="$Recycle.Bin&#10;System Volume Information"
            onBlur={(e) =>
              void updateSettings({
                exclusions: lines((e.currentTarget as HTMLTextAreaElement).value),
              })
            }
          />
        </label>
        <label>
          Protected paths: never offered for cleanup (one per line)
          <textarea
            rows={3}
            value={s.protectedPaths.join('\n')}
            placeholder="Documents/Taxes&#10;Projects/client-work"
            onBlur={(e) =>
              void updateSettings({
                protectedPaths: lines((e.currentTarget as HTMLTextAreaElement).value),
              })
            }
          />
        </label>
        <p class="muted small">Changes apply to the next scan.</p>
      </section>

      <section class="form grid2">
        <h3 class="sec">Thresholds</h3>
        <label>
          Project inactive after
          <select
            value={s.inactiveDays}
            onChange={(e) =>
              void updateSettings({
                inactiveDays: Number((e.currentTarget as HTMLSelectElement).value) as
                  30 | 90 | 180 | 365,
              })
            }
          >
            {[30, 90, 180, 365].map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </select>
        </label>
        <label>
          Screenshots older than (days)
          <input
            type="number"
            min={7}
            value={s.screenshotDays}
            onChange={(e) =>
              void updateSettings({
                screenshotDays: Math.max(
                  7,
                  Number((e.currentTarget as HTMLInputElement).value) || 90,
                ),
              })
            }
          />
        </label>
        <label>
          Installers older than (days)
          <input
            type="number"
            min={7}
            value={s.installerDays}
            onChange={(e) =>
              void updateSettings({
                installerDays: Math.max(
                  7,
                  Number((e.currentTarget as HTMLInputElement).value) || 60,
                ),
              })
            }
          />
        </label>
        <label>
          Old downloads older than (days)
          <input
            type="number"
            min={7}
            value={s.downloadDays}
            onChange={(e) =>
              void updateSettings({
                downloadDays: Math.max(
                  7,
                  Number((e.currentTarget as HTMLInputElement).value) || 180,
                ),
              })
            }
          />
        </label>
      </section>

      <section class="form grid2">
        <h3 class="sec">
          Duplicate files{' '}
          <Info>
            Same size → partial hash → full streaming hash. Savings are always marked approximate,
            because hard links and cloud placeholders can’t be verified from a browser.
          </Info>
        </h3>
        <label class="check">
          <input
            type="checkbox"
            checked={s.dupes.enabled}
            onChange={(e) =>
              void updateSettings({
                dupes: { ...s.dupes, enabled: (e.currentTarget as HTMLInputElement).checked },
              })
            }
          />{' '}
          Look for duplicates
        </label>
        <label>
          Minimum file size (MB)
          <input
            type="number"
            min={0}
            step={1}
            value={Math.round(s.dupes.minBytes / 1048576)}
            onChange={(e) =>
              void updateSettings({
                dupes: {
                  ...s.dupes,
                  minBytes:
                    Math.max(0, Number((e.currentTarget as HTMLInputElement).value) || 0) * 1048576,
                },
              })
            }
          />
        </label>
        <label>
          Only these extensions
          <input
            value={s.dupes.includeExt.join(' ')}
            placeholder="all"
            onBlur={(e) =>
              void updateSettings({
                dupes: {
                  ...s.dupes,
                  includeExt: exts((e.currentTarget as HTMLInputElement).value),
                },
              })
            }
          />
        </label>
        <label>
          Skip these extensions
          <input
            value={s.dupes.excludeExt.join(' ')}
            onBlur={(e) =>
              void updateSettings({
                dupes: {
                  ...s.dupes,
                  excludeExt: exts((e.currentTarget as HTMLInputElement).value),
                },
              })
            }
          />
        </label>
        <label>
          Hashing concurrency
          <select
            value={s.dupes.concurrency}
            onChange={(e) =>
              void updateSettings({
                dupes: {
                  ...s.dupes,
                  concurrency: Number((e.currentTarget as HTMLSelectElement).value),
                },
              })
            }
          >
            {[1, 2, 3, 4, 6].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section class="form">
        <h3 class="sec">
          Custom rules{' '}
          <Info>
            Rules use the same declarative matchers as the built-in categories and are validated
            before use. They apply to the next scan.
          </Info>
        </h3>
        <textarea
          class="code"
          rows={8}
          value={rules}
          spellcheck={false}
          placeholder={CUSTOM_RULES_EXAMPLE}
          onInput={(e) => setRules((e.currentTarget as HTMLTextAreaElement).value)}
        />
        {parsed.errors.map((er) => (
          <div class="banner warn" key={er}>
            {er}
          </div>
        ))}
        <div class="row">
          <button
            class="btn"
            disabled={parsed.errors.length > 0}
            onClick={() => {
              void updateSettings({ customRules: rules });
              say(`${parsed.rules.length} custom rule(s) saved.`);
            }}
          >
            Save rules
          </button>
          <button class="btn ghost" onClick={() => setRules(CUSTOM_RULES_EXAMPLE)}>
            Insert example
          </button>
        </div>
      </section>

      <section>
        <h3 class="sec">Reports</h3>
        <div class="row">
          <button class="btn" disabled={!snapshot.value} onClick={() => exportReport('json')}>
            <Download size={14} /> Report JSON
          </button>
          <button class="btn" disabled={!snapshot.value} onClick={() => exportReport('csv')}>
            <Download size={14} /> Findings CSV
          </button>
          <label class="btn">
            <Upload size={14} /> Import report
            <input
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = (e.currentTarget as HTMLInputElement).files?.[0];
                (e.currentTarget as HTMLInputElement).value = '';
                if (f) void importReportFile(f);
              }}
            />
          </label>
          <label class="btn">
            <Upload size={14} /> Import helper report{' '}
            <Info>
              Reserved for a future local Windows helper that can report real drive capacity. No
              helper ships with this app; you can import a JSON file in the documented format.
            </Info>
            <input
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = (e.currentTarget as HTMLInputElement).files?.[0];
                (e.currentTarget as HTMLInputElement).value = '';
                if (f) void importHelperFile(f);
              }}
            />
          </label>
        </div>
      </section>

      <section>
        <h3 class="sec">Privacy</h3>
        <p class="muted small">
          Everything stays on this device. Nothing is uploaded and the tool never deletes, moves or
          edits your files.
        </p>
        {!confirm ? (
          <button class="btn danger" onClick={() => setConfirm(true)}>
            <Trash2 size={14} /> Erase all Disk Analyzer data…
          </button>
        ) : (
          <div class="row">
            <span>Erase all scans, notes, decisions, settings and remembered folders?</span>
            <button
              class="btn danger"
              onClick={() => {
                setConfirm(false);
                void wipeEverything();
              }}
            >
              Yes, erase
            </button>
            <button class="btn" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
