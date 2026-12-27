import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  DANBOORU_DEFAULT_TIME_ZONE,
  RAILS_TIME_ZONES,
  accountHistoryBasis,
  accountIanaZone,
  accountTimeZone,
  historyBasisOf,
  ianaZoneOf,
  zonedDateString,
} from '../../src/core/account-time-zone';

/** A page whose body says the account's time zone is `zone`. */
function onPage(zone: string | undefined): void {
  vi.stubGlobal('document', {
    body: {dataset: zone ? {currentUserTimeZone: zone} : {}},
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('accountTimeZone', () => {
  it("reads the body's zone", () => {
    onPage('Seoul');
    expect(accountTimeZone()).toBe('Seoul');
    expect(accountIanaZone()).toBe('Asia/Seoul');
  });

  it("is Danbooru's default without one (logged out, or no page)", () => {
    onPage(undefined);
    expect(accountTimeZone()).toBe(DANBOORU_DEFAULT_TIME_ZONE);
    expect(accountIanaZone()).toBe('America/New_York');
    vi.unstubAllGlobals();
    expect(accountTimeZone()).toBe(DANBOORU_DEFAULT_TIME_ZONE);
  });

  it('falls back to UTC for a zone the browser cannot read', () => {
    onPage('Atlantis');
    expect(accountIanaZone()).toBe('Etc/UTC');
    expect(accountHistoryBasis()).toBe('utc');
  });
});

describe('ianaZoneOf', () => {
  it('maps Rails names and takes IANA ids as they are', () => {
    expect(ianaZoneOf('Eastern Time (US & Canada)')).toBe('America/New_York');
    expect(ianaZoneOf('UTC')).toBe('Etc/UTC');
    expect(ianaZoneOf('Europe/Berlin')).toBe('Europe/Berlin');
    expect(ianaZoneOf('Atlantis')).toBeNull();
    expect(ianaZoneOf('toString')).toBeNull();
  });

  it('knows every zone of the mapping', () => {
    const names = Object.keys(RAILS_TIME_ZONES);
    expect(names).toHaveLength(152);
    expect(names.filter(n => ianaZoneOf(n) === null)).toEqual([]);
  });
});

describe('zonedDateString', () => {
  it('is the date in the zone', () => {
    const t = '2026-12-31T23:30:00Z';
    expect(zonedDateString(t, 'Etc/UTC')).toBe('2026-12-31');
    expect(zonedDateString(t, 'Asia/Tokyo')).toBe('2027-01-01');
    expect(zonedDateString(t, 'Pacific/Honolulu')).toBe('2026-12-31');
    expect(zonedDateString('2005-01-01T03:00:00Z', 'America/New_York')).toBe(
      '2004-12-31',
    );
    expect(zonedDateString('nope', 'Etc/UTC')).toBeNull();
  });
});

describe('historyBasisOf', () => {
  it("keeps UTC's old mark and names any other zone", () => {
    expect(historyBasisOf('Etc/UTC')).toBe('utc');
    expect(historyBasisOf('Asia/Seoul')).toBe('tz:Asia/Seoul');
  });
});
