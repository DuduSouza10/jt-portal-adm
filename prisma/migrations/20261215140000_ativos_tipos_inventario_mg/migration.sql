-- Descrições do inventário patrimonial MG 2026 que ainda não existiam. Entram no cadastro, mas não em "Solicitar insumos".
INSERT INTO "AtivoTipo" ("id", "nome", "solicitavel") VALUES
  ('tipo_balanca', 'BALANÇA', false), ('tipo_impressoratermica', 'IMPRESSORA TÉRMICA', false),
  ('tipo_leitor', 'LEITOR DE CÓDIGO', false), ('tipo_gaiola', 'GAIOLA', false),
  ('tipo_maquina', 'MÁQUINA OPERACIONAL', false), ('tipo_extintor', 'EXTINTOR', false),
  ('tipo_portasacas', 'PORTA-SACAS', false), ('tipo_paleteira', 'PALETEIRA', false),
  ('tipo_televisao', 'TELEVISÃO', false), ('tipo_rede', 'EQUIPAMENTO DE REDE', false),
  ('tipo_mouse', 'MOUSE', false), ('tipo_chaleira', 'CHALEIRA ELÉTRICA', false),
  ('tipo_telefone', 'TELEFONE', false), ('tipo_ponto', 'RELÓGIO DE PONTO', false),
  ('tipo_cftv', 'EQUIPAMENTO DE CFTV', false), ('tipo_utensilios', 'UTENSÍLIOS', false),
  ('tipo_cafeteira', 'CAFETEIRA', false), ('tipo_sanduicheira', 'SANDUICHEIRA', false),
  ('tipo_filtrolinha', 'FILTRO DE LINHA', false), ('tipo_outros', 'OUTROS', false)
ON CONFLICT DO NOTHING;
