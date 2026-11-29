-- Regalos para quien se registró (aditiva: dos tablas nuevas).
CREATE TABLE "gift_sends" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "links" JSONB NOT NULL DEFAULT '[]',
    "files" JSONB NOT NULL DEFAULT '[]',
    "channels" TEXT[],
    "channel_mode" TEXT NOT NULL DEFAULT 'first',
    "audience" JSONB NOT NULL,
    "origin_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PREPARED',
    "total" INTEGER NOT NULL DEFAULT 0,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    CONSTRAINT "gift_sends_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "gift_deliveries" (
    "id" TEXT NOT NULL,
    "send_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "mode" TEXT,
    "recipient" TEXT,
    "provider_id" TEXT,
    "error" TEXT,
    "tags" JSONB NOT NULL DEFAULT '[]',
    "processed_at" TIMESTAMP(3),
    "opened_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "gift_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "gift_sends_created_at_idx" ON "gift_sends"("created_at" DESC);
CREATE INDEX "gift_sends_origin_id_idx" ON "gift_sends"("origin_id");
CREATE UNIQUE INDEX "gift_deliveries_send_id_contact_id_channel_key" ON "gift_deliveries"("send_id", "contact_id", "channel");
CREATE INDEX "gift_deliveries_send_id_status_idx" ON "gift_deliveries"("send_id", "status");
CREATE INDEX "gift_deliveries_contact_id_idx" ON "gift_deliveries"("contact_id");

ALTER TABLE "gift_deliveries" ADD CONSTRAINT "gift_deliveries_send_id_fkey" FOREIGN KEY ("send_id") REFERENCES "gift_sends"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "gift_deliveries" ADD CONSTRAINT "gift_deliveries_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
