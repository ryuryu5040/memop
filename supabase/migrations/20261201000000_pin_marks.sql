-- ピンに「行ってみたい」「行った」を押せるようにし、人数の多い順のランキングを作れるようにする。
-- Supabase の SQL Editor で全体を実行する（#52 の自動適用が動いていれば、staging・main への反映で自動で実行される）。
-- 先に 20261126000000〜20261130000000 のマイグレーションを実行しておくこと。練習用DB → 本番DB の順に適用する。
-- 実行前でもアプリは動く（ボタンとランキングが出ないだけ）。
--
-- 「誰が押したか」は本人以外に見せない。
--   pin_marks（1人1ピンにつき「行ってみたい」「行った」それぞれ1つ）は、本人の行しか読めない。
--   ほかの人に見せるのは人数だけで、それは pins.want_count・pins.been_count として持つ。
--   この2列はトリガーで自動的に数え直し、ピンの投稿者でも直接は書き換えられない。
-- pin_marks は Realtime の publication に入れない（入れると、誰が押したかが配信で見えてしまうため）。
--   人数の変化は、pins の更新として、これまでのピンのリアルタイム反映で届く。
-- ランキングは pins を人数の多い順に読むだけ。どのピンを見られるかは、これまでの pins の RLS がそのまま効く。
begin;

-- 1. ピンごとの人数。既存のピンは 0 人から始まる。
alter table public.pins add column if not exists want_count integer not null default 0;
alter table public.pins add column if not exists been_count integer not null default 0;

-- 2. 押した記録。主キーで、1人1ピンにつき種類ごとに1つにする。ピンや利用者が消えたら記録も消える。
create table if not exists public.pin_marks (
  pin_id uuid not null references public.pins(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('want', 'been')),
  created_at timestamptz not null default now(),
  primary key (pin_id, user_id, kind)
);
alter table public.pin_marks enable row level security;

-- 未ログインの人には何も許さない。ログインした人も、下の RLS で本人の分だけになる。
-- オン・オフは追加と削除で行うので、変更（update）は許さない。
revoke all on table public.pin_marks from public, anon, authenticated;
grant select, insert, delete on table public.pin_marks to authenticated;

drop policy if exists pin_marks_read on public.pin_marks;
create policy pin_marks_read on public.pin_marks for select to authenticated
  using (user_id = (select auth.uid()));

-- 押せるピンか：そのピンが見えて（pins の RLS が効く）、マップ移動のボタンではない。
drop policy if exists pin_marks_insert on public.pin_marks;
create policy pin_marks_insert on public.pin_marks for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.pins as pin
      where pin.id = pin_marks.pin_id and pin.kind <> 'button'
    )
  );

-- 取り消しは、自分の記録で、そのピンがまだ見えるときだけ。
drop policy if exists pin_marks_delete on public.pin_marks;
create policy pin_marks_delete on public.pin_marks for delete to authenticated
  using (
    user_id = (select auth.uid())
    and exists (select 1 from public.pins as pin where pin.id = pin_marks.pin_id)
  );

-- 3. 押した・取り消したら、そのピンの人数を数え直す。
--    本人の記録しか読めない人の操作から呼ばれるので、DB 所有者の権限（security definer）で全員分を数える。
--    同じピンの集計を直列化するため、先にピンの行を順番待ちさせる（20261129000000_pin_ratings.sql と同じ方法）。
create or replace function private.recount_pin_marks()
returns trigger language plpgsql volatile security definer set search_path = ''
as $function$
declare
  affected_pin_ids uuid[];
begin
  affected_pin_ids := case tg_op
    when 'INSERT' then array[new.pin_id]
    when 'DELETE' then array[old.pin_id]
    else array[old.pin_id, new.pin_id]
  end;

  -- 同じピンの集計を直列化する。外部キーの KEY SHARE と競合しないロックを使う。
  perform 1 from public.pins as pin
  where pin.id = any(affected_pin_ids)
  order by pin.id
  for no key update;

  -- ロック待ちの間に確定した記録も見えるよう、別の文で集計する。
  update public.pins as pin
  set (want_count, been_count) = (
    select count(*) filter (where kind = 'want'), count(*) filter (where kind = 'been')
    from public.pin_marks
    where pin_id = pin.id
  )
  where pin.id = any(affected_pin_ids);
  return null;
end;
$function$;
revoke all on function private.recount_pin_marks() from public, anon, authenticated;
drop trigger if exists pin_marks_recount on public.pin_marks;
create trigger pin_marks_recount after insert or update or delete on public.pin_marks
  for each row execute function private.recount_pin_marks();

-- 4. 人数を、数え直し以外で書き換えさせない。
--    新しいピンは必ず 0 人から始める。直接の更新（トリガーの外からの update）では、元の値に戻す。
--    数え直しは pin_marks のトリガーの中から呼ばれるので、pg_trigger_depth() が 1 より大きくなる。
create or replace function private.protect_pin_mark_counts()
returns trigger language plpgsql set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    new.want_count := 0;
    new.been_count := 0;
  elsif pg_trigger_depth() = 1 then
    new.want_count := old.want_count;
    new.been_count := old.been_count;
  end if;
  return new;
end;
$function$;
revoke all on function private.protect_pin_mark_counts() from public, anon, authenticated;
drop trigger if exists pins_protect_mark_counts on public.pins;
create trigger pins_protect_mark_counts before insert or update on public.pins
  for each row execute function private.protect_pin_mark_counts();

-- 5. ランキングを速く読むための索引（人数が 0 のピンは並べないので含めない）。
create index if not exists pins_want_count_ranking_idx on public.pins (want_count desc, been_count desc) where want_count > 0;
create index if not exists pins_been_count_ranking_idx on public.pins (been_count desc, want_count desc) where been_count > 0;

-- 6. 既存の列と同じように読めるようにする（どのピンを読めるかは、これまでの RLS がそのまま効く）。
grant select (want_count, been_count) on table public.pins to anon, authenticated;

-- 7. Supabase の API に新しい列と表を読み込ませる。
notify pgrst, 'reload schema';
commit;
