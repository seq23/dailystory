-- The pictures of saved stories (docs/OPERATIONS.md "Story pictures"). A private bucket with
-- no browser policy: only the server reads or writes it, and it hands an account short-lived
-- links to its own files. Adds one bucket; changes no existing row.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('story-pictures', 'story-pictures', false, 5242880, ARRAY['image/webp', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO NOTHING;
