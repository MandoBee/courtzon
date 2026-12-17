-- 212_restore_general_expense_account.sql
-- COURTZON_MIGRATION_ENV: PRODUCTION_SAFE
-- ============================================================================
-- Restore the historically intended global account 5200 General Expense and
-- reconcile the five approved global accounting event/concept mapping pairs:
--   referee_payout               / referee_expense  -> 5200
--   provider_payout              / provider_expense -> 5200
--   booking_coach_payout         / coach_expense    -> 5270
--   booking_coach_recovery       / coach_expense    -> 5270
--   booking_coach_reversal       / coach_expense    -> 5270
--
-- Scope is intentionally limited:
--   * Global accounts / mappings only (organisation_id IS NULL).
--   * Account 5270 must already exist, be active, and have the expected parent;
--     this migration never creates or modifies 5270.
--   * Account 2400, purchase-invoice mappings, generic expense mappings, and
--     historical ledger/journal rows are untouched.
--   * All preflight checks run inside the transaction before account/mapping
--     DML. Any SQL error or postcondition SIGNAL rolls the transaction back.
--
-- Stored procedure follows the parser-compatible migration 211 pattern. The
-- routine is retained after CALL (no DDL cleanup inside this migration).
-- ============================================================================

DELIMITER $$

CREATE PROCEDURE migration_212() SQL SECURITY INVOKER
BEGIN
  DECLARE v_parent_id INT UNSIGNED DEFAULT 0;
  DECLARE v_account_5200_id INT UNSIGNED DEFAULT 0;
  DECLARE v_account_5270_id INT UNSIGNED DEFAULT 0;

  DECLARE v_5200_count INT DEFAULT 0;
  DECLARE v_5200_name VARCHAR(200) DEFAULT NULL;
  DECLARE v_5200_type VARCHAR(32) DEFAULT NULL;
  DECLARE v_5200_normal_side VARCHAR(16) DEFAULT NULL;
  DECLARE v_5200_is_system TINYINT DEFAULT NULL;
  DECLARE v_5200_is_active TINYINT DEFAULT NULL;
  DECLARE v_5200_description VARCHAR(255) DEFAULT NULL;
  DECLARE v_5200_parent_id INT UNSIGNED DEFAULT NULL;

  DECLARE v_5270_name VARCHAR(200) DEFAULT NULL;
  DECLARE v_5270_type VARCHAR(32) DEFAULT NULL;
  DECLARE v_5270_normal_side VARCHAR(16) DEFAULT NULL;
  DECLARE v_5270_is_system TINYINT DEFAULT NULL;
  DECLARE v_5270_is_active TINYINT DEFAULT NULL;
  DECLARE v_5270_parent_id INT UNSIGNED DEFAULT NULL;

  DECLARE v_duplicate_count INT DEFAULT 0;
  DECLARE v_check_count INT DEFAULT 0;
  DECLARE v_expected_count INT DEFAULT 0;
  DECLARE v_unexpected_count INT DEFAULT 0;

  -- Any SQL error (SIGNAL included) rolls the DML back and is re-raised, so the
  -- migration runner sees a non-zero exit and records `failed`.
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  -- ------------------------------------------------------------------------
  -- PREFLIGHT (reads/locks only; no account or mapping DML)
  -- ------------------------------------------------------------------------

  -- Required global parent account EXPENSES-GENERAL.
  SELECT id INTO v_parent_id
    FROM chart_of_accounts
   WHERE organisation_id IS NULL
     AND code = 'EXPENSES-GENERAL'
     AND is_active = 1
   FOR UPDATE;
  IF v_parent_id IS NULL OR v_parent_id = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
      'migration_212: missing/ambiguous global parent EXPENSES-GENERAL';
  END IF;

  -- Required existing global account 5270 Coaching Expense (never created or
  -- modified here; must be valid under the expected parent).
  SELECT id, name, type, normal_side, is_system, is_active, parent_id
    INTO v_account_5270_id, v_5270_name, v_5270_type, v_5270_normal_side,
         v_5270_is_system, v_5270_is_active, v_5270_parent_id
    FROM chart_of_accounts
   WHERE organisation_id IS NULL
     AND code = '5270'
   FOR UPDATE;
  IF v_account_5270_id IS NULL OR v_account_5270_id = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
      'migration_212: missing/ambiguous global account 5270';
  END IF;
  IF v_5270_is_active IS NULL OR v_5270_is_active <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
      'migration_212: global account 5270 is inactive';
  END IF;
  IF NOT (v_5270_name <=> 'Coaching Expense')
     OR NOT (v_5270_type <=> 'expense')
     OR NOT (v_5270_normal_side <=> 'debit')
     OR v_5270_parent_id IS NULL
     OR v_5270_parent_id <> v_parent_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
      'migration_212: global account 5270 attributes/parent conflict';
  END IF;

  -- Optional global account 5200: no duplicates; existing attributes must
  -- match exactly; parent may be NULL (repairable) or the expected parent.
  SELECT COUNT(*) INTO v_5200_count
    FROM chart_of_accounts
   WHERE organisation_id IS NULL
     AND code = '5200';
  IF v_5200_count > 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
      'migration_212: duplicate global account rows for code 5200';
  END IF;

  IF v_5200_count = 1 THEN
    SELECT id, name, type, normal_side, is_system, is_active, description, parent_id
      INTO v_account_5200_id, v_5200_name, v_5200_type, v_5200_normal_side,
           v_5200_is_system, v_5200_is_active, v_5200_description, v_5200_parent_id
      FROM chart_of_accounts
     WHERE organisation_id IS NULL
       AND code = '5200'
     FOR UPDATE;
    IF v_account_5200_id IS NULL OR v_account_5200_id = 0 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
        'migration_212: global account 5200 could not be locked';
    END IF;
    IF NOT (v_5200_name <=> 'General Expense')
       OR NOT (v_5200_type <=> 'expense')
       OR NOT (v_5200_normal_side <=> 'debit')
       OR NOT (v_5200_is_system <=> 1)
       OR NOT (v_5200_is_active <=> 1)
       OR NOT (v_5200_description <=> 'Platform-global general expense for provider, referee and coaching payouts') THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
        'migration_212: global account 5200 attributes conflict';
    END IF;
    IF v_5200_parent_id IS NOT NULL AND v_5200_parent_id <> v_parent_id THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
        'migration_212: global account 5200 parent conflict';
    END IF;
  END IF;

  -- Duplicate targeted global mapping rows must fail closed; never delete.
  SELECT COUNT(*) INTO v_duplicate_count
    FROM (
      SELECT event_type, concept
        FROM accounting_event_mapping_lines
       WHERE organisation_id IS NULL
         AND (
           (event_type = 'referee_payout' AND concept = 'referee_expense')
           OR (event_type = 'provider_payout' AND concept = 'provider_expense')
           OR (event_type = 'booking_coach_payout' AND concept = 'coach_expense')
           OR (event_type = 'booking_coach_recovery' AND concept = 'coach_expense')
           OR (event_type = 'booking_coach_reversal' AND concept = 'coach_expense')
         )
       GROUP BY event_type, concept
      HAVING COUNT(*) > 1
    ) AS duplicate_target_mappings;
  IF v_duplicate_count > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
      'migration_212: duplicate global target mapping rows detected';
  END IF;

  -- ------------------------------------------------------------------------
  -- ACCOUNT RECONCILIATION
  -- ------------------------------------------------------------------------
  IF v_5200_count = 0 THEN
    INSERT INTO chart_of_accounts
      (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
    VALUES
      (NULL, '5200', 'General Expense', 'expense', 'debit', v_parent_id, 1, 1,
       'Platform-global general expense for provider, referee and coaching payouts');
    SELECT id INTO v_account_5200_id
      FROM chart_of_accounts
     WHERE organisation_id IS NULL
       AND code = '5200'
     FOR UPDATE;
  ELSEIF v_5200_parent_id IS NULL THEN
    UPDATE chart_of_accounts
       SET parent_id = v_parent_id
     WHERE organisation_id IS NULL
       AND code = '5200'
       AND parent_id IS NULL;
  END IF;

  IF v_account_5200_id IS NULL OR v_account_5200_id = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
      'migration_212: global account 5200 missing after reconciliation';
  END IF;

  -- ------------------------------------------------------------------------
  -- MAPPING RECONCILIATION (five exact global event/concept pairs only)
  -- Existing global rows: correct account + reactivate. Missing: insert once.
  -- organisation_id IS NULL keeps organisation-specific overrides untouched.
  -- ------------------------------------------------------------------------
  UPDATE accounting_event_mapping_lines AS ael
    JOIN chart_of_accounts AS coa
      ON coa.organisation_id IS NULL
     AND coa.code = '5200'
     AND coa.is_active = 1
     SET ael.account_id = coa.id,
         ael.is_active = 1
   WHERE ael.organisation_id IS NULL
     AND ael.event_type = 'referee_payout'
     AND ael.concept = 'referee_expense'
     AND (ael.account_id <> coa.id OR ael.is_active <> 1);

  UPDATE accounting_event_mapping_lines AS ael
    JOIN chart_of_accounts AS coa
      ON coa.organisation_id IS NULL
     AND coa.code = '5200'
     AND coa.is_active = 1
     SET ael.account_id = coa.id,
         ael.is_active = 1
   WHERE ael.organisation_id IS NULL
     AND ael.event_type = 'provider_payout'
     AND ael.concept = 'provider_expense'
     AND (ael.account_id <> coa.id OR ael.is_active <> 1);

  UPDATE accounting_event_mapping_lines AS ael
    JOIN chart_of_accounts AS coa
      ON coa.organisation_id IS NULL
     AND coa.code = '5270'
     AND coa.is_active = 1
     SET ael.account_id = coa.id,
         ael.is_active = 1
   WHERE ael.organisation_id IS NULL
     AND ael.event_type = 'booking_coach_payout'
     AND ael.concept = 'coach_expense'
     AND (ael.account_id <> coa.id OR ael.is_active <> 1);

  UPDATE accounting_event_mapping_lines AS ael
    JOIN chart_of_accounts AS coa
      ON coa.organisation_id IS NULL
     AND coa.code = '5270'
     AND coa.is_active = 1
     SET ael.account_id = coa.id,
         ael.is_active = 1
   WHERE ael.organisation_id IS NULL
     AND ael.event_type = 'booking_coach_recovery'
     AND ael.concept = 'coach_expense'
     AND (ael.account_id <> coa.id OR ael.is_active <> 1);

  UPDATE accounting_event_mapping_lines AS ael
    JOIN chart_of_accounts AS coa
      ON coa.organisation_id IS NULL
     AND coa.code = '5270'
     AND coa.is_active = 1
     SET ael.account_id = coa.id,
         ael.is_active = 1
   WHERE ael.organisation_id IS NULL
     AND ael.event_type = 'booking_coach_reversal'
     AND ael.concept = 'coach_expense'
     AND (ael.account_id <> coa.id OR ael.is_active <> 1);

  INSERT INTO accounting_event_mapping_lines
    (event_type, organisation_id, concept, account_id, is_active)
  SELECT 'referee_payout', NULL, 'referee_expense', v_account_5200_id, 1
    FROM DUAL
   WHERE NOT EXISTS (
     SELECT 1 FROM accounting_event_mapping_lines
      WHERE event_type = 'referee_payout'
        AND organisation_id IS NULL
        AND concept = 'referee_expense'
   );

  INSERT INTO accounting_event_mapping_lines
    (event_type, organisation_id, concept, account_id, is_active)
  SELECT 'provider_payout', NULL, 'provider_expense', v_account_5200_id, 1
    FROM DUAL
   WHERE NOT EXISTS (
     SELECT 1 FROM accounting_event_mapping_lines
      WHERE event_type = 'provider_payout'
        AND organisation_id IS NULL
        AND concept = 'provider_expense'
   );

  INSERT INTO accounting_event_mapping_lines
    (event_type, organisation_id, concept, account_id, is_active)
  SELECT 'booking_coach_payout', NULL, 'coach_expense', v_account_5270_id, 1
    FROM DUAL
   WHERE NOT EXISTS (
     SELECT 1 FROM accounting_event_mapping_lines
      WHERE event_type = 'booking_coach_payout'
        AND organisation_id IS NULL
        AND concept = 'coach_expense'
   );

  INSERT INTO accounting_event_mapping_lines
    (event_type, organisation_id, concept, account_id, is_active)
  SELECT 'booking_coach_recovery', NULL, 'coach_expense', v_account_5270_id, 1
    FROM DUAL
   WHERE NOT EXISTS (
     SELECT 1 FROM accounting_event_mapping_lines
      WHERE event_type = 'booking_coach_recovery'
        AND organisation_id IS NULL
        AND concept = 'coach_expense'
   );

  INSERT INTO accounting_event_mapping_lines
    (event_type, organisation_id, concept, account_id, is_active)
  SELECT 'booking_coach_reversal', NULL, 'coach_expense', v_account_5270_id, 1
    FROM DUAL
   WHERE NOT EXISTS (
     SELECT 1 FROM accounting_event_mapping_lines
      WHERE event_type = 'booking_coach_reversal'
        AND organisation_id IS NULL
        AND concept = 'coach_expense'
   );

  -- ------------------------------------------------------------------------
  -- POSTCONDITION CHECKS (fail-closed before COMMIT)
  -- ------------------------------------------------------------------------
  SELECT COUNT(*) INTO v_check_count
    FROM chart_of_accounts
   WHERE organisation_id IS NULL
     AND code = '5200'
     AND name = 'General Expense'
     AND type = 'expense'
     AND normal_side = 'debit'
     AND is_system = 1
     AND is_active = 1
     AND description = 'Platform-global general expense for provider, referee and coaching payouts'
     AND parent_id = v_parent_id;
  IF v_check_count <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
      'migration_212: postcondition account 5200 verification failed';
  END IF;

  SELECT COUNT(*) INTO v_check_count
    FROM chart_of_accounts
   WHERE organisation_id IS NULL
     AND code = '5270'
     AND is_active = 1;
  IF v_check_count <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
      'migration_212: postcondition account 5270 verification failed';
  END IF;

  SELECT COUNT(*) INTO v_expected_count
    FROM accounting_event_mapping_lines
   WHERE organisation_id IS NULL
     AND is_active = 1
     AND (
       (event_type = 'referee_payout' AND concept = 'referee_expense' AND account_id = v_account_5200_id)
       OR (event_type = 'provider_payout' AND concept = 'provider_expense' AND account_id = v_account_5200_id)
       OR (event_type = 'booking_coach_payout' AND concept = 'coach_expense' AND account_id = v_account_5270_id)
       OR (event_type = 'booking_coach_recovery' AND concept = 'coach_expense' AND account_id = v_account_5270_id)
       OR (event_type = 'booking_coach_reversal' AND concept = 'coach_expense' AND account_id = v_account_5270_id)
     );
  IF v_expected_count <> 5 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
      'migration_212: postcondition expected mapping count failed';
  END IF;

  SELECT COUNT(*) INTO v_unexpected_count
    FROM accounting_event_mapping_lines
   WHERE organisation_id IS NULL
     AND (
       (event_type = 'referee_payout' AND concept = 'referee_expense'
         AND (account_id <> v_account_5200_id OR is_active <> 1))
       OR (event_type = 'provider_payout' AND concept = 'provider_expense'
         AND (account_id <> v_account_5200_id OR is_active <> 1))
       OR (event_type = 'booking_coach_payout' AND concept = 'coach_expense'
         AND (account_id <> v_account_5270_id OR is_active <> 1))
       OR (event_type = 'booking_coach_recovery' AND concept = 'coach_expense'
         AND (account_id <> v_account_5270_id OR is_active <> 1))
       OR (event_type = 'booking_coach_reversal' AND concept = 'coach_expense'
         AND (account_id <> v_account_5270_id OR is_active <> 1))
     );
  IF v_unexpected_count <> 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
      'migration_212: postcondition unexpected mapping row failed';
  END IF;

  COMMIT;
END$$

DELIMITER ;

-- Match migration 211's isolation/retry contract: an execution failure leaves
-- the routine in place and migration_history records failed; no automatic retry.
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;

CALL migration_212();
