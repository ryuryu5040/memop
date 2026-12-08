import { useEffect, useId, useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import { DEFAULT_DISPLAY_NAME } from "../lib/displayName.js";
import AuthButton from "./AuthButton.jsx";
import Icon from "./Icon.jsx";
import LogoutButton from "./LogoutButton.jsx";

const ADMIN_LINKS = [
  ["/admin/maps", "マップ管理"],
  ["/admin/folders", "フォルダ管理"],
  ["/admin/users", "ユーザー管理"],
  ["/admin/comments", "コメント管理"],
  ["/admin/feedback-reports", "不具合報告一覧"],
];

const itemClass = "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg px-3 text-left text-sm text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";
const linkClass = `${itemClass} aria-[current=page]:bg-ink/5 aria-[current=page]:font-bold`;
const dividerClass = "border-t border-line pt-1";

export default function HeaderMenu({ currentUser, profile, isAdmin, showLogin }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return;

    function closeOutside(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }

    function handleEscape(event) {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }

    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const customName = profile?.userId === currentUser?.id ? profile?.displayName : null;
  const displayName = customName ?? DEFAULT_DISPLAY_NAME;

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label="メニュー"
        aria-controls={menuId}
        aria-expanded={open}
        onClick={() => setOpen((previous) => !previous)}
        className="btn-icon aria-expanded:bg-ink/5 aria-expanded:text-ink"
      >
        <Icon name={open ? "close" : "menu"} className="size-5" />
      </button>

      <nav
        id={menuId}
        aria-label="メインメニュー"
        hidden={!open}
        className="absolute right-0 top-full z-50 mt-2 max-h-[calc(var(--app-height,100dvh)-5rem)] w-64 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface p-1.5 shadow-lg"
      >
        <ul className="space-y-1">
          {currentUser && (
            <>
              <li>
                <NavLink
                  to="/settings/profile"
                  end
                  aria-label={`ユーザー名を設定（${displayName}）`}
                  title={displayName}
                  className={linkClass}
                >
                  <span className="min-w-0 flex-1 truncate font-bold">{displayName}</span>
                  <Icon name="edit" className="size-4 text-sub" />
                </NavLink>
              </li>
              <li>
                <NavLink to="/rankings" end className={linkClass}>ランキング</NavLink>
              </li>
            </>
          )}
          {isAdmin && ADMIN_LINKS.map(([to, label], index) => (
            <li key={to} className={index === 0 ? dividerClass : undefined}>
              <NavLink to={to} end className={linkClass}>{label}</NavLink>
            </li>
          ))}
          <li className={currentUser ? dividerClass : undefined}>
            <NavLink to="/how-to-use" end className={linkClass}>めもっぷの使い方</NavLink>
          </li>
          <li>
            <NavLink to="/feedback" end className={linkClass}>要望・不具合報告</NavLink>
          </li>
          {currentUser && (
            <li>
              <NavLink to="/feedback/history" end className={linkClass}>自分の報告履歴</NavLink>
            </li>
          )}
          <li>
            <NavLink to="/terms" end className={linkClass}>利用規約</NavLink>
          </li>
          <li>
            <NavLink to="/privacy" end className={linkClass}>プライバシーポリシー</NavLink>
          </li>
          {currentUser && (
            <>
              <li className={dividerClass}>
                <LogoutButton className={`${itemClass} disabled:opacity-50`} />
              </li>
              <li>
                <NavLink to="/settings/withdraw" end className={linkClass}>退会する</NavLink>
              </li>
            </>
          )}
        </ul>
        {open && showLogin && (
          <div className="mt-1 border-t border-line p-2">
            <AuthButton centered />
          </div>
        )}
      </nav>
    </div>
  );
}
