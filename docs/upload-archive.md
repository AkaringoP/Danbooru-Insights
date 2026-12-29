# Upload archive

The collector reads Danbooru's uploads into the `upload-archive` branch, one file a UTC day. It is a first step towards the Recap's comparison data.

The script is `scripts/collect-uploads.ts`, with `scripts/collector/` beside it; the workflow is `.github/workflows/collect-uploads.yml`. The userscript never reads the archive, only the numbers `scripts/build-uploader-type-sample.ts` counts from it (see [Uploader Type](uploader-type.md)).

## Running it

```
node scripts/collect-uploads.ts --out <dir> --from <YYYY-MM-DD>
```

The script is run directly. The numeric options must be numbers above 0, and the minutes 300 at most.

Scripts import each other with the `.ts` extension, which Node needs (`rewriteRelativeImportExtensions` in `tsconfig.json`).

## The workflow

| What | When or how |
|---|---|
| Schedule | twice a day, at 09:37 and 15:23 in Korea (00:37 and 06:23 UTC); the second run makes up for a first one GitHub dropped |
| On change | at once when the workflow's file changes on `main` |
| Target | the `upload-archive` branch |
| Concurrency | one run at a time |
| Filling | its first runs fill the days from 2025-12-01, five hours a run |

After each day's collection the workflow also checks the age of Uploader Type's sample (see [Uploader Type](uploader-type.md)).

## What a day file holds

- The posts Danbooru received on one UTC day that are neither deleted nor banned when read, with all their tags.
- The file is `<Recap year>/<day>.json.gz`, the Recap year running December 1 to November 30.
- It holds columns and a tag list (`scripts/collector/day-file.ts`).
- The day is read once it is `--lag-days` (7) old and is not followed after. The file says when it was read and holds each post's `updated_at`.

## When a day is written

A day is written whole or not at all, so a stopped run is continued by running it again.

| Case | What happens |
|---|---|
| Fewer posts than Danbooru's own count of the day | read once more and, still short, the run ends with the day unwritten (`readDay`) |
| No count (Danbooru gives none when counting takes too long) | the posts are written unchecked, with a warning (`judgeReading`) |
| No posts at all | the run ends (`judgeReading`) |

## Pacing

The rules are in `scripts/collector/pacing.ts`.

- One request at a time, through the system's curl.
- The User-Agent names the collector and this repository.
- A pause of at least a second follows every answer.
- A refusal (429 or a Cloudflare challenge) is waited out for a minute or more, the pause is doubled for the rest of the run, and the run ends at the third.
- A 200 that is not JSON is tried again as a request without an answer. A challenge page among them is still a refusal.
