import { Link } from "react-router-dom";
import { DEFAULT_DISPLAY_NAME } from "../lib/displayName.js";

export default function HowToUse() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-ink sm:text-3xl">
          めもっぷの使い方
        </h1>
        <p className="mt-3 text-sub">
          地図を作成して、思い出の場所を記録・共有してみましょう。
        </p>
      </div>

      <div className="space-y-6">
        <section aria-labelledby="username-guide" className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 id="username-guide" className="text-xl font-bold text-ink">
            ユーザー名を登録する
          </h2>
          <p className="mt-3 leading-7 text-sub">
            ログイン後、画面右上のメニューを開き、一番上の名前を選びます。未設定の場合は「{DEFAULT_DISPLAY_NAME}」と表示されます。
            ユーザー名を入力し、「保存する」を押してください。
          </p>
          <Link to="/settings/profile" className="btn mt-3">
            ユーザー名の設定を開く
          </Link>
        </section>

        <section aria-labelledby="posting-guidelines" className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 id="posting-guidelines" className="text-xl font-bold text-ink">
            <span aria-hidden="true" className="mr-2">⚠️</span>
            投稿時の注意事項
          </h2>
          <ul className="mt-3 list-disc space-y-2 pl-6 leading-7 text-sub">
            <li>個人情報や個人が特定されるような情報を記載・投稿しないでください。</li>
            <li>思いやりをもって使いましょう。</li>
          </ul>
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
            地図上のマップ移動ボタンをダブルクリックすると、設定したマップへ直接移動できます。
            スマホでは、ボタンをタップして詳細を開き、「（マップ名）へ移動」を押します。
          </p>
        </section>
      </div>

      <div className="mt-8">
        <Link to="/" className="btn btn-primary">
          戻る
        </Link>
      </div>
    </div>
  );
}
