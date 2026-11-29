-- ピンに予算（4段階から1つ）とこだわりタグ（6つから複数）を任意で付けて、絞り込めるようにする。
-- Supabase の SQL Editor で全体を実行する。
-- 先に 20261126000000_pin_categories.sql・20261127000000_tile_maps.sql・20261128000000_address_pins.sql・
-- 20261129000000_pin_ratings.sql を実行しておくこと。練習用DB（memop-staging）→ 本番DB（memop）の順に適用する。
-- 実行前でもアプリは動く。予算・タグを付けなければこれまでどおり保存でき、付けて保存したときだけ案内が出る。
--
-- 保存できる値は src/lib/pinPriceTags.js の一覧と同じにする（npm test で確かめられる）。
-- 誰がどのピンを書き換えられるかは、これまでの pins の行単位のルール（RLS）がそのまま効く。
begin;

-- 1. どちらも任意。既存のピンは予算なし・タグなしのまま。
alter table public.pins add column if not exists price_range text;
alter table public.pins add column if not exists tags text[] not null default '{}';

-- 2. タグが決められた値だけで、重複していないか。
--    check 制約の中では問い合わせ（select）を書けないので、関数に分ける。
create or replace function public.is_valid_pin_tags(tags text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select tags is not null
    and tags <@ array['solo', 'takeout', 'large_group', 'private_room', 'non_smoking', 'cashless']::text[]
    and cardinality(tags) = (select count(distinct tag) from unnest(tags) as tag);
$$;
revoke all on function public.is_valid_pin_tags(text[]) from public, anon, authenticated, service_role;
-- 下の check 制約は、ピンを作る・更新する人の権限でこの関数を呼ぶ（タグに触れない更新でも呼ばれる）。
-- そのため、ピンを書き込めるログインした人と管理用の役割（service_role）には実行を許す。
-- （値の形を調べるだけで、表を読んだり書いたりはしない）
grant execute on function public.is_valid_pin_tags(text[]) to authenticated, service_role;

-- 3. 決められた値だけを受け付ける。マップ移動のボタンは場所ではないので、予算もタグも持たない。
--    check 制約は結果が null（不明）のときも通してしまうので、各条件で is null / is not null を明示している。
alter table public.pins drop constraint if exists pins_price_range_check;
alter table public.pins add constraint pins_price_range_check check (
  price_range is null
  or (
    price_range in ('under_1000', '1000_3000', '3000_5000', 'over_5000')
    and kind is not null and kind <> 'button'
  )
);

alter table public.pins drop constraint if exists pins_tags_check;
alter table public.pins add constraint pins_tags_check check (
  public.is_valid_pin_tags(tags)
  and (cardinality(tags) = 0 or (kind is not null and kind <> 'button'))
);

-- 4. 既存の列と同じように読み書きできるようにする。
grant select (price_range, tags) on table public.pins to anon, authenticated;
grant insert (price_range, tags), update (price_range, tags) on table public.pins to authenticated;

-- 5. Supabase の API に新しい列を読み込ませる。
notify pgrst, 'reload schema';
commit;
