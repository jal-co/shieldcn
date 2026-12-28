/**
 * shieldcn
 * lib/cache
 *
 * Two-tier caching layer for provider responses.
 *
 * Tier 1: In-memory LRU cache (fast, dies on cold start)
 * Tier 2: Upstash Redis (persistent across invocations, optional)
 *
 * If UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set,
 * both tiers are used. Otherwise falls back to memory-only.
 *
 * Also handles per-provider backoff when upstreams return 429/503.
 */

import { LRUCache } from "lru-cache"
import { Redis } from "@upstash/redis"

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CachedValue<T> {
  data: T
  ts: number // timestamp when cached
}

// ---------------------------------------------------------------------------
// In-memory LRU (Tier 1)
// ---------------------------------------------------------------------------

const memoryCache = new LRUCache<string, CachedValue<unknown>>({
  max: 2000,          // max entries
  ttl: 1000 * 60 * 5, // 5 min default TTL
})

// ---------------------------------------------------------------------------
// Upstash Redis (Tier 2, optional)
// ---------------------------------------------------------------------------

let redis: Redis | null = null

function getRedis(): Redis | null {
  if (redis) return redis
  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) return null
  redis = new Redis({ url, token })
  return redis
}

// ---------------------------------------------------------------------------
// Provider backoff tracking
// ---------------------------------------------------------------------------

interface BackoffState {
  until: number   // don't hit this provider until this timestamp
  count: number   // consecutive failures
}

const backoff = new Map<string, BackoffState>()

/** Max backoff: 5 minutes */
const MAX_BACKOFF_MS = 5 * 60 * 1000

/** How long after a window ends a new failure still counts as the same outage. */
const BACKOFF_MEMORY_MS = MAX_BACKOFF_MS

/**
 * Backoff state used to live only in a per-instance Map, so under N
 * concurrent serverless instances the effective upstream request rate was
 * N× the intended budget — a 429 recorded on one instance did nothing to
 * protect the others, and each independently re-alerted on what was really
 * one outage. When Redis is configured, state is mirrored there (keyed with
 * a TTL that outlives the window, so the next failure knows how many came
 * before it, and self-expires) and consulted
 * whenever the local in-memory copy doesn't already show an active window —
 * that only happens on a cache-miss request (already about to hit the
 * network) or the first failure on a fresh instance, so this doesn't add
 * Redis latency to the common warm-cache path.
 */
function backoffRedisKey(provider: string): string {
  return `shieldcn:backoff:${provider}`
}

/** The shared state, `null` when there is none, `undefined` when Redis can't say. */
async function getRemoteBackoff(provider: string): Promise<BackoffState | null | undefined> {
  const r = getRedis()
  if (!r) return undefined
  try {
    return await r.get<BackoffState>(backoffRedisKey(provider))
  } catch {
    return undefined
  }
}

async function setRemoteBackoff(provider: string, state: BackoffState): Promise<void> {
  const r = getRedis()
  if (!r) return
  try {
    const ttlSeconds = Math.max(1, Math.ceil((state.until + BACKOFF_MEMORY_MS - Date.now()) / 1000))
    await r.set(backoffRedisKey(provider), state, { ex: ttlSeconds })
  } catch {
    // Best effort — the local in-memory copy still protects this instance.
  }
}

async function clearRemoteBackoff(provider: string): Promise<void> {
  const r = getRedis()
  if (!r) return
  try {
    await r.del(backoffRedisKey(provider))
  } catch {
    // Best effort.
  }
}

/**
 * Check if a provider is currently in backoff — locally, and (when Redis is
 * configured and the local Map doesn't already know) against the shared
 * remote state so one instance's backoff protects every instance.
 *
 * Eventual-consistency tradeoff, deliberate: once this instance hydrates a
 * window from Redis, it trusts that local copy for the rest of the window
 * rather than re-checking Redis on every call — otherwise every request to a
 * currently-backed-off provider would cost a Redis round trip. That means an
 * early `clearBackoff` from another instance (upstream recovered faster than
 * the backoff delay assumed) won't reach an instance that already hydrated
 * until its local copy's `until` naturally elapses — bounded by the same
 * 15s–300s window the backoff would have run for anyway. A naturally
 * *expiring* backoff never has this gap: every instance agrees on the same
 * `until` timestamp from the start.
 */
export async function isBackedOff(provider: string): Promise<boolean> {
  const state = backoff.get(provider)
  if (state && Date.now() < state.until) return true

  const remote = await getRemoteBackoff(provider)
  if (remote && Date.now() < remote.until) {
    backoff.set(provider, remote) // hydrate the local copy
    return true
  }
  return false
}

/**
 * Record a rate limit or server error for a provider.
 * Applies exponential backoff: 15s, 30s, 60s, 120s, 300s.
 *
 * Also surfaces a provider alert (Sentry issue) on the request that *starts*
 * a backoff cycle — when there is no active backoff window. Subsequent
 * blocked requests within the same window don't re-alert, so this stays
 * roughly one alert per outage rather than one per request (or, with Redis
 * configured, one per outage across every instance rather than one per
 * instance). This is the single chokepoint every provider funnels rate
 * limits / 5xx through (via githubFetch, handleUpstreamStatus, or
 * provider-fetch), so adding it here gives every provider rate-limit
 * alerting, not just GitHub.
 *
 * @param provider - provider name (e.g. "github", "npm")
 * @param status - upstream HTTP status that triggered the backoff, if known
 */
export async function recordBackoff(provider: string, status?: number): Promise<void> {
  let state = backoff.get(provider)
  if (!state || Date.now() >= state.until) {
    // No active local window — check whether another instance already
    // started this cycle before deciding whether this is a "new" one.
    const remote = await getRemoteBackoff(provider)
    if (remote !== undefined) state = remote ?? undefined
    if (state && Date.now() >= state.until + BACKOFF_MEMORY_MS) state = undefined
  }

  const newCycle = !state || Date.now() >= state.until
  const count = (state?.count ?? 0) + 1
  const delay = Math.min(15000 * Math.pow(2, count - 1), MAX_BACKOFF_MS)
  const newState: BackoffState = { until: Date.now() + delay, count }
  backoff.set(provider, newState)
  await setRemoteBackoff(provider, newState)

  if (newCycle) {
    reportProviderAlert({
      provider,
      reason: status === 503 ? "unavailable" : "rate_limit",
      status,
      message: status === 503
        ? `${provider} API unavailable (503)`
        : status
          ? `${provider} API rate limited (${status})`
          : `${provider} API rate limited`,
    })
  }
}

/**
 * Clear backoff for a provider (on successful request).
 */
export async function clearBackoff(provider: string): Promise<void> {
  backoff.delete(provider)
  await clearRemoteBackoff(provider)
}

// ---------------------------------------------------------------------------
// Per-provider rate limit budgets
// ---------------------------------------------------------------------------

interface RateBudget {
  tokens: number       // current tokens available
  max: number          // max tokens
  refillRate: number   // tokens per second
  lastRefill: number   // last refill timestamp
}

const budgets = new Map<string, RateBudget>()

/**
 * Default rate budgets per provider.
 * These are conservative estimates to stay well under upstream limits.
 * Providers not listed here have no budget (unlimited).
 */
const PROVIDER_BUDGETS: Record<string, { max: number; refillRate: number }> = {
  npm:           { max: 50, refillRate: 5 },      // npm is generous but let's be safe
  pypi:          { max: 30, refillRate: 3 },
  discord:       { max: 20, refillRate: 2 },
  docker:        { max: 30, refillRate: 3 },
  bluesky:       { max: 30, refillRate: 3 },
  youtube:       { max: 10, refillRate: 1 },      // YouTube API is strict
  reddit:        { max: 20, refillRate: 2 },
  crates:        { max: 30, refillRate: 3 },
  homebrew:      { max: 30, refillRate: 3 },
  packagist:     { max: 30, refillRate: 3 },
  rubygems:      { max: 30, refillRate: 3 },
  nuget:         { max: 30, refillRate: 3 },
  pub:           { max: 30, refillRate: 3 },
  mastodon:      { max: 20, refillRate: 2 },
  lemmy:         { max: 20, refillRate: 2 },
  hackernews:    { max: 20, refillRate: 2 },
  opencollective:{ max: 20, refillRate: 2 },
  vscode:        { max: 20, refillRate: 2 },
  codecov:       { max: 20, refillRate: 2 },
  wakatime:      { max: 10, refillRate: 1 },
  bundlephobia:  { max: 20, refillRate: 2 },
  cocoapods:     { max: 20, refillRate: 2 },
  maven:         { max: 20, refillRate: 2 },
  jsr:           { max: 30, refillRate: 3 },
  skills:        { max: 10, refillRate: 1 },      // skills.sh: 60 req/min unauthenticated
  // github is handled by the token pool, not budgeted here
}

/**
 * Try to consume a rate limit token for a provider.
 * Returns true if the request is allowed, false if budget exhausted.
 */
export function consumeBudget(provider: string): boolean {
  const config = PROVIDER_BUDGETS[provider]
  if (!config) return true // no budget configured = unlimited

  let budget = budgets.get(provider)
  if (!budget) {
    budget = {
      tokens: config.max,
      max: config.max,
      refillRate: config.refillRate,
      lastRefill: Date.now(),
    }
    budgets.set(provider, budget)
  }

  // Refill tokens based on elapsed time
  const now = Date.now()
  const elapsed = (now - budget.lastRefill) / 1000
  budget.tokens = Math.min(budget.max, budget.tokens + elapsed * budget.refillRate)
  budget.lastRefill = now

  if (budget.tokens < 1) return false

  budget.tokens -= 1
  return true
}

// ---------------------------------------------------------------------------
// Cache key helpers
// ---------------------------------------------------------------------------

function cacheKey(provider: string, ...parts: string[]): string {
  return `shieldcn:${provider}:${parts.join(":")}`
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Get a cached value. Checks memory first, then Redis.
 * Returns undefined on miss.
 */
export async function cacheGet<T>(key: string): Promise<T | undefined> {
  const entry = await cacheGetEntry<T>(key)
  return entry?.data
}

/**
 * Like {@link cacheGet} but returns the full cache entry, including `ts` (the
 * time the value was written). Callers that need to reason about how old a
 * cached value is — e.g. to escalate when a last-known-good value has been
 * served for too long — use this instead of {@link cacheGet}.
 */
export async function cacheGetEntry<T>(key: string): Promise<CachedValue<T> | undefined> {
  // Tier 1: memory
  const mem = memoryCache.get(key) as CachedValue<T> | undefined
  if (mem) return mem

  // Tier 2: Redis
  const r = getRedis()
  if (r) {
    try {
      const val = await r.get<CachedValue<T>>(key)
      if (val) {
        // Backfill memory cache
        memoryCache.set(key, val as CachedValue<unknown>)
        return val
      }
    } catch {
      // Redis unavailable, continue without it
    }
  }

  return undefined
}

/**
 * Set a cached value in both tiers.
 * @param key - cache key
 * @param data - value to cache
 * @param ttlSeconds - TTL in seconds (default 300 = 5 min)
 */
export async function cacheSet<T>(key: string, data: T, ttlSeconds: number = 300): Promise<void> {
  const entry: CachedValue<T> = { data, ts: Date.now() }

  // Tier 1: memory
  memoryCache.set(key, entry as CachedValue<unknown>, { ttl: ttlSeconds * 1000 })

  // Tier 2: Redis
  const r = getRedis()
  if (r) {
    try {
      await r.set(key, entry, { ex: ttlSeconds })
    } catch {
      // Redis unavailable, memory-only is fine
    }
  }
}

/**
 * Cached provider fetch. Wraps a data-fetching function with:
 * 1. Cache lookup (memory + Redis)
 * 2. Backoff check (skip if provider is rate-limited)
 * 3. Budget check (skip if budget exhausted)
 * 4. Fetch + cache on success
 * 5. Backoff on 429/503
 *
 * @param provider - provider name (e.g. "npm", "discord")
 * @param key - unique cache key for this request
 * @param fetcher - async function that fetches the data
 * @param ttlSeconds - cache TTL (default 300)
 * @returns data or null
 */
/**
 * Optional metrics callback for cache instrumentation.
 * Set by the app layer (Sentry, etc.) before any requests flow.
 */
let cacheMetricsCallback: ((metric: {
  type: "counter"
  name: string
  value: number
  tags?: Record<string, string>
}) => void) | null = null

/**
 * Register a callback to receive cache metrics (hit/miss/backoff/budget).
 * Call once at app startup.
 */
export function setCacheMetricsCallback(cb: typeof cacheMetricsCallback): void {
  cacheMetricsCallback = cb
}

// ---------------------------------------------------------------------------
// Provider alerts (Sentry issues, not just metrics)
// ---------------------------------------------------------------------------

/**
 * A provider-level alert worth surfacing as a Sentry issue (not just a
 * metric counter). Examples: an upstream rate limit (429), or a badge that
 * could not be served at all because the upstream failed and there was no
 * last-known-good value to fall back to.
 *
 * `reason` and `message` are kept stable so Sentry groups recurring alerts
 * into a single issue; `context` carries the variable detail (path, url).
 */
export interface ProviderAlert {
  /** Provider name, e.g. "github". */
  provider: string
  /** What went wrong — used for triage and Sentry grouping. */
  reason: "rate_limit" | "unavailable" | "badge_unavailable" | "stale"
  /** HTTP status, when applicable (e.g. 429, 503). */
  status?: number
  /** Stable human-readable summary (avoid per-request detail here). */
  message: string
  /** Variable context (badge path, url) — not used for grouping. */
  context?: Record<string, string>
}

let providerAlertCallback: ((alert: ProviderAlert) => void) | null = null

/**
 * Register a callback to receive provider alerts. Apps wire this to
 * Sentry.captureMessage (or any alerting backend); core stays
 * dependency-free. Call once at app startup.
 */
export function setProviderAlertCallback(cb: ((alert: ProviderAlert) => void) | null): void {
  providerAlertCallback = cb
}

/** Emit a provider alert. No-op if no callback is registered; never throws. */
export function reportProviderAlert(alert: ProviderAlert): void {
  try {
    providerAlertCallback?.(alert)
  } catch {
    // Alerting must never break a badge response.
  }
}

// ---------------------------------------------------------------------------
// Stale-served escalation
// ---------------------------------------------------------------------------
//
// Serving last-known-good is normal and healthy for a brief upstream blip. But
// when a badge has been served from the stale store for a long time, the
// upstream (or the GitHub token pool / DB behind it) is genuinely broken and
// the badge is silently frozen — exactly the failure that otherwise goes
// unnoticed for days. Escalate to a Sentry alert when that happens, throttled
// so one frozen badge doesn't spam an alert per request.

/** Escalate when a last-known-good value has been frozen longer than this. */
const STALE_ALERT_AFTER_MS = 60 * 60 * 1000 // 1 hour
/** At most one stale alert per provider+key within this window. */
const STALE_ALERT_THROTTLE_MS = 60 * 60 * 1000 // 1 hour

const staleAlerted = new Map<string, number>()
/** Fraction of alert checks that also sweep expired throttle entries. */
const STALE_ALERTED_CLEANUP_PROBABILITY = 0.01

function pruneStaleAlerted(now: number) {
  for (const [key, at] of staleAlerted) {
    if (now - at > STALE_ALERT_THROTTLE_MS) staleAlerted.delete(key)
  }
}

/**
 * Emit a throttled "stale" alert when a last-known-good value served from the
 * stale store is older than {@link STALE_ALERT_AFTER_MS}. `ts` is the time the
 * value was last written (i.e. the last successful upstream fetch), so
 * `now - ts` is exactly how long the badge has been frozen.
 */
function maybeAlertStale(provider: string, key: string, ts: number): void {
  const age = Date.now() - ts
  if (age < STALE_ALERT_AFTER_MS) return

  const alertKey = `${provider}:${key}`
  const now = Date.now()
  if (Math.random() < STALE_ALERTED_CLEANUP_PROBABILITY) pruneStaleAlerted(now)
  const last = staleAlerted.get(alertKey)
  if (last && now - last < STALE_ALERT_THROTTLE_MS) return
  staleAlerted.set(alertKey, now)

  reportProviderAlert({
    provider,
    reason: "stale",
    message: `${provider} serving stale last-known-good (>${Math.round(STALE_ALERT_AFTER_MS / 60000)}m old) — upstream likely broken`,
    context: { key, ageMs: String(age) },
  })
}

export async function cachedFetch<T>(
  provider: string,
  key: string,
  fetcher: () => Promise<T | null>,
  ttlSeconds: number = 300,
): Promise<T | null> {
  const fullKey = cacheKey(provider, key)

  // 1. Cache hit?
  const cached = await cacheGet<T>(fullKey)
  if (cached !== undefined) {
    cacheMetricsCallback?.({
      type: "counter", name: "badge.cache", value: 1,
      tags: { provider, result: "hit" },
    })
    return cached
  }

  cacheMetricsCallback?.({
    type: "counter", name: "badge.cache", value: 1,
    tags: { provider, result: "miss" },
  })

  // 2. Is the provider backed off?
  if (await isBackedOff(provider)) {
    cacheMetricsCallback?.({
      type: "counter", name: "badge.backoff", value: 1,
      tags: { provider },
    })
    return null
  }

  // 3. Rate budget check
  if (!consumeBudget(provider)) {
    cacheMetricsCallback?.({
      type: "counter", name: "badge.budget_exhausted", value: 1,
      tags: { provider },
    })
    return null
  }

  // 4. Fetch
  try {
    const data = await fetcher()
    if (data !== null) {
      await Promise.all([
        clearBackoff(provider),
        cacheSet(fullKey, data, ttlSeconds),
      ])
    }
    return data
  } catch (err) {
    // Check for rate limit / server error signals
    if (err instanceof Response) {
      const status = err.status
      if (status === 429 || status === 503) {
        await recordBackoff(provider, status)
      }
    }
    return null
  }
}

/**
 * Cached provider fetch with last-known-good fallback ("stale on error").
 *
 * Unlike {@link cachedFetch}, this keeps two copies of every successful
 * result:
 *   - a "fresh" copy with a short TTL (`freshTtl`), and
 *   - a "stale" copy with a long TTL (`staleTtl`).
 *
 * When a fetch fails (returns `null`) or the provider is currently backed
 * off, the stale copy is served instead of failing. This prevents a
 * transient upstream blip (429/503, network error, empty token pool) from
 * collapsing a previously-good badge into a "not found" — the badge keeps
 * showing its last-known value until the upstream recovers.
 *
 * Only non-null results are cached; a genuine miss with no prior good value
 * still returns `null` (caller decides how to render / cache that).
 *
 * A fetched result may be a "terminal error" — a real value that nonetheless
 * represents a definitive error state (e.g. GitHub 404 → "invalid
 * repository"). Pass `opts.isError` to mark these: they are cached only
 * briefly (`opts.errorTtl`) so repeated requests don't re-hit the upstream,
 * but they are NEVER written to the long-lived stale store and never
 * overwrite an existing good value — so they self-heal quickly and can't be
 * served later as a fake last-known-good.
 *
 * @param provider - provider name (e.g. "github")
 * @param key - unique cache key for this request
 * @param fetcher - async function that fetches the data
 * @param freshTtl - fresh-copy TTL in seconds (default 300)
 * @param staleTtl - last-known-good TTL in seconds (default 7 days)
 * @param opts - optional terminal-error handling
 */
export async function cachedFetchStale<T>(
  provider: string,
  key: string,
  fetcher: () => Promise<T | null>,
  freshTtl: number = 300,
  staleTtl: number = 60 * 60 * 24 * 7,
  opts?: {
    isError?: (data: T) => boolean
    errorTtl?: number
    /**
     * Called when the returned value came from the last-known-good ("stale")
     * store rather than a fresh fetch. The caller uses this to serve the
     * response with short cache headers so it self-heals quickly.
     */
    onStale?: () => void
  },
): Promise<T | null> {
  const freshKey = cacheKey(provider, key)
  const staleKey = cacheKey(provider, "stale", key)

  // 1. Fresh cache hit?
  const fresh = await cacheGet<T>(freshKey)
  if (fresh !== undefined) {
    cacheMetricsCallback?.({
      type: "counter", name: "badge.cache", value: 1,
      tags: { provider, result: "hit" },
    })
    return fresh
  }
  cacheMetricsCallback?.({
    type: "counter", name: "badge.cache", value: 1,
    tags: { provider, result: "miss" },
  })

  // Helper: serve last-known-good if we have it, otherwise surface that the
  // badge could not be served at all (upstream failed and there is no cached
  // value to fall back to) so it shows up in Sentry rather than silently
  // rendering "not found".
  const serveStale = async (): Promise<T | null> => {
    const staleEntry = await cacheGetEntry<T>(staleKey)
    if (staleEntry !== undefined) {
      cacheMetricsCallback?.({
        type: "counter", name: "badge.cache", value: 1,
        tags: { provider, result: "stale" },
      })
      // Tell the caller this is last-known-good (so it can shorten cache
      // headers) and escalate if the badge has been frozen for too long.
      opts?.onStale?.()
      maybeAlertStale(provider, key, staleEntry.ts)
      return staleEntry.data
    }
    reportProviderAlert({
      provider,
      reason: "badge_unavailable",
      message: `${provider} badge unavailable (upstream failed, no cached value)`,
      context: { key },
    })
    return null
  }

  // 2. Provider backed off — don't hammer it, serve last-known-good.
  if (await isBackedOff(provider)) {
    cacheMetricsCallback?.({
      type: "counter", name: "badge.backoff", value: 1,
      tags: { provider },
    })
    return serveStale()
  }

  // 3. Fetch.
  let data: T | null = null
  try {
    data = await fetcher()
  } catch (err) {
    if (err instanceof Response && (err.status === 429 || err.status === 503)) {
      await recordBackoff(provider, err.status)
    }
    data = null
  }

  if (data !== null) {
    const writes = [clearBackoff(provider)]
    if (opts?.isError?.(data)) {
      // Terminal error verdict: cache briefly so we don't re-hit the upstream
      // on every request, but never persist it as last-known-good and never
      // clobber an existing good value — so it self-heals fast.
      writes.push(cacheSet(freshKey, data, opts.errorTtl ?? 60))
    } else {
      // Good value: refresh both the short-lived and the long-lived copy.
      writes.push(
        cacheSet(freshKey, data, freshTtl),
        cacheSet(staleKey, data, staleTtl),
      )
    }
    await Promise.all(writes)
    return data
  }

  // 4. Fetch failed — fall back to last-known-good rather than failing.
  return serveStale()
}

/**
 * Record a fetch response status for backoff tracking.
 * Call this from provider fetch helpers when they get a response.
 *
 * Stays synchronous (fire-and-forget the now-async recordBackoff/
 * clearBackoff) rather than rippling `await` through its call sites —
 * callers don't need the Redis mirror write to complete before continuing,
 * only future requests (via isBackedOff) need it to have landed eventually.
 */
export function handleUpstreamStatus(provider: string, status: number): void {
  if (status === 429 || status === 503) {
    void recordBackoff(provider, status)
  } else if (status >= 200 && status < 400) {
    void clearBackoff(provider)
  }
}
