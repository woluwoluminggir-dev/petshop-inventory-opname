const BEACON_TABLE_DDL = `
  CREATE TABLE IF NOT EXISTS security_audit_beacons (
    id TEXT PRIMARY KEY,
    store_key TEXT NOT NULL,
    event_type TEXT NOT NULL,
    reason TEXT NOT NULL,
    actor_id TEXT DEFAULT '',
    actor_username TEXT DEFAULT '',
    actor_name TEXT DEFAULT '',
    actor_role TEXT DEFAULT '',
    shift_id TEXT DEFAULT '',
    shift_no TEXT DEFAULT '',
    client_timestamp TEXT NOT NULL,
    received_at TEXT NOT NULL
  );
`;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}

function resolveStoreKey(request) {
  const url = new URL(request.url);
  const raw = String(url.searchParams.get('storeKey') || 'default').trim();
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return clean || 'default';
}

export async function onRequestPost(context) {
  const { env, request } = context;
  let payload = null;
  try {
    const text = await request.text();
    payload = text ? JSON.parse(text) : null;
  } catch (err) {
    return jsonResponse({ ok: false, error: 'Payload beacon tidak valid.' }, 400);
  }

  if (!payload || typeof payload !== 'object') {
    return jsonResponse({ ok: false, error: 'Payload kosong.' }, 400);
  }

  const nowIso = new Date().toISOString();
  const storeKey = resolveStoreKey(request);
  const eventType = String(payload.type || 'AUTO_LOGOUT').slice(0, 48);
  const reason = String(payload.reason || 'browser_close').slice(0, 48);
  const actorId = String(payload.actorId || payload.userId || '').slice(0, 64);
  const actorUsername = String(payload.actorUsername || payload.username || '').slice(0, 64);
  const actorName = String(payload.actorName || payload.user || 'Kasir').slice(0, 80);
  const actorRole = String(payload.actorRole || payload.role || 'Kasir').slice(0, 32);
  const shiftId = String(payload.shiftId || '').slice(0, 64);
  const shiftNo = String(payload.shiftNo || '').slice(0, 64);
  const clientTs = String(payload.timestamp || nowIso).slice(0, 64);
  const id = `bcn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  if (env?.DB) {
    try {
      await env.DB.prepare(BEACON_TABLE_DDL).run();
      await env.DB
        .prepare(
          'INSERT INTO security_audit_beacons (id, store_key, event_type, reason, actor_id, actor_username, actor_name, actor_role, shift_id, shift_no, client_timestamp, received_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)'
        )
        .bind(id, storeKey, eventType, reason, actorId, actorUsername, actorName, actorRole, shiftId, shiftNo, clientTs, nowIso)
        .run();
    } catch (err) {
      return jsonResponse({ ok: true, persisted: false, warning: String(err?.message || err) }, 200);
    }
  }

  return jsonResponse({ ok: true, id, receivedAt: nowIso }, 200);
}
