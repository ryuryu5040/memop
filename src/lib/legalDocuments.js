import { withdrawalPolicy } from "./withdrawalPolicy.js";

const contactEmail = import.meta.env.VITE_MEMOP_CONTACT_EMAIL?.trim();

export const defaultLegalDocuments = {
  terms: [
    {
      title: "めもっぷの利用",
      body: "めもっぷは、マップに場所の情報を記録して共有するサービスです。アカウントを使って利用するには、この利用規約への同意が必要です。",
    },
    {
      title: "投稿と共有",
      body: "投稿には、ご自身が使用・共有できる文章や画像を使ってください。ご自身や他の人の個人情報を含む内容は投稿できません。他の人の権利を侵害する内容や嫌がらせとなる内容の投稿も禁止します。投稿した内容は、選んだ公開範囲に従ってめもっぷ内で表示されます。",
    },
    {
      title: "管理者による対応",
      body: "管理者は、個人情報が記載された投稿への対応、権利侵害や迷惑行為への対応、その他サービスの運営に必要な場合に、投稿の編集・削除やアカウントの利用停止を行うことがあります。",
    },
    {
      title: "退会と投稿",
      body: [
        withdrawalPolicy.account,
        withdrawalPolicy.deletedMaps,
        withdrawalPolicy.retainedMapsAndPins + withdrawalPolicy.comments,
        withdrawalPolicy.retainedData + "残るマップ・ピン・フォルダは運営担当が管理します。",
      ].join("\n\n"),
    },
  ],
  privacy: [
    {
      title: "取得する情報と使い道",
      body: [
        "ログインに使うメールアドレス、連携先と連携先のアカウント識別情報、めもっぷ内のユーザーID・表示名を、認証、アカウント管理、投稿者の表示や利用権限の確認に使います。めもっぷの認証とデータの保存にはSupabaseを利用しています。",
        "マップ・ピン・コメント・画像などの投稿、保存・評価などの操作記録を、機能の提供とアクセス範囲の管理に使います。ログイン状態や利用中の設定の保持に、ブラウザーの保存機能を使います。",
        "不具合報告では、タイトル・本文・送信日時と送信者のユーザーIDを保存し、不具合の確認や改善に使います。確認のため、管理者はユーザーIDからアカウントのメールアドレスを参照できます。",
      ].join("\n\n"),
    },
    {
      title: "情報を確認できる範囲",
      body: "投稿はマップの公開設定に沿って表示されます。メールアドレスや連携アカウント情報は一般利用者向けに表示しません。管理者は、アカウント管理や報告への対応に必要な範囲で、登録情報と報告を確認します。",
    },
    {
      title: "退会と削除",
      body: [withdrawalPolicy.account, withdrawalPolicy.retainedData].join("\n\n"),
    },
    {
      title: "お問い合わせ",
      body: [
        "ログイン中はアプリ内の「要望・不具合報告」から運営担当に連絡できます。報告するときは、対応に必要な情報だけを記載してください。",
        contactEmail
          ? `ログインできない場合や退会後のご相談は、${contactEmail}へご連絡ください。`
          : "ログインできない場合や退会後は、めもっぷの利用案内を受け取った連絡先を通じて、運営担当へご連絡ください。",
      ].join("\n\n"),
    },
  ],
};
