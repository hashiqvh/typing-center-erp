GRANT CONNECT ON DATABASE typing_center_erp TO typing_erp_app;
GRANT USAGE ON SCHEMA public TO typing_erp_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO typing_erp_app;
REVOKE UPDATE, DELETE ON "Audit" FROM typing_erp_app;
GRANT EXECUTE ON FUNCTION lookup_invitation(text) TO typing_erp_app;
REVOKE ALL ON "_prisma_migrations" FROM typing_erp_app;

REVOKE UPDATE, DELETE ON "Receipt", "Allocation", "PaymentAdjustment", "Operation", "JobEvent" FROM typing_erp_app;

REVOKE UPDATE, DELETE ON "MoneyEntry", "MoneyTransfer", "ExpensePayment", "ExpenseCredit", "ExpenseFile" FROM typing_erp_app;

GRANT EXECUTE ON FUNCTION lookup_tenant_domain(text) TO typing_erp_app;
