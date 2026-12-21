-- Saved task filters sync as one row: key "filters".
alter table public.kv drop constraint kv_key_check;
alter table public.kv add constraint kv_key_check
  check (key ~ '^(\d{4}-\d{2}-\d{2}|tpl-[0-6]|palettes|calendars|tags|filters|task-[a-z0-9]{1,32})$');
