import { defineCategory } from '../defineCategory';

// Findings come from detect/inactivity.ts. They are informational summaries: their generated
// folders are already offered as dependencies / build artifacts, and source code is never offered.
export default defineCategory({
  id: 'inactive-projects',
  group: 'dev',
  label: 'Inactive projects',
  description:
    'Projects with no recent activity. Only their regenerable folders are offered, never their source code.',
  defaultVerdict: 'call',
  computed: true,
  rules: [],
  examples: { positive: [], negative: [] },
});
