import { expect, it } from 'vitest';
import { approvalOf, hashFor, parseHash } from './routes';

it('opens the approval page although it is not in the menu', () => {
  for (const page of ['Ab_9-x', 'error-unknown-app']) {
    const id = parseHash(`#/approve/${page}`, ['collage']);
    expect(approvalOf(id)).toBe(page);
    expect(hashFor(id)).toBe(`#/approve/${page}`);
  }
  expect(approvalOf('collage')).toBeNull();
});
