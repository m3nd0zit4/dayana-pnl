-- Campañas (30-nov): los regalos pasan a ser campañas de venta. Solo columnas nuevas, todas opcionales o con valor por defecto.
ALTER TABLE "gift_sends" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'regalo';
ALTER TABLE "gift_sends" ADD COLUMN "offer" TEXT;
ALTER TABLE "gift_sends" ADD COLUMN "ends_at" TIMESTAMP(3);
ALTER TABLE "gift_sends" ADD COLUMN "wa_image_id" TEXT;
ALTER TABLE "gift_sends" ADD COLUMN "wa_image_url" TEXT;
ALTER TABLE "gift_sends" ADD COLUMN "wa_image_mime" TEXT;
ALTER TABLE "gift_sends" ADD COLUMN "wa_image_at" TIMESTAMP(3);

-- Baja de promociones (botón «No me interesa»).
ALTER TABLE "contacts" ADD COLUMN "marketing_opt_out_at" TIMESTAMP(3);
