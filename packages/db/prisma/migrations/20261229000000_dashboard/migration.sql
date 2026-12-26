BEGIN;

-- The home page somebody made for themselves, and a note only they can read.
CREATE TABLE "Dashboard" (
    "userId" TEXT NOT NULL,
    "layout" JSONB,
    "note" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Dashboard_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "Dashboard" ADD CONSTRAINT "Dashboard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
