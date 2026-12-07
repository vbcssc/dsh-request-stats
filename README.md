# dsh-request-stats

Per-request usage statistics for the DeepSeek Harness Web GUI, rendered as a
first-level Settings page: model, token accounting, cost, first-token latency,
total time, and output throughput for every model call this machine makes.

The Host measures every request as it streams and keeps the records on disk, so
the page shows a machine-wide history that survives session switches and
restarts rather than the usage of the conversation currently open.

## What the page shows

One row per settled request, newest first:

| Column | Content |
|---|---|
| Model | Provider model id, with its provider route beneath it |
| Group | `Conversation` for a normal turn, `Auxiliary` for a plugin call (a digest, a title) with its stated purpose |
| TOKEN | `↓` billed input, `↑` output, and the summed total |
| Cost | Billed amount under the configured unit prices, or why no amount exists |
| Latency | First token, total time, and output tokens per second |
| Time | Local dispatch time, plus the failure reason for a request that did not complete |

Above the table, three cards total the requests, the tokens, and the cost stored
on this machine.

## Cost is configured, never assumed

The harness carries no model prices, and a hardcoded price table would silently
bill a route the deployment does not actually pay that rate for. The page
therefore ships an empty price table and an editor for it: input, cache read,
cache write, and output, priced per million tokens.

A request whose route has no price reads `Unpriced`, and a row that prices only
some of the buckets the request used reads `Incomplete price`. Neither is
counted into the total cost, and the total card states how many requests were
excluded, so an incomplete price can never pass for a small bill.

## Reading the measurements

- **First token** is dispatch to the first *visible* delta. Reasoning deltas
  count, tool-call argument fragments do not: a request whose answer had not
  started has no first token yet.
- **Total time** is dispatch to stream settlement, which includes the queueing
  and transport time before the provider starts answering.
- **Output TPS** divides output tokens by the decode window — first token to
  settlement — because that window is what the rate describes. A stream with no
  first token has no decode window and reports no rate instead of an infinite one.
- A stream that ends without a terminal chunk is recorded as `STREAM_TRUNCATED`,
  so a provider that drops the connection does not vanish from the statistics.

## Configuration

| Field | Default | Meaning |
|---|---|---|
| `retentionDays` | `30` | Days a request stays in the history; older ones age out |
| `flushDelayMs` | `2000` | How long a settled request waits before reaching disk |
| `maxPageSize` | `500` | Largest page the listing route will answer with |
| `currency` | `USD` | Currency the prices are denominated in; stated in the column headers so an amount is never read as the wrong money |
| `path` | `<dsh home>/request-stats/<profile>/requests.json` | Where the document lives; one per profile, so profiles never overwrite each other |

```yaml
- id: request-stats
  name: dsh-request-stats
  config:
    retentionDays: 90
```

Records and prices live in one JSON document written atomically (a sibling file,
then a rename), so an interrupted write costs the newest flush rather than the
whole history. A document this version cannot read is discarded with a warning
instead of being misread.

## Routes

Both sit on the authenticated `/api` channel the shell already serves:

- `GET /api/request-stats/requests?limit=&offset=` — one page of the listing,
  with totals over everything stored and the current price table.
- `GET /api/request-stats/prices` — the price table.
- `POST /api/request-stats/prices` — replace the price table. A cross-origin
  write is refused with 403; an empty row is how the page deletes a route's price.

## Model experience

The plugin adds no tool and no prompt text. The model sees exactly the request it
would have seen without it: the measurement wraps the stream, forwards every
chunk unchanged, and only writes to its own store afterwards. Nothing here
appends to a session log or enters a conversation's history.

## Install

```sh
cd <this directory>
pnpm install --offline
pnpm build
```

Then point a profile at the package and restart that profile's Host:

```yaml
# the profile's package.json
"dependencies": { "dsh-request-stats": "link:<absolute path to this directory>" }
```

```yaml
# the profile's cordis.patch.yml, or the bundle row it already carries
- insert:
    - id: request-stats
      name: dsh-request-stats
      config: {}
```

## Checks

```sh
pnpm test     # recorder, pricing, and store behaviour
pnpm check    # built browser half: loader id, exports, baseline imports
```
