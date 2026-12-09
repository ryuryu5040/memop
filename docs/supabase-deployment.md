# Supabase のマイグレーションを自動適用する

GitHub Actions の **Supabase migrations** は `staging` の更新を `memop-staging` に、`main` の更新を本番 Supabase に反映します。対象は `supabase/migrations/` の SQL です。適用済みのファイルはスキップし、残りをファイル名の時刻順に適用します。

## 初回の設定

1. GitHub リポジトリの **Settings → Environments** で `staging` と `production` を用意します。デプロイ可能なブランチはそれぞれ `staging` と `main` に設定します。
2. Supabase で、対象プロジェクトと Database Migrations の読み取り・書き込みに限定したアクセストークンを環境ごとに作成します。それぞれの GitHub Environment のシークレット `SUPABASE_MIGRATIONS_TOKEN` に登録します。実行先はスクリプトで固定しています。staging は `fxkiivksfqdagijlvnpk` です。本番用トークンを登録する前に、Vercel Production の `VITE_SUPABASE_URL` のプロジェクトが `ivaqsjybzkprabuzgaor` と一致することを確認します。
3. 本番担当者が、下表の SQL のうちすでに反映されているものを、実際のスキーマと過去の適用記録から確認します。ファイル名の日付と DB の適用履歴の日付が異なる場合や、SQL Editor で実行した場合は、確認済みのファイルの日付だけを `production` の Environment 変数 `SUPABASE_BASELINE_VERSIONS` に半角スペース区切りで設定します。公開範囲だけ確認済みなら `20261124085317` を設定します。公開範囲が反映されていることを確認できない場合は、[公開範囲の移行手順](権限について.md)に従って先に確認します。staging の既存履歴はスクリプトで対応済みです。
4. `staging` にワークフローを取り込み、GitHub の **Actions** で **Apply Supabase migrations** の成功を確認します。本番リリース前に、Vercel の本番用プロジェクトの **Deployment Checks → Add Checks → GitHub** で、同じ名前のチェックを公開条件として追加します。初回にチェックを選択できない場合は、本番デプロイの自動公開を一時停止し、DB の更新が成功してから初回のデプロイを手動で公開します。

| ファイルの日付 | 本番で確認する対象 |
| --- | --- |
| `20261124085317` | 公開範囲の切り替え、`maps.visibility` と閲覧ルール |
| `20261126000000` | `pins.category` と `pins.subcategory`、カテゴリの制約 |
| `20261127000000` | `maps.map_type`、地図の中心座標、`pins.lat` と `pins.lng` |
| `20261128000000` | `maps.address_pin_enabled` と `maps.address_landmarks`、住所ピンの制約 |
| `20261129000000` | `pin_ratings`、評価の集計列・トリガー・閲覧ルール |

初回の対象を確認するには、Node.js 22 以上で次を実行します。環境変数 `GITHUB_REF` を `refs/heads/main` または `refs/heads/staging` に設定し、対象環境のトークンと必要な基準バージョンを上記と同じ環境変数名で渡します。`--plan` は適用予定のファイルを表示します。

```sh
node scripts/deploy-supabase-migrations.mjs --plan
```

## リリースごとの運用

- DB の変更は新しい SQL ファイルとして追加します。適用済みの SQL を変更したい場合も新しいファイルを追加します。
- Actions が失敗したら、ログに出るファイル名をもとに Supabase の適用履歴とログを確認します。原因の修正後、ワークフローを再実行すると未適用分から続行します。
- 適用結果は Supabase の履歴に `memop_<ファイル名>` の形式で記録されます。履歴上の日付は Supabase が実行時に割り当てるため、リリースでの反映はこのワークフローに統一します。

## 退会機能と利用規約をリリースする

1. 対象のSupabaseプロジェクトへ、SQLと画面を反映する前に、そのリリースに含まれる退会用のEdge Functionをデプロイします。関数内でSupabase Authのユーザー確認とDB上のセッション確認を行います。

   ```sh
   supabase functions deploy withdraw-account --remote=対象のプロジェクト参照ID --use-api --no-verify-jwt
   ```

2. SQLマイグレーションと、対応するVercelのフロントエンドを同じリリースで反映します。SQLの反映後は、最新版への同意が記録されたアカウントだけがログイン機能を利用できます。管理画面から利用規約やプライバシーポリシーを公開すると、版が更新されます。コードで既定文の版を変更するときは、`TERMS_VERSION` とSQL側の `private.current_terms_version()` の基準日付をそろえます。
3. 公開前にプライバシーポリシーの記載を運営担当で確認し、Vercelの `VITE_MEMOP_CONTACT_EMAIL` に公開用の問い合わせ窓口を設定します。
4. 開発環境で使い捨てのアカウントを使い、同意前の操作制限と同意後の利用を確認します。退会後は、本人の公開マップと残るマップのピンが引き継がれ、本人の非公開・URL限定公開マップと本人のコメントが削除されることを確認します。退会処理が途中で止まった場合は、本人が退会画面から再開できます。

退会後に残った投稿に個人情報がある場合は、運営担当が管理画面で該当するマップや投稿を確認して削除します。保存された画像ファイルも削除が必要な場合は、対象を確認し、SupabaseのStorage管理画面で `map-images` から対応するファイルを削除します。退会時に残した画像は `account-withdrawal/` 配下にあります。他のマップも同じファイルを参照している場合は、あわせて画像の差し替え・削除の範囲を確認します。

[Supabase Management API のトークン](https://supabase.com/docs/reference/api/introduction#authentication) · [Vercel の Deployment Checks](https://vercel.com/docs/deployment-checks#github-checks)
