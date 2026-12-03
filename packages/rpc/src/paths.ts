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

/**
 * The remote MCP server. A second Cloudflare Access application, with managed
 * OAuth, protects it; the API Worker verifies that application's token again.
 */
export const MCP_PATH = '/mcp'

/** RFC 9728 metadata for the MCP server. Public, so a client can start OAuth. */
export const MCP_RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${MCP_PATH}`

/** A public page's Markdown is its path plus this suffix. The home page's is `/index.md`. */
export const MARKDOWN_SUFFIX = '.md'

export const HOME_MARKDOWN_PATH = `/index${MARKDOWN_SUFFIX}`

/**
 * Every path the website Worker hands to the API Worker. `alchemy.run.ts` lists
 * them in `runWorkerFirst`; every other path is a static asset of the SPA.
 */
export const API_WORKER_PATHS = [
  `${API_PREFIX}/*`,
  MCP_PATH,
  '/.well-known/oauth-*',
  '/.well-known/cloudflare-access-protected-resource/*',
  '/llms.txt',
  '/sitemap.xml',
  '/robots.txt',
  HOME_MARKDOWN_PATH,
  `/c/*${MARKDOWN_SUFFIX}`,
  `/t/*${MARKDOWN_SUFFIX}`,
] as const
