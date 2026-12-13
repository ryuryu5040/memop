import { useEffect } from "react";
import {
  Navigate,
  Outlet,
  Routes,
  Route,
  Link,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { supabase } from "./lib/supabase.js";
import { loginGuidePreference, takeLoginGuideDestination } from "./lib/loginGuide.js";
import { getBannedLoginReturn } from "./lib/loginReturn.js";
import { clearQueuedTermsAgreement } from "./lib/terms.js";
import MapList from "./pages/MapList.jsx";
import MapUpload from "./pages/MapUpload.jsx";
import MapDetail from "./pages/MapDetail.jsx";
import AdminMaps from "./pages/AdminMaps.jsx";
import AdminFolders from "./pages/AdminFolders.jsx";
import AdminUsers from "./pages/AdminUsers.jsx";
import AdminComments from "./pages/AdminComments.jsx";
import FeedbackReports from "./pages/FeedbackReports.jsx";
import FeedbackReport from "./pages/FeedbackReport.jsx";
import ProfileSettings from "./pages/ProfileSettings.jsx";
import AccountAgreement from "./pages/AccountAgreement.jsx";
import AccountWithdrawal from "./pages/AccountWithdrawal.jsx";
import LegalPage from "./pages/LegalPage.jsx";
import Loading from "./components/Loading.jsx";
import { useAccountAccess } from "./lib/accountAccess.js";
import { useMapAccess } from "./lib/mapAccess.js";
import { useOwnDisplayName } from "./lib/userDisplayNames.js";
import AuthButton from "./components/AuthButton.jsx";
import HeaderMenu from "./components/HeaderMenu.jsx";
import Icon from "./components/Icon.jsx";
import ToastHost from "./components/Toast.jsx";
import { showToast } from "./lib/toast.js";
import { useKeyboardViewport } from "./lib/useKeyboardViewport.js";
// issue #28 用のテストページ追加
import TestMapView from "./pages/TestMapView.jsx";
import NotFound from "./pages/NotFound.jsx";
import HowToUse from "./pages/HowToUse.jsx";
import Rankings from "./pages/Rankings.jsx";

/**
 * アプリ全体の入れ物．
 *
 * ここには2つの役割があります．
 *   1. 全ページに共通で出る見た目（上のヘッダー）を置く
 *   2. どのURLでどのページを表示するかを決める（<Routes> の部分）
 *
 * ページを追加したら，下の <Routes> の中に <Route> を1行足してください．
 * 1行の追加なら，同じファイルを触っても衝突はほぼ起きません．
 */

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const linkedPinId = searchParams.get("pin");
  const mapShareToken = searchParams.get("share");
  const linkedUserId = searchParams.get("user")?.toLowerCase() ?? null;
  const { currentUser, authChecked, roleChecked, isAdmin, refreshRole } = useMapAccess();
  const { accountAccess, acceptTerms, recheckAccess } = useAccountAccess(currentUser?.id, refreshRole);
  const withdrawalPending = typeof accountAccess?.deletePosts === "boolean";
  const accountCanUseApp = accountAccess?.accepted && !withdrawalPending;
  const canOpenWithoutAgreement = ["/terms", "/privacy", "/settings/withdraw"].includes(location.pathname.replace(/\/$/, ""));
  const displayNameSettings = useOwnDisplayName(accountCanUseApp ? currentUser?.id : null);
  useEffect(() => {
    const returnTo = getBannedLoginReturn(location);
    if (!returnTo) return;

    clearQueuedTermsAgreement();
    takeLoginGuideDestination();
    showToast("このアカウントは停止されています。", { tone: "error" });
    navigate(returnTo, { replace: true, state: location.state });
  }, [location, navigate]);

  useEffect(() => {
    if (!currentUser || !accountCanUseApp || canOpenWithoutAgreement) return;
    const returnTo = takeLoginGuideDestination();
    if (returnTo && currentUser.user_metadata?.[loginGuidePreference] !== true) {
      navigate("/how-to-use", { replace: true, state: { returnTo } });
    }
  }, [currentUser, accountCanUseApp, canOpenWithoutAgreement, navigate]);
  // スマホでキーボードが出ている間，下に固定した入力欄やボタンが隠れないよう高さを合わせる
  useKeyboardViewport();
  // マップ詳細（/maps/:id）かどうか．スマホでは地図を広く見せたいので，このヘッダーを出さない．
  // 戻る・ログインは，詳細ページ側の見出しの行に置いてある（MapDetail.jsx）．
  const isMapDetail = /^\/maps\/(?!new\/?$)[^/]+\/?$/.test(location.pathname);
  const accessKey = JSON.stringify([currentUser?.id, isAdmin]);
  function refreshAfterLegalPublication() {
    recheckAccess();
    refreshRole();
  }
  const mapList = (
    <MapList
      key={accessKey}
      currentUser={currentUser}
      authChecked={authChecked}
      isAdmin={isAdmin}
    />
  );
  const mapCreationPage = currentUser ? <MapUpload /> : (
    <div className="h-full overflow-auto px-4 py-10 sm:py-16">
      <section className="mx-auto w-full max-w-sm" aria-labelledby="map-creation-login">
        <h1 id="map-creation-login" className="text-xl font-bold text-ink">
          地図を作成するにはログインしてください
        </h1>
        <div className="mt-6">
          <AuthButton centered />
        </div>
      </section>
    </div>
  );

  // フォルダ内の作成ボタンは、そのフォルダを編集できる場合に一覧側で表示する。
  const isFolderPage = /^\/folders\/[^/]+\/?$/.test(location.pathname);

  async function handleNewMap() {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      showToast("新しいマップを作るにはログインしてください。", { tone: "error" });
      return;
    }

    navigate("/maps/new");
  }

  return (
    <div className="flex h-[var(--app-height,100dvh)] w-full min-w-0 max-w-full flex-col overflow-x-hidden">
      <ToastHost />
      {/* 共通ヘッダーのメニューを各ページの見出しより手前に出す。 */}
      <header className={`relative z-45 flex min-w-0 items-center gap-1.5 border-b border-line bg-surface px-2 py-2 min-[320px]:px-3 sm:gap-2 sm:px-6 ${isMapDetail ? "max-sm:hidden" : ""}`}>
        <Link to="/" className="mr-auto shrink-0 whitespace-nowrap py-1 text-xl font-black tracking-tight text-rose-400 sm:text-2xl">
          めもっぷ
        </Link>
        {currentUser && accountCanUseApp && !isFolderPage && (
          <button
            type="button"
            onClick={handleNewMap}
            aria-label="新しいマップ"
            className="btn btn-primary max-sm:px-2.5"
          >
            <Icon name="plus" />
            <span className="sm:hidden">マップ</span>
            <span className="hidden sm:inline">新しいマップ</span>
          </button>
        )}
        <HeaderMenu
          key={JSON.stringify([location.key, currentUser?.id])}
          currentUser={accountCanUseApp ? currentUser : null}
          profile={displayNameSettings.profile}
          isAdmin={Boolean(accountCanUseApp && isAdmin)}
          showLogin={authChecked && !currentUser && location.pathname !== "/"}
        />
      </header>

      <main className="min-h-0 min-w-0 flex-1 overflow-x-hidden">
        {currentUser && !canOpenWithoutAgreement && !accountCanUseApp ? (
          !accountAccess ? <Loading />
            : withdrawalPending ? <Navigate to="/settings/withdraw" replace />
              : <AccountAgreement key={currentUser.id} accountAccess={accountAccess} acceptTerms={acceptTerms} recheckAccess={recheckAccess} />
        ) : <Routes>
          <Route path="/terms" element={<LegalPage key={`terms-${currentUser?.id}`} isAdmin={isAdmin && accountCanUseApp} onPublish={refreshAfterLegalPublication} />} />
          <Route path="/privacy" element={<LegalPage key={`privacy-${currentUser?.id}`} privacy isAdmin={isAdmin && accountCanUseApp} onPublish={refreshAfterLegalPublication} />} />
          <Route path="/settings/withdraw" element={<AccountWithdrawal key={currentUser?.id} currentUser={currentUser} authChecked={authChecked} accountAccess={accountAccess} onPending={recheckAccess} />} />
          <Route path="/" element={mapList} />
          <Route
            path="/how-to-use"
            element={<HowToUse key={currentUser?.id} currentUser={currentUser} isAdmin={isAdmin} displayNameSettings={displayNameSettings} />}
          />
          <Route path="/feedback" element={<FeedbackReport key={currentUser?.id} currentUser={currentUser} authChecked={authChecked} />} />
          <Route path="/rankings" element={<Rankings key={`rankings-${accessKey}`} currentUser={currentUser} authChecked={authChecked} />} />
          <Route path="/public-maps" element={<MapList key={`public-${accessKey}`} currentUser={currentUser} authChecked={authChecked} isAdmin={isAdmin} publicOnly />} />
          <Route path="/folders/:folderId" element={mapList} />
          <Route path="/maps/new" element={authChecked ? mapCreationPage : <Loading />} />
          <Route
            path="/settings/profile"
            element={(
              <ProfileSettings
                key={currentUser?.id}
                currentUser={currentUser}
                authChecked={authChecked}
                displayNameSettings={displayNameSettings}
              />
            )}
          />
          <Route
            path="/maps/:id"
            element={authChecked ? (
              <MapDetail
                key={JSON.stringify([accessKey, location.pathname, linkedPinId, mapShareToken])}
                currentUser={currentUser}
                isAdmin={isAdmin}
                profile={displayNameSettings.profile}
              />
            ) : <Loading />}
          />
          <Route element={!authChecked ? <Loading /> : currentUser ? <Outlet /> : <Navigate to="/" replace />}>
            <Route
              path="/feedback/history"
              element={<FeedbackReports key={`feedback-history-${accessKey}`} currentUserId={currentUser?.id} />}
            />
            <Route
              path="/admin/maps"
              element={<AdminMaps key={accessKey} isAdmin={isAdmin} roleChecked={roleChecked} />}
            />
            <Route
              path="/admin/folders"
              element={<AdminFolders key={accessKey} isAdmin={isAdmin} roleChecked={roleChecked} refreshRole={refreshRole} />}
            />
            <Route
              path="/admin/users"
              element={
                <AdminUsers
                  key={JSON.stringify([accessKey, linkedUserId])}
                  currentUserId={currentUser?.id}
                  linkedUserId={linkedUserId}
                  isAdmin={isAdmin}
                  roleChecked={roleChecked}
                  refreshRole={refreshRole}
                />
              }
            />
            <Route
              path="/admin/comments"
              element={
                <AdminComments key={accessKey} isAdmin={isAdmin} roleChecked={roleChecked} refreshRole={refreshRole} />
              }
            />
            <Route
              path="/admin/feedback-reports"
              element={<FeedbackReports key={`admin-feedback-${accessKey}`} adminView isAdmin={isAdmin} roleChecked={roleChecked} />}
            />
          </Route>
          {/* issue #28 用のテストページ追加 */}
          <Route path="/test" element={<TestMapView />} />

          <Route path="*" element={<NotFound />} />
        </Routes>}
      </main>
    </div>
  );
}
