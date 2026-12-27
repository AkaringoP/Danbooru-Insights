/**
 * @vitest-environment jsdom
 */
import {beforeEach, describe, expect, it} from 'vitest';
import {ProfileContext} from '../../src/core/profile-context';

/** A profile page: its address, title and body. */
function page(path: string, title: string, body = ''): void {
  window.history.replaceState(null, '', path);
  document.title = title;
  document.body.innerHTML = body;
}

const row = (label: string, value: string) =>
  `<tr><th>${label}</th><td>${value}</td></tr>`;

const statistics = (...rows: string[]) =>
  `<table class="user-statistics"><tbody>${rows.join('')}</tbody></table>`;

describe('ProfileContext', () => {
  beforeEach(() => page('/', ''));

  it("reads a user's page", () => {
    page(
      '/users/42',
      'User: Some One | Danbooru',
      '<h1>Some One</h1>' +
        statistics(
          row(
            'Join Date',
            '<time datetime="2015-03-04T00:00-05:00">2015-03-04</time>',
          ),
          row('Level', ' Builder '),
        ),
    );
    const context = new ProfileContext();
    expect(context.targetUser).toEqual({
      name: 'Some One',
      normalizedName: 'Some_One',
      id: '42',
      created_at: '2015-03-04T00:00-05:00',
      joinDate: new Date('2015-03-04T00:00-05:00'),
      level_string: 'Builder',
    });
    expect(context.isValidProfile()).toBe(true);
  });

  describe('the name', () => {
    it('comes from the heading when the title does not have it', () => {
      page('/users/42', 'Danbooru', '<h1> User: other_name </h1>');
      expect(new ProfileContext().targetUser?.name).toBe('other_name');
    });

    it('is the title before the heading', () => {
      page('/users/42', 'User: a | Danbooru', '<h1>b</h1>');
      expect(new ProfileContext().targetUser?.name).toBe('a');
    });

    it('leaves no user when the page has neither', () => {
      page('/users/42', 'Danbooru');
      const context = new ProfileContext();
      expect(context.targetUser).toBeNull();
      expect(context.isValidProfile()).toBe(false);
    });
  });

  describe('the id on /profile, whose address has none', () => {
    const title = 'User: me | Danbooru';

    it('comes from the link to the messages', () => {
      page(
        '/profile',
        title,
        '<a href="/messages?search%5Bto_user_id%5D=77">Messages</a>',
      );
      expect(new ProfileContext().targetUser?.id).toBe('77');
    });

    it('comes from the link to edit the account', () => {
      page('/profile', title, '<a href="/users/88/edit">Edit</a>');
      expect(new ProfileContext().targetUser?.id).toBe('88');
    });

    it("comes from a link with the user's name, not another's", () => {
      page(
        '/profile',
        title,
        '<a href="/users/1">somebody</a>' +
          '<a href="/users/2/changes">me</a>' +
          '<a href="/users/99?x=1"> me </a>',
      );
      expect(new ProfileContext().targetUser?.id).toBe('99');
    });

    it('is null when no link has it, the user still known', () => {
      page('/profile', title, '<a href="/users/1">somebody</a>');
      const context = new ProfileContext();
      expect(context.targetUser).toMatchObject({name: 'me', id: null});
      expect(context.isValidProfile()).toBe(true);
    });
  });

  it("does not read the edit link on somebody else's page", () => {
    page(
      '/users',
      'User: other | Danbooru',
      '<a href="/users/88/edit">Edit</a>',
    );
    expect(new ProfileContext().targetUser?.id).toBeNull();
  });

  describe('the join date', () => {
    const joined = (value: string) => {
      page(
        '/users/42',
        'User: a | Danbooru',
        statistics(row('Join Date', value)),
      );
      return new ProfileContext().targetUser?.created_at;
    };

    it("is the time element's text without its datetime", () => {
      expect(joined('<time>2016-01-02</time>')).toBe('2016-01-02');
    });

    it("is the cell's text without a time element", () => {
      expect(joined(' 2017-05-06 ')).toBe('2017-05-06');
    });

    it('is now when the cell is empty or missing', () => {
      const before = Date.now();
      const empty = joined('');
      page('/users/42', 'User: a | Danbooru', statistics());
      const missing = new ProfileContext().targetUser?.created_at;
      for (const date of [empty, missing]) {
        const at = new Date(date ?? '').getTime();
        expect(at).toBeGreaterThanOrEqual(before);
        expect(at).toBeLessThanOrEqual(Date.now());
      }
    });
  });

  it('knows no level when the page gives none', () => {
    page('/users/42', 'User: a | Danbooru');
    expect(new ProfileContext().targetUser?.level_string).toBeNull();
  });

  describe('isValidProfile', () => {
    const cases: [string, boolean][] = [
      ['/profile', true],
      ['/users/42', true],
      ['/users/42/edit', false],
      ['/users', false],
      ['/posts/42', false],
    ];
    for (const [path, valid] of cases) {
      it(`is ${valid} on ${path}`, () => {
        page(path, 'User: a | Danbooru');
        expect(new ProfileContext().isValidProfile()).toBe(valid);
      });
    }
  });

  it('gives no user when reading the page throws', () => {
    page('/users/42', 'User: a | Danbooru');
    const real = document.querySelectorAll;
    document.querySelectorAll = () => {
      throw new Error('broken page');
    };
    try {
      expect(new ProfileContext().targetUser).toBeNull();
    } finally {
      document.querySelectorAll = real;
    }
  });
});
