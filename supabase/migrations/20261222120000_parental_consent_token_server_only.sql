-- Parents' consent records are read by the server functions only. The June lockdown (20260605140544)
-- already withdrew SELECT on this table from anon and authenticated; this repeats it for this table
-- so it holds on its own. Nothing is granted. No app code reads this table.
REVOKE SELECT ON public.parental_consents FROM anon, authenticated;
