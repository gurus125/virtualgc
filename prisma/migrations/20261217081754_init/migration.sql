-- CreateEnum
CREATE TYPE "CandidateStatus" AS ENUM ('ACTIVE', 'BANNED', 'PENDING_APPROVAL');

-- CreateEnum
CREATE TYPE "QueueStatus" AS ENUM ('WAITING', 'RESERVED', 'NO_SHOW', 'LEFT', 'DONE', 'SKIPPED', 'REMOVED');

-- CreateEnum
CREATE TYPE "SlotStateKind" AS ENUM ('EMPTY', 'RESERVED', 'OCCUPIED');

-- CreateEnum
CREATE TYPE "EndReason" AS ENUM ('COMPLETED', 'KICKED', 'DISCONNECTED', 'TIMEOUT', 'NO_SHOW', 'SKIPPED');

-- CreateTable
CREATE TABLE "Candidate" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "displayId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "status" "CandidateStatus" NOT NULL DEFAULT 'ACTIVE',
    "consentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Candidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Host" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "obsToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Host_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QueueEntry" (
    "id" UUID NOT NULL,
    "candidateId" UUID NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL,
    "status" "QueueStatus" NOT NULL,
    "sortKey" DOUBLE PRECISION NOT NULL,
    "reservedUntil" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "QueueEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "candidateId" UUID NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "endReason" "EndReason",
    "hostNote" TEXT,
    "score" INTEGER,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SlotState" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "state" "SlotStateKind" NOT NULL DEFAULT 'EMPTY',
    "currentCandidateId" UUID,
    "currentEntryId" UUID,
    "currentSessionId" UUID,
    "reservedUntil" TIMESTAMP(3),
    "sessionStartedAt" TIMESTAMP(3),
    "sessionEndsAt" TIMESTAMP(3),
    "intakePaused" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SlotState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "sessionMaxMinutes" INTEGER NOT NULL DEFAULT 10,
    "reservationSeconds" INTEGER NOT NULL DEFAULT 60,
    "requireApproval" BOOLEAN NOT NULL DEFAULT false,
    "placeholderImageUrl" TEXT,
    "defaultResolution" TEXT NOT NULL DEFAULT '720p',
    "defaultFps" INTEGER NOT NULL DEFAULT 30,
    "registrationCode" TEXT NOT NULL DEFAULT '',
    "requirePortrait" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MagicLink" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "candidateId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MagicLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_seq_key" ON "Candidate"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_displayId_key" ON "Candidate"("displayId");

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_email_key" ON "Candidate"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_phone_key" ON "Candidate"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Host_email_key" ON "Host"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Host_obsToken_key" ON "Host"("obsToken");

-- CreateIndex
CREATE INDEX "QueueEntry_status_sortKey_idx" ON "QueueEntry"("status", "sortKey");

-- CreateIndex
CREATE INDEX "Session_startedAt_idx" ON "Session"("startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MagicLink_tokenHash_key" ON "MagicLink"("tokenHash");

-- AddForeignKey
ALTER TABLE "QueueEntry" ADD CONSTRAINT "QueueEntry_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MagicLink" ADD CONSTRAINT "MagicLink_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Belt and braces for FR-S2: the database itself refuses a second slot holder
-- or a duplicate open queue entry, even if application logic were wrong.
CREATE UNIQUE INDEX "QueueEntry_one_slot_holder" ON "QueueEntry" ("status") WHERE "status" = 'RESERVED';
CREATE UNIQUE INDEX "QueueEntry_one_open_per_candidate" ON "QueueEntry" ("candidateId") WHERE "status" IN ('WAITING', 'RESERVED');

-- Display IDs start at C-1001.
ALTER SEQUENCE "Candidate_seq_seq" RESTART WITH 1001;

INSERT INTO "SlotState" ("id", "state", "intakePaused", "updatedAt") VALUES (1, 'EMPTY', false, NOW());
INSERT INTO "Settings" ("id") VALUES (1);
