"use strict";

/**
 * GET|POST /api/tesla-now-playing[?vehicle_id=<id>]
 * Header: Authorization: Bearer <Tesla access_token>
 *
 * 차량이 지금 재생 중인 곡을 중계한다.
 *  1) vehicle_id 가 없으면 /api/1/vehicles 목록에서 온라인 차량(없으면 첫 차량)을 고른다.
 *  2) 차량이 online 이 아니면 절대 wake_up 을 호출하지 않고 { online:false, state, vehicle_id, display_name } 반환.
 *  3) online 이면 vehicle_data(실시간 조회)에서 미디어 정보를 받아 정제 반환:
 *       { online:true, vehicle_id, display_name, title, artist, album, source,
 *         elapsed_ms, duration_ms, status }
 *
 * 참고: Tesla Fleet API 의 vehicle_data `endpoints` 값에는 media_state 가 없다
 *      (공식 값: charge_state, climate_state, closures_state, drive_state, gui_settings,
 *       location_data, charge_schedule_data, preconditioning_schedule_data, vehicle_config,
 *       vehicle_state, vehicle_data_combo).
 *      재생 중 곡 정보(now_playing_*)는 vehicle_state.media_info 로 내려오므로
 *      endpoints=vehicle_state 로 요청한다. 응답에 media_info 외에 media_state/media_info 가
 *      다른 위치로 내려오는 경우도 함께 처리한다.
 */

const {
  handlePreflight,
  sendJson,
  readJsonBody,
  getFleetBase,
  teslaFetch
} = require("../lib/tesla-common");

// vehicle_data 조회 시 요청할 블록 (미디어 정보가 들어 있는 vehicle_state)
const MEDIA_ENDPOINTS = "vehicle_state";

function str(v) {
  return v == null ? "" : String(v);
}

function num(v) {
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

function errText(data) {
  if (!data) return "";
  const e = data.error || "";
  const d = data.error_description || "";
  return [str(e), str(d)].filter(Boolean).join(": ").slice(0, 200);
}

/** 응답에서 미디어 정보 객체를 찾는다 (vehicle_state.media_info 우선, 다른 위치도 허용). */
function pickMedia(resp, vehicleState) {
  const candidates = [
    vehicleState && vehicleState.media_info,
    resp && resp.media_info,
    resp && resp.media_state,          // 최신 응답에서 최상위로 오는 경우
    vehicleState && vehicleState.media_state,
    resp && resp.media
  ];
  for (const c of candidates) {
    if (!c || typeof c !== "object") continue;
    if (
      "now_playing_title" in c || "now_playing_artist" in c || "now_playing_album" in c ||
      "media_playback_status" in c || "now_playing_source" in c || "title" in c
    ) {
      return c;
    }
  }
  return null;
}

/** 차량 태그: Fleet API vehicle_data 경로에는 VIN 을 쓰는 것이 공식 문서 기준이고, 숫자 id 도 허용된다. */
function vehicleTag(vehicle) {
  if (!vehicle) return "";
  if (vehicle.vin) return String(vehicle.vin);
  if (vehicle.id != null) return String(vehicle.id);
  if (vehicle.vehicle_id != null) return String(vehicle.vehicle_id);
  return "";
}

/** 응답에 노출할 차량 ID (VIN 대신 숫자 id 사용) */
function publicVehicleId(vehicle) {
  if (!vehicle) return null;
  if (vehicle.id != null) return vehicle.id;
  if (vehicle.vehicle_id != null) return vehicle.vehicle_id;
  return vehicle.vin ? String(vehicle.vin) : null;
}

module.exports = async function handler(req, res) {
  if (handlePreflight(req, res)) return;

  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    return sendJson(res, 405, { error: "method_not_allowed", message: "Use GET or POST." });
  }

  // ── 1. 인증 헤더 ──
  const authHeader = str(req.headers && (req.headers.authorization || req.headers.Authorization));
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  const accessToken = m ? m[1].trim() : "";
  if (!accessToken) {
    return sendJson(res, 401, { error: "missing_token", message: "Authorization: Bearer <access_token> header is required." });
  }

  // ── 차량 ID 파라미터 (쿼리 또는 POST 본문) ──
  let vehicleKey = "";
  try {
    const u = new URL(req.url || "/", "https://placeholder.local");
    vehicleKey = str(u.searchParams.get("vehicle_id")).trim();
  } catch (e) { /* ignore */ }
  if (!vehicleKey && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      vehicleKey = str(body.vehicle_id).trim();
    } catch (e) { /* ignore */ }
  }

  const base = getFleetBase();
  const headers = { Authorization: "Bearer " + accessToken, Accept: "application/json" };
  const apiErr = (status, error, message, extra) =>
    sendJson(res, status, Object.assign({ error: error, message: message }, extra || {}));

  try {
    // ── 2. 차량 선택 ──
    let vehicle = null;

    if (vehicleKey) {
      const r = await teslaFetch(base + "/api/1/vehicles/" + encodeURIComponent(vehicleKey), { headers: headers });
      if (r.status === 401) return apiErr(401, "tesla_unauthorized", "Tesla rejected the access token.", { status: 401 });
      if (r.status === 403) return apiErr(403, "tesla_forbidden", errText(r.data) || "Access to this vehicle is not allowed.", { status: 403 });
      if (r.status === 404) {
        vehicleKey = ""; // 캐시된 vehicle_id 가 사라졌으면 목록에서 다시 고른다
      } else if (r.status === 200 && r.data && r.data.response) {
        vehicle = r.data.response;
      } else {
        return apiErr(502, "vehicle_lookup_failed", errText(r.data) || "Vehicle lookup failed.", { status: r.status });
      }
    }

    if (!vehicle) {
      const r = await teslaFetch(base + "/api/1/vehicles", { headers: headers });
      if (r.status === 401) return apiErr(401, "tesla_unauthorized", "Tesla rejected the access token.", { status: 401 });
      if (r.status === 403) return apiErr(403, "tesla_forbidden", errText(r.data) || "Vehicle list is not allowed.", { status: 403 });
      if (r.status !== 200 || !r.data || !Array.isArray(r.data.response)) {
        return apiErr(r.status === 429 ? 429 : 502, "vehicle_list_failed", errText(r.data) || "Could not load the vehicle list.", { status: r.status });
      }
      const list = r.data.response.filter(Boolean);
      if (!list.length) {
        return sendJson(res, 200, { online: false, state: "no_vehicle", vehicle_id: null, display_name: "" });
      }
      vehicle = list.find((v) => v && v.state === "online") || list[0];
    }

    const vehicleId = publicVehicleId(vehicle);
    const displayName = str(vehicle.display_name);
    const state = str(vehicle.state || "unknown").toLowerCase();

    // ── 3. 자고 있으면 깨우지 않고 바로 반환 (무료 크레딧 보호) ──
    if (state !== "online") {
      return sendJson(res, 200, { online: false, state: state, vehicle_id: vehicleId, display_name: displayName });
    }

    // ── 4. 온라인일 때만 실시간 vehicle_data 조회 ──
    const tag = vehicleTag(vehicle);
    const dataUrl = base + "/api/1/vehicles/" + encodeURIComponent(tag) + "/vehicle_data?endpoints=" + MEDIA_ENDPOINTS;
    const dr = await teslaFetch(dataUrl, { headers: headers });

    if (dr.status === 401) return apiErr(401, "tesla_unauthorized", "Tesla rejected the access token.", { status: 401 });
    if (dr.status === 403) {
      return apiErr(403, "tesla_forbidden", errText(dr.data) || "The token lacks the vehicle_device_data scope.", { status: 403 });
    }
    if (dr.status === 408) {
      // 목록 조회 후 잠들었거나 연결 불량 — 깨우지 않고 절전으로 보고
      return sendJson(res, 200, {
        online: false,
        state: "asleep",
        vehicle_id: vehicleId,
        display_name: displayName,
        note: "vehicle_data returned 408 (vehicle offline or asleep)"
      });
    }
    if (dr.status === 429) {
      return apiErr(429, "rate_limited", errText(dr.data) || "Tesla rate limit exceeded. Poll less often.", { status: 429 });
    }
    if (dr.status !== 200 || !dr.data || !dr.data.response) {
      return apiErr(502, "vehicle_data_failed", errText(dr.data) || "vehicle_data request failed.", { status: dr.status });
    }

    const resp = dr.data.response;
    const vs = resp.vehicle_state || {};
    const media = pickMedia(resp, vs) || {};

    return sendJson(res, 200, {
      online: true,
      vehicle_id: vehicleId,
      display_name: str(resp.display_name || displayName),
      title: str(media.now_playing_title != null ? media.now_playing_title : media.title).trim(),
      artist: str(media.now_playing_artist != null ? media.now_playing_artist : media.artist).trim(),
      album: str(media.now_playing_album != null ? media.now_playing_album : media.album).trim(),
      source: str(media.now_playing_source != null ? media.now_playing_source : media.source),
      station: str(media.now_playing_station),
      elapsed_ms: Math.max(0, num(media.now_playing_elapsed)),
      duration_ms: Math.max(0, num(media.now_playing_duration)),
      status: str(media.media_playback_status != null ? media.media_playback_status : media.status),
      has_media_info: !!(media && Object.keys(media).length),
      ts: Date.now()
    });
  } catch (err) {
    return apiErr(502, "network_error", err && err.name === "AbortError"
      ? "Tesla Fleet API request timed out."
      : "Could not reach Tesla Fleet API.");
  }
};
