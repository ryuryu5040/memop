begin;

alter table public.maps alter column rating_enabled set default true;

-- 評価だけの変更でマップの更新日時や共有設定を変更しない。
alter table public.maps disable trigger maps_sync_visibility;
update public.maps set rating_enabled = true where not rating_enabled;
alter table public.maps enable trigger maps_sync_visibility;

alter table public.maps add constraint maps_ratings_always_enabled check (rating_enabled);

commit;
