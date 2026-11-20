// ============================================================================
// CZ-022 / OI-07 — side-effect-free table contract for the startup validator.
//
// Kept in its own module so the static regression test can import the list
// without loading the database pool / environment validation. Every entry must
// be a real table in database/baseline/001_courtzon_v3.sql, except the declared
// runtime-created tables, which the migration runner creates on first boot.
// ============================================================================

export const REQUIRED_TABLES = [
  'app_settings',
  'users',
  'roles',
  'permissions',
  'user_roles',
  'role_permissions',
  'organisations',
  'branches',
  'sports',
  // Formerly `courts`; the production schema uses the generic `resources` table.
  'resources',
  'bookings',
  // Formerly `payments`; the production schema uses `payment_transactions`.
  'payment_transactions',
  'transactions',
  'settlements',
  'feature_flags',
  'languages',
  'countries',
  'ledger_entries',
  // Runtime-created, not part of the baseline export (see static test).
  'migration_history',
];

export const RUNTIME_CREATED_TABLES = ['migration_history'];

export const CRITICAL_TABLES = ['app_settings', 'users', 'roles', 'permissions'];
