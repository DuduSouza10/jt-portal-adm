-- Assistente das Dúvidas (E26): marca as mensagens escritas pelo bot.
ALTER TABLE "DuvidaMensagem" ADD COLUMN "bot" TEXT;
