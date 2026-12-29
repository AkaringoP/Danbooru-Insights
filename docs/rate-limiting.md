# Rate limiting

Danbooru's server limits, the Cloudflare edge limit and the client's limiter, `RateLimitedFetch` (`src/core/rate-limiter.ts`, `src/core/rate-lane.ts`, values in `src/config.ts`). Which endpoint is used for what is in [API endpoints](../.claude/rules/api-endpoints.md).

## Server-side limits

From the Danbooru `production` source, checked 2026-11-11. There is no single global limit but a token bucket per action, keyed separately by user, IP range and session.

| Action | Limit | Source |
|---|---|---|
| `/counts/posts.json` | 1 req/s, burst 15 (since 2026-11-05) | `app/policies/post_query_policy.rb` |
| `/reports/posts.json` (logged-in viewers only; a logged-out request gets 403 before the limit is checked) | 1 req / 3 s, burst 15 | `app/policies/report_policy.rb` (`show?`, `rate_limit_for_show`) |
| `/related_tag.json` | 1 req/s, burst 30 | `app/policies/related_tag_query_policy.rb` |
| Other reads (`/posts.json`, …) | no Rails limit | `rate_limit_for_read` in `app/policies/application_policy.rb` |

- A request sent while over the limit costs another second's worth of points (floor −30).
- The Rails limits put an `X-Rate-Limit` header on both successful responses and 429s. A 429 keeps it.
- A response cached publicly drops the header (`skip_session_if_publicly_cached` in `application_controller.rb`). Most `/related_tag.json` answers are cached so (4 hours, a search that does not depend on the viewer), so they come without it.
- The often-quoted "10 req/s overall" is not in the repository: no `limit_req` in `config/nginx.conf`, no rack-attack-style middleware (checked 2026-11-13).

## Edge (Cloudflare) limit

The rule is not public. Measured 2026-11-13, an edge 429 has:

- `server: cloudflare`;
- a `cf-mitigated: challenge` header;
- a "Just a moment..." challenge page (HTML) as its body;
- no `X-Rate-Limit` or `Retry-After`.

So a Cloudflare rate-limiting rule issues a challenge instead of a block, and fetch, unable to solve it, sees only a 429. Requests often pass again once the rate drops.

### The criterion

It looks like a count per minute (measured 2026-11-15, not settled):

- The requests in the 60 s before a refused one were 181, 187, 190, 191, 202, 219 and 228.
- A request was refused right after a 5 s pause had brought the 10 s window down to 20 (the 60 s window stayed at 190 → 191).
- The boundary moves between runs: 188–228 have also passed.
- Every run without a 429 peaked at 182 or below in 60 s.
- On a day the server is fast (about 0.8 s a page), a 5-worker sync reaches 190–223 a minute and meets the boundary.

Two earlier candidates are ruled out:

- "About 50 per 10 s": it came from two refusals at 49 on 2026-11-13, but see the refusal at 20 above.
- "About 240 per 2 minutes": 305 passed in 120 s.

A per-minute budget is on hold. Measure anew with `sent*` / `peakOk*` in the diagnostic log's `429 received` entries and with `Sync traffic` (see [Debugging](debugging.md)).

## The client

There is one token bucket plus a lane per server action. The exact values are in `CONFIG.RATE_LIMITER` in `src/config.ts`.

### General queue

| Setting | Value |
|---|---|
| Concurrent requests | 8 |
| Rate | 4.5 req/sec |
| Burst | 1 |
| Jitter | 0–50 ms |

From one tab this gives at most 6 requests in any second, 47 in any 10 s and about 270 in any minute. The cap was set below the candidate "about 50 per 10 s"; that candidate is ruled out, but the cap stays.

For comparison:

- 6 req/sec allows 7 per second and 61 per 10 s.
- 9 req/sec with a burst of 9 (burst equal to the rate) reaches 16 per second and 98 per 10 s when Grass and a sync overlap.

A large account's Full Sync is paced by its worker count (`SYNC_WORKERS` 5, about 3.5 req/s on average), not by this cap. The cap only trims the bursts when responses come back fast (see [Sync strategies](../.claude/rules/sync-strategies.md)).

### One limiter per tab

Grass, UserAnalytics and TagAnalytics share the one limiter `main.ts` builds. It is a required constructor argument (gate 4 rule 11). The 4th argument of `RateLimitedFetch` is the burst (it defaults to the rate, for tests).

### Lanes

Counts, reports and related_tag requests each wait in their own lane (`src/core/rate-lane.ts`).

- A lane sends only while its local estimate of the server bucket holds 2 points or more (1 point of slack) and fewer than 2 of its requests are in flight.
- The estimate starts from the values in the table above. It is then corrected by the `X-Rate-Limit` of every response that carries one, which also reflects other tabs using the same bucket. A publicly cached reply has none and leaves the estimate as sending made it.
- A lane request also takes a general-bucket token, so counts and reports together stay within the 6 / 47 caps above.
- Dispatch takes "the earliest request whose lane is ready", so a waiting lane never holds up a sync.
- An unknown path that sends `X-Rate-Limit` gets a lane of its own.

### Wake-up and turns

There is one scheduled wake-up for the whole queue (`scheduleWake`). A timer per refusal would make tens of thousands of timers for 250 waiting requests.

`rateLimiter.group(priority)` gives a view of the same limiter whose waiting requests take their turn by that number (lower first, then age), changeable while they wait. So a 📊 click does not wait behind the popover it closes:

| Preview popover requests | Priority |
|---|---|
| Top sections | 0 |
| Activity strip and abandoned check | 1 |
| All of them, once the popover is closed | 2 |

## Multiple tabs (TabCoordinator)

In multi-tab use on one IP, rps and concurrency are divided by the number of tabs that are sending.

- A tab is sending from its first request until 2 s without one (`onBusyChange`). A tab standing idle takes no share.
- A copy of the script from before v10 always counts.
- The share is not rounded down: 2 tabs get 2.25 each of 4.5.
- The burst of 1 stays per tab, so with N tabs the worst second is about 5 + N requests.

## 429 handling

### Which limit answered

| 429 | What waits |
|---|---|
| With `X-Rate-Limit` (a Rails per-action limit) | Only its lane: no global pause, no halved rate, no notice to other tabs |
| Without the header (the edge) | The global pause below |

`backoffRemainingMs()` means the global pause only.

### Global backoff

A 429 without the header pauses the whole queue for `Retry-After` if present, otherwise `CONFIG.BACKOFF_DURATION_MS` (5 s), and notifies the other tabs (`backoffFromResponse`, clamped to `[1s, CONFIG.MAX_BACKOFF_MS]`).

`backoffFromResponse` also has a path that computes `(cost − floor points) / rate` seconds + 0.5 s from `X-Rate-Limit`, but such 429s go to the lanes.

### Slow start and adaptive rate

- After a pause, sending resumes with 1 token / 2 concurrent for 5 s, because a full bucket and the waiting timers firing at once cause the next 429.
- Every 429 outside a pause halves the rate and concurrency (floor 25%). Every 20 s without a 429 restores 25 points.
- Recovery is capped one step (25 points) below the rate the 429 came at. Without the cap, holding at 0.5 and recovering to 0.56–0.75 drew a 429 within seconds each time, a sawtooth.
- The cap rises one step per 2 minutes without a 429.
- A 429 during slow start (right after a pause) is read as "the pause was shorter than the server's penalty": rate and cap stay and only the pause doubles (5→10→20 s…, up to `MAX_BACKOFF_MS`, or the server's wait if it gives one).

In practice Danbooru's edge 429s come as HTML without `X-Rate-Limit`, so following the server's wait never applies. Slow start and the adaptive rate are the real defence.

## Simulation

`test/common/rate-limiter-sim.test.ts` runs the real limiter against a model of Danbooru's server limits (`test/helpers/server-bucket.ts`, `rate_limit.rb` as is). It asserts the 1 s and 10 s caps, the 429 count and losses. When changing the limiter, check these numbers first.
