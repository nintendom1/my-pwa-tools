// The single list of categories. To add one: create categories/<id>.ts, add it below, run
// `npm test` and `npm run docs:rules`. To remove one: delete the file and its line; the type of
// CategoryId then fails typecheck anywhere it was referenced by name.
import type { Category } from '../defineCategory';
import mediaCache from './media-cache';
import shaderCache from './shader-cache';
import packageCache from './package-cache';
import browserCache from './browser-cache';
import dependencies from './dependencies';
import buildArtifacts from './build-artifacts';
import virtualenv from './virtualenv';
import testReports from './test-reports';
import inactiveProjects from './inactive-projects';
import aiModels from './ai-models';
import oldScreenshots from './old-screenshots';
import screenRecordings from './screen-recordings';
import vods from './vods';
import exportsCat from './exports';
import installers from './installers';
import discImages from './disc-images';
import extractedArchives from './extracted-archives';
import oldDownloads from './old-downloads';
import duplicates from './duplicates';
import personalData from './personal-data';
import gameFiles from './game-files';
import largeMisc from './large-misc';
import protectedCat from './protected';

export const categories: Category[] = [
  mediaCache,
  shaderCache,
  packageCache,
  browserCache,
  dependencies,
  buildArtifacts,
  virtualenv,
  testReports,
  inactiveProjects,
  aiModels,
  oldScreenshots,
  screenRecordings,
  vods,
  exportsCat,
  installers,
  discImages,
  extractedArchives,
  oldDownloads,
  duplicates,
  personalData,
  gameFiles,
  largeMisc,
  protectedCat,
];

export const categoryById = new Map(categories.map((c) => [c.id, c]));
export const categoryLabel = (id: string) => categoryById.get(id)?.label ?? id;
