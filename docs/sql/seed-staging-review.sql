-- memop-staging 専用の確認データ。マイグレーションとしては実行しない。
-- 専用の確認用アカウントが2件存在する場合だけ作成し、既存行は上書きしない。
do $seed$
declare
  user_a uuid := 'd826526d-7600-426b-9690-67f2ba9b3981';
  user_b uuid := 'd826526d-7600-426b-9690-67f2ba9b3982';
  review_folder uuid := '81376c52-a07e-4b78-9600-000000000001';
  filter_map uuid := '81376c52-a07e-4b78-9600-000000000101';
  public_map uuid := '81376c52-a07e-4b78-9600-000000000102';
  unlisted_map uuid := '81376c52-a07e-4b78-9600-000000000103';
  private_map uuid := '81376c52-a07e-4b78-9600-000000000104';
  move_map uuid := '81376c52-a07e-4b78-9600-000000000105';
  unfiled_map uuid := '81376c52-a07e-4b78-9600-000000000106';
  edit_pin_a uuid := '81376c52-a07e-4b78-9600-000000000221';
  edit_pin_b uuid := '81376c52-a07e-4b78-9600-000000000222';
begin
  if not exists (select 1 from auth.users where id = user_a and email = 'memop-review-a@example.com')
    or not exists (select 1 from auth.users where id = user_b and email = 'memop-review-b@example.com')
    or exists (select 1 from public.map_administrators where user_id in (user_a, user_b)) then
    raise exception '一般利用者の確認用アカウント2件が必要です';
  end if;

  insert into public.user_display_names (user_id, display_name)
  values (user_a, '確認用 A'), (user_b, '確認用 B')
  on conflict (user_id) do nothing;

  insert into public.folders (id, name, user_id)
  values (review_folder, '【開発確認用】めもっぷ', user_a)
  on conflict (id) do nothing;

  insert into public.maps (
    id, title, description, user_id, folder_id, is_public, visibility,
    map_type, center_lat, center_lng, zoom
  ) values
    (filter_map, '【確認用】お店の絞り込み', '架空のお店です。予算4種類・こだわり6種類を確認できます。個室あり＋禁煙は1件、大人数OK＋テイクアウトは0件です。',
      user_a, review_folder, true, 'public', 'tile', 35.654, 139.794, 16),
    (public_map, '【確認用】別ユーザーの公開マップ', '確認用Bのマップです。確認用Aで保存する前と後の移動先候補を確認できます。',
      user_b, null, true, 'public', 'tile', 35.658, 139.796, 16),
    (unlisted_map, '【確認用】URL限定公開マップ', '確認用Bで共有URLをコピーできます。確認用Aで共有前と後の閲覧・移動の違いを試せます。',
      user_b, null, true, 'unlisted', 'tile', 35.652, 139.797, 16),
    (private_map, '【確認用】非公開マップ', '確認用Bと管理者のみ閲覧できます。',
      user_b, null, false, 'private', 'tile', 35.654, 139.793, 16),
    (move_map, '【確認用】マップ移動', '確認用Aの公開マップです。公開とURL限定公開の移動ボタンを試せます。',
      user_a, review_folder, true, 'public', 'tile', 35.654, 139.794, 16),
    (unfiled_map, '【確認用】フォルダに入っていないマップ（A）', '確認用Aが作成した、フォルダに属さないマップです。',
      user_a, null, true, 'public', 'tile', 35.655, 139.795, 16)
  on conflict (id) do nothing;

  insert into public.pins (id, map_id, user_id, title, content, lat, lng, pin_type, category, subcategory, price_range, tags)
  select ('81376c52-a07e-4b78-9600-' || lpad((200 + place.number)::text, 12, '0'))::uuid,
    filter_map, user_a, place.title, '架空の確認用データです。',
    35.652 + (place.number - 1) / 4 * 0.0015, 139.791 + (place.number - 1) % 4 * 0.0018,
    place.pin_type, place.category, place.subcategory, place.price_range, place.tags
  from (values
    (1, 'サンプル食堂', 'recommend', 'food', 'japanese', '1000_3000', array['private_room','non_smoking','cashless']),
    (2, 'サンプル喫茶', 'default', 'food', 'cafe', 'under_1000', array['solo','non_smoking']),
    (3, 'サンプル宴会亭', 'recommend', 'food', 'izakaya_bar', 'over_5000', array['large_group','private_room']),
    (4, 'サンプルベーカリー', 'photo', 'food', 'sweets_bakery', 'under_1000', array['takeout','cashless']),
    (5, 'サンプル洋食店', 'recommend', 'food', 'western', '3000_5000', array['solo','cashless']),
    (6, 'サンプルラーメン', 'default', 'food', 'ramen', '1000_3000', array['solo']),
    (7, 'サンプル売店', 'default', 'shopping', 'grocery', null, '{}'::text[]),
    (8, 'サンプル公園', 'photo', 'nature', 'park', null, '{}'::text[]),
    (9, 'サンプル展示室', 'photo', 'sightseeing', 'museum', null, '{}'::text[]),
    (10, 'サンプル宿', 'default', 'stay', 'hotel_ryokan', null, '{}'::text[]),
    (11, 'サンプル停留所', 'caution', 'transport', 'station_bus_stop', null, '{}'::text[]),
    (12, 'サンプル案内所', 'default', 'life', null, null, '{}'::text[])
  ) as place(number, title, pin_type, category, subcategory, price_range, tags)
  on conflict (id) do nothing;

  insert into public.pins (id, map_id, user_id, title, content, lat, lng, pin_type)
  values
    (edit_pin_a, filter_map, user_a, '確認用Aの編集・削除用ピン', '編集や削除を試すためのピンです。', 35.6561, 139.7910, 'default'),
    (edit_pin_b, filter_map, user_b, '確認用Bの編集・削除用ピン', '編集や削除を試すためのピンです。', 35.6561, 139.7928, 'default'),
    ('81376c52-a07e-4b78-9600-000000000231', public_map, user_b, '公開マップの目印', '移動先の確認用です。', 35.658, 139.796, 'default'),
    ('81376c52-a07e-4b78-9600-000000000232', unlisted_map, user_b, 'URL限定公開の目印', '共有URLから閲覧できるピンです。', 35.652, 139.797, 'default'),
    ('81376c52-a07e-4b78-9600-000000000233', private_map, user_b, '非公開マップの目印', '作成者と管理者のみ確認できます。', 35.654, 139.793, 'default'),
    ('81376c52-a07e-4b78-9600-000000000234', unfiled_map, user_a, 'フォルダ外マップの目印', 'フォルダ外のマップで操作を確認できます。', 35.655, 139.795, 'default')
  on conflict (id) do nothing;

  insert into public.pins (id, map_id, user_id, title, kind, link_map_id, lat, lng, pin_type)
  values
    ('81376c52-a07e-4b78-9600-000000000241', move_map, user_a, '公開マップへ', 'button', public_map, 35.6545, 139.793, 'default'),
    ('81376c52-a07e-4b78-9600-000000000242', move_map, user_a, 'URL限定公開マップへ', 'button', unlisted_map, 35.6538, 139.795, 'default')
  on conflict (id) do nothing;

  insert into public.pin_comments (id, pin_id, user_id, content)
  values
    ('81376c52-a07e-4b78-9600-000000000301', edit_pin_a, user_a, '確認用Aが書いた編集・削除用コメントです。'),
    ('81376c52-a07e-4b78-9600-000000000302', edit_pin_a, user_b, '確認用Bが書いた編集・削除用コメントです。'),
    ('81376c52-a07e-4b78-9600-000000000303', '81376c52-a07e-4b78-9600-000000000232', user_b, 'URL限定公開マップの確認用コメントです。')
  on conflict (id) do nothing;

  insert into public.pin_ratings (pin_id, user_id, rating)
  values ('81376c52-a07e-4b78-9600-000000000201', user_b, 4.5)
  on conflict (pin_id, user_id) do nothing;

  insert into public.pin_marks (pin_id, user_id, kind)
  values
    ('81376c52-a07e-4b78-9600-000000000201', user_b, 'want'),
    ('81376c52-a07e-4b78-9600-000000000202', user_b, 'been')
  on conflict (pin_id, user_id, kind) do nothing;
end;
$seed$;
