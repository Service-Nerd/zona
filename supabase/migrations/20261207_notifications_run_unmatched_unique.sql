-- RUN-UNMATCHED-PROMPT-01 (2026-12-07) — at most one "which session was it?" row per run.
--
-- The prompt's inbox row is its exactly-once claim. The same run is ingested several times, sometimes
-- concurrently, and a read-then-insert race can let two ingests both send. With this index the second
-- insert fails with 23505 and `sendUnmatchedPrompt` sends nothing. The url carries `&run=<id>`, and the
-- same run resolves to the same target, so (user_id, url) is one row per run.
--
-- An index, not a table: no grant needed (MIGRATION-GRANTS-01 covers new tables).
create unique index if not exists notifications_run_unmatched_once
  on public.notifications (user_id, url)
  where type = 'run_unmatched';
