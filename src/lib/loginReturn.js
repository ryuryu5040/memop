export function getBannedLoginReturn({ pathname, search, hash }) {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.slice(1));
  const queryFailed = query.get("error_code") === "user_banned";
  const fragmentFailed = fragment.get("error_code") === "user_banned";
  if (!queryFailed && !fragmentFailed) return null;

  // Supabase Auth はエラーをクエリとフラグメントの両方に返すことがある。
  for (const [failed, params] of [[queryFailed, query], [fragmentFailed, fragment]]) {
    if (!failed) continue;
    for (const key of ["error", "error_code", "error_description", "sb"]) params.delete(key);
  }

  return {
    pathname,
    search: queryFailed ? query.toString() : search,
    hash: fragmentFailed ? fragment.toString() : hash,
  };
}
