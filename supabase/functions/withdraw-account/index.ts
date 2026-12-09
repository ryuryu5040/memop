import { createClient } from "npm:@supabase/supabase-js@2.112.2";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

function json(body: Record<string, unknown>, status: number) {
  return Response.json(body, { status, headers });
}

const url = Deno.env.get("SUPABASE_URL")!;
const authOptions = { persistSession: false, autoRefreshToken: false };
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: authOptions });
const images = admin.storage.from("map-images");

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers });
  if (request.method !== "POST") return json({ code: "method_not_allowed" }, 405);

  const authorization = request.headers.get("Authorization") ?? "";
  const bearer = /^Bearer (\S+)$/i.exec(authorization);
  if (!bearer) return json({ code: "sign_in_required" }, 401);
  const input = await request.json().catch(() => null);
  const termsVersion = input?.termsVersion;
  const deletePosts = input?.deletePosts;
  const startArguments = typeof termsVersion === "string"
    ? { terms_version: termsVersion }
    : typeof deletePosts === "boolean" ? { remove_posts: deletePosts } : null;
  if (!startArguments) return json({ code: "invalid_choice" }, 400);

  try {
    const { data: identity, error: identityError } = await admin.auth.getUser(bearer[1]);
    if (identityError || !identity.user) return json({ code: "sign_in_required" }, 401);
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      auth: authOptions,
      global: { headers: { Authorization: authorization } },
    });
    const { error: startError } = await userClient.rpc("begin_account_withdrawal", startArguments);
    if (startError) {
      if (startError.message === "last_map_admin") return json({ code: startError.message }, 409);
      if (startError.message === "withdrawal_terms_changed") return json({ code: startError.message }, 409);
      if (startError.code === "42501") return json({ code: "sign_in_required" }, 401);
      throw startError;
    }

    const target = { target_user: identity.user.id };
    const { data: copies, error: copiesError } = await admin.rpc("account_withdrawal_image_copies", target);
    if (copiesError) throw copiesError;
    for (const image of copies) {
      if (image.copied) continue;
      const { error } = await images.copy(image.source, image.destination);
      if (error) {
        // 先行する同じリクエストがコピーを作った場合も、次の SQL が保存先を確認する。
        if (error.status !== 409 && !/already exists|duplicate/i.test(`${error.statusCode} ${error.message}`)) throw error;
      }
    }

    const { data: cleanupFiles, error: prepareError } = await admin.rpc("prepare_account_withdrawal", target);
    if (prepareError) throw prepareError;
    for (let offset = 0; offset < cleanupFiles.length; offset += 100) {
      const { error } = await images.remove(cleanupFiles.slice(offset, offset + 100));
      if (error) throw error;
    }

    const { error: finishError } = await admin.rpc("finish_account_withdrawal", target);
    if (finishError) throw finishError;
    return json({ completed: true }, 200);
  } catch {
    return json({ code: "withdrawal_incomplete" }, 503);
  }
});
