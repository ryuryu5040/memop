export const guideSections = [
  {
    id: "display-name-guide",
    title: "ユーザー名を設定する",
    fields: [
      { id: "displayName", label: "説明", text: "投稿する前に、めもっぷで使う名前を設定しましょう。あとからメニューのユーザー名を選んで変更できます。" },
    ],
    link: { to: "/settings/profile", label: "ユーザー名の設定へ", className: "btn mt-4" },
  },
  {
    id: "posting-guidelines",
    title: "投稿時の注意事項",
    icon: "⚠️",
    fields: [
      {
        id: "postingRules",
        label: "注意事項（1行につき1項目）",
        list: true,
        text: [
          "個人情報や個人が特定されるような情報を記載・投稿しないでください。",
          "思いやりをもって使いましょう。",
          "個人情報や不適切な内容など、利用ルールに反する投稿は、管理者が削除する場合があります。",
          "写真・地図画像・口コミなどを、他のサイトから無断で転載しないでください。他のサイト等の情報や素材を使用する場合は、利用条件を確認し、認められた範囲・方法で使用してください。",
        ].join("\n"),
      },
      {
        id: "feedback",
        label: "問題のある投稿や不具合の報告方法",
        text: "問題のある投稿や不具合を見つけた場合は、ログインして要望・不具合報告から運営担当者へご連絡ください。",
        link: { to: "/feedback", label: "要望・不具合報告" },
      },
    ],
  },
  {
    id: "save-public-map-guide",
    title: "公開マップをマイマップに保存する",
    fields: [
      { id: "saveMap", label: "説明", text: "ログインした状態で「公開マップ」を開き、使いたいマップの「マイマップに保存」を押します。保存したマップは、ホームの「マイマップ」から開けます。" },
    ],
    link: { to: "/public-maps", label: "公開マップを開く", className: "btn btn-primary mt-4" },
  },
  {
    id: "create-map-guide",
    title: "地図を作成する",
    fields: [
      { id: "createMap", label: "説明", text: "地図の作成にはログインが必要です。「新しいマップ」ボタン（スマホでは「＋マップ」）からマップの新規作成ができます。" },
    ],
  },
  {
    id: "folder-guide",
    title: "フォルダでマップを整理する",
    fields: [
      {
        id: "createFolder",
        label: "フォルダの作成",
        text: "ログインして、ホームまたはフォルダの中で「＋ フォルダ」を押します。名前を入力して「作成」を押すと、今開いている場所にフォルダができます。フォルダにはマップや子フォルダを入れられます。",
      },
      {
        id: "moveMapToFolder",
        label: "作成済みのマップを移動する方法",
        text: "ホームの「マイマップ」で、自分が作成したマップの「⋮」メニューから「フォルダへ移動」を選びます。「マップを移動」で移動先を選び、「移動」を押します。",
      },
      {
        id: "folderDestinations",
        label: "選べる移動先",
        text: "移動先には、自分で作ったフォルダ、保存したフォルダ、持ち主が設定されていない一部のフォルダが表示されます。フォルダからマップを出すときは「ホーム（フォルダに入れない）」を選びます。",
      },
      {
        id: "deleteFolder",
        label: "フォルダの削除と中身の移動先",
        text: "自分が作成したフォルダの「⋮」メニューで「削除」を選び、確認画面で中身の移動先を確認します。フォルダを削除すると、直下のマップと子フォルダは親フォルダへ移動します。親フォルダがなければホームへ移動します。",
      },
    ],
  },
  {
    id: "share-map-guide",
    title: "地図の共有設定",
    fields: [
      { id: "shareIntro", label: "公開範囲の説明", text: "地図の公開範囲を設定して、共有用のURLをコピーします。公開範囲は、以下の3種類から選択できます。" },
      { id: "publicMap", label: "公開", text: "公開マップ一覧に掲載され、ログインせずに誰でも閲覧できます。" },
      { id: "unlistedMap", label: "URL限定公開", text: "公開マップ一覧には掲載されず、共有URLを知っている人が閲覧できます。" },
      { id: "privateMap", label: "非公開", text: "作成者と管理者だけが閲覧できます。" },
      { id: "shareInstructions", label: "共有の手順", text: "地図を共有したい場合は、公開範囲を「公開」または「URL限定公開」に設定し、共有URLを相手に送ります。" },
    ],
  },
  {
    id: "add-pin-guide",
    title: "ピンを追加してメモを残す",
    fields: [
      { id: "addPin", label: "説明", text: "地図上の記録したい場所をクリックまたはタップしてピンを追加します。タイトルとお店の情報を入力して、保存しましょう。" },
    ],
  },
  {
    id: "map-navigation-guide",
    title: "マップ移動ボタンについて",
    fields: [
      { id: "createNavigation", label: "作成手順", text: "地図上でボタンを置きたい場所をクリックまたはタップし、ピンの追加画面で「マップ移動」を選びます。ボタンの名前を入力し、移動先のマップを選んで保存します。" },
      { id: "chooseDestination", label: "選べる移動先", text: "移動先は、自分で作成したマップやマイマップに保存したマップのうち、閲覧できる公開・URL限定公開マップから選べます。他の人の公開マップを選ぶには、「マイマップに保存」を押してください。" },
      { id: "useNavigation", label: "移動ボタンの使い方", text: "地図上のマップ移動ボタンをダブルクリックすると、設定したマップへ直接移動できます。スマホでは、ボタンをタップして詳細を開き、「（マップ名）へ移動」を押します。" },
    ],
  },
  {
    id: "account-withdrawal-guide",
    title: "退会する",
    fields: [
      {
        id: "withdrawalSteps",
        label: "退会画面への行き方と手順（1行につき1項目）",
        list: true,
        text: [
          "ログインして、右上のメニューから「退会する」を選びます。",
          "「確認へ進む」を押し、「作成したマップ・ピン・フォルダ」で「残す」または「削除する」を選びます。最初は「残す」が選ばれています。",
          "説明を読んで「退会する」または「対象の投稿を削除して退会する」を押します。退会が完了するとログアウトします。",
        ].join("\n"),
      },
      {
        id: "withdrawalAccountData",
        label: "削除されるアカウント情報",
        text: "どちらを選んでも、めもっぷに登録したメールアドレス、連携アカウント情報、ユーザー名、保存・評価などの記録が削除されます。",
      },
      {
        id: "withdrawalKeepPosts",
        label: "「残す」を選んだ場合",
        text: "「残す」を選ぶと、作成したマップ・ピン・フォルダは残ります。残る投稿はアカウントとの紐づけが外れ、マップの公開範囲を保ったまま運営担当が管理します。",
      },
      {
        id: "withdrawalDeletePosts",
        label: "「削除する」を選んだ場合",
        text: "「削除する」を選ぶと、自分が作成したマップ・ピン・フォルダが削除対象になります。他の利用者がピンやコメントを追加したマップや、他の利用者のコメントが付いたピンは残ります。削除されたフォルダの中に残るマップや子フォルダはホームへ移動します。",
      },
      {
        id: "withdrawalCommentsAndReports",
        label: "コメントと不具合報告",
        text: "コメントと不具合報告は、本人のアカウントとの紐づけを外して残します。削除されるマップやピンに付けた自分のコメントは一緒に削除されます。",
      },
      {
        id: "withdrawalContact",
        label: "個人情報の削除依頼",
        text: "残した投稿の本文や画像に個人情報が含まれている場合は、対象のマップや投稿が分かる情報を添えて、プライバシーポリシーの「お問い合わせ」に記載の方法で運営担当へ削除をご依頼ください。退会後の連絡方法もそちらで確認できます。",
        link: { to: "/privacy", label: "プライバシーポリシー" },
      },
    ],
    link: { to: "/settings/withdraw", label: "退会画面を開く", className: "btn mt-4" },
  },
];

export const defaultGuideText = { title: "めもっぷの使い方" };
for (const section of guideSections) {
  defaultGuideText[section.id] = section.title;
  for (const field of section.fields) {
    defaultGuideText[field.id] = field.text;
  }
}
