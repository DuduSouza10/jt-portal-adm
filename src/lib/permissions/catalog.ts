/**
 * Catálogo de permissões do portal — fonte única da verdade.
 *
 * Cada módulo declara aqui suas permissões (página e ação). A tela de perfis lista este catálogo,
 * e o código checa com `can(user, "chave")` / `requirePermission("chave")`.
 *
 * Convenção de chave: "<modulo>.<acao>" em minúsculas, sem acento.
 * Para adicionar uma permissão: inclua aqui, use no código e, se for padrão de algum perfil,
 * atualize prisma/seed.ts. Ver docs/arquitetura.md → "Permissões".
 */

export type PermissionDef = { key: string; label: string; description?: string };
export type PermissionGroup = { module: string; label: string; owner: string; permissions: PermissionDef[] };

export const PERMISSION_GROUPS = [
  // --------------------------------------------------------------- Núcleo (Diogo)
  {
    module: "usuarios",
    label: "Usuários e acessos",
    owner: "núcleo",
    permissions: [
      { key: "usuarios.ver", label: "Ver usuários" },
      { key: "usuarios.editar", label: "Criar e editar usuários", description: "Inclui redefinir senha e desativar." },
      { key: "usuarios.excluir", label: "Excluir usuários", description: "Apaga de vez quem não tem histórico." },
      { key: "perfis.gerenciar", label: "Gerenciar tipos de acesso", description: "Criar perfis e mudar permissões." },
      { key: "suporte.ver_como", label: "Modo suporte: ver o sistema como a pessoa", description: "Só com a pessoa liberando, por 30 minutos e sem alterar nada. Só Admin e Dev." },
    ],
  },
  {
    module: "estrutura",
    label: "Regionais e bases",
    owner: "núcleo",
    permissions: [
      { key: "estrutura.ver", label: "Ver regionais e bases" },
      { key: "estrutura.editar", label: "Criar e editar regionais e bases" },
      { key: "bases.escolher", label: "Escolher as próprias bases e franquias", description: "RM/supervisor marca em \"Minhas bases\" quais bases e franquias acompanha." },
    ],
  },
  {
    module: "auditoria",
    label: "Auditoria",
    owner: "núcleo",
    permissions: [{ key: "auditoria.ver", label: "Ver o histórico de alterações" }],
  },
  {
    module: "integracoes",
    label: "Integrações",
    owner: "núcleo",
    permissions: [
      { key: "integracoes.gerenciar", label: "Feishu: ver mensagens, testar e reenviar", description: "Página Administração → Feishu." },
    ],
  },
  {
    module: "comunicados",
    label: "Comunicados",
    owner: "núcleo",
    permissions: [
      { key: "comunicados.enviar", label: "Enviar comunicado pelo bot do Feishu", description: "Página Administração → Comunicados: vai para os grupos das bases e no privado. Só Admin e Dev." },
    ],
  },
  {
    module: "configuracoes",
    label: "Configurações",
    owner: "núcleo",
    permissions: [
      { key: "configuracoes.editar", label: "Editar prazos de SLA e horário comercial", description: "Página Administração → Configurações." },
    ],
  },

  // --------------------------------------------------------------- Estoque (Diogo)
  {
    module: "estoque",
    label: "Estoque",
    owner: "Diogo",
    permissions: [
      { key: "estoque.ver", label: "Ver saldos e movimentações" },
      { key: "estoque.movimentar", label: "Lançar entradas, saídas e ajustes" },
      { key: "estoque.inventario", label: "Fazer inventário" },
    ],
  },

  {
    module: "ativos",
    label: "Ativos (patrimônio)",
    owner: "Diogo",
    permissions: [
      { key: "ativos.ver", label: "Ver ativos", description: "Dentro do alcance do perfil." },
      { key: "ativos.operar", label: "Cadastrar ativos" },
      { key: "ativos.excluir", label: "Apagar ativos", description: "Apaga de vez o ativo cadastrado por engano que nunca passou por pedido." },
    ],
  },

  // --------------------------------------------------------------- Operação (Eduardo)
  {
    module: "produtos",
    label: "Produtos (catálogo de insumos)",
    owner: "Eduardo",
    permissions: [
      { key: "produtos.ver", label: "Ver catálogo" },
      { key: "produtos.editar", label: "Criar e editar produtos" },
      { key: "produtos.excluir", label: "Excluir produtos", description: "Apaga de vez o produto que nunca teve pedido, estoque nem preço." },
      { key: "produtos.precos", label: "Ver valores (R$)" },
      { key: "produtos.precificar", label: "Alterar o preço dos produtos (precificação)" },
    ],
  },
  {
    module: "solicitacoes",
    label: "Solicitações",
    owner: "Eduardo",
    permissions: [
      { key: "solicitacoes.criar", label: "Solicitar insumos", description: "Para as bases do usuário." },
      { key: "solicitacoes.ver", label: "Ver solicitações", description: "Dentro do alcance do perfil." },
      { key: "solicitacoes.aprovar", label: "Aprovar, recusar e editar itens" },
      { key: "solicitacoes.excluir", label: "Excluir solicitações" },
      { key: "solicitacoes.liberar", label: "Liberar o ciclo e produtos bloqueados", description: "Tela Solicitações → Ciclos e bloqueios." },
    ],
  },
  {
    module: "expedicao",
    label: "Separação e expedição",
    owner: "Eduardo",
    permissions: [
      { key: "expedicao.separar", label: "Separar pedidos" },
      { key: "expedicao.enviar", label: "Confirmar envio e rastreio" },
    ],
  },
  {
    module: "relatorios",
    label: "Relatórios",
    owner: "Eduardo",
    permissions: [{ key: "relatorios.ver", label: "Ver e exportar relatórios" }],
  },
  {
    module: "franquias",
    label: "Franquias",
    owner: "núcleo",
    permissions: [
      { key: "franquias.ver", label: "Ver a aba Franquias", description: "Pedidos, estoque e relatórios das franquias do seu alcance." },
      { key: "franquias.estoque", label: "Registrar uso no estoque da franquia" },
    ],
  },
  {
    module: "financeiro",
    label: "Financeiro das franquias",
    owner: "Diogo",
    permissions: [{ key: "financeiro.gerenciar", label: "Financeiro das franquias (em teste, só SPN)", description: "Preços, aprovação, extrato e fechamento dos insumos das franquias. Só o gerente e o Dev." }],
  },
  {
    module: "duvidas",
    label: "Dúvidas",
    owner: "núcleo",
    permissions: [{ key: "duvidas.responder", label: "Receber e responder as dúvidas", description: "Recebe no sino e no Feishu as dúvidas do balão de ajuda." }],
  },
] as const satisfies readonly PermissionGroup[];

type Groups = typeof PERMISSION_GROUPS;
export type Permission = Groups[number]["permissions"][number]["key"];

/** Curinga: o perfil tem todas as permissões (perfil Dev). */
export const ALL = "*";

export const ALL_PERMISSIONS: Permission[] = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key));

const KNOWN = new Set<string>([...ALL_PERMISSIONS, ALL]);

/** Remove chaves desconhecidas (ex.: permissão que foi apagada do catálogo). */
export function sanitizePermissions(keys: readonly string[]): string[] {
  return [...new Set(keys.filter((k) => KNOWN.has(k)))];
}
