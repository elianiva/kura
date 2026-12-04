# Domain

Kura is a public bookmark manager for one owner. Visitors read public
collections and tags. The owner manages everything in `/admin`. The short
glossary is in [CONTEXT.md](../CONTEXT.md).

## Terms

| Term                | Definition                                                                                                                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Owner**           | The one person who manages Kura. Not a modeled entity: there is no account table. Cloudflare Access decides who the owner is.                                                                 |
| **Bookmark**        | One saved URL with a required title, an optional description, tags, and an optional collection.                                                                                               |
| **Collection**      | A named group of bookmarks. A bookmark belongs to at most one collection.                                                                                                                     |
| **Tag**             | Kura's own label on a bookmark. A bookmark has any number of tags. A tag name is trimmed and kebab-case: `Effect UI` becomes `effect-ui`.                                                     |
| **Preview**         | What Kura reads from a page when the owner pastes a link: title, description, canonical URL, and suggested tags. It is a form prefill, not stored. The **refresh** button requests a new one. |
| **Suggested tag**   | A keyword the page declares in its own meta tags. It is not a Tag until the owner accepts it.                                                                                                 |
| **Visibility**      | `private` or `public`. Set on a collection only.                                                                                                                                              |
| **Slug**            | The unique URL name of a collection.                                                                                                                                                          |
| **Home page**       | `/`. Lists the public collections and public tags, and has the search.                                                                                                                        |
| **Search**          | The search on the home page, at `/?q=`. Words match public bookmarks fuzzily; `#tag` keeps only bookmarks with a tag that starts with it. It runs in the browser over every public bookmark.  |
| **Collection page** | `/c/:slug`. Lists the bookmarks of a public collection.                                                                                                                                       |
| **Tag page**        | `/t/:tag`. Lists every bookmark with that tag that sits in a public collection.                                                                                                               |
| **Admin**           | `/admin`. Where the owner manages bookmarks, collections, and tags. Behind Cloudflare Access.                                                                                                 |
| **MCP server**      | `/mcp`. The owner's agent reads and changes everything the admin can, through MCP tools. Behind its own Access application; the agent signs in with OAuth.                                    |
| **Markdown page**   | The text version of a public page: `/index.md`, `/c/:slug.md`, and `/t/:tag.md`. `/llms.txt` and `/sitemap.xml` list them.                                                                    |

## Rules

1. A bookmark with no collection is **unsorted**. It is always private.
2. A bookmark is public only when its collection is public. There is no per-bookmark visibility.
3. A URL is unique across all bookmarks. Saving it again updates the existing bookmark. Uniqueness uses the canonical URL when the page declares one.
4. A tag page never shows a bookmark from a private collection or from unsorted. A tag with no public bookmark has no page and is not listed on the home page.
5. Making a collection private removes it from the home page, its collection page, every tag page, and the search immediately.
6. Collections are flat. No nesting.
7. Deleting a collection moves its bookmarks to unsorted. It does not delete them.
8. When the owner pastes a URL, Kura fetches the page and returns a Preview. The owner edits the fields and saves. Kura stores what the owner saved, not the Preview. It keeps no copy of the page and never refreshes a bookmark on its own.
9. The **refresh** button on a saved bookmark fetches a new Preview and writes its title, description, and suggested tags into the edit form. Nothing is saved until the owner saves, so the owner can keep their own edits. Refresh never changes the URL, the collection, or the existing tags.
10. The title is required. If the Preview finds none, the owner types one.
11. If the fetch fails or the page has no meta tags, the form opens empty. The owner can still save.
12. Public pages, their Markdown pages, and their reads need no sign-in. Visitors can only read. They copy a link by hand; there is no copy feature.
13. Every write, every read of private data, and the Preview go through `/admin`, the admin RPC routes, or the MCP server, all behind Access.
14. A Markdown page shows exactly what its public page shows. A private collection, an unsorted bookmark, and a tag with no public bookmark have no Markdown page; each answers the same 404 as a missing page.
15. The MCP server applies every rule above in the same way as `/admin`. A tool names a collection by its slug and a bookmark by its id. Saving a URL that is already saved through the MCP server keeps every field the agent leaves out.

## Decisions

- One owner. No accounts, no handle.
- Visibility is per collection.
- Public tag pages exist, for filtering.
- No archived copy and no stored snapshot. Refresh is a manual button, not a background job.
- No import for now.
- Cloudflare Access protects only the admin area and the MCP server, with one application each. It is set up with Alchemy in the root `alchemy.run.ts`.
- The MCP server signs in through Access managed OAuth. Access is the authorization server; Kura stores no token and has no client registry.
- The two Access applications have different audiences, so an admin token is refused on `/mcp` and an MCP token on the admin API.
- Two RPC groups: `public` (no auth) and `admin` (Access-only), with distinct path prefixes so the Access application matches only the admin one.
- The backend also verifies the Access JWT on admin routes and on `/mcp`, each against its own application's audience.
- One editable `description` field. No separate note.
- Preview limits: admin route only, no private or internal addresses, 5 second timeout, first 512 KB of HTML.
- Meta tag order: `og:*`, then `twitter:*`, then `<title>` and `description`. Suggested tags come from `keywords` and `article:tag`.

## Bounded contexts

Each context defines its store interface in the backend and gets its adapter in `apps/backend/src/platform`.

- **bookmarks**: bookmarks, collections, tags, and the Preview. The page fetcher is a port; its adapter lives in `platform`. `BookmarkOperations` holds every rule; the admin RPC handlers and the MCP tools both call it.
- **publishing**: reads public collections, tags, and their bookmarks, and renders the Markdown pages, `/llms.txt`, and the sitemap from them. Read-only.

There is no accounts context.
