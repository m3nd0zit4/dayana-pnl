-- ¿Sigue en pie la llamada? (30-nov). Solo columnas nuevas, opcionales.
ALTER TABLE "calendar_appointments" ADD COLUMN "chat_check_key" TEXT;
ALTER TABLE "calendar_appointments" ADD COLUMN "chat_check_verdict" TEXT;
