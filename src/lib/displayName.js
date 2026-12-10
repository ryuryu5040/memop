export const DEFAULT_DISPLAY_NAME = "名無しさん";

// 投稿者名として公開できる、連携済みの GitHub ユーザー名だけを取り出す。
export function getGithubUsername(user) {
  const githubProfile = user?.identities?.find(
    (identity) => identity.provider === "github",
  )?.identity_data;
  return [githubProfile?.user_name, githubProfile?.preferred_username]
    .find((name) => typeof name === "string" && name.trim())?.trim() ?? null;
}
