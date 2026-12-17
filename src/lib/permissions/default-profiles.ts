import type { Permission } from "./catalog";
import type { Scope } from "./check";

/**
 * Tipos de acesso padrão (criados pelo seed quando ainda não existem; ver sync-profiles.ts).
 * Estes valores valem para banco NOVO. Em produção o seed não regrava tipo de acesso que já existe, para não desfazer o
 * que o Dev marcou em "Tipos de acesso": mudou o padrão aqui? Avise o Dev para ajustar a permissão na tela.
 * O teste default-profiles.test.ts garante que o Administrador consegue conceder todos os outros (exceto Dev)
 * e que os perfis operacionais (Base, Franquia, Expedição) ficam só na sua parte (regra E9).
 */
/** Chave do tipo de acesso "Supervisor": base escolhida por ele fica exclusiva (E19). */
export const SUPERVISOR_KEY = "supervisor";

export type DefaultProfile = {
  key: string;
  name: string;
  description: string;
  scope: Scope;
  permissions: (Permission | "*")[];
};

export const DEFAULT_PROFILES: DefaultProfile[] = [
  {
    key: "dev",
    name: "Dev",
    description: "Controle total do portal, inclusive de módulos futuros.",
    scope: "GLOBAL",
    permissions: ["*"],
  },
  {
    key: "admin",
    name: "Administrador",
    description: "Administração geral: usuários, estrutura, estoque e operação.",
    scope: "GLOBAL",
    permissions: [
      "usuarios.ver", "usuarios.editar", "usuarios.excluir", "perfis.gerenciar", "suporte.ver_como", "estrutura.ver", "estrutura.editar", "bases.escolher", "auditoria.ver", "integracoes.gerenciar", "comunicados.enviar", "configuracoes.editar",
      "estoque.ver", "estoque.movimentar", "estoque.inventario", "ativos.ver", "ativos.operar", "ativos.excluir",
      "produtos.ver", "produtos.editar", "produtos.excluir", "produtos.precos", "produtos.precificar",
      "solicitacoes.criar", "solicitacoes.ver", "solicitacoes.aprovar", "solicitacoes.excluir", "solicitacoes.liberar",
      "expedicao.separar", "expedicao.enviar", "relatorios.ver", "franquias.ver", "franquias.estoque", "duvidas.responder",
    ],
  },
  {
    key: "gestor-regional",
    name: "Gestor regional",
    description: "Acompanha e aprova as solicitações das bases da sua regional.",
    scope: "REGIONAL",
    // produtos.precos: vê os valores (R$) nos relatórios (decisão do Diogo, 2026-11-13; igual ao protótipo).
    permissions: ["estrutura.ver", "produtos.ver", "produtos.precos", "solicitacoes.ver", "estoque.ver", "relatorios.ver"],
  },
  {
    key: "almoxarifado",
    name: "Almoxarifado",
    description: "Separa, envia e controla o estoque.",
    scope: "REGIONAL",
    permissions: ["produtos.ver", "solicitacoes.ver", "expedicao.separar", "expedicao.enviar", "estoque.ver", "estoque.movimentar", "estoque.inventario", "ativos.ver", "ativos.operar"],
  },
  {
    // Só a expedição: vê o que já foi separado e está aguardando envio, e confirma o envio (E9).
    // Sem solicitacoes.ver de propósito: a fila da expedição é liberada por expedicao.enviar.
    key: "expedicao",
    name: "Expedição",
    description: "Vê os pedidos separados aguardando envio e confirma o envio. Não acessa outras áreas.",
    scope: "REGIONAL",
    permissions: ["expedicao.enviar"],
  },
  {
    // F1 (pedido do Diogo, 2026-12-17): só o gerente que autorizou. O Administrador não tem, então só um Dev concede.
    key: "financeiro",
    name: "Gerente financeiro",
    description: "Só o financeiro dos insumos das franquias da regional dele (em teste).",
    scope: "REGIONAL",
    permissions: ["financeiro.gerenciar"],
  },
  {
    // Quem entra pelo Feishu fora de uma unidade (ex.: Gestão Integrada) cai aqui, sem acesso a nada,
    // até um administrador escolher o tipo de acesso certo (E11).
    key: "aguardando",
    name: "Aguardando liberação",
    description: "Entrou pelo Feishu e ainda não tem acesso. O administrador escolhe o tipo de acesso.",
    scope: "BASE",
    permissions: [],
  },
  {
    // RM (decisão do Diogo, 2026-11-24; separado do supervisor a pedido do Eduardo, 2026-11-25): ele mesmo escolhe
    // em "Minhas bases" as bases e franquias que acompanha; vê os relatórios e as solicitações delas e aprova os pedidos.
    // A escolha do RM não tira a base de ninguém: todas aparecem para ele.
    key: "rm",
    name: "RM",
    description: "Escolhe as próprias bases e franquias (todas aparecem), vê os relatórios delas e aprova os pedidos.",
    scope: "BASE",
    permissions: ["bases.escolher", "solicitacoes.ver", "relatorios.ver", "franquias.ver", "produtos.precos"],
  },
  {
    // Supervisor: igual ao RM, mas a base que um supervisor salva em "Minhas bases" some para os outros
    // supervisores (cada base tem um supervisor só). Ver `escolherMinhasBases`.
    key: SUPERVISOR_KEY,
    name: "Supervisor",
    description: "Escolhe as próprias bases e franquias (cada uma só com um supervisor), vê os relatórios delas e aprova os pedidos.",
    scope: "BASE",
    permissions: ["bases.escolher", "solicitacoes.ver", "relatorios.ver", "franquias.ver", "produtos.precos"],
  },
  {
    key: "base",
    name: "Base",
    description: "Só pede insumos para a própria base e acompanha o andamento (separado, na expedição, enviado).",
    scope: "BASE",
    // Sem a aba Produtos (decisão do Diogo, 2026-11-22): o catálogo tem itens que só a matriz tem.
    permissions: ["solicitacoes.criar", "solicitacoes.ver"],
  },
  {
    key: "franquia",
    name: "Franquia",
    description: "Solicita insumos e vê os valores.",
    scope: "BASE",
    // franquias.*: a franquia usa a aba Franquias (pedidos, lacres, estoque próprio e relatórios dela).
    permissions: ["produtos.precos", "solicitacoes.criar", "solicitacoes.ver", "franquias.ver", "franquias.estoque"],
  },
];
