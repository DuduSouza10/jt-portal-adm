import {
  BarChart3,
  Boxes,
  ClipboardList,
  History,
  Images,
  Inbox,
  Laptop,
  LayoutDashboard,
  LayoutGrid,
  MessageSquareWarning,
  Network,
  Package,
  PackageCheck,
  Presentation,
  Send,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Truck,
  Wallet,
  Users,
  type LucideIcon,
} from "lucide-react";

/** Ícone de cada área do menu (pela rota). Área nova sem ícone usa o genérico. */
const ICONS: Record<string, LucideIcon> = {
  "/": LayoutDashboard,
  "/solicitacoes/nova": ShoppingCart,
  "/solicitacoes": ClipboardList,
  "/separacao": PackageCheck,
  "/expedicao": Truck,
  "/produtos": Package,
  "/estoque": Boxes,
  "/ativos": Laptop,
  "/relatorios": BarChart3,
  "/financeiro": Wallet,
  "/relatorios/resumo": Presentation,
  "/admin/configuracoes": Settings,
  "/admin/usuarios": Users,
  "/admin/perfis": ShieldCheck,
  "/admin/estrutura": Network,
  "/reclamacoes": MessageSquareWarning,
  "/admin/reclamacoes": Inbox,
  "/admin/fotos-envios": Images,
  "/admin/auditoria": History,
  "/admin/feishu": Send,
};

export function NavIcon({ href, className }: { href: string; className?: string }) {
  const Icon = ICONS[href] ?? LayoutGrid;
  return <Icon className={className} aria-hidden />;
}
