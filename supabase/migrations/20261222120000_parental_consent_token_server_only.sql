-- The consent link's token is read only by the server functions. Signed-in accounts keep reading
-- the rest of their own consent rows (row policy unchanged); no app code reads this table.
-- A table-wide SELECT covers every column, so it is withdrawn and the other columns granted back.
REVOKE SELECT ON public.parental_consents FROM anon, authenticated;
GRANT SELECT (id, child_profile_id, parent_email, consent_status, token_expires_at, verified_at,
  revoked_at, ip_address, user_agent, created_at, updated_at)
  ON public.parental_consents TO authenticated;
