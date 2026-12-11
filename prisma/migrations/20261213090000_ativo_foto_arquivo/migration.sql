-- A foto do ativo sai do banco: aqui fica só o endereço dela no armazenamento de arquivos.
ALTER TABLE "AtivoFoto" ADD COLUMN     "caminho" TEXT,
ALTER COLUMN "data" DROP NOT NULL;
