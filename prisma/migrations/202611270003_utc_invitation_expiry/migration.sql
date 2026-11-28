CREATE OR REPLACE FUNCTION lookup_invitation(token text) RETURNS TABLE("tenantId" text,email text)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp SET app.platform = 'true' AS $$
 SELECT "tenantId", email FROM "Invitation" WHERE "tokenHash"=token AND "acceptedAt" IS NULL AND "expiresAt">(now() AT TIME ZONE 'UTC')
$$;
