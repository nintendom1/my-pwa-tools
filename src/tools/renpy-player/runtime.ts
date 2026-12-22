// The one source for the pinned Ren'Py runtime: version and file list come from the lock file the
// fetch script and vite.config.ts also read. Tiny on purpose: the registry imports it from the
// shell's chunk, so it must not pull in any of the tool's code (JSON only).
import { files, version } from '../../../scripts/renpy/runtime.lock.json';

export const RUNTIME_VERSION: string = version;
export const RUNTIME_CACHE_NAME = `renpy-runtime-${version}`;
export const RUNTIME_FILES: string[] = files;
/** Unpacked size of the four runtime files (the lock file only records the zip size). */
export const RUNTIME_BYTES = 38299003;
