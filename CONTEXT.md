# Kura context

Kura is a public bookmark manager for one owner. Full rules: `docs/domain.md`.

## Names to use

- **Owner**: the single manager. Not an entity.
- **Bookmark**: URL, required title, optional description, tags, optional collection.
- **Collection**: flat group of bookmarks. Has a slug and a visibility.
- **Tag**: the owner's kebab-case label.
- **Suggested tag**: a keyword from the page's meta tags, not yet a Tag.
- **Preview**: title, description, canonical URL, and suggested tags read from a page. Never stored.
- **Visibility**: `private` or `public`, on a collection only.
- **Unsorted**: bookmarks with no collection. Always private.
- **Admin**: `/admin` and the `admin` RPC group. Behind Cloudflare Access.
- **MCP server**: `/mcp`. The owner's agent manages the library through its tools. Behind a second Access application, with OAuth.
- **Public**: the home page, `/c/:slug`, `/t/:tag`, their Markdown pages, and the `public` RPC group. No sign-in.
- **Markdown page**: the text version of a public page, at its path plus `.md`. The home page's is `/index.md`. `/llms.txt` lists them.

## Names to avoid

| Avoid                                   | Use instead                     |
| --------------------------------------- | ------------------------------- |
| user, account, profile, handle          | Owner (there is only one)       |
| link, item, entry, page (as the record) | Bookmark                        |
| folder, list, group, board              | Collection                      |
| label, keyword (for the owner's own)    | Tag                             |
| snapshot, metadata, scrape, crawl       | Preview                         |
| note                                    | description                     |
| share, publish (as a bookmark action)   | Set the collection's visibility |
| nested collection, subfolder            | Not supported                   |
| per-bookmark visibility                 | Not supported                   |
| archive, cached copy                    | Not supported                   |
| API key, personal token, bot account    | MCP server, signed in by OAuth  |
| export, feed, plain-text mode           | Markdown page                   |
