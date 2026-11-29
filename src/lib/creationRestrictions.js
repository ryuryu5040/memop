export const CREATION_RESTRICTED_MESSAGE =
  "このアカウントは作成を制限されています。マップ・ピン・コメント・フォルダを新規作成できません。";

export function isCreationRestrictedError(error) {
  return error?.code === "42501" && error.message === "content_creation_restricted";
}

export function isCreationRestrictionUnavailable(error) {
  return ["42P01", "PGRST205", "PGRST202"].includes(error?.code);
}
