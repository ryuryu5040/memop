import { Link } from "react-router-dom";
import { TERMS_VERSION } from "../lib/terms.js";
import { withdrawalPolicy } from "../lib/withdrawalPolicy.js";

const contactEmail = import.meta.env.VITE_MEMOP_CONTACT_EMAIL?.trim();

function LegalSection({ title, children }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold text-ink">{title}</h2>
      {children}
    </section>
  );
}

export default function LegalPage({ privacy = false }) {
  return (
    <div className="h-full overflow-auto px-4 py-8 sm:py-12">
      <article className="mx-auto max-w-2xl space-y-6 leading-relaxed text-ink">
        <h1 className="text-2xl font-bold">{privacy ? "プライバシーポリシー" : "利用規約"}</h1>
        <p className="text-sm text-sub">版 {TERMS_VERSION}</p>
        {privacy ? (
          <>
            <LegalSection title="取得する情報と使い道">
              <p>ログインに使うメールアドレス、連携先と連携先のアカウント識別情報、めもっぷ内のユーザーID・表示名を、認証、アカウント管理、投稿者の表示や利用権限の確認に使います。めもっぷの認証とデータの保存にはSupabaseを利用しています。</p>
              <p>マップ・ピン・コメント・画像などの投稿、保存・評価などの操作記録を、機能の提供とアクセス範囲の管理に使います。ログイン状態や利用中の設定の保持に、ブラウザーの保存機能を使います。</p>
              <p>不具合報告では、タイトル・本文・送信日時と送信者のユーザーIDを保存し、不具合の確認や改善に使います。確認のため、管理者はユーザーIDからアカウントのメールアドレスを参照できます。</p>
            </LegalSection>
            <LegalSection title="情報を確認できる範囲">
              <p>投稿はマップの公開設定に沿って表示されます。メールアドレスや連携アカウント情報は一般利用者向けに表示しません。管理者は、アカウント管理や報告への対応に必要な範囲で、登録情報と報告を確認します。</p>
            </LegalSection>
            <LegalSection title="退会と削除">
              <p>{withdrawalPolicy.account}</p>
              <p>{withdrawalPolicy.retainedData}投稿本文や画像に入力された個人情報の削除を希望する場合は、運営担当へお知らせください。</p>
            </LegalSection>
            <LegalSection title="お問い合わせ">
              <p>ログイン中はアプリ内の<Link to="/feedback" className="text-accent-strong underline">「要望・不具合報告」</Link>から運営担当に連絡できます。報告するときは、対応に必要な情報だけを記載してください。</p>
              {contactEmail ? (
                <p>ログインできない場合や退会後のご相談は、<a href={`mailto:${contactEmail}`} className="break-all text-accent-strong underline">{contactEmail}</a>へご連絡ください。</p>
              ) : (
                <p>ログインできない場合や退会後は、めもっぷの利用案内を受け取った連絡先を通じて、運営担当へご連絡ください。</p>
              )}
            </LegalSection>
          </>
        ) : (
          <>
            <LegalSection title="めもっぷの利用">
              <p>めもっぷは、マップに場所の情報を記録して共有するサービスです。アカウントを使って利用するには、この利用規約への同意が必要です。</p>
            </LegalSection>
            <LegalSection title="投稿と共有">
              <p>投稿には、ご自身が使用・共有できる文章や画像を使ってください。ご自身や他の人の個人情報を含む内容は投稿できません。他の人の権利を侵害する内容や嫌がらせとなる内容の投稿も禁止します。投稿した内容は、選んだ公開範囲に従ってめもっぷ内で表示されます。</p>
            </LegalSection>
            <LegalSection title="管理者による対応">
              <p>管理者は、個人情報が記載された投稿への対応、権利侵害や迷惑行為への対応、その他サービスの運営に必要な場合に、投稿の編集・削除やアカウントの利用停止を行うことがあります。</p>
            </LegalSection>
            <LegalSection title="退会と投稿">
              <p>{withdrawalPolicy.account}</p>
              <p>{withdrawalPolicy.deletedMaps}</p>
              <p>{withdrawalPolicy.retainedMapsAndPins}{withdrawalPolicy.comments}</p>
              <p>{withdrawalPolicy.retainedData}残るマップ・ピン・フォルダは運営担当が管理します。</p>
            </LegalSection>
          </>
        )}
        <nav aria-label="関連ページ" className="flex flex-wrap gap-4 text-sm">
          <Link to={privacy ? "/terms" : "/privacy"} className="text-accent-strong underline">{privacy ? "利用規約" : "プライバシーポリシー"}</Link>
          <Link to="/" className="text-accent-strong underline">ホーム</Link>
        </nav>
      </article>
    </div>
  );
}
