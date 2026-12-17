-- Default Chart of Accounts + Accounting Event Mappings
-- Seed for Simple Mode (organisation_id = NULL for global defaults)
-- Architecture Decision #2 — LOCKED

-- ── Default Chart of Accounts (platform-global) ──

INSERT IGNORE INTO chart_of_accounts (organisation_id, code, name, type, normal_side, is_system, is_active, description) VALUES
(NULL, '1100', 'Payment Clearing', 'asset', 'debit', 1, 1, 'Funds in transit through payment gateway'),
(NULL, '1120', 'Cash / Bank', 'asset', 'debit', 1, 1, 'Platform bank accounts'),
(NULL, '1130', 'Withdrawal Clearing', 'asset', 'debit', 1, 1, 'Funds held for pending payouts'),
(NULL, '1140', 'Accounts Receivable', 'asset', 'debit', 1, 1, 'Trade receivables from customers/orgs'),
(NULL, '1150', 'Branch Receivable', 'asset', 'debit', 1, 1, 'Amounts receivable from branches (COD collections)'),
(NULL, '1160', 'Receivable from Org', 'asset', 'debit', 1, 1, 'Net amounts org owes CourtZon'),
(NULL, '2100', 'Customer Wallet Liability', 'liability', 'credit', 1, 1, 'Platform owes this to wallet holders'),
(NULL, '2200', 'Org Payable', 'liability', 'credit', 1, 1, 'CourtZon owes this to organizations (settlements)'),
(NULL, '2300', 'Tax Liability', 'liability', 'credit', 1, 1, 'Tax collected, owed to tax authority'),
(NULL, '4100', 'Court Rental Revenue', 'revenue', 'credit', 1, 1, 'CourtZon court rental and invoiced services revenue'),
(NULL, '4200', 'Cost of Revenue', 'contra_revenue', 'debit', 1, 1, 'Revenue share owed to organizations'),
(NULL, '4300', 'Revenue Contra', 'contra_revenue', 'debit', 1, 1, 'Refund reversals of recognized revenue'),
(NULL, '5100', 'Bad Debt', 'expense', 'debit', 1, 1, 'Written-off failed/declined payments'),
(NULL, '5300', 'Salary Expense', 'expense', 'debit', 1, 1, 'Employee salaries and wages');

-- ── Refund lifecycle canonical hierarchy (F-01) ──
-- Mirrors the refund-relevant L1-L3 path from 099_coa_hierarchy.sql and the L4
-- controls from 118_l4_default_catalog.sql. INSERT IGNORE preserves existing
-- global and organisation-specific rows; parent repairs only affect global rows
-- whose parent_id is still NULL, so no existing hierarchy is rewritten.
INSERT IGNORE INTO chart_of_accounts (organisation_id, code, name, type, normal_side, is_system, is_active, description)
VALUES
  (NULL, 'ASSETS', 'Assets', 'asset', 'debit', 1, 1, 'Level 1 — Fixed: All asset accounts'),
  (NULL, 'LIABILITIES', 'Liabilities', 'liability', 'credit', 1, 1, 'Level 1 — Fixed: All liability accounts'),
  (NULL, 'EXPENSES', 'Expenses', 'expense', 'debit', 1, 1, 'Level 1 — Fixed: All expense accounts');

INSERT IGNORE INTO chart_of_accounts (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
SELECT NULL, 'ASSETS-CURRENT', 'Current Assets', 'asset', 'debit', id, 1, 1, 'Level 2 — Fixed'
  FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'ASSETS';
INSERT IGNORE INTO chart_of_accounts (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
SELECT NULL, 'LIABILITIES-CURRENT', 'Current Liabilities', 'liability', 'credit', id, 1, 1, 'Level 2 — Fixed'
  FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'LIABILITIES';
INSERT IGNORE INTO chart_of_accounts (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
SELECT NULL, 'EXPENSES-OPERATING', 'Operating Expenses', 'expense', 'debit', id, 1, 1, 'Level 2 — Fixed'
  FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'EXPENSES';

INSERT IGNORE INTO chart_of_accounts (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
SELECT NULL, 'ASSETS-CASH', 'Cash & Bank', 'asset', 'debit', id, 1, 1, 'Level 3 — Fixed'
  FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'ASSETS-CURRENT';
INSERT IGNORE INTO chart_of_accounts (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
SELECT NULL, 'LIABILITIES-PAYABLES', 'Organization Payables', 'liability', 'credit', id, 1, 1, 'Level 3 — Fixed'
  FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'LIABILITIES-CURRENT';
INSERT IGNORE INTO chart_of_accounts (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
SELECT NULL, 'EXPENSES-GENERAL', 'Operating Expenses', 'expense', 'debit', id, 1, 1, 'Level 3 — Fixed'
  FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'EXPENSES-OPERATING';

INSERT IGNORE INTO chart_of_accounts (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
SELECT NULL, '2600', 'Refund Liability', 'liability', 'credit', id, 0, 1, 'Customer refunds approved but not yet settled'
  FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'LIABILITIES-PAYABLES';
INSERT IGNORE INTO chart_of_accounts (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
SELECT NULL, '5220', 'Refund / Chargeback Costs', 'expense', 'debit', id, 0, 1, 'Costs arising from refunds and chargebacks'
  FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'EXPENSES-GENERAL';

-- Repair only null-parent rows so a partially hydrated hierarchy still reaches L4.
-- P10-F04 owner-approved remediation: validate each intended global parent
-- (exists, unique global code, active, valid hierarchy depth) before applying
-- the null-parent repair, atomically inside a transaction. Existing non-null
-- parents and organisation-specific rows are never overwritten. Account 5300
-- is intentionally excluded until an authoritative parent is approved; account
-- 2400 is intentionally not created here.
-- BEGIN seed_005_coa_parent_repair
DROP PROCEDURE IF EXISTS seed_005_repair_coa_parents;
DELIMITER $$
CREATE PROCEDURE seed_005_repair_coa_parents()
SQL SECURITY INVOKER
BEGIN
  DECLARE v_child_code VARCHAR(20);
  DECLARE v_parent_code VARCHAR(20);
  DECLARE v_expected_parent_level TINYINT;
  DECLARE v_done TINYINT DEFAULT 0;
  DECLARE v_parent_code_count INT DEFAULT 0;
  DECLARE v_parent_id INT UNSIGNED DEFAULT NULL;
  DECLARE v_parent_is_active TINYINT DEFAULT NULL;
  DECLARE v_child_count INT DEFAULT 0;
  DECLARE v_child_id INT UNSIGNED DEFAULT NULL;
  DECLARE v_child_parent_id INT UNSIGNED DEFAULT NULL;
  DECLARE v_level INT DEFAULT 0;
  DECLARE v_current_id INT UNSIGNED DEFAULT NULL;
  DECLARE v_node_count INT DEFAULT 0;
  DECLARE v_node_active TINYINT DEFAULT NULL;
  DECLARE v_next_parent_id INT UNSIGNED DEFAULT NULL;
  DECLARE v_error_message VARCHAR(255) DEFAULT NULL;

  DECLARE cur_repair CURSOR FOR
    SELECT child_code, parent_code, expected_parent_level FROM (
      SELECT 'ASSETS-CURRENT' AS child_code, 'ASSETS' AS parent_code, 1 AS expected_parent_level
      UNION ALL SELECT 'LIABILITIES-CURRENT', 'LIABILITIES', 1
      UNION ALL SELECT 'EXPENSES-OPERATING', 'EXPENSES', 1
      UNION ALL SELECT 'ASSETS-CASH', 'ASSETS-CURRENT', 2
      UNION ALL SELECT 'LIABILITIES-PAYABLES', 'LIABILITIES-CURRENT', 2
      UNION ALL SELECT 'EXPENSES-GENERAL', 'EXPENSES-OPERATING', 2
      UNION ALL SELECT '1120', 'ASSETS-CASH', 3
      UNION ALL SELECT '2600', 'LIABILITIES-PAYABLES', 3
      UNION ALL SELECT '5220', 'EXPENSES-GENERAL', 3
      UNION ALL SELECT '1100', 'ASSETS-CLEARING', 3
      UNION ALL SELECT '1130', 'ASSETS-CLEARING', 3
      UNION ALL SELECT '1140', 'ASSETS-RECEIVABLES', 3
      UNION ALL SELECT '1150', 'ASSETS-RECEIVABLES', 3
      UNION ALL SELECT '1160', 'ASSETS-RECEIVABLES', 3
      UNION ALL SELECT '2100', 'LIABILITIES-WALLET', 3
      UNION ALL SELECT '2200', 'LIABILITIES-PAYABLES', 3
      UNION ALL SELECT '2300', 'LIABILITIES-TAX', 3
      UNION ALL SELECT '4100', 'REVENUE-COURT', 3
      UNION ALL SELECT '4200', 'REVENUE-CONTRA', 3
      UNION ALL SELECT '4300', 'REVENUE-CONTRA', 3
      UNION ALL SELECT '5100', 'EXPENSES-GENERAL', 3
    ) AS repair_plan;

  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  OPEN cur_repair;
  repair_loop: LOOP
    FETCH cur_repair INTO v_child_code, v_parent_code, v_expected_parent_level;
    IF v_done = 1 THEN
      LEAVE repair_loop;
    END IF;

    -- Intended parent must exist as exactly one global account code and be active.
    SELECT COUNT(*) INTO v_parent_code_count
      FROM chart_of_accounts
     WHERE organisation_id IS NULL AND code = v_parent_code;
    IF v_parent_code_count = 0 THEN
      SET v_error_message = CONCAT('seed 005: missing global parent account ', v_parent_code, ' for ', v_child_code);
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
    END IF;
    IF v_parent_code_count > 1 THEN
      SET v_error_message = CONCAT('seed 005: non-unique global parent account ', v_parent_code, ' for ', v_child_code);
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
    END IF;

    SELECT id, is_active INTO v_parent_id, v_parent_is_active
      FROM chart_of_accounts
     WHERE organisation_id IS NULL AND code = v_parent_code
     LIMIT 1;
    IF v_parent_id IS NULL THEN
      SET v_error_message = CONCAT('seed 005: missing global parent account ', v_parent_code, ' for ', v_child_code);
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
    END IF;
    IF v_parent_is_active IS NULL OR v_parent_is_active <> 1 THEN
      SET v_error_message = CONCAT('seed 005: inactive global parent account ', v_parent_code, ' for ', v_child_code);
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
    END IF;

    -- Validate the parent hierarchy depth / reject cycles and invalid chains.
    SET v_level = 1;
    SET v_current_id = v_parent_id;
    level_loop: LOOP
      IF v_current_id IS NULL THEN
        SET v_error_message = CONCAT('seed 005: invalid hierarchy for parent ', v_parent_code, ' of ', v_child_code);
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
      END IF;
      SELECT COUNT(*), MAX(is_active), MAX(parent_id)
        INTO v_node_count, v_node_active, v_next_parent_id
        FROM chart_of_accounts
       WHERE id = v_current_id AND organisation_id IS NULL;
      IF v_node_count <> 1 OR v_node_active IS NULL OR v_node_active <> 1 THEN
        SET v_error_message = CONCAT('seed 005: invalid hierarchy for parent ', v_parent_code, ' of ', v_child_code);
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
      END IF;
      IF v_next_parent_id IS NULL THEN
        LEAVE level_loop;
      END IF;
      IF v_next_parent_id = v_current_id THEN
        SET v_error_message = CONCAT('seed 005: cycle in hierarchy for parent ', v_parent_code, ' of ', v_child_code);
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
      END IF;
      SET v_level = v_level + 1;
      IF v_level > 4 THEN
        SET v_error_message = CONCAT('seed 005: hierarchy depth exceeds 4 for parent ', v_parent_code, ' of ', v_child_code);
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
      END IF;
      SET v_current_id = v_next_parent_id;
    END LOOP level_loop;
    IF v_level <> v_expected_parent_level THEN
      SET v_error_message = CONCAT('seed 005: invalid hierarchy level for parent ', v_parent_code, ' of ', v_child_code);
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
    END IF;

    -- Target global account must exist exactly once.
    SELECT COUNT(*) INTO v_child_count
      FROM chart_of_accounts
     WHERE organisation_id IS NULL AND code = v_child_code;
    IF v_child_count = 0 THEN
      SET v_error_message = CONCAT('seed 005: missing global account ', v_child_code, ' for parent repair');
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
    END IF;
    IF v_child_count > 1 THEN
      SET v_error_message = CONCAT('seed 005: non-unique global account ', v_child_code, ' for parent repair');
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
    END IF;

    SELECT id, parent_id INTO v_child_id, v_child_parent_id
      FROM chart_of_accounts
     WHERE organisation_id IS NULL AND code = v_child_code
     LIMIT 1;
    IF v_child_id = v_parent_id THEN
      SET v_error_message = CONCAT('seed 005: invalid self-parent relationship for ', v_child_code);
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
    END IF;

    IF v_child_parent_id IS NULL THEN
      UPDATE chart_of_accounts
         SET parent_id = v_parent_id
       WHERE id = v_child_id
         AND organisation_id IS NULL
         AND code = v_child_code
         AND parent_id IS NULL;
    ELSEIF v_child_parent_id <> v_parent_id THEN
      SET v_error_message = CONCAT('seed 005: existing parent conflict for global account ', v_child_code);
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_error_message;
    END IF;
  END LOOP repair_loop;
  CLOSE cur_repair;

  COMMIT;
END$$
DELIMITER ;

CALL seed_005_repair_coa_parents();
DROP PROCEDURE IF EXISTS seed_005_repair_coa_parents;
-- END seed_005_coa_parent_repair

-- ── Default Accounting Event Mappings (Simple Mode: org_id = NULL) ──

-- 1. wallet_topup
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'wallet_topup', NULL, 'payment_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1100';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'wallet_topup', NULL, 'wallet_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2100';

-- 2. card_payment
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'card_payment', NULL, 'payment_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1100';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'card_payment', NULL, 'revenue', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4100';

-- 3. wallet_payment
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'wallet_payment', NULL, 'wallet_liability_spend', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2100';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'wallet_payment', NULL, 'revenue', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4100';

-- 4. card_refund
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'card_refund', NULL, 'revenue_contra', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4300';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'card_refund', NULL, 'payment_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1100';

-- 5. wallet_refund
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'wallet_refund', NULL, 'revenue_contra', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4300';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'wallet_refund', NULL, 'wallet_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2100';

-- 6. cod_payment
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'cod_payment', NULL, 'cash_receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1150';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'cod_payment', NULL, 'revenue', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4100';

-- 7. marketplace_delivery (COD — commission receivable from merchant)
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_delivery', NULL, 'receivable_from_org', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1160';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_delivery', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4160';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_delivery', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300';

-- 8. marketplace_reversal (COD — commission receivable reversed)
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_reversal', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4160';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_reversal', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_reversal', NULL, 'receivable_from_org', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1160';

-- 9. withdrawal_request
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'withdrawal_request', NULL, 'wallet_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2100';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'withdrawal_request', NULL, 'withdrawal_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1130';

-- 10. withdrawal_completion
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'withdrawal_completion', NULL, 'withdrawal_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1130';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'withdrawal_completion', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120';

-- 11. settlement_paid (courtzon_to_org direction)
-- NOTE: organization settlements clear the MERCHANT PAYABLE control (2202),
-- NOT org_payable (2200). The CourtZon payout journal is org NULL
-- (platform book); the org side is booked via `settlement_org_receipt`
-- (Dr org Cash/Bank / Cr org 1161) — auto-provisioned per org, so no global
-- row is needed for the org receipt here.
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'settlement_paid', NULL, 'merchant_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2202';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'settlement_paid', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120';
-- settlement_paid org_to_courtzon direction (alternate concepts)
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'settlement_paid_otc', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'settlement_paid_otc', NULL, 'marketplace_receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1161';

-- 11b. settlement offset (explicit net-down: clear full payable + full receivable against net cash)
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'settlement_paid_offset', NULL, 'merchant_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2202';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'settlement_paid_offset', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'settlement_paid_offset', NULL, 'marketplace_receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1161';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'settlement_paid_otc_offset', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'settlement_paid_otc_offset', NULL, 'merchant_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2202';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'settlement_paid_otc_offset', NULL, 'marketplace_receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1161';

-- 12. payment_failure
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'payment_failure', NULL, 'bad_debt', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '5100';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'payment_failure', NULL, 'payment_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1100';

-- 13. invoice_issue (2-line default: tax embedded in Revenue)
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'invoice_issue', NULL, 'receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1140'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'invoice_issue' AND organisation_id IS NULL AND concept = 'receivable' AND is_active = 1);
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'invoice_issue', NULL, 'revenue', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'invoice_issue' AND organisation_id IS NULL AND concept = 'revenue' AND is_active = 1);
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'invoice_issue', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'invoice_issue' AND organisation_id IS NULL AND concept = 'tax_liability' AND is_active = 1);

-- 14. invoice_payment
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'invoice_payment', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'invoice_payment' AND organisation_id IS NULL AND concept = 'cash_bank' AND is_active = 1);
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'invoice_payment', NULL, 'receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1140'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'invoice_payment' AND organisation_id IS NULL AND concept = 'receivable' AND is_active = 1);

-- 15. invoice_cancel (with tax_liability reversal for Advanced Mode)
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'invoice_cancel', NULL, 'revenue', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'invoice_cancel' AND organisation_id IS NULL AND concept = 'revenue' AND is_active = 1);
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'invoice_cancel', NULL, 'receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1140'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'invoice_cancel' AND organisation_id IS NULL AND concept = 'receivable' AND is_active = 1);
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'invoice_cancel', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'invoice_cancel' AND organisation_id IS NULL AND concept = 'tax_liability' AND is_active = 1);

-- 16. input_tax for purchase invoices
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'purchase_invoice_issue', NULL, 'input_tax', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'INPUT-TAX'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'purchase_invoice_issue' AND organisation_id IS NULL AND concept = 'input_tax' AND is_active = 1);
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'purchase_invoice_cancel', NULL, 'input_tax', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'INPUT-TAX'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'purchase_invoice_cancel' AND organisation_id IS NULL AND concept = 'input_tax' AND is_active = 1);

-- 15. payroll_post
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'payroll_post', NULL, 'salary_expense', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '5300';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'payroll_post', NULL, 'salary_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2200';

-- 15a. payroll_paid (clearing entry when a posted payroll run is marked paid)
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'payroll_paid', NULL, 'salary_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2200';
INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'payroll_paid', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120';

-- 16. year_close (prevent duplicates with NULL organisation_id via dual-key check)
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'year_close', NULL, 'retained_earnings', id, 1
FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '3100'
AND NOT EXISTS (
  SELECT 1 FROM accounting_event_mapping_lines
  WHERE event_type = 'year_close' AND organisation_id IS NULL AND concept = 'retained_earnings'
);

-- 17. booking accounting concepts (card / wallet / cod / coach / refund)
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_card_payment', NULL, 'payment_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_card_payment' AND organisation_id IS NULL AND concept = 'payment_clearing');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_card_payment', NULL, 'org_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2200'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_card_payment' AND organisation_id IS NULL AND concept = 'org_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_card_payment', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4110'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_card_payment' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_card_payment', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_card_payment' AND organisation_id IS NULL AND concept = 'tax_liability');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_wallet_payment', NULL, 'wallet_liability_spend', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_wallet_payment' AND organisation_id IS NULL AND concept = 'wallet_liability_spend');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_wallet_payment', NULL, 'org_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2200'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_wallet_payment' AND organisation_id IS NULL AND concept = 'org_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_wallet_payment', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4110'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_wallet_payment' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_wallet_payment', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_wallet_payment' AND organisation_id IS NULL AND concept = 'tax_liability');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_cod_payment', NULL, 'receivable_from_org', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1160'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_cod_payment' AND organisation_id IS NULL AND concept = 'receivable_from_org');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_cod_payment', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4110'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_cod_payment' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_cod_payment', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_cod_payment' AND organisation_id IS NULL AND concept = 'tax_liability');

-- booking_cod_reversal (reverse COD economics: commission + tax vs receivable)
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_cod_reversal', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4110'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_cod_reversal' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_cod_reversal', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_cod_reversal' AND organisation_id IS NULL AND concept = 'tax_liability');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_cod_reversal', NULL, 'receivable_from_org', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1160'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_cod_reversal' AND organisation_id IS NULL AND concept = 'receivable_from_org');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_coach_payout', NULL, 'coach_expense', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '5270'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_coach_payout' AND organisation_id IS NULL AND concept = 'coach_expense');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_coach_payout', NULL, 'coach_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2201'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_coach_payout' AND organisation_id IS NULL AND concept = 'coach_payable');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_coach_reversal', NULL, 'coach_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2201'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_coach_reversal' AND organisation_id IS NULL AND concept = 'coach_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_coach_reversal', NULL, 'coach_expense', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '5270'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_coach_reversal' AND organisation_id IS NULL AND concept = 'coach_expense');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_refund', NULL, 'org_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2200'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_refund' AND organisation_id IS NULL AND concept = 'org_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_refund', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4110'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_refund' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_refund', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_refund' AND organisation_id IS NULL AND concept = 'tax_liability');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_refund', NULL, 'payment_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_refund' AND organisation_id IS NULL AND concept = 'payment_clearing');

-- booking_wallet_refund: wallet-funded booking refund reverses org payable +
-- booking commission (4110) + tax; money returns to wallet (2100).
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_wallet_refund', NULL, 'org_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2200'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_wallet_refund' AND organisation_id IS NULL AND concept = 'org_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_wallet_refund', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4110'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_wallet_refund' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_wallet_refund', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_wallet_refund' AND organisation_id IS NULL AND concept = 'tax_liability');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_wallet_refund', NULL, 'wallet_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_wallet_refund' AND organisation_id IS NULL AND concept = 'wallet_liability');

-- 18. post-settlement recovery (coach + org) — receivable accounts
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_coach_recovery', NULL, 'coach_recovery_receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1160'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_coach_recovery' AND organisation_id IS NULL AND concept = 'coach_recovery_receivable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_coach_recovery', NULL, 'coach_expense', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '5270'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_coach_recovery' AND organisation_id IS NULL AND concept = 'coach_expense');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_org_recovery', NULL, 'org_recovery_receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1160'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_org_recovery' AND organisation_id IS NULL AND concept = 'org_recovery_receivable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_org_recovery', NULL, 'org_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2200'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_org_recovery' AND organisation_id IS NULL AND concept = 'org_payable');

-- 19. booking settlement (coach + org): clear payable against cash
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_coach_settlement', NULL, 'coach_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2201'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_coach_settlement' AND organisation_id IS NULL AND concept = 'coach_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_coach_settlement', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_coach_settlement' AND organisation_id IS NULL AND concept = 'cash_bank');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_org_settlement', NULL, 'org_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2200'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_org_settlement' AND organisation_id IS NULL AND concept = 'org_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_org_settlement', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_org_settlement' AND organisation_id IS NULL AND concept = 'cash_bank');

-- 20. recovery collection: cash against recovery receivable
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_recovery_collection', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_recovery_collection' AND organisation_id IS NULL AND concept = 'cash_bank');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_recovery_collection', NULL, 'recovery_receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1140'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_recovery_collection' AND organisation_id IS NULL AND concept = 'recovery_receivable');

-- 21. settlement with recovery offset (coach + org)
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_coach_settlement_offset', NULL, 'coach_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2201'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_coach_settlement_offset' AND organisation_id IS NULL AND concept = 'coach_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_coach_settlement_offset', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_coach_settlement_offset' AND organisation_id IS NULL AND concept = 'cash_bank');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_coach_settlement_offset', NULL, 'coach_recovery_receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1160'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_coach_settlement_offset' AND organisation_id IS NULL AND concept = 'coach_recovery_receivable');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_org_settlement_offset', NULL, 'org_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2200'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_org_settlement_offset' AND organisation_id IS NULL AND concept = 'org_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_org_settlement_offset', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_org_settlement_offset' AND organisation_id IS NULL AND concept = 'cash_bank');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'booking_org_settlement_offset', NULL, 'org_recovery_receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1160'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'booking_org_settlement_offset' AND organisation_id IS NULL AND concept = 'org_recovery_receivable');

-- 22. Marketplace custody (merchant payable vs CourtZon commission vs tax)
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_card_payment', NULL, 'payment_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_card_payment' AND organisation_id IS NULL AND concept = 'payment_clearing');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_card_payment', NULL, 'merchant_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2202'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_card_payment' AND organisation_id IS NULL AND concept = 'merchant_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_card_payment', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4160'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_card_payment' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_card_payment', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_card_payment' AND organisation_id IS NULL AND concept = 'tax_liability');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_wallet_payment', NULL, 'wallet_liability_spend', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_wallet_payment' AND organisation_id IS NULL AND concept = 'wallet_liability_spend');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_wallet_payment', NULL, 'merchant_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2202'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_wallet_payment' AND organisation_id IS NULL AND concept = 'merchant_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_wallet_payment', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4160'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_wallet_payment' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_wallet_payment', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_wallet_payment' AND organisation_id IS NULL AND concept = 'tax_liability');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_merchant_refund', NULL, 'merchant_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2202'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_merchant_refund' AND organisation_id IS NULL AND concept = 'merchant_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_merchant_refund', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4160'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_merchant_refund' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_merchant_refund', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_merchant_refund' AND organisation_id IS NULL AND concept = 'tax_liability');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'marketplace_merchant_refund', NULL, 'payment_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'marketplace_merchant_refund' AND organisation_id IS NULL AND concept = 'payment_clearing');

-- 23. Referee / Provider compensation (universal provider parties)
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'referee_payout', NULL, 'referee_expense', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '5200'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'referee_payout' AND organisation_id IS NULL AND concept = 'referee_expense');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'referee_payout', NULL, 'referee_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2200'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'referee_payout' AND organisation_id IS NULL AND concept = 'referee_payable');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'provider_payout', NULL, 'provider_expense', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '5200'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'provider_payout' AND organisation_id IS NULL AND concept = 'provider_expense');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'provider_payout', NULL, 'provider_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2200'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'provider_payout' AND organisation_id IS NULL AND concept = 'provider_payable');

-- 24. subscription_cash_payment — cash subscription collected via admin approval
-- (admin confirmation of an offline cash subscription is the collection evidence)
-- MODEL B: subscription fees are 100% CourtZon platform revenue → 4170.
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_cash_payment', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_cash_payment' AND organisation_id IS NULL AND concept = 'cash_bank');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_cash_payment', NULL, 'revenue', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4170'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_cash_payment' AND organisation_id IS NULL AND concept = 'revenue');

-- 25. subscription_card_payment — card-paid subscription (dedicated event;
-- never the generic card_payment mapping). Dr Payment Clearing / Cr 4170.
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_card_payment', NULL, 'payment_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_card_payment' AND organisation_id IS NULL AND concept = 'payment_clearing');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_card_payment', NULL, 'revenue', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4170'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_card_payment' AND organisation_id IS NULL AND concept = 'revenue');

-- 26. subscription_wallet_payment — wallet-funded subscription.
-- Dr Customer Wallet Liability / Cr 4170.
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_wallet_payment', NULL, 'wallet_liability_spend', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_wallet_payment' AND organisation_id IS NULL AND concept = 'wallet_liability_spend');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_wallet_payment', NULL, 'revenue', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4170'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_wallet_payment' AND organisation_id IS NULL AND concept = 'revenue');

-- 26b. subscription refunds — F-12: symmetric reversal of the original
-- subscription payment (MODEL B principal revenue to 4170). Dr Revenue (4170) /
-- Cr the custody leg (payment_clearing 1100 for card, wallet_liability 2100 for
-- wallet, cash_bank 1120 for cash), organisation_id NULL (customer is not a
-- bookkeeping party) — NOT the generic 4300 revenue_contra path.
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_card_refund', NULL, 'revenue', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4170'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_card_refund' AND organisation_id IS NULL AND concept = 'revenue');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_card_refund', NULL, 'payment_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_card_refund' AND organisation_id IS NULL AND concept = 'payment_clearing');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_wallet_refund', NULL, 'revenue', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4170'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_wallet_refund' AND organisation_id IS NULL AND concept = 'revenue');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_wallet_refund', NULL, 'wallet_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_wallet_refund' AND organisation_id IS NULL AND concept = 'wallet_liability');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_cash_refund', NULL, 'revenue', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4170'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_cash_refund' AND organisation_id IS NULL AND concept = 'revenue');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'subscription_cash_refund', NULL, 'cash_bank', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1120'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'subscription_cash_refund' AND organisation_id IS NULL AND concept = 'cash_bank');

-- 27. complaint_refund — F-2: symmetric reversal of the original
-- marketplace custody economics for a complaint refund. Mirrors the CARD/WALLET
-- custody legs (merchant_payable + platform_commission + tax_liability) and the
-- COD leg (receivable_from_org), crediting the buyer's wallet. Replaces the
-- generic wallet_refund (4300 revenue_contra) which did not reverse the
-- original marketplace legs.
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'complaint_refund', NULL, 'merchant_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2202'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'complaint_refund' AND organisation_id IS NULL AND concept = 'merchant_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'complaint_refund', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4160'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'complaint_refund' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'complaint_refund', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'complaint_refund' AND organisation_id IS NULL AND concept = 'tax_liability');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'complaint_refund', NULL, 'wallet_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'complaint_refund' AND organisation_id IS NULL AND concept = 'wallet_liability');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'complaint_refund', NULL, 'receivable_from_org', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1160'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'complaint_refund' AND organisation_id IS NULL AND concept = 'receivable_from_org');

-- 27b. complaint_refund — refund_expense (F-2 × F-5): the residual excess when a
-- POST-SETTLEMENT complaint refund exceeds the recoverable economics (bounded
-- org recovery + commission). The unrecoverable remainder is a genuine CourtZon
-- refund/chargeback cost booked to 5220 (Refund / Chargeback Costs) so the
-- posting always balances and the GL reversal is never silently dropped.
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'complaint_refund', NULL, 'refund_expense', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '5220'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'complaint_refund' AND organisation_id IS NULL AND concept = 'refund_expense');

-- 28. ACADEMY (G8) — CourtZon-book tuition accounting. The economics come from
-- the immutable academy_enrollment_payments snapshot (never recomputed). The org
-- share is a merchant PAYABLE (2202) while CourtZon holds the funds (card/wallet
-- custody); CASH/offline is a receivable (1161) from the org for the commission
-- only. Commission is 4191 Academy Commission Revenue; tax is 0% by design (G8)
-- but 2300 is still mapped so the concept set stays complete. The org's own book
-- (academy_org_receivable / academy_org_cash_receivable) is provisioned
-- per-organisation at runtime by provisionOrganisationMarketplaceAccounts.
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'academy_card_payment', NULL, 'payment_clearing', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'academy_card_payment' AND organisation_id IS NULL AND concept = 'payment_clearing');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'academy_card_payment', NULL, 'merchant_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2202'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'academy_card_payment' AND organisation_id IS NULL AND concept = 'merchant_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'academy_card_payment', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4191'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'academy_card_payment' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'academy_card_payment', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'academy_card_payment' AND organisation_id IS NULL AND concept = 'tax_liability');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'academy_wallet_payment', NULL, 'wallet_liability_spend', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2100'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'academy_wallet_payment' AND organisation_id IS NULL AND concept = 'wallet_liability_spend');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'academy_wallet_payment', NULL, 'merchant_payable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2202'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'academy_wallet_payment' AND organisation_id IS NULL AND concept = 'merchant_payable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'academy_wallet_payment', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4191'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'academy_wallet_payment' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'academy_wallet_payment', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'academy_wallet_payment' AND organisation_id IS NULL AND concept = 'tax_liability');

INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'academy_cash_payment', NULL, 'marketplace_receivable', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '1161'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'academy_cash_payment' AND organisation_id IS NULL AND concept = 'marketplace_receivable');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'academy_cash_payment', NULL, 'platform_commission', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4191'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'academy_cash_payment' AND organisation_id IS NULL AND concept = 'platform_commission');
INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
SELECT 'academy_cash_payment', NULL, 'tax_liability', id, 1 FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '2300'
AND NOT EXISTS (SELECT 1 FROM accounting_event_mapping_lines WHERE event_type = 'academy_cash_payment' AND organisation_id IS NULL AND concept = 'tax_liability');
