UPDATE "Role" SET permissions=ARRAY(SELECT DISTINCT unnest(permissions||ARRAY['approvals.view','refunds.request'])) WHERE name='Branch manager';
UPDATE "Role" SET permissions=ARRAY(SELECT DISTINCT unnest(permissions||ARRAY['approvals.view','refunds.request','documents.view','closing.manage'])) WHERE name='Accountant';
UPDATE "Role" SET permissions=ARRAY(SELECT DISTINCT unnest(permissions||ARRAY['approvals.view'])) WHERE name IN ('Cashier','Auditor');
