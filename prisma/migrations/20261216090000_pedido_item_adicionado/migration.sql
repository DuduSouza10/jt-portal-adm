-- S33: quem fez o pedido adiciona itens enquanto ele aguarda aprovação; o histórico mostra "Item adicionado".
ALTER TYPE "SolicitacaoEventoTipo" ADD VALUE IF NOT EXISTS 'ITEM_ADICIONADO';
