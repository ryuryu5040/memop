import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { loginGuidePreference } from "../lib/loginGuide.js";
import { supabase } from "../lib/supabase.js";
import { showToast } from "../lib/toast.js";

export default function HowToUse({ currentUser }) {
  const returnTo = useLocation().state?.returnTo;
  const [pendingPreference, setPendingPreference] = useState(null);
  const hideOnLogin = currentUser?.user_metadata?.[loginGuidePreference] === true;

  async function handleLoginGuidePreference(event) {
    const checked = event.target.checked;
    setPendingPreference(checked);
    try {
      const { error } = await supabase.auth.updateUser({ data: { [loginGuidePreference]: checked } });
      if (error) throw error;
    } catch {
      showToast("表示設定を保存できませんでした。もう一度お試しください。", { tone: "error" });
    } finally {
      setPendingPreference(null);
    }
  }

  return (
    <div className="mx-auto h-full w-full max-w-4xl overflow-y-auto px-4 py-8 sm:px-6">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-ink sm:text-3xl">
          めもっぷの使い方
        </h1>
        {currentUser && (
          <div className="mt-3">
            <label className="flex min-h-10 w-fit items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                className="size-4 accent-accent"
                checked={pendingPreference ?? hideOnLogin}
                disabled={pendingPreference !== null}
                onChange={handleLoginGuidePreference}
                aria-describedby="login-guide-preference-note"
              />
              次のログインからは表示しない
            </label>
            <p id="login-guide-preference-note" className="text-sm text-sub">
              （この画面は右上のメニューからいつでも確認できます）
            </p>
          </div>
        )}
      </div>

      <div className="space-y-6">
        <section aria-labelledby="display-name-guide" className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 id="display-name-guide" className="text-xl font-bold text-ink">ユーザー名を設定する</h2>
          <p className="mt-3 leading-7 text-sub">
            投稿する前に、めもっぷで使う名前を設定しましょう。あとからメニューのユーザー名を選んで変更できます。
          </p>
          <Link to="/settings/profile" state={{ fromGuide: true, returnTo }} className="btn mt-4">ユーザー名の設定へ</Link>
        </section>

        <section aria-labelledby="posting-guidelines" className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 id="posting-guidelines" className="text-xl font-bold text-ink">
            <span aria-hidden="true" className="mr-2">⚠️</span>
            投稿時の注意事項
          </h2>
          <ul className="mt-3 list-disc space-y-2 pl-6 leading-7 text-sub">
            <li>個人情報や個人が特定されるような情報を記載・投稿しないでください。</li>
            <li>思いやりをもって使いましょう。</li>
            <li>個人情報や不適切な内容など、利用ルールに反する投稿は、管理者が削除する場合があります。</li>
            <li>写真・地図画像・口コミなどを、他のサイトから無断で転載しないでください。他のサイト等の情報や素材を使用する場合は、利用条件を確認し、認められた範囲・方法で使用してください。</li>
          </ul>
          <p className="mt-3 leading-7 text-sub">
            問題のある投稿や不具合を見つけた場合は、ログインして
            <Link to="/feedback" className="font-semibold underline">要望・不具合報告</Link>
            から運営担当者へご連絡ください。
          </p>
        </section>

        <section aria-labelledby="save-public-map-guide" className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 id="save-public-map-guide" className="text-xl font-bold text-ink">
            公開マップをマイマップに保存する
          </h2>
          <p className="mt-3 leading-7 text-sub">
            ログインした状態で「公開マップ」を開き、使いたいマップの「マイマップに保存」を押します。
            保存したマップは、ホームの「マイマップ」から開けます。
          </p>
          <Link to="/public-maps" className="btn btn-primary mt-4">公開マップを開く</Link>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-xl font-bold text-ink">
            地図を作成する
          </h2>
          <p className="mt-3 leading-7 text-sub">
            地図の作成にはログインが必要です。
            「新しいマップ」ボタン（スマホでは「＋マップ」）からマップの新規作成ができます。
          </p>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-xl font-bold text-ink">
            地図の共有設定
          </h2>

          <p className="mt-3 leading-7 text-sub">
            地図の公開範囲を設定して、共有用のURLをコピーします。
            公開範囲は、以下の3種類から選択できます。
          </p>

          <ul className="mt-3 list-disc space-y-2 pl-6 leading-7 text-sub">
            <li>
              <strong className="text-ink">公開：</strong>
              公開マップ一覧に掲載され、ログインせずに誰でも閲覧できます。
            </li>
            <li>
              <strong className="text-ink">URL限定公開：</strong>
              公開マップ一覧には掲載されず、共有URLを知っている人が閲覧できます。
            </li>
            <li>
              <strong className="text-ink">非公開：</strong>
              作成者と管理者だけが閲覧できます。
            </li>
          </ul>

          <p className="mt-3 leading-7 text-sub">
            地図を共有したい場合は、公開範囲を「公開」または
            「URL限定公開」に設定し、共有URLを相手に送ります。
          </p>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-xl font-bold text-ink">
            ピンを追加してメモを残す
          </h2>
          <p className="mt-3 leading-7 text-sub">
            地図上の記録したい場所をクリックまたはタップしてピンを追加します。
            タイトルとお店の情報を入力して、保存しましょう。
          </p>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-xl font-bold text-ink">
            マップ移動ボタンについて
          </h2>
          <p className="mt-3 leading-7 text-sub">
            地図上でボタンを置きたい場所をクリックまたはタップし、ピンの追加画面で「マップ移動」を選びます。
            ボタンの名前を入力し、移動先のマップを選んで保存します。
          </p>
          <p className="mt-3 leading-7 text-sub">
            移動先は、自分で作成したマップやマイマップに保存したマップのうち、閲覧できる公開・URL限定公開マップから選べます。
            他の人の公開マップを選ぶには、「マイマップに保存」を押してください。
          </p>
          <p className="mt-3 leading-7 text-sub">
            地図上のマップ移動ボタンをダブルクリックすると、設定したマップへ直接移動できます。
            スマホでは、ボタンをタップして詳細を開き、「（マップ名）へ移動」を押します。
          </p>
        </section>
      </div>

      <div className="mt-8">
        <Link to={returnTo || "/"} className="btn btn-primary">
          戻る
        </Link>
      </div>
    </div>
  );
}
