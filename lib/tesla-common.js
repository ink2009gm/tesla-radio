"use strict";

/**
 * Tesla Fleet API 중계 공통 헬퍼 (Vercel Serverless Functions · CommonJS · 외부 패키지 없음)
 *
 * - 비밀 값(TESLA_CLIENT_SECRET)은 process.env 에서만 읽으며, 어떤 응답·로그에도 넣지 않는다.
 * - Client ID 는 공개 값이라 환경변수가 없으면 기본값을 사용한다.
 */

const TESLA_FLEET_BASE = "https://fleet-api.prd.na.vn.cloud.tesla.com";
const TESLA_TOKEN_URL = "https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token";
const DEFAULT_CLIENT_ID = "c03e6e49-f2c1-4d12-a133-97415cae1b10";
const DEFAULT_REDIRECT_URI = "https://ink2009gm.github.io/tesla-radio/lyrics.html";
const DEFAULT_SCOPE = "openid offline_access vehicle_device_data";

// 이 주소에서 오는 브라우저 요청만 허용한다 (GitHub Pages + Vercel 미리보기/프로덕션 도메인)
const ALLOWED_ORIGIN_EXACT = ["https://ink2009gm.github.io"];
const ALLOWED_ORIGIN_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.vercel\.app$/i;

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (ALLOWED_ORIGIN_EXACT.indexOf(origin) !== -1) return true;
  return ALLOWED_ORIGIN_RE.test(origin);
}

/** 모든 응답에 CORS 헤더를 붙인다. 허용되지 않은 Origin 에는 ACAO 를 내주지 않는다. */
function applyCors(req, res) {
  const origin = req && req.headers ? req.headers.origin : "";
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Max-Age", "86400");
}

/** OPTIONS 프리플라이트면 204 로 끝내고 true 를 돌려준다. */
function handlePreflight(req, res) {
  applyCors(req, res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.setHeader("Content-Length", "0");
    res.end();
    return true;
  }
  return false;
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.end(JSON.stringify(body));
}

function readStream(req) {
  return new Promise((resolve) => {
    let data = "";
    try {
      if (typeof req.setEncoding === "function") req.setEncoding("utf8");
    } catch (e) { /* ignore */ }
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 64 * 1024) req.destroy(); // 본문 크기 제한
    });
    req.on("end", () => resolve(data));
    req.on("error", () => resolve(""));
  });
}

/** Vercel 이 파싱해 준 req.body 를 안전하게 객체로 만든다 (JSON · form-urlencoded · 문자열 모두 지원). */
async function readJsonBody(req) {
  let body = req.body;
  if (body == null) {
    try { body = await readStream(req); } catch (e) { body = ""; }
  }
  if (Buffer.isBuffer(body)) body = body.toString("utf8");
  if (typeof body === "string") {
    const s = body.trim();
    if (!s) return {};
    try {
      const j = JSON.parse(s);
      return j && typeof j === "object" ? j : {};
    } catch (e) {
      try {
        const sp = new URLSearchParams(s);
        const o = {};
        sp.forEach((v, k) => { o[k] = v; });
        return o;
      } catch (e2) {
        return {};
      }
    }
  }
  if (body && typeof body === "object") return body;
  return {};
}

function getClientId() {
  const v = (process.env.TESLA_CLIENT_ID || "").trim();
  return v || DEFAULT_CLIENT_ID;
}

/** 서버 환경변수에만 존재하는 비밀 값. 로그·응답에 절대 싣지 않는다. */
function getClientSecret() {
  return (process.env.TESLA_CLIENT_SECRET || "").trim();
}

function getFleetBase() {
  const v = (process.env.TESLA_FLEET_BASE || "").trim();
  return (v || TESLA_FLEET_BASE).replace(/\/+$/, "");
}

function getAudience() {
  const v = (process.env.TESLA_AUDIENCE || "").trim();
  return v || getFleetBase();
}

/** 내장 fetch 로 Tesla 엔드포인트 호출 (타임아웃 25초). { status, data } 반환. */
async function teslaFetch(url, options) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch(url, Object.assign({}, options || {}, { signal: ctrl.signal }));
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    return { status: res.status, data: data, text: text };
  } finally {
    clearTimeout(timer);
  }
}

/** Tesla OAuth 토큰 엔드포인트(fleet-auth)로 form-urlencoded POST. */
async function postToken(formParams) {
  return teslaFetch(TESLA_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Accept": "application/json"
    },
    body: formParams.toString()
  });
}

module.exports = {
  TESLA_FLEET_BASE,
  TESLA_TOKEN_URL,
  DEFAULT_CLIENT_ID,
  DEFAULT_REDIRECT_URI,
  DEFAULT_SCOPE,
  isAllowedOrigin,
  applyCors,
  handlePreflight,
  sendJson,
  readJsonBody,
  getClientId,
  getClientSecret,
  getFleetBase,
  getAudience,
  teslaFetch,
  postToken
};
