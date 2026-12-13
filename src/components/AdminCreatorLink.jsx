import { Link } from "react-router-dom";

export default function AdminCreatorLink({ userId, email, unknown = "作成者不明" }) {
  if (!userId) return unknown;

  return (
    <Link
      to={`/admin/users?${new URLSearchParams({ user: userId })}`}
      className="relative z-10 text-accent-strong underline underline-offset-2"
      title="ユーザー管理で開く"
    >
      {email || "メールアドレス未登録"}
    </Link>
  );
}
