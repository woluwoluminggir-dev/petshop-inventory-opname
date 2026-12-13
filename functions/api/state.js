const TABLE_DDL = `
  CREATE TABLE IF NOT EXISTS store_snapshots (
    store_key TEXT PRIMARY KEY,
    state_json TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    updated_by TEXT DEFAULT ''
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

async function ensureTable(db) {
  await db.prepare(TABLE_DDL).run();
}

export async function onRequestGet(context) {
  const { env, request } = context;
  if (!env?.DB) {
    return jsonResponse({ ok: false, error: 'Binding D1 database (DB) belum tersedia.' }, 503);
  }

  try {
    await ensureTable(env.DB);
    const url = new URL(request.url);
    const metaOnly = url.searchParams.get('metaOnly') === '1';
    const storeKey = resolveStoreKey(request);

    const row = metaOnly
      ? await env.DB
          .prepare('SELECT store_key, revision, updated_at, updated_by FROM store_snapshots WHERE store_key = ?1')
          .bind(storeKey)
          .first()
      : await env.DB
          .prepare('SELECT store_key, state_json, revision, updated_at, updated_by FROM store_snapshots WHERE store_key = ?1')
          .bind(storeKey)
          .first();

    if (!row) {
      return jsonResponse({
        ok: true,
        exists: false,
        storeKey,
        revision: 0,
        updatedAt: null,
        updatedBy: '',
        state: null,
      });
    }

    if (metaOnly) {
      return jsonResponse({
        ok: true,
        exists: true,
        storeKey: row.store_key,
        revision: Number(row.revision) || 1,
        updatedAt: row.updated_at || null,
        updatedBy: row.updated_by || '',
      });
    }

    let parsedState = null;
    try {
      parsedState = JSON.parse(row.state_json);
    } catch (err) {
      return jsonResponse({ ok: false, error: 'Snapshot JSON di database rusak.' }, 500);
    }

    return jsonResponse({
      ok: true,
      exists: true,
      storeKey: row.store_key,
      revision: Number(row.revision) || 1,
      updatedAt: row.updated_at || null,
      updatedBy: row.updated_by || '',
      state: parsedState,
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err) }, 500);
  }
}

async function handleSaveState(context) {
  const { env, request } = context;
  if (!env?.DB) {
    return jsonResponse({ ok: false, error: 'Binding D1 database (DB) belum tersedia.' }, 503);
  }

  let payload;
  try {
    payload = await request.json();
  } catch (err) {
    return jsonResponse({ ok: false, error: 'Payload JSON tidak valid.' }, 400);
  }

  const incomingState = payload?.state;
  if (!incomingState || typeof incomingState !== 'object' || !Array.isArray(incomingState.products)) {
    return jsonResponse({ ok: false, error: 'Field state.products wajib berupa array.' }, 400);
  }

  try {
    await ensureTable(env.DB);
    const storeKey = resolveStoreKey(request);
    const nowIso = new Date().toISOString();
    const updatedBy = String(payload?.updatedBy || incomingState?.settings?.cashierName || 'Kasir').slice(0, 80);
    const force = Boolean(payload?.force);
    const hasBaseRev = payload?.baseRevision !== undefined && payload?.baseRevision !== null;
    const baseRevision = hasBaseRev ? Number(payload.baseRevision) : null;
    const stateJson = JSON.stringify(incomingState);

    const existing = await env.DB
      .prepare('SELECT store_key, state_json, revision, updated_at, updated_by FROM store_snapshots WHERE store_key = ?1')
      .bind(storeKey)
      .first();

    if (!existing) {
      const insertRes = await env.DB
        .prepare(
          'INSERT OR IGNORE INTO store_snapshots (store_key, state_json, revision, updated_at, updated_by) VALUES (?1, ?2, 1, ?3, ?4)'
        )
        .bind(storeKey, stateJson, nowIso, updatedBy)
        .run();

      const fresh = await env.DB
        .prepare('SELECT store_key, state_json, revision, updated_at, updated_by FROM store_snapshots WHERE store_key = ?1')
        .bind(storeKey)
        .first();

      if ((insertRes?.meta?.changes || 0) === 0 && fresh) {
        return jsonResponse(
          {
            ok: false,
            conflict: true,
            serverRevision: Number(fresh.revision) || 1,
            updatedAt: fresh.updated_at || null,
            updatedBy: fresh.updated_by || '',
            state: JSON.parse(fresh.state_json),
          },
          409
        );
      }

      return jsonResponse({
        ok: true,
        storeKey,
        revision: Number(fresh?.revision) || 1,
        updatedAt: fresh?.updated_at || nowIso,
        updatedBy: fresh?.updated_by || updatedBy,
      });
    }

    const currentRev = Number(existing.revision) || 1;
    if (!force && baseRevision !== null && baseRevision !== currentRev) {
      let serverState = null;
      try {
        serverState = JSON.parse(existing.state_json);
      } catch (e) {
        serverState = null;
      }
      return jsonResponse(
        {
          ok: false,
          conflict: true,
          serverRevision: currentRev,
          updatedAt: existing.updated_at || null,
          updatedBy: existing.updated_by || '',
          state: serverState,
        },
        409
      );
    }

    const nextRev = currentRev + 1;
    const updateSql = force
      ? 'UPDATE store_snapshots SET state_json = ?1, revision = ?2, updated_at = ?3, updated_by = ?4 WHERE store_key = ?5'
      : 'UPDATE store_snapshots SET state_json = ?1, revision = ?2, updated_at = ?3, updated_by = ?4 WHERE store_key = ?5 AND revision = ?6';

    const stmt = force
      ? env.DB.prepare(updateSql).bind(stateJson, nextRev, nowIso, updatedBy, storeKey)
      : env.DB.prepare(updateSql).bind(stateJson, nextRev, nowIso, updatedBy, storeKey, currentRev);

    const updRes = await stmt.run();
    if (!force && (updRes?.meta?.changes || 0) === 0) {
      const latest = await env.DB
        .prepare('SELECT state_json, revision, updated_at, updated_by FROM store_snapshots WHERE store_key = ?1')
        .bind(storeKey)
        .first();
      return jsonResponse(
        {
          ok: false,
          conflict: true,
          serverRevision: Number(latest?.revision) || nextRev,
          updatedAt: latest?.updated_at || null,
          updatedBy: latest?.updated_by || '',
          state: latest ? JSON.parse(latest.state_json) : null,
        },
        409
      );
    }

    return jsonResponse({
      ok: true,
      storeKey,
      revision: nextRev,
      updatedAt: nowIso,
      updatedBy,
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err) }, 500);
  }
}

export async function onRequestPut(context) {
  return handleSaveState(context);
}

export async function onRequestPost(context) {
  return handleSaveState(context);
}
