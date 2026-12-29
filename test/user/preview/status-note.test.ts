// @vitest-environment jsdom
/** The status line's loading note (`ui/status-note.ts`). */
import {describe, expect, it} from 'vitest';
import {showStatusNote} from '../../../src/ui/status-note';

function statusLine() {
  const line = document.createElement('div');
  line.title = 'Last synced: 2026-12-25';
  line.style.color = 'green';
  const button = document.createElement('span');
  button.textContent = '⚙️';
  let clicks = 0;
  button.onclick = () => clicks++;
  line.append('Synced: 10 / 10', button);
  return {line, button, clicks: () => clicks};
}

describe('showStatusNote', () => {
  it('takes the line, and gives it back as it was', () => {
    const {line, button, clicks} = statusLine();
    const note = showStatusNote(line, 'blue');
    note.set('Loading preview · 1 / 4', 'Waiting for the summary…');
    expect(line.textContent).toBe(
      'Loading preview · 1 / 4Waiting for the summary…',
    );
    expect(line.querySelector('[role="status"]')).not.toBeNull();
    expect(line.style.color).toBe('blue');
    expect(line.hasAttribute('title')).toBe(false);

    note.end();
    expect(line.textContent).toBe('Synced: 10 / 10⚙️');
    expect(line.style.color).toBe('green');
    expect(line.title).toBe('Last synced: 2026-12-25');
    // The same nodes, listeners and all.
    button.click();
    expect(clicks()).toBe(1);
  });

  it('gives the focus back to the button that had it', () => {
    const {line, button} = statusLine();
    document.body.append(line);
    button.tabIndex = 0;
    button.focus();
    const note = showStatusNote(line, 'blue');
    expect(document.activeElement).toBe(document.body);
    note.end();
    expect(document.activeElement).toBe(button);
    line.remove();
  });

  it('keeps its second row when there is nothing to say there', () => {
    const {line} = statusLine();
    const note = showStatusNote(line, 'blue');
    note.set('Loading preview · 4 / 4', '');
    expect(line.querySelector('.di-status-note-sub')?.textContent).toBe(
      '\u00a0',
    );
  });

  it('leaves a line somebody rewrote meanwhile', () => {
    const {line} = statusLine();
    const note = showStatusNote(line, 'blue');
    line.innerHTML = '<div>Synced: 200 / 26,112 (1%)</div>';
    line.style.color = 'orange';
    note.set('Loading preview · 2 / 4', '');
    note.end();
    expect(line.textContent).toBe('Synced: 200 / 26,112 (1%)');
    expect(line.style.color).toBe('orange');
  });
});
