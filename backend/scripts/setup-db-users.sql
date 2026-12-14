-- ============================================================================
-- CourtZon Database User Setup (Run as MySQL root)
-- Creates least-privilege users for production.
-- ============================================================================
-- Usage:
--   mysql -u root -p < backend/scripts/setup-db-users.sql
--   mysql -u root -p < database/scripts/setup-db-users.sql (identical copy)
-- Then replace every CHANGE_ME placeholder with a strong unique password via
-- ALTER USER and provision the file-based secrets. Never commit real values.
-- ============================================================================

-- Application runtime user: DML only (no DDL, no GRANT, no FILE/PROCESS).
-- Real password lives in backend secret file db_password and env DB_USER=courtzon_app.
CREATE USER IF NOT EXISTS 'courtzon_app'@'%'
  IDENTIFIED WITH mysql_native_password BY 'CHANGE_ME_APP_PASSWORD';
ALTER USER 'courtzon_app'@'%' REQUIRE SSL;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON courtzon_v3.* TO 'courtzon_app'@'%';

-- Read-only user (reporting / monitoring / analytics).
-- Real password should be stored outside application runtime mounts.
CREATE USER IF NOT EXISTS 'courtzon_readonly'@'%'
  IDENTIFIED WITH mysql_native_password BY 'CHANGE_ME_READONLY_PASSWORD';
ALTER USER 'courtzon_readonly'@'%' REQUIRE SSL;
GRANT SELECT, SHOW VIEW
  ON courtzon_v3.* TO 'courtzon_readonly'@'%';

-- Migration user: schema/routine/trigger/event/view changes for migrate.js only.
-- Real password lives in backend secret file db_migration_password and env
-- DB_MIGRATION_USER=courtzon_migration; never given to the application pool.
CREATE USER IF NOT EXISTS 'courtzon_migration'@'%'
  IDENTIFIED WITH mysql_native_password BY 'CHANGE_ME_MIGRATION_PASSWORD';
ALTER USER 'courtzon_migration'@'%' REQUIRE SSL;
GRANT SELECT, INSERT, UPDATE, DELETE,
      CREATE, DROP, ALTER, INDEX, REFERENCES, LOCK TABLES,
      CREATE TEMPORARY TABLES, CREATE VIEW, SHOW VIEW, TRIGGER,
      CREATE ROUTINE, ALTER ROUTINE, EXECUTE, EVENT
  ON courtzon_v3.* TO 'courtzon_migration'@'%';

-- Backup user: mysqldump (--single-transaction --routines --triggers --events).
-- Real password lives in backend secret file db_backup_password and env
-- DB_BACKUP_USER=courtzon_backup.
CREATE USER IF NOT EXISTS 'courtzon_backup'@'%'
  IDENTIFIED WITH mysql_native_password BY 'CHANGE_ME_BACKUP_PASSWORD';
ALTER USER 'courtzon_backup'@'%' REQUIRE SSL;
GRANT PROCESS, SHOW_ROUTINE ON *.* TO 'courtzon_backup'@'%';
GRANT SELECT, LOCK TABLES, SHOW VIEW, EVENT, TRIGGER
  ON courtzon_v3.* TO 'courtzon_backup'@'%';

FLUSH PRIVILEGES;

-- Verification queries (run after to confirm):
--   SELECT user, host, ssl_type FROM mysql.user WHERE user LIKE 'courtzon_%';
--   SHOW GRANTS FOR 'courtzon_app'@'%';
--   SHOW GRANTS FOR 'courtzon_migration'@'%';
--   SHOW GRANTS FOR 'courtzon_readonly'@'%';
--   SHOW GRANTS FOR 'courtzon_backup'@'%';
