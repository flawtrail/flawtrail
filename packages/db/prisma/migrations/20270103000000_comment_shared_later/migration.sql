-- An internal comment can be shared with the owners later. It then has a conversation
-- of its own, and keeps what it answered in the one it came from.
BEGIN;

ALTER TABLE "Comment" ADD COLUMN "answersId" TEXT, ADD COLUMN "sharedAt" TIMESTAMP(3);
CREATE INDEX "Comment_answersId_idx" ON "Comment"("answersId");
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_answersId_fkey" FOREIGN KEY ("answersId") REFERENCES "Comment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
