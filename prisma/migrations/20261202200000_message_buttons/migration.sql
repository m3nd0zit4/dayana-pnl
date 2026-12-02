-- Botones con que salió un mensaje (plantilla o interactivo), para el chat del CRM. Aditiva.
ALTER TABLE "conversation_messages" ADD COLUMN "buttons" JSONB;
