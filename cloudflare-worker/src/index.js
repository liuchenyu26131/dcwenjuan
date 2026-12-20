const CAPACITIES = ["业主本人", "共有权人推选代表", "单位业主授权代表", "业主书面委托代理人"];
const BUILDING_NAMES = ["零","一","二","三","四","五","六","七","八","九","十","十一","十二","十三","十四","十五","十六","十七","十八","十九","二十","二十一","二十二","二十三","二十四","二十五","二十六","二十七","二十八","二十九","三十","三十一","三十二","三十三","三十四","三十五","三十六","三十七","三十八","三十九","四十","四十一","四十二","四十三","四十四","四十五","四十六","四十七","四十八","四十九","五十"];

function corsHeaders(env) {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "https://sps.yy-gp.com",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(data, status, env) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders(env) },
  });
}

function normalizeText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function validateRegistration(input) {
  if (!input || typeof input !== "object") return { error: "请求内容无效" };
  const phase = normalizeText(input.phase);
  const building = Number(input.building);
  const floor = Number(input.floor);
  const suffix = normalizeText(input.roomSuffix);
  const areaRaw = normalizeText(String(input.certificateArea ?? ""));
  const name = normalizeText(input.participantName);
  const capacity = normalizeText(input.participantCapacity);
  if (!["一期", "二期"].includes(phase)) return { error: "期数无效" };
  if (!Number.isInteger(building) || building < 1 || building > 50) return { error: "栋数无效" };
  if (!Number.isInteger(floor) || floor < 1 || floor > 20) return { error: "楼层无效" };
  if (!/^(0[1-8])$/.test(suffix)) return { error: "房号尾号无效" };
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(areaRaw) || Number(areaRaw) <= 0) return { error: "房产证面积无效" };
  if (!name || name.length > 30) return { error: "参与人姓名无效" };
  if (!CAPACITIES.includes(capacity)) return { error: "参与人身份无效" };
  return {
    value: {
      phase,
      building,
      floor,
      roomSuffix: suffix,
      roomNumber: String(floor) + suffix,
      certificateArea: Number(areaRaw),
      participantName: name,
      participantCapacity: capacity,
    },
  };
}

function authorized(request, env) {
  const expected = env.ADMIN_TOKEN || "";
  const supplied = request.headers.get("Authorization") || "";
  const actual = supplied.startsWith("Bearer ") ? supplied.slice(7) : "";
  if (!expected || !actual || actual.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i += 1) difference |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  return difference === 0;
}

async function readJson(request) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > 16384) throw new Error("请求过大");
  try { return await request.json(); } catch (_) { throw new Error("JSON 格式无效"); }
}

async function register(request, env) {
  let input;
  try { input = await readJson(request); } catch (error) { return json({ ok: false, code: "INVALID_JSON", message: error.message }, 400, env); }
  const checked = validateRegistration(input);
  if (checked.error) return json({ ok: false, code: "VALIDATION_ERROR", message: checked.error }, 400, env);
  const value = checked.value;
  const key = `${value.phase}|${value.building}|${value.floor}|${value.roomSuffix}`;
  const receipt = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    await env.DB.prepare(`INSERT INTO households
      (receipt, household_key, phase, building, floor, room_suffix, room_number, certificate_area,
       participant_name, participant_capacity, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`)
      .bind(receipt, key, value.phase, value.building, value.floor, value.roomSuffix, value.roomNumber,
        value.certificateArea, value.participantName, value.participantCapacity, now, now).run();
    return json({ ok: true, status: "pending", receipt, message: "登记已提交，等待管理员核验" }, 201, env);
  } catch (error) {
    if (String(error.message || error).includes("UNIQUE constraint failed: households.household_key")) {
      return json({ ok: false, code: "HOUSEHOLD_ALREADY_REGISTERED", message: "该户已经登记，不能重复提交" }, 409, env);
    }
    console.error("D1 insert failed", error);
    return json({ ok: false, code: "DATABASE_ERROR", message: "登记暂时无法保存，请稍后重试" }, 500, env);
  }
}

async function listHouseholds(env) {
  const result = await env.DB.prepare(`SELECT id, receipt, household_key AS householdKey, phase, building,
    floor, room_suffix AS roomSuffix, room_number AS roomNumber, certificate_area AS certificateArea,
    participant_name AS participantName, participant_capacity AS participantCapacity, status,
    created_at AS createdAt, updated_at AS updatedAt FROM households ORDER BY id DESC`).all();
  return result.results || [];
}

async function getProgress(env) {
  const eligibleRow = await env.DB.prepare("SELECT value FROM settings WHERE key = 'eligible_total'").first();
  const eligibleTotal = Number(eligibleRow && eligibleRow.value) || 0;
  const totals = await env.DB.prepare(`SELECT COUNT(*) AS submitted,
    SUM(CASE WHEN status = 'verified' THEN 1 ELSE 0 END) AS verified,
    SUM(CASE WHEN certificate_area > 0 THEN 1 ELSE 0 END) AS reportedCount,
    SUM(CASE WHEN status = 'verified' AND certificate_area > 0 THEN 1 ELSE 0 END) AS verifiedAreaCount
    FROM households`).first();
  const byPhaseResult = await env.DB.prepare(`SELECT phase, COUNT(*) AS submitted,
    SUM(CASE WHEN status = 'verified' THEN 1 ELSE 0 END) AS verified
    FROM households GROUP BY phase ORDER BY phase`).all();
  const byBuildingResult = await env.DB.prepare(`SELECT building, COUNT(*) AS submitted,
    SUM(CASE WHEN status = 'verified' THEN 1 ELSE 0 END) AS verified
    FROM households GROUP BY building ORDER BY building`).all();
  const capacityResult = await env.DB.prepare(`SELECT participant_capacity AS capacity, COUNT(*) AS count
    FROM households WHERE status = 'verified' GROUP BY participant_capacity`).all();
  const capacities = new Map(CAPACITIES.map((capacity) => [capacity, 0]));
  (capacityResult.results || []).forEach((row) => capacities.set(row.capacity, Number(row.count)));
  const submitted = Number(totals.submitted) || 0;
  const verified = Number(totals.verified) || 0;
  return {
    schemaVersion: 2,
    dataMode: eligibleTotal > 0 ? "live" : "sample",
    updatedAt: new Date().toISOString(),
    sourceLabel: eligibleTotal > 0 ? "Cloudflare D1 实时汇总" : "D1 尚未设置应登记业主代表总数",
    scopeLabel: "和喜御南台一二期",
    registration: { submitted, verified, eligibleTotal, coverageRate: eligibleTotal > 0 ? Number((verified / eligibleTotal).toFixed(6)) : 0 },
    byPhase: (byPhaseResult.results || []).map((row) => ({ phase: row.phase, submitted: Number(row.submitted), verified: Number(row.verified) })),
    byBuilding: (byBuildingResult.results || []).map((row) => ({ building: Number(row.building), buildingDisplay: BUILDING_NAMES[Number(row.building)] + "栋", submitted: Number(row.submitted), verified: Number(row.verified) })),
    area: { reportedCount: Number(totals.reportedCount) || 0, verifiedCount: Number(totals.verifiedAreaCount) || 0, note: "自报房产证面积只作登记核验，不公开逐户面积，也不直接作为法定表决面积。" },
    participantTypes: Array.from(capacities.entries()).map(([capacity, count]) => ({ capacity, count })),
  };
}

async function adminRoute(request, env, path) {
  if (!authorized(request, env)) return json({ ok: false, code: "UNAUTHORIZED", message: "管理员凭证无效" }, 401, env);
  if (path === "/admin/list" && request.method === "GET") {
    return json({ ok: true, records: await listHouseholds(env) }, 200, env);
  }
  if (path === "/admin/status" && request.method === "POST") {
    const body = await readJson(request);
    const id = Number(body.id);
    const status = body.status;
    if (!Number.isInteger(id) || !["pending", "verified"].includes(status)) return json({ ok: false, message: "参数无效" }, 400, env);
    const result = await env.DB.prepare("UPDATE households SET status = ?, updated_at = ? WHERE id = ?").bind(status, new Date().toISOString(), id).run();
    if (!result.meta.changes) return json({ ok: false, message: "记录不存在" }, 404, env);
    return json({ ok: true }, 200, env);
  }
  if (path === "/admin/delete" && request.method === "POST") {
    const body = await readJson(request);
    const id = Number(body.id);
    if (!Number.isInteger(id)) return json({ ok: false, message: "参数无效" }, 400, env);
    const result = await env.DB.prepare("DELETE FROM households WHERE id = ?").bind(id).run();
    if (!result.meta.changes) return json({ ok: false, message: "记录不存在" }, 404, env);
    return json({ ok: true }, 200, env);
  }
  if (path === "/admin/settings" && request.method === "POST") {
    const body = await readJson(request);
    const eligible = Number(body.eligibleTotal);
    if (!Number.isInteger(eligible) || eligible <= 0) return json({ ok: false, message: "应登记总数无效" }, 400, env);
    await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('eligible_total', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(String(eligible), new Date().toISOString()).run();
    return json({ ok: true, eligibleTotal: eligible }, 200, env);
  }
  return json({ ok: false, code: "NOT_FOUND", message: "管理员接口不存在" }, 404, env);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(env) });
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    try {
      if (path === "/ping" && ["GET", "POST"].includes(request.method)) {
        const db = await env.DB.prepare("SELECT 1 AS ok").first();
        return json({ ok: true, service: "hexi-register-api", method: request.method, database: db && db.ok === 1, serverTime: new Date().toISOString() }, 200, env);
      }
      if (path === "/register" && request.method === "POST") return await register(request, env);
      if (path === "/progress" && request.method === "GET") return json(await getProgress(env), 200, env);
      if (path.startsWith("/admin/")) return await adminRoute(request, env, path);
      return json({ ok: false, code: "NOT_FOUND", message: "接口不存在" }, 404, env);
    } catch (error) {
      console.error("Worker error", error);
      return json({ ok: false, code: "SERVER_ERROR", message: "服务暂时不可用" }, 500, env);
    }
  },
};
