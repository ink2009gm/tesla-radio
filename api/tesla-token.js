"use strict";

/**
 * POST /api/tesla-token
 * body: { code, redirect_uri? }
 *
 * Tesla OAuth 인증 코드를 액세스/리프레시 토큰으로 교환한다.
 * - client_secret 은 Vercel 환경변수 TESLA_CLIENT_SECRET 에서만 읽고, 응답·로그에 절대 넣지 않는다.
 * - 성공 시 { ok, access_token, refresh_token, expires_in, token_type, scope, obtained_at } 반환.
 */

const {
  handlePreflight,
  sendJson,
  readJsonBody,
  getClientId,
  getClientSecret,
  getAudience,
  postToken,
  DEFAULT_REDIRECT_URI,
  DEFAULT_SCOPE
} = require("../lib/tesla-common");

function publicError(out) {
  const d = (out && out.data) || {};
  return {
    error: d.error || "token_exchange_failed",
    error_description: d.error_description || "Tesla token endpoint did not return an access token.",
    status: out ? out.status : 0
  };
}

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

  const code = String(body.code || "").trim();
  const redirectUri = String(body.redirect_uri || "").trim() || DEFAULT_REDIRECT_URI;

  if (!code) {
    return sendJson(res, 400, { error: "missing_code", message: "Tesla authorization code is required." });
  }
  if (!/^https:\/\//i.test(redirectUri)) {
    return sendJson(res, 400, { error: "invalid_redirect_uri", message: "redirect_uri must start with https://." });
  }

  const clientSecret = getClientSecret();
  if (!clientSecret) {
    // 값 자체는 절대 내보내지 않고, 설정 여부만 알린다.
    return sendJson(res, 500, {
      error: "server_not_configured",
      message: "TESLA_CLIENT_SECRET is not configured in the Vercel environment variables."
    });
  }

  const form = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: getClientId(),
    client_secret: clientSecret,
    code: code,
    redirect_uri: redirectUri,
    audience: getAudience(),
    scope: DEFAULT_SCOPE
  });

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
    return sendJson(res, st, publicError(out));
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
