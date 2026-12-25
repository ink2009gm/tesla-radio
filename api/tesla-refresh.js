"use strict";

/**
 * POST /api/tesla-refresh
 * body: { refresh_token }
 *
 * 리프레시 토큰으로 새 액세스 토큰을 받는다.
 * Tesla 리프레시 토큰은 1회용(회전)이므로 응답의 새 refresh_token 을 브라우저가 반드시 다시 저장해야 한다.
 * (이전 리프레시 토큰도 최대 24시간까지는 유효)
 * 성공 시 { ok, access_token, refresh_token, expires_in, token_type, scope, obtained_at }.
 */

const {
  handlePreflight,
  sendJson,
  readJsonBody,
  getClientId,
  getClientSecret,
  getAudience,
  postToken
} = require("../lib/tesla-common");

module.exports = async function handler(req, res) {
  if (handlePreflight(req, res)) return;

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return sendJson(res, 405, { error: "method_not_allowed", message: "Use POST." });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    return sendJson(res, 400, { error: "bad_request", message: "Request body could not be read." });
  }

  const refreshToken = String(body.refresh_token || "").trim();
  if (!refreshToken) {
    return sendJson(res, 400, { error: "missing_refresh_token", message: "refresh_token is required." });
  }

  const form = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: getClientId(),
    refresh_token: refreshToken,
    audience: getAudience()
  });
  // 환경변수가 설정돼 있으면 함께 보낸다 (값은 응답·로그에 넣지 않음).
  const clientSecret = getClientSecret();
  if (clientSecret) form.set("client_secret", clientSecret);

  let out;
  try {
    out = await postToken(form);
  } catch (err) {
    return sendJson(res, 502, {
      error: "network_error",
      message: err && err.name === "AbortError"
        ? "Tesla token endpoint timed out."
        : "Could not reach Tesla token endpoint."
    });
  }

  const d = (out && out.data) || {};
  if (out.status !== 200 || !d.access_token) {
    const st = out.status >= 400 && out.status < 500 ? out.status : 502;
    return sendJson(res, st, {
      error: d.error || "token_refresh_failed",
      error_description: d.error_description || "Tesla token endpoint rejected the refresh request.",
      status: out.status
    });
  }

  return sendJson(res, 200, {
    ok: true,
    access_token: d.access_token,
    refresh_token: d.refresh_token || null,
    expires_in: Number(d.expires_in) || 0,
    token_type: d.token_type || "Bearer",
    scope: d.scope || "",
    obtained_at: Date.now()
  });
};
