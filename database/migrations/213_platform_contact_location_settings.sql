-- 213_platform_contact_location_settings.sql
-- COURTZON_MIGRATION_ENV: PRODUCTION_SAFE
-- ============================================================================
-- Platform Contact & Location settings (dedicated Super Admin-only feature).
--
-- Data-only migration:
--   * Registers the six canonical global `system_settings` keys.
--   * Preserves existing `app.support_email` / `app.support_phone` values.
--   * Never overwrites a value already configured by an administrator.
--   * Does not alter table structures.
--   * Stores JSON-encoded strings so CHECK (json_valid(value)) is satisfied.
--   * Public API limit is the explicit six-key allowlist only.
-- ============================================================================

INSERT IGNORE INTO `system_settings`
  (`category`, `key`, `value`, `value_type`, `description`, `display_name`,
   `help_text`, `placeholder`, `sort_order`, `is_visible`, `is_required`,
   `scope`, `is_public`, `is_editable`, `validation_rules`)
VALUES
  ('contact',
   'app.support_email',
   '"support@example.com"',
   'string',
   'Public support email address shown on the website and used as the contact form recipient.',
   'Support Email',
   'Temporary initial value: support@example.com. Used in the public footer/contact section and contact form.',
   'support@example.com',
   10, 1, 1, 'global', 1, 1, '{"format":"email","maxLength":254}'),
  ('contact',
   'app.support_phone',
   '""',
   'string',
   'Public support phone number.',
   'Support Phone',
   'Optional. Displayed publicly only when configured.',
   '',
   20, 1, 0, 'global', 1, 1, '{"maxLength":40}'),
  ('contact',
   'app.contact_address',
   '""',
   'string',
   'Public physical address for CourtZon.',
   'Physical Address',
   'Optional. Displayed publicly only when configured.',
   '',
   30, 1, 0, 'global', 1, 1, '{"maxLength":500}'),
  ('contact',
   'app.map_latitude',
   '""',
   'string',
   'Latitude of the CourtZon map location.',
   'Map Latitude',
   'Optional. Valid range -90 to 90.',
   '',
   40, 1, 0, 'global', 1, 1, '{"min":-90,"max":90}'),
  ('contact',
   'app.map_longitude',
   '""',
   'string',
   'Longitude of the CourtZon map location.',
   'Map Longitude',
   'Optional. Valid range -180 to 180.',
   '',
   50, 1, 0, 'global', 1, 1, '{"min":-180,"max":180}'),
  ('contact',
   'app.map_url',
   '""',
   'string',
   'External map URL for the CourtZon location.',
   'External Map URL',
   'Optional. Must be a valid http(s) URL; displayed as a normal external link.',
   '',
   60, 1, 0, 'global', 1, 1, '{"format":"url","maxLength":2048}');

-- Align metadata/visibility for existing rows without touching `value`.
UPDATE `system_settings`
SET `category` = 'contact',
    `value_type` = 'string',
    `description` = 'Public support email address shown on the website and used as the contact form recipient.',
    `display_name` = 'Support Email',
    `help_text` = 'Temporary initial value: support@example.com. Used in the public footer/contact section and contact form.',
    `placeholder` = 'support@example.com',
    `sort_order` = 10,
    `is_visible` = 1,
    `is_required` = 1,
    `scope` = 'global',
    `is_public` = 1,
    `is_editable` = 1,
    `validation_rules` = '{"format":"email","maxLength":254}'
WHERE `key` = 'app.support_email';

UPDATE `system_settings`
SET `category` = 'contact',
    `value_type` = 'string',
    `description` = 'Public support phone number.',
    `display_name` = 'Support Phone',
    `help_text` = 'Optional. Displayed publicly only when configured.',
    `placeholder` = '',
    `sort_order` = 20,
    `is_visible` = 1,
    `is_required` = 0,
    `scope` = 'global',
    `is_public` = 1,
    `is_editable` = 1,
    `validation_rules` = '{"maxLength":40}'
WHERE `key` = 'app.support_phone';

UPDATE `system_settings`
SET `category` = 'contact',
    `value_type` = 'string',
    `description` = 'Public physical address for CourtZon.',
    `display_name` = 'Physical Address',
    `help_text` = 'Optional. Displayed publicly only when configured.',
    `placeholder` = '',
    `sort_order` = 30,
    `is_visible` = 1,
    `is_required` = 0,
    `scope` = 'global',
    `is_public` = 1,
    `is_editable` = 1,
    `validation_rules` = '{"maxLength":500}'
WHERE `key` = 'app.contact_address';

UPDATE `system_settings`
SET `category` = 'contact',
    `value_type` = 'string',
    `description` = 'Latitude of the CourtZon map location.',
    `display_name` = 'Map Latitude',
    `help_text` = 'Optional. Valid range -90 to 90.',
    `placeholder` = '',
    `sort_order` = 40,
    `is_visible` = 1,
    `is_required` = 0,
    `scope` = 'global',
    `is_public` = 1,
    `is_editable` = 1,
    `validation_rules` = '{"min":-90,"max":90}'
WHERE `key` = 'app.map_latitude';

UPDATE `system_settings`
SET `category` = 'contact',
    `value_type` = 'string',
    `description` = 'Longitude of the CourtZon map location.',
    `display_name` = 'Map Longitude',
    `help_text` = 'Optional. Valid range -180 to 180.',
    `placeholder` = '',
    `sort_order` = 50,
    `is_visible` = 1,
    `is_required` = 0,
    `scope` = 'global',
    `is_public` = 1,
    `is_editable` = 1,
    `validation_rules` = '{"min":-180,"max":180}'
WHERE `key` = 'app.map_longitude';

UPDATE `system_settings`
SET `category` = 'contact',
    `value_type` = 'string',
    `description` = 'External map URL for the CourtZon location.',
    `display_name` = 'External Map URL',
    `help_text` = 'Optional. Must be a valid http(s) URL; displayed as a normal external link.',
    `placeholder` = '',
    `sort_order` = 60,
    `is_visible` = 1,
    `is_required` = 0,
    `scope` = 'global',
    `is_public` = 1,
    `is_editable` = 1,
    `validation_rules` = '{"format":"url","maxLength":2048}'
WHERE `key` = 'app.map_url';

-- ----------------------------------------------------------------------------
-- Super Admin-only dedicated permissions (existing `settings` module).
-- Kept in this data-only migration so existing deployments receive the keys
-- without requiring a separate permission sync before the feature is usable.
-- Grants are limited to GLOBAL super_admin roles; master-admin and other
-- templates receive nothing (and role-permission templates deny them).
-- ----------------------------------------------------------------------------
INSERT INTO `permissions`
  (`module_id`, `permission_key`, `element_type`, `element_label`, `component_path`, `is_ui_element`, `description`)
SELECT m.`id`, 'platform-contact.view', 'page', 'Platform Contact & Location Page', 'pages/admin/platform-contact/PlatformContactPage.tsx', 1, 'Controls visibility of "Platform Contact & Location Page" (page)'
FROM `permission_modules` m WHERE m.`slug` = 'settings'
ON DUPLICATE KEY UPDATE `element_type` = VALUES(`element_type`), `element_label` = VALUES(`element_label`), `component_path` = VALUES(`component_path`), `is_ui_element` = VALUES(`is_ui_element`), `description` = VALUES(`description`);

INSERT INTO `permissions`
  (`module_id`, `permission_key`, `element_type`, `element_label`, `component_path`, `is_ui_element`, `description`)
SELECT m.`id`, 'platform-contact.edit', 'button', 'Save Platform Contact & Location', 'pages/admin/platform-contact/PlatformContactPage.tsx', 1, 'Controls visibility of "Save Platform Contact & Location" (button)'
FROM `permission_modules` m WHERE m.`slug` = 'settings'
ON DUPLICATE KEY UPDATE `element_type` = VALUES(`element_type`), `element_label` = VALUES(`element_label`), `component_path` = VALUES(`component_path`), `is_ui_element` = VALUES(`is_ui_element`), `description` = VALUES(`description`);

INSERT INTO `permissions`
  (`module_id`, `permission_key`, `element_type`, `element_label`, `component_path`, `is_ui_element`, `description`)
SELECT m.`id`, 'platform-contact.edit.support-email', 'field', 'Support Email Field', 'pages/admin/platform-contact/PlatformContactPage.tsx', 1, 'Controls visibility of "Support Email Field" (field)'
FROM `permission_modules` m WHERE m.`slug` = 'settings'
ON DUPLICATE KEY UPDATE `element_type` = VALUES(`element_type`), `element_label` = VALUES(`element_label`), `component_path` = VALUES(`component_path`), `is_ui_element` = VALUES(`is_ui_element`), `description` = VALUES(`description`);

INSERT INTO `permissions`
  (`module_id`, `permission_key`, `element_type`, `element_label`, `component_path`, `is_ui_element`, `description`)
SELECT m.`id`, 'platform-contact.edit.phone', 'field', 'Phone Number Field', 'pages/admin/platform-contact/PlatformContactPage.tsx', 1, 'Controls visibility of "Phone Number Field" (field)'
FROM `permission_modules` m WHERE m.`slug` = 'settings'
ON DUPLICATE KEY UPDATE `element_type` = VALUES(`element_type`), `element_label` = VALUES(`element_label`), `component_path` = VALUES(`component_path`), `is_ui_element` = VALUES(`is_ui_element`), `description` = VALUES(`description`);

INSERT INTO `permissions`
  (`module_id`, `permission_key`, `element_type`, `element_label`, `component_path`, `is_ui_element`, `description`)
SELECT m.`id`, 'platform-contact.edit.address', 'field', 'Physical Address Field', 'pages/admin/platform-contact/PlatformContactPage.tsx', 1, 'Controls visibility of "Physical Address Field" (field)'
FROM `permission_modules` m WHERE m.`slug` = 'settings'
ON DUPLICATE KEY UPDATE `element_type` = VALUES(`element_type`), `element_label` = VALUES(`element_label`), `component_path` = VALUES(`component_path`), `is_ui_element` = VALUES(`is_ui_element`), `description` = VALUES(`description`);

INSERT INTO `permissions`
  (`module_id`, `permission_key`, `element_type`, `element_label`, `component_path`, `is_ui_element`, `description`)
SELECT m.`id`, 'platform-contact.edit.latitude', 'field', 'Latitude Field', 'pages/admin/platform-contact/PlatformContactPage.tsx', 1, 'Controls visibility of "Latitude Field" (field)'
FROM `permission_modules` m WHERE m.`slug` = 'settings'
ON DUPLICATE KEY UPDATE `element_type` = VALUES(`element_type`), `element_label` = VALUES(`element_label`), `component_path` = VALUES(`component_path`), `is_ui_element` = VALUES(`is_ui_element`), `description` = VALUES(`description`);

INSERT INTO `permissions`
  (`module_id`, `permission_key`, `element_type`, `element_label`, `component_path`, `is_ui_element`, `description`)
SELECT m.`id`, 'platform-contact.edit.longitude', 'field', 'Longitude Field', 'pages/admin/platform-contact/PlatformContactPage.tsx', 1, 'Controls visibility of "Longitude Field" (field)'
FROM `permission_modules` m WHERE m.`slug` = 'settings'
ON DUPLICATE KEY UPDATE `element_type` = VALUES(`element_type`), `element_label` = VALUES(`element_label`), `component_path` = VALUES(`component_path`), `is_ui_element` = VALUES(`is_ui_element`), `description` = VALUES(`description`);

INSERT INTO `permissions`
  (`module_id`, `permission_key`, `element_type`, `element_label`, `component_path`, `is_ui_element`, `description`)
SELECT m.`id`, 'platform-contact.edit.map-url', 'field', 'External Map URL Field', 'pages/admin/platform-contact/PlatformContactPage.tsx', 1, 'Controls visibility of "External Map URL Field" (field)'
FROM `permission_modules` m WHERE m.`slug` = 'settings'
ON DUPLICATE KEY UPDATE `element_type` = VALUES(`element_type`), `element_label` = VALUES(`element_label`), `component_path` = VALUES(`component_path`), `is_ui_element` = VALUES(`is_ui_element`), `description` = VALUES(`description`);

INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`)
SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p
  ON p.`permission_key` IN (
    'platform-contact.view',
    'platform-contact.edit',
    'platform-contact.edit.support-email',
    'platform-contact.edit.phone',
    'platform-contact.edit.address',
    'platform-contact.edit.latitude',
    'platform-contact.edit.longitude',
    'platform-contact.edit.map-url'
  )
WHERE r.`slug` IN ('super_admin', 'super-admin')
  AND r.`organisation_id` IS NULL
  AND r.`deleted_at` IS NULL
  AND r.`is_active` = TRUE;
