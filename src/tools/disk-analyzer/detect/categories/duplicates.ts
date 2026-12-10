import { defineCategory } from '../defineCategory';

// Findings come from dupes/pipeline.ts (size → partial hash → full streaming hash).
export default defineCategory({
  id: 'duplicates',
  group: 'other',
  label: 'Duplicate files',
  description: 'Byte-identical files, verified by content hash. Never matched by file name alone.',
  defaultVerdict: 'probably',
  computed: true,
  rules: [],
  examples: { positive: [], negative: [] },
});
