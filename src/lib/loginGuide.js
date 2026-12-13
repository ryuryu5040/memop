const destinationKey = "memop-login-guide-destination";
export const loginGuidePreference = "hide_login_guide";

// OAuth の往復中も、ログインを始めたタブだけに移動先を残す。
export function queueLoginGuide() {
  const { pathname, search } = window.location;
  const isGuide = pathname === "/how-to-use" || pathname === "/how-to-use/";
  const destination = isGuide || pathname.startsWith("//") ? "/" : `${pathname}${search}`;
  window.sessionStorage.setItem(destinationKey, destination);
}

export function takeLoginGuideDestination() {
  const destination = window.sessionStorage.getItem(destinationKey);
  window.sessionStorage.removeItem(destinationKey);
  return destination?.startsWith("/") && !destination.startsWith("//") ? destination : null;
}
