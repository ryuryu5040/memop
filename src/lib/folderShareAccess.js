const isUuid = (value) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value ?? "");

export function currentFolderShare(location = window.location.href) {
  const url = new URL(location);
  const linkedFolderId = url.pathname.match(/^\/folders\/([^/]+)\/?$/)?.[1];
  const folderId = linkedFolderId ?? (/^\/maps\/new\/?$/.test(url.pathname) ? url.searchParams.get("folder") : null);
  const token = url.searchParams.get("share") ?? linkedFolderId;
  if (!isUuid(folderId) || !isUuid(token)) return null;
  return { folderId: folderId.toLowerCase(), token: token.toLowerCase() };
}

function matchesShare(folderId, share) {
  return share?.folderId === folderId && isUuid(folderId) && isUuid(share.token);
}

export function folderShareHeaders(folderId, share) {
  return matchesShare(folderId, share)
    ? { "x-folder-share-id": share.folderId, "x-folder-share-token": share.token }
    : {};
}

export function folderHref(folderId, share) {
  const path = `/folders/${folderId}`;
  return matchesShare(folderId, share)
    ? `${path}?${new URLSearchParams({ share: share.token })}`
    : path;
}

export function addFolderShareHeaders(input, init, supabaseUrl) {
  const requestUrl = new URL(input instanceof Request ? input.url : input);
  if (requestUrl.origin !== new URL(supabaseUrl).origin || !requestUrl.pathname.startsWith("/rest/v1/")) return init;

  const share = currentFolderShare();
  if (!share) return init;
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  for (const [name, value] of Object.entries(folderShareHeaders(share.folderId, share))) {
    headers.set(name, value);
  }
  return { ...init, headers };
}
