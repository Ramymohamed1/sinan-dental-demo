'use strict';
/** Append-only audit trail for staff and system actions. */
function audit(db, { actorType, actorId = null, action, entity = null, entityId = null, meta = null }) {
  db.prepare(
    `INSERT INTO audit_log (actor_type, actor_id, action, entity, entity_id, meta_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    actorType,
    actorId == null ? null : String(actorId),
    action,
    entity,
    entityId == null ? null : String(entityId),
    meta ? JSON.stringify(meta) : null,
    Date.now(),
  );
}

module.exports = { audit };
