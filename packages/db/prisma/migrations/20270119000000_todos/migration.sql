-- How many TODOs are in each finding, for the lists. The worker counts those that are there already.
BEGIN;

ALTER TABLE "OrgSettings" ADD COLUMN "todoWords" TEXT NOT NULL DEFAULT 'TODO, TBD, FIXME';

ALTER TABLE "Finding" ADD COLUMN "todos" INTEGER;
CREATE INDEX "Finding_todos_idx" ON "Finding"("todos");

COMMIT;
