-- The admin list and every public list read bookmarks newest first.
CREATE INDEX bookmarks_created ON bookmarks (created_at DESC);
