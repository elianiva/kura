/**
 * Path prefix served by the API Worker. The website Worker forwards this
 * prefix to the API through its service binding, so `alchemy.run.ts` derives
 * its `runWorkerFirst` rule from this value.
 */
export const API_PREFIX = '/api'

/** The public RPC group: no sign-in. Visitors read public collections and tags here. */
export const PUBLIC_RPC_PATH = `${API_PREFIX}/rpc`

/**
 * Everything under this prefix is admin-only. `alchemy.run.ts` puts Cloudflare
 * Access in front of it, and the API Worker verifies the Access token again.
 */
export const ADMIN_API_PREFIX = `${API_PREFIX}/admin`

/** The admin RPC group: the owner manages bookmarks, collections, and tags here. */
export const ADMIN_RPC_PATH = `${ADMIN_API_PREFIX}/rpc`

/** The browser route of the admin area. Access protects it too. */
export const ADMIN_PAGE_PREFIX = '/admin'
