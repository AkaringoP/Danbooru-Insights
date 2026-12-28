import {TAG_FLAG_NAMES} from '../../src/core/post-tag-flags';

/** The tag names of stored flags (unknown indices are skipped). */
export function tagFlagNames(flags: readonly number[]): string[] {
  const names: string[] = [];
  for (const i of flags) {
    const name = TAG_FLAG_NAMES[i];
    if (name !== undefined) names.push(name);
  }
  return names;
}
