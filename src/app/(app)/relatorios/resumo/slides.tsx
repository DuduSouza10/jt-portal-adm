import { Lightbulb, TriangleAlert } from "lucide-react";
import type { Translator } from "@/i18n/translate";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { formatNumber } from "@/modules/solicitacoes/rules";
import type { Assunto } from "@/modules/reclamacoes/rules";
import type { ResumoMensal } from "@/modules/relatorios/resumo";
import { nomeProduto, paginas, variacao } from "@/modules/relatorios/resumo-rules";
import { STAGES } from "@/modules/relatorios/sla";

/** Slides do resumo mensal (S29). Tamanho fixo de 1280 × 720, sempre no tema escuro: é o que vai para o telão e o PDF. */

const FAIXA = { background: "linear-gradient(100deg,#e60012 0 72%,#b5000e 72%)" };

function Slide({ titulo, sigla, rodape, children }: { titulo: string; sigla: string | null; rodape: string; children: React.ReactNode }) {
  return (
    <section className="dark flex h-full w-full flex-col bg-background text-foreground">
      <header className="flex h-[84px] shrink-0 items-center gap-7 px-12 text-white" style={FAIXA}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-jt-express.svg" alt="J&T Express" className="h-10 brightness-0 invert" />
        <h2 className="text-[32px] font-extrabold">
          {titulo}
          {sigla && ` · ${sigla}`}
        </h2>
      </header>
      <div className="min-h-0 flex-1 px-12 pt-6">{children}</div>
      <footer className="shrink-0 px-12 pt-2 pb-3 text-sm text-muted-foreground">{rodape}</footer>
    </section>
  );
}

const Sub = ({ children }: { children: React.ReactNode }) => <p className="pb-4 text-xl text-muted-foreground">{children}</p>;
const Caixa = ({ titulo, className, children }: { titulo?: string; className?: string; children: React.ReactNode }) => (
  <div className={cn("rounded-2xl border bg-card px-6 pt-6 pb-5", className)}>
    {titulo && <h3 className="pb-3 text-xl font-bold">{titulo}</h3>}
    {children}
  </div>
);
const Kpi = ({ valor, rotulo, detalhe, pequeno }: { valor: string; rotulo: string; detalhe?: string; pequeno?: boolean }) => (
  <Caixa>
    <p className={cn("flex h-[52px] items-end font-extrabold whitespace-nowrap", pequeno ? "text-[38px]" : "text-[52px]", "leading-none")}>{valor}</p>
    <p className="pt-2.5 text-xl">{rotulo}</p>
    {detalhe && <p className="pt-1 text-base text-muted-foreground">{detalhe}</p>}
  </Caixa>
);
const Nota = ({ children }: { children: React.ReactNode }) => <p className="mt-4 rounded-r-xl border-l-4 border-warning bg-warning/10 px-5 py-3 text-lg leading-snug">{children}</p>;

type Barra = { rotulo: string; valor: number; texto: string; apagada?: boolean };
/** Barras horizontais com o número ao lado: a leitura não depende da cor. */
function Barras({ itens, rotulo = 190, texto = 130, altura = 34 }: { itens: Barra[]; rotulo?: number; texto?: number; altura?: number }) {
  const max = Math.max(...itens.map((i) => i.valor), 1e-9);
  return (
    <ul>
      {itens.map((i) => (
        <li key={i.rotulo} className="grid items-center gap-4 text-lg" style={{ gridTemplateColumns: `${rotulo}px 1fr ${texto}px`, height: altura }}>
          <span className="truncate">{i.rotulo}</span>
          <span className="h-5">
            <span className={cn("block h-full rounded-r", i.apagada ? "bg-muted-foreground/60" : "bg-primary")} style={{ width: `${(100 * i.valor) / max}%`, minWidth: i.valor ? 2 : 0 }} />
          </span>
          <span className="text-right font-semibold whitespace-nowrap tabular-nums">{i.texto}</span>
        </li>
      ))}
    </ul>
  );
}

const th = "px-2 pb-2 text-right align-bottom text-sm font-semibold text-muted-foreground";
const td = "border-t px-2 text-right tabular-nums";

export function montarSlides({ t, r, onde, sigla, mesNome, now }: { t: Translator; r: ResumoMensal; onde: string; sigla: string | null; mesNome: string; now: Date }) {
  const nf = new Intl.NumberFormat(t.locale, { maximumFractionDigits: 1 });
  const money = new Intl.NumberFormat(t.locale, { style: "currency", currency: "BRL" });
  const pct = (v: number, de: number) => (de ? `${Math.round((100 * v) / de)}%` : "—");
  const nomeMes = (k: string) => new Date(`${k}-15T12:00:00Z`).toLocaleDateString(t.locale, { month: "long" });
  const dias = (v: number | null) => (v == null ? "—" : v < 1 ? `${nf.format(v * 24)} h` : t("resumo.nDias", { n: nf.format(v) }));
  const diaMes = (k: string) => new Date(`${k}T12:00:00Z`).toLocaleDateString(t.locale, { day: "2-digit", month: "2-digit" });
  const p = r.pedidos;
  const a = r.antes;
  const c = r.consumo;
  const base = { sigla, rodape: `Supply Dock · ${mesNome} · ${t("resumo.dadosDe", { data: fmtDateTime(now, t.locale) })}` };
  const comparado = (atual: number, antes: number) => {
    const v = variacao(atual, antes);
    return v == null ? undefined : t("resumo.contraMes", { v: `${v > 0 ? "+" : ""}${Math.round(v)}%`, mes: nomeMes(r.mesAnterior) });
  };
  const semDados = <p className="text-xl text-muted-foreground">{t("resumo.semDados")}</p>;
  const slides: React.ReactNode[] = [];

  // Capa
  slides.push(
    <section key="capa" className="flex h-full w-full flex-col justify-center px-24 text-white" style={FAIXA}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-jt-express.svg" alt="J&T Express" className="h-[74px] self-start brightness-0 invert" />
      <h1 className="pt-12 text-[62px] leading-tight font-extrabold">{t(r.ativos ? "resumo.capaAtivos" : "resumo.capa")}</h1>
      <p className="text-[40px] font-semibold">{onde}</p>
      <p className="pt-5 text-[28px] first-letter:uppercase">
        {mesNome}
        {r.atual && ` · ${t("resumo.ate", { data: fmtDate(now, t.locale) })}`}
      </p>
    </section>,
  );

  // O mês em números
  slides.push(
    <Slide key="numeros" {...base} titulo={t("resumo.numeros.titulo")}>
      <div className="grid grid-cols-3 gap-5">
        <Kpi valor={nf.format(p.validos)} rotulo={t("resumo.numeros.pedidos")} detalhe={comparado(p.validos, a.validos) ?? t("resumo.numeros.criados", { n: p.criados })} />
        <Kpi valor={nf.format(p.bases)} rotulo={t("resumo.numeros.bases")} detalhe={t("resumo.numeros.deBases", { n: r.basesAtivas })} />
        <Kpi valor={nf.format(r.usuarios)} rotulo={t("resumo.numeros.usuarios")} detalhe={t("resumo.numeros.usuariosDica")} />
        {r.verValores ? (
          <Kpi valor={money.format(c.total)} rotulo={t("resumo.numeros.consumo")} detalhe={comparado(c.total, c.porMes.at(-2)?.valor ?? 0) ?? t("resumo.numeros.consumoDica")} pequeno />
        ) : (
          <Kpi valor={nf.format(r.entregas.confirmados)} rotulo={t("resumo.entregas.confirmados")} />
        )}
        <Kpi valor={nf.format(c.produtos.length)} rotulo={t("resumo.numeros.produtos")} detalhe={t("resumo.numeros.produtosDica")} />
        <Kpi valor={pct(p.separados, p.validos)} rotulo={t("resumo.numeros.separados")} detalhe={t("resumo.numeros.deTotal", { n: p.separados, total: p.validos })} />
      </div>
      {r.atual && <Nota>{t("resumo.numeros.parcial", { data: fmtDate(now, t.locale) })}</Nota>}
    </Slide>,
  );

  // Pedidos
  slides.push(
    <Slide key="pedidos" {...base} titulo={t("resumo.pedidos.titulo")}>
      <div className="grid grid-cols-[1.2fr_1fr] gap-5">
        <Caixa titulo={t("resumo.pedidos.semana")}>
          <Barras itens={p.porSemana.filter((s) => !s.futura).map((s) => ({ rotulo: `${diaMes(s.de)} – ${diaMes(s.ate)}`, valor: s.n, texto: nf.format(s.n) }))} texto={50} altura={42} />
        </Caixa>
        <Caixa titulo={t("resumo.pedidos.quemPediu")}>
          <Barras
            itens={[
              { rotulo: t("resumo.pedidos.proprias"), valor: p.validos - p.deFranquia, texto: `${p.validos - p.deFranquia} (${pct(p.validos - p.deFranquia, p.validos)})` },
              { rotulo: t("resumo.pedidos.franquias"), valor: p.deFranquia, texto: `${p.deFranquia} (${pct(p.deFranquia, p.validos)})`, apagada: true },
            ]}
            rotulo={140}
            texto={95}
            altura={42}
          />
        </Caixa>
      </div>
      <div className="grid grid-cols-4 gap-5 pt-5">
        <Kpi valor={nf.format(p.criados)} rotulo={t("resumo.pedidos.criados")} />
        <Kpi valor={nf.format(p.urgentes)} rotulo={t("resumo.pedidos.urgentes")} detalhe={t("resumo.pedidos.dosValidos", { p: pct(p.urgentes, p.validos) })} />
        <Kpi valor={nf.format(p.cancelados)} rotulo={t("resumo.pedidos.cancelados")} detalhe={t("resumo.pedidos.dosCriados", { p: pct(p.cancelados, p.criados) })} />
        <Kpi valor={nf.format(p.recusados)} rotulo={t("resumo.pedidos.recusados")} detalhe={t("resumo.pedidos.dosCriados", { p: pct(p.recusados, p.criados) })} />
      </div>
    </Slide>,
  );

  // Andamento
  const etapas: [string, number][] = [
    [t("resumo.andamento.validos"), p.validos],
    [t("resumo.andamento.aprovados"), p.aprovados],
    [t("resumo.andamento.separados"), p.separados],
    [t("resumo.andamento.enviados"), p.enviados],
    [t("resumo.andamento.recebidos"), p.recebidos],
  ];
  slides.push(
    <Slide key="andamento" {...base} titulo={t("resumo.andamento.titulo")}>
      <Sub>{t("resumo.andamento.sub", { n: p.validos })}</Sub>
      <Caixa>
        <Barras itens={etapas.map(([rotulo, v]) => ({ rotulo, valor: v, texto: `${nf.format(v)} (${pct(v, p.validos)})` }))} rotulo={280} altura={58} />
      </Caixa>
      <Nota>{t("resumo.andamento.nota")}</Nota>
    </Slide>,
  );

  // Agilidade
  slides.push(
    <Slide key="agilidade" {...base} titulo={t("resumo.agilidade.titulo")}>
      <Sub>{t("resumo.agilidade.sub")}</Sub>
      <div className="grid grid-cols-2 gap-5">
        {STAGES.map((e) => {
          const x = p.etapas[e];
          const y = a.etapas[e];
          const v = x.avgHours != null && y.avgHours ? Math.round(((x.avgHours - y.avgHours) / y.avgHours) * 100) : null;
          const val = (n: number | null) => (n == null ? "—" : e === "entrega" ? dias(n / 24) : `${nf.format(n)} h`);
          return (
            <Caixa key={e} titulo={t(`resumo.agilidade.${e}`)}>
              {x.avgHours == null && y.avgHours == null ? (
                semDados
              ) : (
                <>
                  <Barras
                    itens={[
                      { rotulo: nomeMes(r.mesAnterior), valor: y.avgHours ?? 0, texto: val(y.avgHours), apagada: true },
                      { rotulo: nomeMes(r.key), valor: x.avgHours ?? 0, texto: val(x.avgHours) },
                    ]}
                    rotulo={120}
                    texto={100}
                  />
                  <p className="pt-3 text-base text-muted-foreground">
                    {v != null && (
                      <strong className={v <= 0 ? "text-success" : "text-warning"}>{t(v < 0 ? "resumo.agilidade.menos" : v > 0 ? "resumo.agilidade.maisTempo" : "resumo.agilidade.igual", { n: Math.abs(v) })} · </strong>
                    )}
                    {x.okPct != null && `${t("resumo.agilidade.prazo", { p: `${Math.round(x.okPct)}%` })} · `}
                    {t("resumo.agilidade.concluidos", { n: x.done })}
                  </p>
                </>
              )}
            </Caixa>
          );
        })}
      </div>
    </Slide>,
  );

  // Consumo em R$
  if (r.verValores) {
    const top = c.bases.filter((b) => b.valor > 0);
    const resto = top.slice(11);
    const restoValor = resto.reduce((s, b) => s + b.valor, 0);
    slides.push(
      <Slide key="valor" {...base} titulo={t("resumo.valor.titulo")}>
        <Sub>{t("resumo.valor.sub")}</Sub>
        {top.length ? (
          <Caixa>
            <Barras
              itens={[
                ...top.slice(0, 11).map((b) => ({ rotulo: b.base, valor: b.valor, texto: `${money.format(b.valor)} (${pct(b.valor, c.total)})` })),
                ...(resto.length ? [{ rotulo: t("resumo.valor.outras", { n: resto.length }), valor: restoValor, texto: `${money.format(restoValor)} (${pct(restoValor, c.total)})`, apagada: true }] : []),
              ]}
              texto={200}
              altura={32}
            />
          </Caixa>
        ) : (
          semDados
        )}
        {c.semCusto > 0 && <Nota>{t("resumo.valor.semCusto", { n: c.semCusto })}</Nota>}
      </Slide>,
    );
    const porValor = [...c.produtos].filter((x) => x.valor > 0).sort((x, y) => y.valor - x.valor).slice(0, 6);
    slides.push(
      <Slide key="evolucao" {...base} titulo={t("resumo.evolucao.titulo")}>
        <div className="grid grid-cols-2 gap-5">
          <Caixa titulo={t("resumo.evolucao.meses")}>
            <Barras itens={c.porMes.map((m) => ({ rotulo: nomeMes(m.mes), valor: m.valor, texto: money.format(m.valor), apagada: m.mes !== r.key }))} rotulo={110} altura={44} />
          </Caixa>
          <Caixa titulo={t("resumo.evolucao.produtos")}>
            {porValor.length ? <Barras itens={porValor.map((x) => ({ rotulo: nomeProduto(x.name, t.locale), valor: x.valor, texto: money.format(x.valor) }))} rotulo={265} texto={115} altura={44} /> : semDados}
          </Caixa>
        </div>
        <div className="grid grid-cols-2 gap-5 pt-5">
          <Kpi valor={c.bases.length ? money.format(c.total / c.bases.length) : "—"} rotulo={t("resumo.evolucao.mediaBase")} detalhe={t("resumo.evolucao.mediaBaseDica", { n: c.bases.length })} pequeno />
          <Kpi valor={money.format(r.estoque.valor)} rotulo={t("resumo.evolucao.estoque")} detalhe={t("resumo.evolucao.estoqueDica", { n: r.estoque.produtos, s: r.estoque.semCusto })} pequeno />
        </div>
      </Slide>,
    );
  }

  // Insumos mais consumidos
  slides.push(
    <Slide key="insumos" {...base} titulo={t("resumo.insumos.titulo")}>
      <Sub>{t("resumo.insumos.sub")}</Sub>
      {c.produtos.length ? (
        <Caixa className="py-4">
          <table className="w-full text-[17px]">
            <thead>
              <tr>
                <th className={cn(th, "text-left")}>{t("resumo.insumos.insumo")}</th>
                <th className={th}>{t("resumo.insumos.bases")}</th>
                <th className={th}>{t("resumo.insumos.pedido")}</th>
                <th className={th}>{t("resumo.insumos.consumido")}</th>
                <th className={th}>{t("resumo.insumos.atendido")}</th>
                {r.verValores && <th className={th}>{t("resumo.insumos.valor")}</th>}
              </tr>
            </thead>
            <tbody>
              {c.produtos.slice(0, 14).map((x) => (
                <tr key={x.code} className="h-[31px]">
                  <td className={cn(td, "text-left font-semibold")}>{nomeProduto(x.name, t.locale)}</td>
                  <td className={td}>{x.bases}</td>
                  <td className={td}>{`${nf.format(x.pedido)} ${x.unit}`}</td>
                  <td className={cn(td, "font-semibold")}>{`${nf.format(x.separado)} ${x.unit}`}</td>
                  <td className={td}>{pct(x.separado, x.pedido)}</td>
                  {r.verValores && <td className={cn(td, x.semCusto && !x.valor && "text-muted-foreground")}>{x.semCusto && !x.valor ? t("resumo.insumos.semCusto") : money.format(x.valor)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Caixa>
      ) : (
        semDados
      )}
    </Slide>,
  );

  // Consumo por base, em quantas páginas precisar
  const tab = c.tabela;
  const pags = paginas(tab.linhas, 13);
  if (!pags.length && tab.franquias) pags.push([]);
  pags.forEach((linhas, i) => {
    const ultima = i === pags.length - 1;
    const corpo = [
      ...linhas,
      ...(ultima && tab.franquias ? [{ base: t("resumo.porBase.franquias", { n: tab.franquias.n }), ...tab.franquias }] : []),
      ...(ultima ? [{ base: t("resumo.porBase.total"), ...tab.total }] : []),
    ];
    slides.push(
      <Slide key={`base-${i}`} {...base} titulo={`${t("resumo.porBase.titulo")}${pags.length > 1 ? ` (${i + 1}/${pags.length})` : ""}`}>
        <Sub>{t("resumo.porBase.sub")}</Sub>
        <Caixa className="py-4">
          <table className="w-full table-fixed text-base">
            <thead>
              <tr>
                <th className={cn(th, "w-[150px] text-left")}>{t("resumo.porBase.base")}</th>
                {tab.colunas.map((x) => (
                  <th key={x.code} className={cn(th, "text-[13px] leading-tight")}>
                    {nomeProduto(x.name, t.locale)} <span className="font-normal">({x.unit})</span>
                  </th>
                ))}
                <th className={cn(th, "w-[70px] text-[13px] leading-tight")}>{t("resumo.porBase.outros")}</th>
                {r.verValores && <th className={cn(th, "w-[128px]")}>{t("resumo.insumos.valor")}</th>}
              </tr>
            </thead>
            <tbody>
              {corpo.map((l, j) => (
                <tr key={l.base} className={cn("h-7", ultima && j === corpo.length - 1 && "font-bold")}>
                  <td className={cn(td, "truncate text-left font-semibold")}>{l.base}</td>
                  {l.qtds.map((q, k) => (
                    <td key={tab.colunas[k].code} className={cn(td, !q && "text-muted-foreground/50")}>
                      {q ? nf.format(q) : "·"}
                    </td>
                  ))}
                  <td className={cn(td, !l.outros && "text-muted-foreground/50")}>{l.outros || "·"}</td>
                  {r.verValores && <td className={cn(td, "whitespace-nowrap")}>{l.valor ? money.format(l.valor) : "—"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Caixa>
      </Slide>,
    );
  });

  // Envios e recebimentos
  const e = r.entregas;
  slides.push(
    <Slide key="entregas" {...base} titulo={t("resumo.entregas.titulo")}>
      <div className="grid grid-cols-4 gap-5">
        <Kpi valor={nf.format(e.enviados)} rotulo={t("resumo.entregas.enviados")} />
        <Kpi valor={nf.format(e.confirmados)} rotulo={t("resumo.entregas.confirmados")} detalhe={t("resumo.entregas.dosEnviados", { p: pct(e.confirmados, e.enviados) })} />
        <Kpi valor={dias(e.diasAteEnvio)} rotulo={t("resumo.entregas.ateEnvio")} pequeno />
        <Kpi valor={dias(e.diasAteReceber)} rotulo={t("resumo.entregas.ateReceber")} pequeno />
      </div>
      {r.atual && (
        <div className="grid grid-cols-[320px_1fr] gap-5 pt-5">
          <div className="space-y-5">
            <Kpi valor={nf.format(r.fila.n)} rotulo={t("resumo.entregas.fila")} detalhe={t("resumo.entregas.agora")} />
            <Kpi valor={nf.format(r.aConfirmar)} rotulo={t("resumo.entregas.aConfirmar")} detalhe={t("resumo.entregas.agora")} />
          </div>
          <Caixa titulo={t("resumo.entregas.antigos")}>
            {r.fila.antigos.length ? (
              <Barras itens={r.fila.antigos.map((f) => ({ rotulo: `${formatNumber(f.number)} · ${f.base}`, valor: f.dias, texto: t("resumo.nDias", { n: f.dias }) }))} rotulo={290} texto={90} altura={42} />
            ) : (
              <p className="text-lg text-muted-foreground">{t("resumo.entregas.semFila")}</p>
            )}
          </Caixa>
        </div>
      )}
    </Slide>,
  );

  // Insumos em falta: é a situação de agora, só entra no mês atual
  if (r.atual && r.estoque.emFalta.length)
    slides.push(
      <Slide key="falta" {...base} titulo={t("resumo.falta.titulo")}>
        <Sub>{t("resumo.falta.sub", { n: r.estoque.emFalta.length })}</Sub>
        <Caixa className="py-4">
          <table className="w-full text-lg">
            <thead>
              <tr>
                <th className={cn(th, "text-left")}>{t("resumo.insumos.insumo")}</th>
                <th className={th}>{t("resumo.falta.fisico")}</th>
                <th className={th}>{t("resumo.falta.reservado")}</th>
                <th className={th}>{t("resumo.falta.falta")}</th>
              </tr>
            </thead>
            <tbody>
              {r.estoque.emFalta.slice(0, 12).map((x) => (
                <tr key={`${x.almox}-${x.code}`} className="h-9">
                  <td className={cn(td, "text-left font-semibold")}>
                    {nomeProduto(x.name, t.locale)} <span className="text-sm font-normal text-muted-foreground">{x.almox}</span>
                  </td>
                  <td className={td}>{`${nf.format(x.fisico)} ${x.unit}`}</td>
                  <td className={td}>{`${nf.format(x.reservado)} ${x.unit}`}</td>
                  <td className={cn(td, "font-bold text-warning")}>{`${nf.format(x.falta)} ${x.unit}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Caixa>
      </Slide>,
    );

  // Ativos: quantos são, o que foi enviado no mês e quantos cada base tem
  const at = r.ativos;
  if (at) {
    const hoje = fmtDate(now, t.locale);
    const barras = (xs: { nome: string; n: number }[], max: number) => xs.slice(0, max).map((x) => ({ rotulo: x.nome, valor: x.n, texto: nf.format(x.n) }));
    const lista = (xs: { nome: string; n: number }[]) => xs.map((x) => `${x.n} ${x.nome}`).join(", ");
    slides.push(
      <Slide key="ativos" {...base} titulo={t("resumo.ativos.titulo")}>
        <div className="grid grid-cols-4 gap-5">
          <Kpi valor={nf.format(at.total)} rotulo={t("resumo.ativos.total")} detalhe={t("resumo.ativos.onde", { bases: at.nasBases, almox: at.noAlmoxarifado })} />
          <Kpi valor={nf.format(at.enviados)} rotulo={t("resumo.ativos.enviados")} detalhe={comparado(at.enviados, at.enviadosAntes)} />
          <Kpi valor={nf.format(at.novos)} rotulo={t("resumo.ativos.novos")} />
          <Kpi valor={nf.format(at.semPlaqueta)} rotulo={t("resumo.ativos.semPlaqueta")} detalhe={t("resumo.ativos.hoje", { data: hoje })} />
        </div>
        <div className="grid grid-cols-3 gap-5 pt-5">
          <Caixa titulo={t("resumo.ativos.basesComMais")}>{at.basesComMais.length ? <Barras itens={barras(at.basesComMais, 7)} rotulo={120} texto={45} altura={38} /> : semDados}</Caixa>
          <Caixa titulo={t("resumo.ativos.tipos")}>{at.tipos.length ? <Barras itens={barras(at.tipos, 7)} rotulo={175} texto={45} altura={38} /> : semDados}</Caixa>
          <Caixa titulo={t("resumo.ativos.faltaPlaqueta")}>
            {at.basesSemPlaqueta.length ? <Barras itens={barras(at.basesSemPlaqueta, 7)} rotulo={120} texto={45} altura={38} /> : <p className="text-lg text-muted-foreground">{t("resumo.ativos.nenhumaFalta")}</p>}
          </Caixa>
        </div>
      </Slide>,
      <Slide key="ativos-envios" {...base} titulo={t("resumo.ativos.enviosTitulo")}>
        <Sub>
          {t("resumo.ativos.enviosSub", { n: at.enviados, bases: at.destinos.length })}
          {at.inventario > 0 && ` ${t("resumo.ativos.inventario", { n: at.inventario })}`}
        </Sub>
        {at.destinos.length ? (
          <div className="grid grid-cols-[1.7fr_1fr] gap-5">
            <Caixa titulo={t("resumo.ativos.destinos")} className="pb-4">
              <table className="w-full table-fixed text-[17px]">
                <thead>
                  <tr>
                    <th className={cn(th, "w-[150px] text-left")}>{t("resumo.porBase.base")}</th>
                    <th className={cn(th, "w-[90px]")}>{t("resumo.ativos.qtd")}</th>
                    <th className={cn(th, "pl-6 text-left")}>{t("resumo.ativos.oQue")}</th>
                    <th className={cn(th, "w-[150px] text-left")}>{t("resumo.ativos.de")}</th>
                  </tr>
                </thead>
                <tbody>
                  {at.destinos.slice(0, 10).map((x) => (
                    <tr key={x.base} className="h-[36px]">
                      <td className={cn(td, "truncate text-left font-semibold")}>{x.base}</td>
                      <td className={cn(td, "font-bold")}>{nf.format(x.n)}</td>
                      <td className={cn(td, "truncate pl-6 text-left text-base")}>{lista(x.tipos)}</td>
                      <td className={cn(td, "truncate text-left text-base text-muted-foreground")}>{x.origens.join(", ") || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {at.destinos.length > 10 && <p className="pt-2 text-base text-muted-foreground">{t("resumo.ativos.maisBases", { n: at.destinos.length - 10 })}</p>}
            </Caixa>
            <Caixa titulo={t("resumo.ativos.maisSairam")}>
              <Barras itens={barras(at.tiposEnviados, 10)} rotulo={235} texto={40} altura={40} />
            </Caixa>
          </div>
        ) : (
          <p className="text-2xl">{t("resumo.ativos.nenhumEnvio")}</p>
        )}
      </Slide>,
    );
    const pagsAtivos = paginas(at.linhas, 14);
    pagsAtivos.forEach((linhas, i) => {
      const ultima = i === pagsAtivos.length - 1;
      const corpo = ultima ? [...linhas, { ...at.somas, base: t("resumo.porBase.total") }] : linhas;
      slides.push(
        <Slide key={`ativos-base-${i}`} {...base} titulo={`${t("resumo.ativos.porBase")}${pagsAtivos.length > 1 ? ` (${i + 1}/${pagsAtivos.length})` : ""}`}>
          <Sub>{t("resumo.ativos.porBaseSub", { data: hoje })}</Sub>
          <Caixa className="py-4">
            <table className="w-full table-fixed text-base">
              <thead>
                <tr>
                  <th className={cn(th, "w-[150px] text-left")}>{t("resumo.porBase.base")}</th>
                  {at.colunas.map((x) => (
                    <th key={x} className={cn(th, "px-1 text-[12px] leading-tight break-words")}>
                      {x}
                    </th>
                  ))}
                  <th className={cn(th, "text-[13px] leading-tight")}>{t("resumo.ativos.outros")}</th>
                  <th className={th}>{t("resumo.porBase.total")}</th>
                  <th className={cn(th, "w-[100px]")}>{t("resumo.ativos.colSemPlaqueta")}</th>
                  <th className={cn(th, "w-[90px]")}>{t("resumo.ativos.colConferir")}</th>
                </tr>
              </thead>
              <tbody>
                {corpo.map((l, j) => (
                  <tr key={l.base} className={cn("h-[29px]", ultima && j === corpo.length - 1 && "font-bold")}>
                    <td className={cn(td, "truncate text-left font-semibold")}>{l.base}</td>
                    {[...l.qtds, l.outros].map((q, k) => (
                      <td key={k} className={cn(td, !q && "text-muted-foreground/50")}>
                        {q || "·"}
                      </td>
                    ))}
                    <td className={cn(td, "font-bold")}>{l.total}</td>
                    <td className={cn(td, l.semPlaqueta ? "font-bold text-warning" : "text-muted-foreground/50")}>{l.semPlaqueta || "·"}</td>
                    <td className={cn(td, !l.conferir && "text-muted-foreground/50")}>{l.conferir || "·"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Caixa>
        </Slide>,
      );
    });
  }

  // Reclamações: do que mais reclamam e quais bases
  const rec = r.reclamacoes;
  if (rec) {
    const nome = (xs: string[]) => xs.map((x) => t(`reclamacoes.a_${x as Assunto}`)).join(", ");
    slides.push(
      <Slide key="reclamacoes" {...base} titulo={t("resumo.reclamacoes.titulo")}>
        {rec.total ? (
          <>
            <p className="truncate pb-4 text-2xl">
              {t(rec.maisReclamados.length > 1 ? "resumo.reclamacoes.empate" : "resumo.reclamacoes.maior")} <strong className="text-warning">{nome(rec.maisReclamados)}</strong>
              {rec.maisReclamados.length === 1 && ` · ${t("resumo.numeros.deTotal", { n: rec.assuntos[0].n, total: rec.total })} (${pct(rec.assuntos[0].n, rec.total)})`}
            </p>
            <div className="grid grid-cols-4 gap-5">
              <Kpi valor={nf.format(rec.total)} rotulo={t("resumo.reclamacoes.recebidas")} detalhe={comparado(rec.total, rec.totalAntes)} />
              <Kpi valor={nf.format(rec.bases.length)} rotulo={t("resumo.reclamacoes.basesReclamaram")} detalhe={t("resumo.numeros.deBases", { n: r.basesAtivas })} />
              <Kpi valor={nf.format(rec.resolvidas)} rotulo={t("resumo.reclamacoes.resolvidas")} detalhe={t("resumo.reclamacoes.dasRecebidas", { p: pct(rec.resolvidas, rec.total) })} />
              <Kpi valor={`${nf.format(rec.media ?? 0)} / 5`} rotulo={t("resumo.reclamacoes.nota")} detalhe={t("resumo.reclamacoes.notaDica")} />
            </div>
            <div className="grid grid-cols-2 gap-5 pt-5">
              <Caixa titulo={t("resumo.reclamacoes.assuntos")} className="pt-4 pb-3">
                <Barras itens={rec.assuntos.map((x, i) => ({ rotulo: nome([x.assunto]), valor: x.n, texto: `${nf.format(x.n)} (${pct(x.n, rec.total)})`, apagada: i >= rec.maisReclamados.length }))} rotulo={265} texto={85} altura={34} />
              </Caixa>
              <Caixa titulo={t("resumo.reclamacoes.quem")} className="pt-4 pb-3">
                {rec.bases.length ? (
                  <table className="w-full table-fixed text-[17px]">
                    <thead>
                      <tr>
                        <th className={cn(th, "w-[150px] pb-1 text-left")}>{t("resumo.porBase.base")}</th>
                        <th className={cn(th, "w-[70px] pb-1")}>{t("resumo.reclamacoes.qtd")}</th>
                        <th className={cn(th, "pb-1 pl-5 text-left")}>{t("resumo.reclamacoes.motivo")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rec.bases.slice(0, 6).map((x) => (
                        <tr key={x.base} className="h-[34px]">
                          <td className={cn(td, "truncate text-left font-semibold")}>{x.base}</td>
                          <td className={cn(td, "font-bold")}>{nf.format(x.n)}</td>
                          <td className={cn(td, "truncate pl-5 text-left text-base")}>{nome(x.motivos.slice(0, 1))}{x.motivos.length > 1 && ` +${x.motivos.length - 1}`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  semDados
                )}
                {rec.bases.length > 6 && <p className="pt-1 text-sm text-muted-foreground">{t("resumo.ativos.maisBases", { n: rec.bases.length - 6 })}</p>}
              </Caixa>
            </div>
          </>
        ) : (
          <p className="text-2xl">{t("resumo.reclamacoes.nenhuma")}</p>
        )}
      </Slide>,
    );
  }

  // Consumo fora do padrão
  slides.push(
    <Slide key="excessos" {...base} titulo={t("resumo.excesso.titulo")}>
      <Sub>{t("resumo.excesso.sub")}</Sub>
      {r.excessos.length ? (
        <>
          <Caixa className="py-4">
            <table className="w-full text-[17px]">
              <thead>
                <tr>
                  <th className={cn(th, "text-left")}>{t("resumo.porBase.base")}</th>
                  <th className={cn(th, "text-left")}>{t("resumo.insumos.insumo")}</th>
                  <th className={th}>{t("resumo.excesso.pessoas")}</th>
                  <th className={th}>{t("resumo.insumos.consumido")}</th>
                  <th className={th}>{t("resumo.excesso.normal")}</th>
                  <th className={th}>{t("resumo.excesso.vezes")}</th>
                  <th className={cn(th, "text-left")}>{t("resumo.excesso.comparado")}</th>
                  {r.verValores && <th className={th}>{t("resumo.excesso.acima")}</th>}
                </tr>
              </thead>
              <tbody>
                {r.excessos.slice(0, 10).map((x) => (
                  <tr key={`${x.base}-${x.produto.code}`} className="h-[34px]">
                    <td className={cn(td, "text-left font-semibold whitespace-nowrap")}>{x.base}</td>
                    <td className={cn(td, "max-w-[300px] truncate text-left")}>{nomeProduto(x.produto.name, t.locale)}</td>
                    <td className={td}>{x.pessoas ?? "—"}</td>
                    <td className={cn(td, "font-semibold whitespace-nowrap")}>{`${nf.format(x.qtd)} ${x.produto.unit}`}</td>
                    <td className={td}>{nf.format(x.normal)}</td>
                    <td className={cn(td, "font-bold text-warning")}>{`${nf.format(x.vezes < 10 ? x.vezes : Math.round(x.vezes))}×`}</td>
                    <td className={cn(td, "text-left text-base text-muted-foreground")}>{t(`resumo.excesso.${x.motivo}`)}</td>
                    {r.verValores && <td className={cn(td, "whitespace-nowrap", x.valor == null && "text-muted-foreground")}>{x.valor == null ? t("resumo.insumos.semCusto") : money.format(x.valor)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </Caixa>
          <p className="pt-3 text-base text-muted-foreground">
            {r.excessos.length > 10 && `${t("resumo.excesso.mais", { n: r.excessos.length - 10 })} `}
            {t("resumo.excesso.nota")}
          </p>
        </>
      ) : (
        <p className="text-2xl">{t("resumo.excesso.nenhum")}</p>
      )}
    </Slide>,
  );

  // Pontos de atenção
  slides.push(
    <Slide key="pontos" {...base} titulo={t("resumo.pontos.titulo")}>
      {r.pontos.length ? (
        <ul className="space-y-3">
          {r.pontos.slice(0, 7).map((x) => (
            <li key={x.tipo} className="flex items-center gap-4 rounded-2xl border bg-card px-6 py-3 text-xl leading-snug">
              <TriangleAlert className="size-6 shrink-0 text-warning" />
              {t(`resumo.ponto.${x.tipo}`, { n: x.n, x: x.extra ?? "" })}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-2xl">{t("resumo.pontos.nenhum")}</p>
      )}
    </Slide>,
  );

  // Ideias para o próximo mês: uma ação para cada problema
  const cita = (i: { base?: string; produto?: string }) => (i.produto ? (i.base ? `${i.base} (${nomeProduto(i.produto, t.locale)})` : nomeProduto(i.produto, t.locale)) : (i.base ?? ""));
  const pagsIdeias = paginas(r.ideias, 5);
  pagsIdeias.forEach((pagina, i) =>
    slides.push(
      <Slide key={`ideias-${i}`} {...base} titulo={`${t("resumo.ideias.titulo")}${pagsIdeias.length > 1 ? ` (${i + 1}/${pagsIdeias.length})` : ""}`}>
        <ul className="space-y-3">
          {pagina.map((x) => {
            const v = { n: x.n, x: [...new Set((x.itens ?? []).map(cita))].join(", ") };
            return (
              <li key={x.tipo} className="flex gap-4 rounded-2xl border bg-card px-6 py-3">
                <Lightbulb className="mt-0.5 size-6 shrink-0 text-success" />
                <div>
                  <p className="text-xl leading-snug font-bold">{t(`resumo.ideia.${x.tipo}.problema`, v)}</p>
                  <p className="pt-0.5 text-[17px] leading-snug text-foreground/85">
                    {t(`resumo.ideia.${x.tipo}.acao`, v)}
                    {x.valor != null && <strong className="text-success"> {t("resumo.ideias.economia", { v: money.format(x.valor) })}</strong>}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </Slide>,
    ),
  );
  return slides;
}
