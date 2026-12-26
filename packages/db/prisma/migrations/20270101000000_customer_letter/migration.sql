-- A letter the customer can show to others: off until an administrator turns it
-- on, with what the team chose for it last kept on the engagement.
BEGIN;

ALTER TABLE "OrgSettings" ADD COLUMN "customerLetter" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Engagement" ADD COLUMN "letter" JSONB;

COMMIT;
