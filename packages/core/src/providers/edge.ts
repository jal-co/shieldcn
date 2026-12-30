/**
 * @shieldcn/core
 * src/providers/edge
 *
 * Microsoft Edge Add-ons API client.
 * Supports: version, users, rating.
 *
 * Uses the public Microsoft Edge Add-ons product details API (no auth required).
 */

import type { BadgeData } from "../badges/types"
import { formatCount } from "../format"
import { providerFetch } from "../provider-fetch"

const EDGE_DETAIL_URL = "https://microsoftedge.microsoft.com/addons/detail"

async function edgeFetch(crxId: string): Promise<Record<string, unknown> | null> {
  return providerFetch({
    provider: "edge",
    cacheKey: `addon:${crxId}`,
    url: `https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/${encodeURIComponent(crxId)}`,
    ttl: 3600,
  })
}

// ---------------------------------------------------------------------------
// Version
// ---------------------------------------------------------------------------

export async function getEdgeVersion(crxId: string): Promise<BadgeData | null> {
  const data = await edgeFetch(crxId)
  if (!data) return null

  const version = data.version as string | undefined
  if (!version) return null

  return {
    label: "edge add-on",
    value: `v${version}`,
    link: `${EDGE_DETAIL_URL}/${encodeURIComponent(crxId)}`,
  }
}

// ---------------------------------------------------------------------------
// Users (active install count)
// ---------------------------------------------------------------------------

export async function getEdgeUsers(crxId: string): Promise<BadgeData | null> {
  const data = await edgeFetch(crxId)
  if (!data) return null

  const users = data.activeInstallCount as number | undefined
  if (users === undefined) return null

  return {
    label: "users",
    value: formatCount(users),
    link: `${EDGE_DETAIL_URL}/${encodeURIComponent(crxId)}`,
  }
}

// ---------------------------------------------------------------------------
// Rating
// ---------------------------------------------------------------------------

export async function getEdgeRating(crxId: string): Promise<BadgeData | null> {
  const data = await edgeFetch(crxId)
  if (!data) return null

  const average = data.averageRating as number | undefined
  const count = data.ratingCount as number | undefined
  if (average === undefined) return null

  const value = count !== undefined
    ? `${average.toFixed(1)}/5 (${formatCount(count)})`
    : `${average.toFixed(1)}/5`

  return {
    label: "rating",
    value,
    link: `${EDGE_DETAIL_URL}/${encodeURIComponent(crxId)}`,
  }
}
