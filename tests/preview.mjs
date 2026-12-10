// npm run test:preview。架空データだけでUIを確認するローカル専用サーバー。
import http from "node:http";
import os from "node:os";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { build, createServer, preview } from "vite";
import { TERMS_VERSION } from "../src/lib/terms.js";

const db = new PGlite();
const owner = "00000000-0000-4000-8000-000000000001";
const viewer = "00000000-0000-4000-8000-000000000002";
const admin = "00000000-0000-4000-8000-000000000003";
const demoEmails = {
  [owner]: "owner@example.test",
  [viewer]: "viewer@example.test",
  [admin]: "admin@example.test",
};
const acceptedTerms = new Map();
const mapA = "10000000-0000-4000-8000-000000000001";
const mapB = "10000000-0000-4000-8000-000000000002";
const ownMap = "10000000-0000-4000-8000-000000000003";
const unlisted = "10000000-0000-4000-8000-000000000004";
const publicFolder = "20000000-0000-4000-8000-000000000001";
const unlistedFolder = "20000000-0000-4000-8000-000000000002";
const load = (path) => readFile(new URL(path, import.meta.url), "utf8");
await db.exec(await load("./fixtures/map-access-schema.sql"));
await db.exec(`
  -- 予算・タグなどのマイグレーションが権限を設定するため、Supabase と同じロールを用意する。
  create role service_role bypassrls;
  alter table auth.users add column email text, add column created_at timestamptz default now();
  create table auth.identities (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id),
    provider text not null,
    identity_data jsonb not null,
    created_at timestamptz default now()
  );
  create table public.map_administrators (user_id uuid primary key references auth.users(id));
  alter table public.pins add column x real default .5, add column y real default .5,
    add column content text default '', add column pin_type text default 'restaurant',
    add column kind text default 'pin', add column link_map_id uuid, add column tabelog_url text,
    add column creator_username text;
  create table public.folders (
    id uuid primary key default gen_random_uuid(), name text, user_id uuid, parent_folder_id uuid,
    created_at timestamptz not null default now(), owner_withdrawn boolean not null default false
  );
  create table public.saved_folders (folder_id uuid, user_id uuid, primary key (folder_id,user_id));
  create table public.folder_favorites (folder_id uuid, user_id uuid, primary key (folder_id,user_id));
  alter table public.folders enable row level security;
  create policy folders_read on public.folders for select to anon, authenticated using (true);
  create policy folders_insert on public.folders for insert to authenticated with check (user_id = (select auth.uid()));
  create policy folders_update on public.folders for update to authenticated using (user_id = (select auth.uid()));
  create policy folders_delete on public.folders for delete to authenticated using (user_id = (select auth.uid()));
  create policy protected_withdrawn_folder_flag_update on public.folders as restrictive for update to authenticated
    using (not owner_withdrawn) with check (not owner_withdrawn);
  alter table public.saved_folders enable row level security;
  create policy saved_folders_read on public.saved_folders for select to authenticated using (user_id = (select auth.uid()));
  create policy saved_folders_insert on public.saved_folders for insert to authenticated with check (
    user_id = (select auth.uid()) and exists (select 1 from public.folders where id = saved_folders.folder_id));
  create policy saved_folders_delete on public.saved_folders for delete to authenticated using (user_id = (select auth.uid()));
  grant select on public.folders to anon, authenticated;
  grant insert, update, delete on public.folders to authenticated;
  grant select, insert, delete on public.saved_folders to authenticated;
`);
await db.query("insert into auth.users(id,email,is_admin) values ($1,$2,false),($3,$4,false),($5,$6,true)",
  [owner,demoEmails[owner],viewer,demoEmails[viewer],admin,demoEmails[admin]]);
await db.query("insert into public.map_administrators(user_id) values ($1)", [admin]);
await db.query(`
  insert into auth.identities(user_id,provider,identity_data) values
    ($1,'github','{"user_name":"sample-github"}'),
    ($2,'google','{"name":"Google サンプル"}')
`, [owner,viewer]);
await db.exec(await load("../docs/sql/20261124082657_map_share_scope_prepare.sql"));
await db.exec("update private.map_share_settings set enforced=true");
await db.exec(await load("../supabase/migrations/20261124085317_public_map_visibility.sql"));
await db.exec(await load("../supabase/migrations/20261126000000_pin_categories.sql"));
// 画面からピンの編集を試せるよう，作成者は自分のピンを更新できるようにする（本番と同じ考え方）．
await db.exec(`
  create policy pins_update on public.pins for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
`);
const image="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#e4f0e9"/><path d="M0 300H900M450 0V600" stroke="white" stroke-width="50"/><text x="40" y="70" font-size="32" fill="#486958">動作確認用マップ</text></svg>');
for (const [id,userId,title,visibility] of [[mapA,owner,"豊洲ランチ","public"],[mapB,owner,"カフェめぐり","public"],[ownMap,viewer,"自分のマップ","private"],[unlisted,owner,"URL限定マップ","unlisted"]]) {
  await db.query("insert into public.maps(id,user_id,title,description,image_url,visibility) values ($1,$2,$3,'ローカルの架空データです',$4,$5)",[id,userId,title,image,visibility]);
}
await db.query("insert into public.pins(map_id,user_id,title,kind,link_map_id) values ($1,$2,'カフェへ移動','button',$3)",[mapA,owner,mapB]);
// カテゴリの絞り込みを試せるよう，カテゴリ付き・なしのピンを置く．
for (const [title,x,y,pinType,category,subcategory] of [
  ["駅前のラーメン屋",.2,.3,"recommend","food","ramen"],
  ["角のカフェ",.35,.65,"default","food","cafe"],
  ["中央公園",.7,.25,"photo","nature","park"],
  ["コンビニ",.8,.7,"default","shopping",null],
  ["カテゴリなしのメモ",.55,.5,"caution",null,null],
]) {
  await db.query("insert into public.pins(map_id,user_id,title,x,y,pin_type,category,subcategory) values ($1,$2,$3,$4,$5,$6,$7,$8)",[mapA,owner,title,x,y,pinType,category,subcategory]);
}

// 地図のマップ（国土地理院の地図）．地図の画像はインターネットから読み込む．
await db.exec(await load("../supabase/migrations/20261127000000_tile_maps.sql"));
const tileMap = "10000000-0000-4000-8000-000000000005";
await db.query("insert into public.maps(id,user_id,title,description,visibility,map_type,center_lat,center_lng,zoom) values ($1,$2,'豊洲さんぽ（地図）','ローカルの架空データです','public','tile',35.6547,139.7959,16)",[tileMap,owner]);
for (const [title,lat,lng,pinType,category,subcategory] of [
  ["豊洲駅",35.6549,139.7963,"default","transport","station_bus_stop"],
  ["ぐるり公園",35.6493,139.7887,"photo","nature","park"],
  ["ここは工事中",35.6588,139.7925,"caution",null,null],
]) {
  await db.query("insert into public.pins(map_id,user_id,title,x,y,lat,lng,pin_type,category,subcategory) values ($1,$2,$3,null,null,$4,$5,$6,$7,$8)",[tileMap,owner,title,lat,lng,pinType,category,subcategory]);
}

// 住所からピンを置く（#25）．「豊洲ランチ」の画像を，豊洲駅のまわり（北が上）の地図に見立てて目印を登録し，有効にしておく．
// 画像の左上が (35.6600, 139.7880)，右下が (35.6480, 139.8040) のつもり．
// 「カフェめぐり」は目印なしのまま．設定パネルから目印の登録を試せる．
await db.exec(await load("../supabase/migrations/20261128000000_address_pins.sql"));
const toImage=(lat,lng)=>({x:(lng-139.7880)/0.016,y:(35.6600-lat)/0.012});
await db.query("update public.maps set address_pin_enabled=true, address_landmarks=$2::jsonb where id=$1",[mapA,JSON.stringify([
  {...toImage(35.6588,139.7900),lat:35.6588,lng:139.7900,label:"左上の交差点"},
  {...toImage(35.6500,139.8020),lat:35.6500,lng:139.8020,label:"右下の交差点"},
])]);

// ピンの星評価（#47）．「豊洲ランチ」と「豊洲さんぽ（地図）」で評価をオンにし，作成者の架空の評価を入れておく．
// 「カフェめぐり」はオフのまま．作成者でログインすると「…」メニューからオン・オフを試せる．
// 閲覧ユーザーでログインすると，自分の評価を付け・変え・取り消せる（平均と件数が変わる）．
await db.exec(await load("../supabase/migrations/20261129000000_pin_ratings.sql"));
await db.query("update public.maps set rating_enabled=true where id in ($1,$2)",[mapA,tileMap]);
await db.query("insert into public.pin_ratings(pin_id,user_id,rating) select id,$1,4.5 from public.pins where map_id in ($2,$3) and title in ('駅前のラーメン屋','豊洲駅')",[owner,mapA,tileMap]);
await db.exec(await load("../supabase/migrations/20261129072449_user_display_names.sql"));
await db.exec(await load("../supabase/migrations/20261129073903_admin_user_display_names.sql"));
await db.exec(await load("../supabase/migrations/20261129074753_user_creation_restrictions.sql"));
await db.query("insert into public.user_display_names(user_id, display_name) values ($1, 'サンプル管理者')", [admin]);

// 予算とこだわりタグ．「豊洲ランチ」のいくつかのピンに付けておき，絞り込みを試せるようにする．
await db.exec(await load("../supabase/migrations/20261130000000_pin_price_tags.sql"));
for (const [title,priceRange,tags] of [
  ["駅前のラーメン屋","under_1000",["solo","cashless"]],
  ["角のカフェ","1000_3000",["solo","takeout","non_smoking"]],
  ["コンビニ","under_1000",["takeout","cashless"]],
]) {
  await db.query("update public.pins set price_range=$2, tags=$3 where map_id=$1 and title=$4",[mapA,priceRange,tags,title]);
}

// 「行ってみたい」「行った」とランキング．作成者の架空の記録をいくつか入れておく．
// 閲覧ユーザーでログインすると，ピンの詳細でボタンを押せ，ヘッダーの「ランキング」から並びを確かめられる．
await db.exec(await load("../supabase/migrations/20261201000000_pin_marks.sql"));
await db.query(`insert into public.pin_marks(pin_id,user_id,kind)
  select pin.id,$1,mark.kind from public.pins as pin, unnest(array['want','been']) as mark(kind)
  where pin.title in ('駅前のラーメン屋','角のカフェ','豊洲駅') and (mark.kind='want' or pin.title='駅前のラーメン屋')`,[owner]);

await db.exec(await load("../supabase/migrations/20261202000000_feedback_reports.sql"));
await db.exec(await load("../supabase/migrations/20261202060146_admin_content_creator_emails.sql"));
await db.exec("alter table public.feedback_reports add column author_withdrawn boolean not null default false");
await db.exec(await load("../supabase/migrations/20261208055201_feedback_report_history.sql"));
await db.exec(await load("../supabase/migrations/20261208071610_feedback_report_restore.sql"));
await db.exec(await load("../supabase/migrations/20261209030843_editable_legal_documents.sql"));
await db.exec(await load("../supabase/migrations/20261209031818_legal_documents_updated_on.sql"));
await db.exec(await load("../supabase/migrations/20261202075429_editable_how_to_use.sql"));
await db.exec(await load("../supabase/migrations/20261209032431_how_to_use_section_editor.sql"));
await db.exec(await load("../supabase/migrations/20261209033551_protect_default_guide_sections.sql"));
const bootstrap = await load("../docs/sql/initialize-staging.sql");
const deleteFolder = bootstrap.match(/^CREATE OR REPLACE FUNCTION public\.delete_folder\([\s\S]*?^\$function\$;/m)[0];
await db.exec(deleteFolder.replace("public.delete_folder", "private.delete_folder"));
await db.exec(`
  create function private.is_current_account_suspended() returns boolean language sql stable security definer set search_path = ''
  as $$ select exists (select 1 from public.user_creation_restrictions where user_id = (select auth.uid())); $$;
`);
await db.exec(await load("../supabase/migrations/20261209035545_folder_access.sql"));
await db.exec(`
  create function public.rename_folder(target_folder_id uuid, expected_name text, new_name text)
  returns jsonb language sql security invoker set search_path = ''
  as $$ select private.rename_folder(target_folder_id, expected_name, new_name); $$;
`);
await db.query(`insert into public.folders (id, user_id, name, visibility, shared_role) values
    ($1, $2, '共有のランチフォルダ', 'public', 'viewer'), ($3, $2, 'URL限定のランチフォルダ', 'unlisted', 'editor')`, [publicFolder, owner, unlistedFolder]);
await db.query("insert into public.saved_folders (folder_id, user_id) values ($1, $2)", [publicFolder, viewer]);
await db.query(`insert into public.maps (user_id, folder_id, title, image_url, visibility)
  values ($1, $2, 'ランチフォルダの公開マップ', $3, 'public')`, [owner, unlistedFolder, image]);
await db.query(`
  insert into public.feedback_reports (id, user_id, title, content, author_withdrawn)
  values
    (gen_random_uuid(), $1, '作成者のサンプル報告', '報告履歴には本人にだけ表示される架空の報告です。', false),
    (gen_random_uuid(), null, '投稿者未記録のサンプル報告', '管理者向け一覧で確認できる架空の報告です。', false),
    (gen_random_uuid(), null, '退会した利用者のサンプル報告', '退会時にアカウントとの紐づけを外した架空の報告です。', true)
`, [owner]);

// ポートは環境変数で変えられる（すでに別の確認用サーバーが動いているときに使う）．
const uiPort=Number(process.env.PREVIEW_UI_PORT??4179);
const apiPort=Number(process.env.PREVIEW_API_PORT??55439);
// --lan を付けて起動したときは，同じ Wi-Fi のスマホからも開けるようにする（npm run test:preview:lan）．
// VPN などが同時に接続されている場合は、PREVIEW_LAN_ADDRESS で待ち受けるアドレスを選べる。
const lan=process.argv.includes("--lan");
const lanAddresses=Object.values(os.networkInterfaces()).flat()
  .filter((address)=>address?.family==="IPv4"&&!address.internal).map((address)=>address.address);
const lanAddress=process.env.PREVIEW_LAN_ADDRESS??lanAddresses[0];
if(lan&&!lanAddresses.includes(lanAddress))throw Error("指定された LAN のアドレスが見つかりません。ネットワーク接続を確認してください。");
const bindHost=lan?lanAddress:"127.0.0.1";
// ホストされた確認用URLでは、画面と架空APIを同じオリジンから配信する。
const hostedOrigin=process.env.PREVIEW_ORIGIN ? new URL(process.env.PREVIEW_ORIGIN).origin : null;
const uiOrigin=hostedOrigin??`http://${bindHost}:${uiPort}`;
const apiOrigin=hostedOrigin??`http://${bindHost}:${apiPort}`;
function jwt(userId) {
  const enc=(x)=>Buffer.from(JSON.stringify(x)).toString("base64url");
  return `${enc({alg:"HS256",typ:"JWT"})}.${enc({sub:userId,aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600})}.local-test-signature`;
}
function getUserId(req) {
  try {
    const id=JSON.parse(Buffer.from(req.headers.authorization.split(" ")[1].split(".")[1],"base64url")).sub;
    return Object.hasOwn(demoEmails,id)?id:null;
  }
  catch { return null; }
}
function user(id) { return {id,aud:"authenticated",email:demoEmails[id],app_metadata:{provider:"email"},user_metadata:{},created_at:new Date().toISOString()}; }
const tables=new Set(["maps","pins","pin_comments","saved_maps","folders","saved_folders","pin_ratings","pin_marks","user_display_names","user_creation_restrictions","feedback_reports","how_to_use_guide"]);
const ident=(value)=>{if(!/^[a-z_]+$/.test(value))throw Error("invalid column");return '"'+value+'"';};

const api=http.createServer(async (req,res)=>{
  res.setHeader("Access-Control-Allow-Origin",uiOrigin);
  res.setHeader("Access-Control-Allow-Headers","*");
  res.setHeader("Access-Control-Allow-Methods","GET,POST,PATCH,DELETE,OPTIONS");
  if(req.method==="OPTIONS") {res.writeHead(204);res.end();return;}
  const url=new URL(req.url,apiOrigin);
  if(url.pathname.startsWith("/login/")||url.pathname==="/auth/v1/authorize") {
    const adminLogin=url.pathname==="/login/admin";
    const id=adminLogin?admin:url.pathname.endsWith("owner")?owner:viewer;
    const destination=hostedOrigin
      ? (adminLogin?"/admin/feedback-reports":"/feedback/history")
      : (adminLogin?"/admin/users":"/");
    if(hostedOrigin && !acceptedTerms.has(id))acceptedTerms.set(id, TERMS_VERSION);
    res.writeHead(302,{Location:`${uiOrigin}${destination}#access_token=${jwt(id)}&refresh_token=fixture&expires_in=3600&token_type=bearer`});res.end();return;
  }
  const userId=getUserId(req);
  if(url.pathname==="/auth/v1/user") {res.setHeader("Content-Type","application/json");res.end(JSON.stringify(user(userId)));return;}
  if(url.pathname==="/auth/v1/logout") {res.end("{}");return;}
  if(url.pathname==="/preview"&&hostedOrigin) {
    res.setHeader("Content-Type","text/html; charset=utf-8");
    res.end(`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>めもっぷ #69 動作確認</title><style>body{font:1rem/1.6 system-ui,sans-serif;margin:24px auto;padding:0 16px;max-width:32rem}a{display:block;padding:12px;border:1px solid #bbb;border-radius:8px}</style><h1>めもっぷ #69 動作確認</h1><p>架空のアカウントで報告履歴と管理画面を確認できます。</p><p><a href="/login/viewer">一般ユーザーAで確認する</a></p><p><a href="/login/owner">一般ユーザーBで確認する</a></p><p><a href="/login/admin">管理者で確認する</a></p></html>`);
    return;
  }
  if(url.pathname==="/") {
    const share=(await db.query("select token from private.map_share_tokens where map_id=$1",[unlisted])).rows[0].token;
    const folderShare=(await db.query("select token from private.folder_share_tokens where folder_id=$1",[unlistedFolder])).rows[0].token;
    res.setHeader("Content-Type","text/html; charset=utf-8");res.end(`<meta name="viewport" content="width=device-width, initial-scale=1"><h1>ローカル動作確認</h1><a href="${uiOrigin}">めもっぷを開く</a><p><a href="/login/viewer">閲覧ユーザーでログイン</a></p><p><a href="/login/owner">作成者でログイン</a></p><p><a href="/login/admin">管理者でログイン</a></p><p><a href="${uiOrigin}/maps/${unlisted}?share=${share}">URL限定マップの共有リンク</a></p><p><a href="${uiOrigin}/folders/${unlistedFolder}?share=${folderShare}">URL限定フォルダの共有リンク</a></p>`);return;
  }
  let body="";for await(const chunk of req)body+=chunk;
  const data=body?JSON.parse(body):{};
  try {
    const result=await db.transaction(async tx=>{
      await tx.exec(`set local role ${userId?"authenticated":"anon"}`);
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[userId??""]);
      await tx.query("select set_config('request.headers',$1,true)",[JSON.stringify(req.headers)]);
      if(url.pathname.startsWith("/rest/v1/rpc/")) {
        const name=url.pathname.split("/").pop();
        if (["get_legal_documents", "account_access_state", "accept_terms", "save_legal_document"].includes(name)) {
          const documents = (await tx.query("select public.get_legal_documents() as value")).rows[0].value;
          if (name === "get_legal_documents") return documents;
          const acceptedVersion = acceptedTerms.get(userId);
          const accepted = acceptedVersion === documents.version;
          if (name === "account_access_state") return {
            accepted,
            termsUpdated: Boolean(acceptedVersion && !accepted),
            termsVersion: documents.version,
            deletePosts: null,
          };
          if (name === "accept_terms") {
            if (!userId || data.terms_version !== documents.version) throw Error("invalid terms acceptance");
            acceptedTerms.set(userId, documents.version);
            return null;
          }
          if (!accepted) throw Error("terms acceptance required");
          return (await tx.query("select public.save_legal_document($1,$2,$3::jsonb) as value",
            [data.document_kind, data.expected_revision, JSON.stringify(data.sections)])).rows[0].value;
        }
        if(name==="is_map_admin")return (await tx.query("select public.is_map_admin() value")).rows[0].value;
        if(name==="admin_content_creator_emails")return (await tx.query(
          "select * from public.admin_content_creator_emails($1::uuid[])", [data.target_user_ids])).rows;
        if(name==="admin_list_users")return (await tx.query(
          "select * from public.admin_list_users($1,$2)", [data.page_offset,data.page_limit])).rows;
        if(name==="admin_list_users_at_user")return (await tx.query(
          "select * from public.admin_list_users_at_user($1,$2)", [data.target_user_id,data.page_size])).rows;
        if(name==="admin_set_creation_restriction") {
          await tx.query("select public.admin_set_creation_restriction($1,$2)", [data.target_user_id,data.restrict_creation]);
          return null;
        }
        if(name==="accept_map_share_link")return (await tx.query("select public.accept_map_share_link($1,$2) value",[data.target_map_id,data.share_token])).rows[0].value;
        if(name==="get_map_share_token")return (await tx.query("select public.get_map_share_token($1) value",[data.target_map_id])).rows[0].value;
        if(name==="get_folder_share_token")return (await tx.query("select public.get_folder_share_token($1) value",[data.target_folder_id])).rows[0].value;
        if(name==="can_edit_folder")return (await tx.query("select public.can_edit_folder($1) value",[data.target_folder_id])).rows[0].value;
        if(name==="refresh_saved_folder_share") {
          await tx.query("select public.refresh_saved_folder_share($1,$2)", [data.target_folder_id,data.supplied_token]);
          return null;
        }
        if(name==="rename_folder")return (await tx.query("select public.rename_folder($1,$2,$3) value",[data.target_folder_id,data.expected_name,data.new_name])).rows[0].value;
        if(name==="delete_folder")return (await tx.query("select public.delete_folder($1,$2) value",[data.target_folder_id,data.expected_parent_folder_id])).rows[0].value;
        return [];
      }
      const table=url.pathname.split("/").pop();if(!tables.has(table))throw Error("unknown table");
      const params=[];const val=(v)=>{params.push(v);return "$"+params.length;};
      const conditions=[];
      for(const [key,filter] of url.searchParams) {
        if(["select","order","limit","offset","on_conflict"].includes(key))continue;
        if(key==="or") {
          const cursor=filter.match(/^\(created_at\.lt\.([^,]+),and\(created_at\.eq\.\1,id\.lt\.([^,)]+)\)\)$/);
          if(table==="feedback_reports"&&cursor) {
            conditions.push(`(created_at,id)<(${val(cursor[1])},${val(cursor[2])})`);
            continue;
          }
          const editableFolders=filter.match(/^\(user_id\.eq\.([^,]+),shared_role\.eq\.editor\)$/);
          if(table==="folders"&&editableFolders) {
            conditions.push(`(user_id=${val(editableFolders[1])} or shared_role='editor')`);
            continue;
          }
          const ownOrUnowned=filter.match(/^\(user_id\.eq\.([^,]+),user_id\.is\.null\)$/);
          if(ownOrUnowned) { conditions.push(`(user_id=${val(ownOrUnowned[1])} or user_id is null)`); continue; }
          const match=filter.match(/^\(user_id\.eq\.([^,]+),id\.in\.\(([^)]+)\)\)$/);
          if(!match)throw Error("unsupported OR");
          conditions.push(`(user_id=${val(match[1])} or id=any(${val(match[2].split(","))}::uuid[]))`);continue;
        }
        const column=ident(key);
        if(filter.startsWith("eq."))conditions.push(`${column}=${val(filter.slice(3))}`);
        // ランキング（「人数が0より大きい」）で使う
        else if(filter.startsWith("gt."))conditions.push(`${column}>${val(Number(filter.slice(3)))}`);
        else if(filter.startsWith("neq."))conditions.push(`${column}<>${val(filter.slice(4))}`);
        else if(filter==="is.null")conditions.push(`${column} is null`);
        else if(filter.startsWith("in.("))conditions.push(`${column}=any(${val(filter.slice(4,-1).split(","))}::uuid[])`);
        else throw Error("unsupported filter");
      }
      const where=conditions.length?" where "+conditions.join(" and "):"";
      let query;
      if(req.method==="GET") {
        query=`select * from public.${ident(table)}${where}`;
        const order=url.searchParams.get("order");if(order)query+=" order by "+order.split(",").map(o=>{const [col,dir]=o.split(".");return ident(col)+(dir==="desc"?" desc":" asc");}).join(",");
        if(url.searchParams.has("limit"))query+=" limit "+val(Number(url.searchParams.get("limit")));
        if(url.searchParams.has("offset"))query+=" offset "+val(Number(url.searchParams.get("offset")));
      } else if(req.method==="POST") {
        const keys=Object.keys(data);query=`insert into public.${ident(table)} (${keys.map(ident)}) values (${keys.map(k=>val(data[k]))})`;
        if(table==="saved_maps")query+=" on conflict do nothing";
        if(table==="user_display_names"&&url.searchParams.get("on_conflict")==="user_id") {
          query+=" on conflict (user_id) do update set display_name=excluded.display_name";
        }
        query+=" returning *";
      } else if(req.method==="DELETE")query=`delete from public.${ident(table)}${where} returning *`;
      else if(req.method==="PATCH")query=`update public.${ident(table)} set ${Object.keys(data).map(k=>ident(k)+"="+val(data[k]))}${where} returning *`;
      else throw Error("unsupported method");
      const {rows}=await tx.query(query,params);
      if(table==="maps")for(const row of rows)row.map_favorites=[];
      if(table==="folders")for(const row of rows)row.folder_favorites=[];
      if(req.headers.accept?.includes("vnd.pgrst.object")) {
        if(rows.length!==1) {const e=Error("single row not found");e.code="PGRST116";throw e;}
        return rows[0];
      }
      return rows;
    });
    res.setHeader("Content-Type","application/json");res.end(JSON.stringify(result));
  } catch(error) {
    console.error(req.method,url.pathname,error.message);
    res.writeHead(400,{"Content-Type":"application/json"});res.end(JSON.stringify({code:error.code??"test_api",message:error.message}));
  }
});
api.listen(apiPort,hostedOrigin?"127.0.0.1":bindHost);
process.env.VITE_SUPABASE_URL=apiOrigin;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY="sb_publishable_local_fixture";
let vite;
if(hostedOrigin) {
  const apiTarget=`http://127.0.0.1:${apiPort}`;
  await build();
  vite=await preview({preview:{
    host:"0.0.0.0",
    port:uiPort,
    strictPort:true,
    allowedHosts:[new URL(hostedOrigin).hostname],
    proxy:{"^/(preview$|login/|auth/v1/|rest/v1/)":apiTarget},
  }});
} else {
  vite=await createServer({server:{host:bindHost,port:uiPort,strictPort:true}});
  await vite.listen();
}
console.log(`動作確認UI: ${uiOrigin}\n架空のユーザー・共有リンク（最初にここを開く）: ${hostedOrigin?`${uiOrigin}/preview`:apiOrigin}`);
async function close(){await vite.close();await new Promise(resolve=>api.close(resolve));await db.close();process.exit();}
process.on("SIGINT",close);process.on("SIGTERM",close);
