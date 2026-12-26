import type { Category } from '../phrases';
import { parents } from './parents';

/**
 * The categories, in the order shown. To add one, copy a file in this folder, change its id, name
 * and phrases, and list it here. phrases.test.ts checks them all.
 */
export const categories: Category[] = [parents];
