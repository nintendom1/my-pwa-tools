import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();
crons.daily('cleanup', { hourUTC: 9, minuteUTC: 20 }, internal.cleanup.daily, {});
export default crons;
