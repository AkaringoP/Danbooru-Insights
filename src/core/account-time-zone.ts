/**
 * The viewer's Danbooru account time zone, in which Danbooru reads dates and
 * counts days and months (danbooru/danbooru `75a7dcc`, 2026-12-16):
 *
 * - Every request runs with `Time.zone` set to the account's zone
 *   (`SessionLoader`, `User#time_zone`); a logged-out viewer gets the default,
 *   `Eastern Time (US & Canada)`.
 * - A bare date in a search (`date:2026-01-01...2026-02-01`) is that day's
 *   midnight in the zone (`RangeParser`, `Time.zone.parse`).
 * - Reports bucket by days and months in the zone and read `from` / `to` as
 *   its dates, `to` included whole (`Report#dataframe` passes
 *   `user.time_zone`, `Aggregatable#timeseries` / `#date_range`).
 * - `created_at` in JSON is written in the zone.
 *
 * The page carries the zone's Rails name (`<body data-current-user-time-zone>`,
 * e.g. `Seoul`); the browser needs an IANA id. {@link RAILS_TIME_ZONES} is
 * ActiveSupport's `TimeZone::MAPPING` (activesupport 8.1.4.1, the version in
 * Danbooru's Gemfile.lock at `75a7dcc`). An account may also hold an IANA id
 * itself (Danbooru validates the zone with `Time.find_zone`), which is used
 * as it is when the browser knows it.
 */
import {createLogger} from './logger';
import {viewerTimeZone} from './sync-meta';

const log = createLogger('AccountTimeZone');

/** Danbooru's zone for an account that set none, and for logged-out viewers. */
export const DANBOORU_DEFAULT_TIME_ZONE = 'Eastern Time (US & Canada)';

/** The zone used when the account's cannot be read by the browser. */
const FALLBACK_IANA_ZONE = 'Etc/UTC';

/** ActiveSupport's Rails zone names and the IANA ids they stand for. */
export const RAILS_TIME_ZONES: Readonly<Record<string, string>> = {
  'International Date Line West': 'Etc/GMT+12',
  'Midway Island': 'Pacific/Midway',
  'American Samoa': 'Pacific/Pago_Pago',
  Hawaii: 'Pacific/Honolulu',
  Alaska: 'America/Juneau',
  'Pacific Time (US & Canada)': 'America/Los_Angeles',
  Tijuana: 'America/Tijuana',
  'Mountain Time (US & Canada)': 'America/Denver',
  Arizona: 'America/Phoenix',
  Chihuahua: 'America/Chihuahua',
  Mazatlan: 'America/Mazatlan',
  'Central Time (US & Canada)': 'America/Chicago',
  Saskatchewan: 'America/Regina',
  Guadalajara: 'America/Mexico_City',
  'Mexico City': 'America/Mexico_City',
  Monterrey: 'America/Monterrey',
  'Central America': 'America/Guatemala',
  'Eastern Time (US & Canada)': 'America/New_York',
  'Indiana (East)': 'America/Indiana/Indianapolis',
  Bogota: 'America/Bogota',
  Lima: 'America/Lima',
  Quito: 'America/Lima',
  'Atlantic Time (Canada)': 'America/Halifax',
  Caracas: 'America/Caracas',
  'La Paz': 'America/La_Paz',
  Santiago: 'America/Santiago',
  Asuncion: 'America/Asuncion',
  Newfoundland: 'America/St_Johns',
  Brasilia: 'America/Sao_Paulo',
  'Buenos Aires': 'America/Argentina/Buenos_Aires',
  Montevideo: 'America/Montevideo',
  Georgetown: 'America/Guyana',
  'Puerto Rico': 'America/Puerto_Rico',
  Greenland: 'America/Nuuk',
  'Mid-Atlantic': 'Atlantic/South_Georgia',
  Azores: 'Atlantic/Azores',
  'Cape Verde Is.': 'Atlantic/Cape_Verde',
  Dublin: 'Europe/Dublin',
  Edinburgh: 'Europe/London',
  Lisbon: 'Europe/Lisbon',
  London: 'Europe/London',
  Casablanca: 'Africa/Casablanca',
  Monrovia: 'Africa/Monrovia',
  UTC: 'Etc/UTC',
  Belgrade: 'Europe/Belgrade',
  Bratislava: 'Europe/Bratislava',
  Budapest: 'Europe/Budapest',
  Ljubljana: 'Europe/Ljubljana',
  Prague: 'Europe/Prague',
  Sarajevo: 'Europe/Sarajevo',
  Skopje: 'Europe/Skopje',
  Warsaw: 'Europe/Warsaw',
  Zagreb: 'Europe/Zagreb',
  Brussels: 'Europe/Brussels',
  Copenhagen: 'Europe/Copenhagen',
  Madrid: 'Europe/Madrid',
  Paris: 'Europe/Paris',
  Amsterdam: 'Europe/Amsterdam',
  Berlin: 'Europe/Berlin',
  Bern: 'Europe/Zurich',
  Zurich: 'Europe/Zurich',
  Rome: 'Europe/Rome',
  Stockholm: 'Europe/Stockholm',
  Vienna: 'Europe/Vienna',
  'West Central Africa': 'Africa/Algiers',
  Bucharest: 'Europe/Bucharest',
  Cairo: 'Africa/Cairo',
  Helsinki: 'Europe/Helsinki',
  Kyiv: 'Europe/Kyiv',
  Riga: 'Europe/Riga',
  Sofia: 'Europe/Sofia',
  Tallinn: 'Europe/Tallinn',
  Vilnius: 'Europe/Vilnius',
  Athens: 'Europe/Athens',
  Istanbul: 'Europe/Istanbul',
  Minsk: 'Europe/Minsk',
  Jerusalem: 'Asia/Jerusalem',
  Harare: 'Africa/Harare',
  Pretoria: 'Africa/Johannesburg',
  Kaliningrad: 'Europe/Kaliningrad',
  Moscow: 'Europe/Moscow',
  'St. Petersburg': 'Europe/Moscow',
  Volgograd: 'Europe/Volgograd',
  Samara: 'Europe/Samara',
  Kuwait: 'Asia/Kuwait',
  Riyadh: 'Asia/Riyadh',
  Nairobi: 'Africa/Nairobi',
  Baghdad: 'Asia/Baghdad',
  Tehran: 'Asia/Tehran',
  'Abu Dhabi': 'Asia/Muscat',
  Muscat: 'Asia/Muscat',
  Baku: 'Asia/Baku',
  Tbilisi: 'Asia/Tbilisi',
  Yerevan: 'Asia/Yerevan',
  Kabul: 'Asia/Kabul',
  Ekaterinburg: 'Asia/Yekaterinburg',
  Islamabad: 'Asia/Karachi',
  Karachi: 'Asia/Karachi',
  Tashkent: 'Asia/Tashkent',
  Chennai: 'Asia/Kolkata',
  Kolkata: 'Asia/Kolkata',
  Mumbai: 'Asia/Kolkata',
  'New Delhi': 'Asia/Kolkata',
  Kathmandu: 'Asia/Kathmandu',
  Dhaka: 'Asia/Dhaka',
  'Sri Jayawardenepura': 'Asia/Colombo',
  Almaty: 'Asia/Almaty',
  Astana: 'Asia/Almaty',
  Novosibirsk: 'Asia/Novosibirsk',
  Rangoon: 'Asia/Yangon',
  Bangkok: 'Asia/Bangkok',
  Hanoi: 'Asia/Bangkok',
  Jakarta: 'Asia/Jakarta',
  Krasnoyarsk: 'Asia/Krasnoyarsk',
  Beijing: 'Asia/Shanghai',
  Chongqing: 'Asia/Chongqing',
  'Hong Kong': 'Asia/Hong_Kong',
  Urumqi: 'Asia/Urumqi',
  'Kuala Lumpur': 'Asia/Kuala_Lumpur',
  Singapore: 'Asia/Singapore',
  Taipei: 'Asia/Taipei',
  Perth: 'Australia/Perth',
  Irkutsk: 'Asia/Irkutsk',
  Ulaanbaatar: 'Asia/Ulaanbaatar',
  Seoul: 'Asia/Seoul',
  Osaka: 'Asia/Tokyo',
  Sapporo: 'Asia/Tokyo',
  Tokyo: 'Asia/Tokyo',
  Yakutsk: 'Asia/Yakutsk',
  Darwin: 'Australia/Darwin',
  Adelaide: 'Australia/Adelaide',
  Canberra: 'Australia/Canberra',
  Melbourne: 'Australia/Melbourne',
  Sydney: 'Australia/Sydney',
  Brisbane: 'Australia/Brisbane',
  Hobart: 'Australia/Hobart',
  Vladivostok: 'Asia/Vladivostok',
  Guam: 'Pacific/Guam',
  'Port Moresby': 'Pacific/Port_Moresby',
  Magadan: 'Asia/Magadan',
  Srednekolymsk: 'Asia/Srednekolymsk',
  'Solomon Is.': 'Pacific/Guadalcanal',
  'New Caledonia': 'Pacific/Noumea',
  Fiji: 'Pacific/Fiji',
  Kamchatka: 'Asia/Kamchatka',
  'Marshall Is.': 'Pacific/Majuro',
  Auckland: 'Pacific/Auckland',
  Wellington: 'Pacific/Auckland',
  "Nuku'alofa": 'Pacific/Tongatapu',
  'Tokelau Is.': 'Pacific/Fakaofo',
  'Chatham Is.': 'Pacific/Chatham',
  Samoa: 'Pacific/Apia',
};

/** The account's zone as Danbooru names it (a Rails name, or an IANA id). */
export function accountTimeZone(): string {
  return viewerTimeZone() ?? DANBOORU_DEFAULT_TIME_ZONE;
}

const knownZones = new Map<string, boolean>();

/** Whether the browser knows `zone` as an IANA id (asked once per zone). */
function isKnownIanaZone(zone: string): boolean {
  let known = knownZones.get(zone);
  if (known === undefined) {
    try {
      new Intl.DateTimeFormat('en-US', {timeZone: zone});
      known = true;
    } catch {
      known = false;
    }
    knownZones.set(zone, known);
  }
  return known;
}

/**
 * The IANA id of a zone as Danbooru names it, or null when neither the
 * mapping nor the browser knows it.
 */
export function ianaZoneOf(zone: string): string | null {
  const mapped = Object.prototype.hasOwnProperty.call(RAILS_TIME_ZONES, zone)
    ? RAILS_TIME_ZONES[zone]
    : zone;
  return isKnownIanaZone(mapped) ? mapped : null;
}

let warnedZone: string | null = null;

/**
 * The account's zone as an IANA id. A zone the browser cannot read falls
 * back to UTC (logged once): the dates may then be off by the zone's offset.
 */
export function accountIanaZone(): string {
  const zone = accountTimeZone();
  const iana = ianaZoneOf(zone);
  if (iana) return iana;
  if (warnedZone !== zone) {
    warnedZone = zone;
    log.warn('Unknown account time zone, using UTC', {zone});
  }
  return FALLBACK_IANA_ZONE;
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();

function dayFormat(zone: string): Intl.DateTimeFormat {
  let format = dayFormats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormats.set(zone, format);
  }
  return format;
}

/**
 * `YYYY-MM-DD` of the day an instant falls in, in `zone` (default: the
 * account's), or null when the instant cannot be read.
 */
export function zonedDateString(
  instant: Date | number | string,
  zone: string = accountIanaZone(),
): string | null {
  const t = new Date(instant).getTime();
  if (Number.isNaN(t)) return null;
  const parts = dayFormat(zone).formatToParts(new Date(t));
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  const year = part('year').padStart(4, '0');
  return `${year}-${part('month')}-${part('day')}`;
}

/**
 * What a monthly history counted in `zone` is marked with
 * (`historyBasis`, `MonthlyCountRecord.basis`): `'utc'` for UTC, the mark
 * every history had before months followed the account's zone, so a UTC
 * account keeps its cache; `tz:<IANA id>` for any other zone.
 */
export function historyBasisOf(zone: string): string {
  return zone === 'Etc/UTC' || zone === 'UTC' ? 'utc' : `tz:${zone}`;
}

/** {@link historyBasisOf} the account's zone. */
export function accountHistoryBasis(): string {
  return historyBasisOf(accountIanaZone());
}
