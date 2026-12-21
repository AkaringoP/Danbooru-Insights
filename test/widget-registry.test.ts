// @vitest-environment jsdom
import {describe, expect, it} from 'vitest';
import {USER_WIDGETS} from '../src/apps/user-widgets/registry';

/**
 * The layout editor's card shows each widget's description and example
 * picture; a widget added without them would show an empty card.
 */
describe('user widget registry', () => {
  it('has unique ids', () => {
    const ids = USER_WIDGETS.map(w => w.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(USER_WIDGETS.map(w => [w.id, w] as const))(
    '%s has a description and a preview per theme',
    (_id, widget) => {
      expect(widget.description.length).toBeGreaterThan(20);
      expect(widget.description.length).toBeLessThanOrEqual(180);
      for (const url of [widget.preview.light, widget.preview.dark]) {
        expect(url).toMatch(/^data:image\/webp;base64,[A-Za-z0-9+/=]{400,}$/);
      }
      expect(widget.preview.light).not.toBe(widget.preview.dark);
    },
  );
});
