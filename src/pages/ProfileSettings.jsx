import { Link, useLocation } from "react-router-dom";
import AuthButton from "../components/AuthButton.jsx";
import DisplayNameForm from "../components/DisplayNameForm.jsx";
import Loading from "../components/Loading.jsx";

export default function ProfileSettings({ currentUser, authChecked, displayNameSettings }) {
  const { state } = useLocation();

  if (!authChecked || (currentUser && !displayNameSettings.profile)) return <Loading />;

  return (
    <div className="h-full overflow-auto px-4 py-8 sm:py-12">
      <section className="mx-auto w-full max-w-lg" aria-labelledby="profile-settings-heading">
        <h1 id="profile-settings-heading" className="text-xl font-bold text-ink">ユーザー名の設定</h1>

        {!currentUser && (
          <div className="mt-4 max-w-sm space-y-4">
            <p className="text-sm text-sub">ユーザー名を設定するにはログインしてください。</p>
            <AuthButton centered />
          </div>
        )}

        {currentUser && <DisplayNameForm displayNameSettings={displayNameSettings} />}

        <div className="mt-8">
          <Link to={state?.fromGuide ? "/how-to-use" : "/"} state={state?.fromGuide ? { returnTo: state.returnTo } : null} className="btn btn-primary">
            {state?.fromGuide ? "使い方に戻る" : "戻る"}
          </Link>
        </div>
      </section>
    </div>
  );
}
