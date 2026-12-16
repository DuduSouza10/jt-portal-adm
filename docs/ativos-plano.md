# Módulo de Ativos (Patrimônio) — plano técnico

Pedido do Diogo em 2026-12-10. Código em `src/modules/ativos`, telas em `/ativos`. Área: Diogo.

## Onde parou

**Publicado em 2026-12-13**, com o OK do Diogo (a branch `feature/ativos-piloto` foi juntada na `main`). As fotos vão para o
Supabase Storage do projeto "J&T Express" (`SUPABASE_URL` e `SUPABASE_SECRET_KEY` na Vercel, criadas pela integração
Supabase–Vercel). O envio para a tabela da matriz continua **só em simulação**: nada é gravado lá pelo sistema.

### Decisões do Diogo (valem sobre o resto deste documento)

- **Um pedido só:** insumo e ativo vão na mesma solicitação. Não existe solicitação de ativo separada.
- Na separação, cada ativo **exige** a plaqueta e a foto dela. Sem isso, não conclui.
- Quando a **expedição marca como enviado**, o ativo já muda para a base e o nome de quem pediu, e a mudança vai para o
  Feishu Base da matriz. Não espera o recebimento.
- SPN e MG. Franquia fica fora.
- A matriz já autorizou a edição da tabela, mas **nada é enviado até o Diogo aprovar os testes**.
- Supabase no plano Pro: as fotos cabem no armazenamento de arquivos.

### Pronto no código

- Migration `20261211090000_ativos` (tabelas, RLS, lista de descrições) e `Base.centroCusto`.
- Cadastro, lista e ficha com histórico; permissões `ativos.ver` e `ativos.operar`.
- Ativo no pedido, no detalhe, na guia e no cartão do Feishu; cancelar ativo na aprovação.
- Separação com plaqueta (câmera, leitor ou digitando) e foto; recusa baixa, sucata, manutenção, reservado e em trânsito;
  avisa se a descrição for diferente da pedida.
- Envio troca base e responsável; recebimento põe em operação; "Voltar etapa" desfaz tudo.
- `/ativos/sincronizacao`: mostra o que mudaria na matriz, em **simulação**. Ainda não existe código que envie.
- **Importar planilha de inventário** (`/ativos/importar`): o navegador lê os .xlsx do modelo "Preencher" (de qualquer tamanho),
  tira as fotos e lê o QR das etiquetas. A prévia mostra tudo antes de gravar. Plaqueta nova entra; a que já existe só recebe
  o que veio preenchido; a que está em outra base só muda se a pessoa marcar. Código em `planilha.ts` e `importacao-rules.ts`.
  Até **6 fotos** por linha (`MAX_FOTOS_IMPORTACAO`), para a linha repetida que juntou as fotos de outra (2026-12-15).
- **Descrições do inventário MG 2026** (pedido do Eduardo, 2026-12-15): migration `20261215140000_ativos_tipos_inventario_mg`
  acrescenta 20 descrições que vieram no inventário e não existiam (BALANÇA, IMPRESSORA TÉRMICA, LEITOR DE CÓDIGO, GAIOLA,
  MÁQUINA OPERACIONAL, EXTINTOR, PORTA-SACAS, PALETEIRA, TELEVISÃO, EQUIPAMENTO DE REDE, MOUSE, CHALEIRA ELÉTRICA, TELEFONE,
  RELÓGIO DE PONTO, EQUIPAMENTO DE CFTV, UTENSÍLIOS, CAFETEIRA, SANDUICHEIRA, FILTRO DE LINHA, OUTROS). Entram no cadastro, não
  em "Solicitar insumos" (`solicitavel = false`), igual às descrições da `20261212090000_ativos_importacao`.
- **Ativos sem plaqueta** (`/ativos/pendencias`): decisão do Diogo. O que veio sem plaqueta, fora do padrão de 10 caracteres,
  repetido ou com o QR diferente do digitado fica aqui, por base, com as fotos. "Cadastrar" já leva tudo preenchido. Subir a
  mesma planilha (mesmo nome) refaz a lista dela.
- **Ativos no Resumo mensal** (pedido do Diogo): slides "Ativos em números", "Ativos enviados no mês" (para qual base, o que foi e
  de onde saiu) e "Ativos por base" (por tipo, sem plaqueta e a conferir), mais um ponto de atenção e uma ideia sobre as
  plaquetas que faltam. Detalhes na S29 de `regras-de-negocio.md`.
- **Apagar ativo** (pedido do Diogo, 2026-12-13): botão na ficha, permissão `ativos.excluir`. Só para ativo que **nunca passou por
  pedido** (o histórico do envio precisa ficar); pede para digitar a plaqueta e apaga junto as fotos e o histórico. Fica na Auditoria.
  Em produção, os tipos de acesso que já existem não ganham permissão nova sozinhos: o Dev marca em Tipos de acesso.

### Falta

1. **O Diogo conferir na tela.** Os testes do Claude passaram (ver abaixo).
2. Foto: o código já grava no Supabase Storage, pasta privada `portal-ativos` (`src/lib/arquivos.ts`). **Antes de publicar:** criar a
   chave e cadastrar `SUPABASE_URL` e `SUPABASE_SECRET_KEY` na Vercel (Production). Sem elas, na produção a foto é recusada com
   aviso. Testado com um servidor de mentira; falta a primeira foto no Supabase de verdade.
3. Feishu: os nomes dos campos já são os reais (ver "Tabela da matriz"). Faltam o link da Base em si, o nosso aplicativo
   liberado nela e o código que envia. O campo de pessoa usa o ID do Feishu, não o nome; quem nunca entrou pelo Feishu
   aparece como pendência.
4. Carga inicial dos ativos e o centro de custo de cada base.
5. Decidir: o pedido de ativo segue o limite de um pedido por ciclo da base? Hoje segue, porque é o mesmo pedido.
6. Decidir: o almoxarifado pode separar um ativo que está em outra regional ou em uso em outra base? Hoje pode: a tela
   mostra onde ele está e com quem, mas não bloqueia.
7. Registrar as regras em `docs/regras-de-negocio.md`.

### Testado em 2026-12-10

- `src/modules/ativos/ativos.integration.test.ts` (16 testes): passo a passo completo, pedido só com ativo, cancelar ativo,
  plaqueta ou foto faltando, baixa/sucata/manutenção, plaqueta repetida, descrição diferente, dois pedidos disputando o
  mesmo ativo, voltar etapa a partir de cada ponto, alcance e foto.
- Com um ativo real (foto da etiqueta como imagem da câmera): o QR traz só a plaqueta, e a câmera leu no cadastro e na
  separação. Pedido de base de SPN atendido por MG (Transferir pedido), com a simulação batendo com o registro da matriz.
- Na tela, com banco local e os usuários do seed: cadastrar, pedir insumo + notebook, aprovar, separar, enviar, receber,
  voltar etapa e refazer. No computador e no celular.
- Importação: 3 planilhas reais (61 itens, 120 fotos) em menos de 1 minuto: 40 ativos novos e 21 pendências. Subir de novo não
  duplicou nada.
- Segundo ativo real, de ponta a ponta: pedido de uma base de SPN atendido por MG, e o registro da matriz alterado à mão pela
  página deles com o que a simulação mandava (CC, status e usuário).
- Corrigido nos testes: a janela "Seu pedido chegou?" não mostrava os ativos; a Expedição contava ativo como insumo; a
  página do pedido passava da largura do celular.

### Tabela da matriz (vista em 2026-12-10, só leitura)

A página "Ajuste Inventário de ativos" pesquisa pela plaqueta e **edita o registro** pelo botão Salvar. Serve para uma pessoa
conferir ou corrigir à mão; para o sistema gravar é preciso a API da Base.

| Nosso dado | Campo da matriz | Observação |
|---|---|---|
| Plaqueta | `Plaqueta 资产标签` | texto, é a chave da busca |
| Centro de custo da base | `CC` | opção de lista, no formato `NOME - código` |
| Situação | `Status Ativo 活動狀態` | EM OPERAÇÃO, ESTOQUE, OCIOSO, BAIXA POR VENDA / FURTO/ROUBO / MANUTENÇÃO |
| Responsável | `Usuario (Uso Proprio) 挂账人` | membro do Feishu |
| Descrição | `Descrição do bem 资产名称` | a lista deles é maior que a nossa; algumas com chinês (ex.: `MESA 操作台`) |
| Estado | `Estado de Conservação 自然保育狀況` | NOVO, BOM, REGULAR, SUCATA, EM MANUTENCÃO |
| Marca, modelo, série, IMEI, NF | `Marca 牌子`, `Modelo 型号`, `Nº de Série 序列号`, `IMEI (celulares) IMEI（手机）`, `N° da Nota Fiscal do ativo` | texto |
| Local | `Local de Utlizacão` | texto |
| Foto da plaqueta | `Foto da Placa de Patrimônio 遗产牌照照片` | anexo; hoje não enviamos |

`V_Filial`, `V_Descrição_CC`, `V_Cidade` e `V_Estado` são calculados a partir do `CC`: mudando o CC, a filial muda sozinha
(num dos testes ela continuou SR-MG com CC de SP: é o cadastro do CC na matriz, não dá para mudar por aqui).
**Plaqueta repetida existe de verdade na matriz:** o ativo real do teste tem dois registros, de bens diferentes. O envio precisa
achar exatamente um; com mais de um, usar a descrição do bem para decidir e, se ainda houver dúvida, parar e avisar uma pessoa.

A nossa lista de descrições (16) é menor que a deles: faltou, por exemplo, CONTROLADOR DE ACESSO. Completar com a lista da
matriz antes da carga inicial.

As listas têm opções erradas ou soltas (ex.: centros de custo dentro de "Status Ativo"): nunca criar opção nova, só usar as que existem.

### Continuar em outro computador

`git fetch`, `git switch feature/ativos-piloto`, `npm install`, o `.env` local (não está no GitHub), `npm run db:dev`,
`npx prisma migrate deploy`, `npm run db:seed` e `npm run dev`. Use sempre o banco local, nunca o de produção.

## O que já existe e será reaproveitado

| Precisa de | Já temos |
|---|---|
| Login e identificação | Login Feishu (`User.feishuOpenId`), bases e regionais do usuário |
| Escanear plaqueta | `CameraScanButton` (câmera) e campo que aceita leitor USB/Bluetooth |
| Avisos | Bot, fila `FeishuOutbox` com novas tentativas, sino |
| Histórico de quem fez o quê | `audit(..., tx)` e transações |
| Foto com arrastar, colar e remover | Tela de Expedição |
| Planilhas | `read-excel-file` e `write-excel-file` |
| Papel impresso e PDF | Impressão do navegador (etiqueta de envio e Resumo mensal) |

**Não existe hoje:** cargo do usuário, centro de custo da base, lugar para guardar milhares de fotos e agendador
confirmado em produção (o repositório não tem cron da Vercel).

## Tabelas novas

| Tabela | Para quê |
|---|---|
| `AtivoTipo` | Lista oficial de descrições (PDA, CPU, Notebook...), se pode ser solicitado, se exige IMEI |
| `AtivoTipoSinonimo` | "BIPE" → PDA, "GELADEIRA - PEQUENA" → Frigobar |
| `Ativo` | A ficha. `plaqueta` única; `codigoProvisorio` único; base, responsável, status, estado, local, marca, modelo, série, IMEI, NF, valor, aquisição, garantia, `epcRfid`, `feishuRecordId` |
| `AtivoFoto` | Ativo, plaqueta, fabricante ou anexo (NF, B.O., laudo); guarda o endereço do arquivo, não o arquivo |
| `AtivoMovimentacao` | Histórico que só recebe linhas novas: tipo, base e responsável antes e depois, quem, quando, motivo |
| `AtivoSolicitacao` e `AtivoSolicitacaoItem` | Pedido de ativo e qual plaqueta atendeu cada item |
| `AtivoTermo` | Cópia congelada dos dados do termo, com a versão do texto e quem aceitou, quando |
| `InventarioCampanha`, `InventarioBase`, `InventarioLeitura` | Campanha, situação de cada base e cada plaqueta lida |
| `FeishuSyncAtivo` | Fila da sincronização com o Feishu Base da matriz |

## Mudanças em tabelas existentes

- `Base`: `centroCusto` (ex.: `ABC 01 SP - 000000`), opcional.
- `Regional`: `feishuPatrimonioChatId`, opcional (grupo de Patrimônio).
- Nada muda em solicitação de insumo, estoque ou expedição. O pedido de ativo é **separado** porque cada item é uma peça
  única com plaqueta, não uma quantidade de estoque.

## Regras garantidas no servidor

- Plaqueta repetida é recusada pelo banco (índice único), não só pela tela.
- Base, responsável e status só mudam pela função de movimentação. A ficha não edita esses campos.
- Histórico sem edição nem exclusão. Ativo não é excluído: recebe baixa com motivo e anexo.
- Um ativo só entra em uma solicitação aberta por vez. Não separa ativo em baixa, sucata, manutenção ou trânsito.
- Data e hora do servidor.

## Fluxo principal

Pedido → aprovação → escaneia a plaqueta na separação → valida → **em trânsito** → a pessoa confirma → o ativo muda sozinho
para a base e o nome dela, **em operação**, com o termo aceito.

- Tipo diferente do pedido: alerta, e quem separa confirma com motivo.
- Configuração "transferir direto na separação" pula o trânsito. Começa desligada.
- Substituição: abre a devolução do ativo antigo, e o pedido só fecha quando ele for escaneado no retorno.
- **Aceite do termo:** o botão no Feishu abre a página do termo, com a pessoa já identificada, e ela confirma lá. Botão que
  confirma dentro do próprio cartão exige configurar eventos no app do bot; fica para depois.
- **Termo em PDF:** página própria que imprime ou salva em PDF, sempre a partir da cópia congelada.

## Telas

`/ativos` (painel e lista), `/ativos/novo`, `/ativos/[id]` (ficha, linha do tempo, etiqueta QR), `/ativos/escanear`,
`/ativos/solicitacoes` e `/nova`, `/ativos/separacao`, `/ativos/movimentar` (uma ou várias), `/ativos/inventario` e `/[id]`,
`/ativos/importar`, `/ativos/sincronizacao`, `/ativos/configuracoes` (tipos e sinônimos), `/ativos/termo/[id]`.

Rotas: `/api/ativos/fotos`, `/api/ativos/exportar`, `/api/ativos/importar`, `/api/ativos/leitura` (RFID, só preparada).
O resto usa server actions, como o projeto todo.

## Permissões

| Permissão | Quem recebe no início |
|---|---|
| `ativos.administrar` | Administrador (Dev já tem) |
| `ativos.operar` (cadastrar, movimentar, separar, inventariar) | Perfil novo: Patrimônio |
| `ativos.ver` (da própria base) | Base, RM, Supervisor |
| `ativos.solicitar` | Base, RM, Supervisor |
| `ativos.inventariar` (da própria base) | Base |

Qualquer pessoa vê os ativos no próprio nome e confirma o recebimento deles. Franquia fica fora. Em produção, os tipos de
acesso que já existem precisam ser marcados na tela (o seed não altera).

## Sincronização com o Feishu Base da matriz

- Toda movimentação grava uma linha em `FeishuSyncAtivo` **na mesma transação**. Se o Feishu cair, o sistema segue e envia
  depois, com novas tentativas e limite.
- Procura o registro pela plaqueta, guarda o `record_id`, atualiza só os campos mudados e cria se não existir. Nunca apaga.
- Mais de um registro com a mesma plaqueta: vira erro para uma pessoa decidir.
- Nomes dos campos (português e chinês) e opções de CC num arquivo só, conferidos com `GET .../fields`: opção que não existe
  vira erro na tela em vez de criar opção nova na Base da matriz.
- **Começa em modo simulação:** mostra o que mudaria sem escrever. Só liga depois da conferência.
- Cuidado: o `open_id` vale por aplicativo. O nosso vem do app do login; se a Base for acessada por outro app, o campo de
  membro precisa de `union_id` (`user_id_type=union_id`).
- Sentido inverso (opcional): só aponta divergência, nunca sobrescreve sozinho.

## Etapas (um ou mais PRs cada, sem mexer nos insumos)

1. **Cadastro:** tabelas, tipos e sinônimos, lista, ficha, escanear, fotos, etiqueta QR, ativo sem plaqueta, carga inicial por planilha.
2. **Solicitação ponta a ponta:** pedido, aprovação, separação escaneando, trânsito, recebimento, termo, avisos, substituição.
3. **Sincronização com o Feishu Base:** simulação, fila, tela de situação, carga inicial.
4. **Movimentações:** lote, responsável, empréstimo, manutenção, baixa com anexo, alçadas.
5. **Inventário:** campanha, contagem no celular, conciliação, cobrança, importador do Excel com fotos.
6. **Painel e relatórios:** gráficos, exportações, slide de ativos no Resumo mensal.
7. **Extras:** offline, garantia, depreciação, desligamento, RFID, leitura de plaqueta por foto.

Cada etapa sai com testes dos fluxos dela e a regra registrada em `docs/regras-de-negocio.md`. O README do módulo nasce na 1.

## Riscos

| Risco | Como tratar |
|---|---|
| **Espaço das fotos.** São milhares de ativos com até 3 fotos cada, ou seja, alguns GB | Guardar em armazenamento de arquivos (Supabase Storage, pasta privada), nunca no banco. Plano pago confirmado pelo Diogo |
| **Agendador.** Sem ele, uma sincronização que falhou só tenta de novo no próximo uso do sistema | Confirmar se existe em produção e configurar antes da etapa 3 |
| **Base da matriz.** Um erro de mapeamento alteraria dados de outra equipe | Simulação, teste com poucos ativos e autorização da matriz |
| **Dados atuais sujos** (plaqueta repetida, "NÃO TEM") | O importador mostra os problemas antes de gravar |
