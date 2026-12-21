-- =============================================================================
-- Walton BOM Intelligence System
-- Enterprise Single-Admin WhatsApp Connection Security Schema (PostgreSQL 14+)
-- =============================================================================
-- Core Guarantee:
--   ONE WHATSAPP ACCOUNT = ONE ACTIVE ADMIN OWNER = ONE AUTHORIZED LISTENER
--   = ONE GLOBAL CONNECTION LOCK
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Roles
CREATE TABLE IF NOT EXISTS roles (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        VARCHAR(32) NOT NULL UNIQUE CHECK (name IN ('owner', 'admin', 'viewer', 'guest')),
    description TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Permissions
CREATE TABLE IF NOT EXISTS permissions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_id     UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission  VARCHAR(64) NOT NULL,
    UNIQUE (role_id, permission)
);

-- 3. Users (Individual Admin Accounts with MFA & Lockout)
CREATE TABLE IF NOT EXISTS users (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email                VARCHAR(255) NOT NULL UNIQUE,
    full_name            VARCHAR(160) NOT NULL,
    role_id              UUID NOT NULL REFERENCES roles(id),
    password_hash        TEXT NOT NULL,
    password_salt        TEXT NOT NULL,
    mfa_secret_encrypted TEXT,
    mfa_enabled          BOOLEAN NOT NULL DEFAULT FALSE,
    last_totp_step       BIGINT DEFAULT 0,
    failed_login_count   INTEGER NOT NULL DEFAULT 0,
    locked_until         TIMESTAMPTZ,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Registered Windows PCs / Listener Devices
CREATE TABLE IF NOT EXISTS whatsapp_devices (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_code         VARCHAR(64) NOT NULL UNIQUE,
    hostname            VARCHAR(160) NOT NULL,
    os_fingerprint_hash TEXT NOT NULL,
    secret_hash         TEXT NOT NULL,
    secret_version      INTEGER NOT NULL DEFAULT 1,
    registered_by       UUID REFERENCES users(id),
    status              VARCHAR(24) NOT NULL DEFAULT 'active'
                            CHECK (status IN ('active', 'revoked', 'rotated')),
    last_heartbeat_at   TIMESTAMPTZ,
    last_ip             INET,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at          TIMESTAMPTZ
);

-- 5. Exclusive Active WhatsApp Connections (Global Lock Table)
CREATE TABLE IF NOT EXISTS whatsapp_connections (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_admin_id         UUID NOT NULL REFERENCES users(id),
    device_id              UUID REFERENCES whatsapp_devices(id),
    session_version        BIGINT NOT NULL DEFAULT 1,
    status                 VARCHAR(32) NOT NULL
                               CHECK (status IN (
                                   'DISCONNECTED',
                                   'CONNECTION_REQUESTED',
                                   'QR_PENDING',
                                   'CONNECTING',
                                   'CONNECTED',
                                   'DISCONNECTING',
                                   'CONNECTION_LOST',
                                   'RECOVERY_PENDING',
                                   'REVOKED'
                               )),
    whatsapp_display_name  VARCHAR(160),
    masked_whatsapp_number VARCHAR(32),
    session_vault_ref      TEXT,
    lock_active            BOOLEAN NOT NULL DEFAULT TRUE,
    termination_verified   BOOLEAN NOT NULL DEFAULT FALSE,
    requested_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    connected_at           TIMESTAMPTZ,
    last_heartbeat_at      TIMESTAMPTZ,
    last_activity_at       TIMESTAMPTZ,
    disconnected_at        TIMESTAMPTZ,
    disconnect_reason      TEXT,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (
        (status IN ('DISCONNECTED', 'REVOKED') AND lock_active = FALSE AND termination_verified = TRUE)
        OR
        (status NOT IN ('DISCONNECTED', 'REVOKED') AND lock_active = TRUE)
    )
);

-- DATABASE-LEVEL ATOMIC GUARANTEE: At most ONE active global lock across the entire system
CREATE UNIQUE INDEX IF NOT EXISTS uq_single_active_wa_connection
    ON whatsapp_connections ((1))
    WHERE lock_active = TRUE;

-- 6. Connection Requests (Short-lived QR Authorization Tracking)
CREATE TABLE IF NOT EXISTS connection_requests (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    connection_id       UUID REFERENCES whatsapp_connections(id) ON DELETE SET NULL,
    requested_by        UUID NOT NULL REFERENCES users(id),
    device_id           UUID REFERENCES whatsapp_devices(id),
    status              VARCHAR(24) NOT NULL
                            CHECK (status IN ('pending', 'qr_issued', 'paired', 'expired', 'denied', 'cancelled')),
    qr_expires_at       TIMESTAMPTZ,
    denial_reason       TEXT,
    source_ip           INET,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at        TIMESTAMPTZ
);

-- 7. WhatsApp Groups
CREATE TABLE IF NOT EXISTS whatsapp_groups (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    wa_group_id       VARCHAR(128) NOT NULL UNIQUE,
    group_name        VARCHAR(255) NOT NULL,
    is_target_active  BOOLEAN NOT NULL DEFAULT FALSE,
    configured_by     UUID REFERENCES users(id),
    locked_by_conn_id UUID REFERENCES whatsapp_connections(id),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Group Permissions
CREATE TABLE IF NOT EXISTS group_permissions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id    UUID NOT NULL REFERENCES whatsapp_groups(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    can_modify  BOOLEAN NOT NULL DEFAULT FALSE,
    can_scan    BOOLEAN NOT NULL DEFAULT FALSE,
    can_view    BOOLEAN NOT NULL DEFAULT TRUE,
    granted_by  UUID REFERENCES users(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (group_id, user_id)
);

-- 9. WhatsApp Messages (Tracked Observations)
CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    wa_message_id    VARCHAR(255) NOT NULL UNIQUE,
    connection_id    UUID REFERENCES whatsapp_connections(id),
    group_id         UUID REFERENCES whatsapp_groups(id),
    sender_name      VARCHAR(160),
    fg_code          VARCHAR(64),
    content_hash     VARCHAR(128),
    summary_preview  TEXT,
    sheet_synced     BOOLEAN NOT NULL DEFAULT FALSE,
    sheet_sl_no      VARCHAR(32),
    received_at      TIMESTAMPTZ NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Append-Only Security Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
    id             BIGSERIAL PRIMARY KEY,
    event_id       UUID NOT NULL DEFAULT gen_random_uuid(),
    occurred_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    event_type     VARCHAR(64) NOT NULL,
    severity       VARCHAR(16) NOT NULL DEFAULT 'info'
                       CHECK (severity IN ('info', 'warning', 'critical')),
    actor_user_id  UUID REFERENCES users(id),
    actor_email    VARCHAR(255),
    actor_role     VARCHAR(32),
    connection_id  UUID REFERENCES whatsapp_connections(id),
    device_id      UUID REFERENCES whatsapp_devices(id),
    source_ip      INET,
    outcome        VARCHAR(16) NOT NULL CHECK (outcome IN ('allowed', 'denied', 'error')),
    details        JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- Prevent UPDATE / DELETE on append-only audit logs
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only; UPDATE and DELETE are forbidden.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- Seed Roles & Permissions
INSERT INTO roles (name, description) VALUES
    ('owner',  'Primary System Owner with full governance and Emergency Disconnect authority'),
    ('admin',  'Authorized Administrator who can acquire the global lock if disconnected'),
    ('viewer', 'Read-only dashboard viewer without WhatsApp management access'),
    ('guest',  'Unprivileged guest user')
ON CONFLICT (name) DO NOTHING;

INSERT INTO permissions (role_id, permission)
SELECT r.id, p.perm
FROM roles r
JOIN (VALUES
    ('owner',  'wa:view_status'),
    ('owner',  'wa:connect'),
    ('owner',  'wa:scan_qr'),
    ('owner',  'wa:disconnect_own'),
    ('owner',  'wa:emergency_disconnect'),
    ('owner',  'wa:replace_session'),
    ('owner',  'wa:group_config'),
    ('owner',  'wa:device_manage'),
    ('owner',  'wa:audit_full'),
    ('admin',  'wa:view_status'),
    ('admin',  'wa:connect'),
    ('admin',  'wa:scan_qr'),
    ('admin',  'wa:disconnect_own'),
    ('admin',  'wa:group_config_own'),
    ('admin',  'wa:audit_own')
) AS p(role_name, perm) ON r.name = p.role_name
ON CONFLICT (role_id, permission) DO NOTHING;
