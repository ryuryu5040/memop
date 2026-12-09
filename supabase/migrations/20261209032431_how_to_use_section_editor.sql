begin;

-- 既定の項目と、すでに保存された見出し・本文の上書きをそのまま使う。
alter table public.how_to_use_guide
  add column hidden_sections text[] not null default '{}'
    check (cardinality(hidden_sections) <= 100 and array_position(hidden_sections, null) is null),
  add column custom_sections jsonb not null default '[]'::jsonb
    check (
      jsonb_typeof(custom_sections) = 'array'
      and jsonb_array_length(custom_sections) <= 30
      and octet_length(custom_sections::text) <= 150000
      and not jsonb_path_exists(custom_sections, '$[*] ? (
        @.type() != "object"
        || !(exists(@.id)) || @.id.type() != "number"
        || !(exists(@.title)) || @.title.type() != "string"
        || !(exists(@.body)) || @.body.type() != "string"
      )')
    );

grant update (hidden_sections, custom_sections) on public.how_to_use_guide to authenticated;

notify pgrst, 'reload schema';
commit;
