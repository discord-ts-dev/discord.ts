import { expect, test } from 'bun:test';
import hygiene from '../workflows/pr-hygiene.yml';

test('PR #115: hygiene can start under the public repository event policy', () => {
  expect(hygiene.on).not.toHaveProperty('pull_request_target');
  expect(hygiene.on.pull_request.types).toEqual(
    expect.arrayContaining(['opened', 'edited', 'synchronize', 'reopened']),
  );
});
