BEGIN;

ALTER TABLE "ReportSection" ADD COLUMN "role" TEXT NOT NULL DEFAULT '';

-- Only what still has the name that a new report gives it: what a section with another name is, people say.
UPDATE "ReportSection" s SET "role" = r.role
FROM (VALUES
  ('Executive summary', 'executive-summary'), ('Sammendrag', 'executive-summary'),
  ('Scope and approach', 'scope'), ('Omfang og fremgangsmåte', 'scope'),
  ('Findings', 'findings'), ('Funn', 'findings'),
  ('Severity ratings', 'appendix'), ('Alvorlighetsgrader', 'appendix')
) AS r(title, role)
WHERE s."title" = r.title;

COMMIT;
