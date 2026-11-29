import { store, modoDemo, CATEGORIAS, competenciaDe, somaMeses, hojeISO, pendentes, nomeCategoriaValido } from "./store.js";

const $ = (s) => document.querySelector(s);
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const fmt = (v) => brl.format(Number(v) || 0);

const estado = {
  comp: competenciaDe(new Date()),
  aba: "mes",
  orcamento: 6000,
  lancs: [],
  fixos: [],
  editando: null,
  editandoFixo: null,
  categoria: "Mercado",
  minhasCats: [],
};

function todasCategorias(incluir = null) {
  const lista = [...CATEGORIAS];
  const tem = (n) => lista.some((c) => c.toLowerCase() === n.toLowerCase());
  estado.minhasCats.forEach((c) => { if (!tem(c.nome)) lista.push(c.nome); });
  if (incluir && !tem(incluir)) lista.push(incluir);
  return lista;
}

async function carregarCategorias() {
  try {
    estado.minhasCats = await store.listarCategorias();
  } catch (e) {
    console.error(e);
  }
}

async function novaCategoria() {
  const nome = nomeCategoriaValido(prompt("Nome da nova categoria (até 30 letras):"));
  if (!nome) return null;
  const existente = todasCategorias().find((c) => c.toLowerCase() === nome.toLowerCase());
  if (existente) {
    toast(`"${existente}" já existe.`);
    return existente;
  }
  try {
    const nova = await store.criarCategoria(nome);
    estado.minhasCats.push(nova);
    toast(`Categoria "${nome}" criada.`);
    return nome;
  } catch (e) {
    falha(e);
    return null;
  }
}

function paraNumero(texto) {
  const limpo = String(texto).trim().replace(/[R$\s]/g, "");
  const normal = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo;
  const n = Number(normal);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

function dataBR(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

function nomeMes(comp) {
  const [a, m] = comp.split("-").map(Number);
  const t = new Date(a, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("visivel");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("visivel"), 2600);
}

function falha(e) {
  console.error(e);
  toast("Não deu certo: " + (e?.message || "erro desconhecido"));
}

function el(tag, attrs = {}, ...filhos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  filhos.flat().forEach((f) => n.append(f instanceof Node ? f : document.createTextNode(f ?? "")));
  return n;
}

async function carregarMes() {
  $("#titulo-mes").textContent = nomeMes(estado.comp);
  try {
    const [lancs, orc, ajustes] = await Promise.all([
      store.listarMes(estado.comp), store.orcamento(), store.listarAjustes(estado.comp),
    ]);
    const fila = pendentes().filter((p) => p.competencia === estado.comp).map((p) => ({ ...p, id: p._fila, pendente: true }));
    estado.lancs = [...lancs, ...fila];
    estado.orcamento = orc;
    estado.ajustes = ajustes;
    desenharMes();
  } catch (e) {
    falha(e);
  }
}

function desenharMes() {
  $("#titulo-mes").textContent = nomeMes(estado.comp);
  const fixos = estado.lancs.filter((l) => l.tipo === "fixo");
  const vars = estado.lancs.filter((l) => l.tipo === "variavel");
  const totFixos = fixos.reduce((s, l) => s + Number(l.valor), 0);
  const totPagos = fixos.filter((l) => l.pago).reduce((s, l) => s + Number(l.valor), 0);
  const totVar = vars.reduce((s, l) => s + Number(l.valor), 0);
  const gasto = totFixos + totVar;
  const extras = (estado.ajustes || []).reduce((s, a) => s + Number(a.valor), 0);
  const orcMes = estado.orcamento + extras;
  const sobra = orcMes - gasto;
  const uso = orcMes > 0 ? gasto / orcMes : 0;

  $("#k-sobra").textContent = fmt(sobra);
  $("#k-sobra").parentElement.classList.toggle("negativo", sobra < 0);
  $("#k-barra").style.width = `${Math.min(uso, 1) * 100}%`;
  const barra = $("#k-barra").parentElement;
  barra.classList.toggle("alto", uso >= 0.85 && uso <= 1);
  barra.classList.toggle("estourou", uso > 1);
  $("#k-uso").textContent = `${Math.round(uso * 100)}% do orçamento comprometido (fixos + dia a dia)`;
  $("#k-orc").textContent = fmt(orcMes);
  $("#k-orc-extra").textContent = extras
    ? `base ${fmt(estado.orcamento)} ${extras > 0 ? "+" : "−"} ${fmt(Math.abs(extras))}`
    : "toque para ajustar o mês";
  $("#k-fixos").textContent = fmt(totFixos);
  $("#k-fixos-pagos").textContent = `${fmt(totPagos)} pagos`;
  $("#k-var").textContent = fmt(totVar);
  $("#k-var-qtd").textContent = `${vars.length} lançamento${vars.length === 1 ? "" : "s"}`;

  const porCat = {};
  estado.lancs.forEach((l) => { porCat[l.categoria] = (porCat[l.categoria] || 0) + Number(l.valor); });
  const cats = Object.entries(porCat).sort((a, b) => b[1] - a[1]);
  const maior = cats[0]?.[1] || 1;
  $("#categorias").replaceChildren(...(cats.length ? cats.map(([c, v]) =>
    el("div", { class: "cat" }, el("span", {}, c), el("b", {}, fmt(v)),
      el("div", { class: "barra" }, el("div", { style: `width:${(v / maior) * 100}%` })))) :
    [el("p", { class: "dica" }, "Nada lançado neste mês.")]));

  const linhaFixo = (l) => el("li", { class: l.pago ? "pago" : "", onclick: (ev) => { if (ev.target.type !== "checkbox") abrirGasto(l); } },
    el("input", { type: "checkbox", checked: l.pago, "aria-label": `Marcar ${l.descricao} como pago`, onchange: (ev) => marcarPago(l, ev.target.checked) }),
    el("div", { class: "info" }, el("div", {}, l.descricao),
      el("small", {}, [l.categoria, l.vencimento ? `vence ${dataBR(l.vencimento)}` : null, l.pago && l.data ? `pago ${dataBR(l.data)}` : null].filter(Boolean).join(" · "))),
    el("span", { class: "valor" }, fmt(l.valor)));
  $("#lista-fixos").replaceChildren(...(fixos.length ? fixos.sort((a, b) => Number(b.valor) - Number(a.valor)).map(linhaFixo) :
    [el("li", { class: "vazio" }, "Nenhum fixo neste mês.")]));

  const linhaVar = (l) => el("li", { class: l.pendente ? "pendente" : "", onclick: () => !l.pendente && abrirGasto(l) },
    el("div", { class: "info" }, el("div", {}, l.descricao), el("small", {}, `${dataBR(l.data)} · ${l.categoria}`)),
    el("span", { class: "valor" }, fmt(l.valor)));
  $("#lista-var").replaceChildren(...(vars.length ? vars.sort((a, b) => String(b.data).localeCompare(String(a.data))).map(linhaVar) :
    [el("li", { class: "vazio" }, "Nenhum gasto lançado. Toque no + para lançar.")]));
}

async function marcarPago(l, pago) {
  try {
    await store.atualizarLancamento(l.id, { pago, data: pago ? (l.data || hojeISO()) : null });
    toast(pago ? `${l.descricao}: pago` : `${l.descricao}: em aberto`);
    await carregarMes();
  } catch (e) {
    falha(e);
  }
}

function montarChips() {
  const caixa = $("#chips-categoria");
  caixa.querySelectorAll("button").forEach((b) => b.remove());
  todasCategorias(estado.categoria).forEach((c) => caixa.append(el("button", {
    type: "button", class: c === estado.categoria ? "sel" : "",
    onclick: () => { estado.categoria = c; montarChips(); },
  }, c)));
  caixa.append(el("button", {
    type: "button", class: "nova",
    onclick: async () => {
      const nome = await novaCategoria();
      if (nome) { estado.categoria = nome; montarChips(); }
    },
  }, "+ Nova"));
}

function montarSelectCategorias(select, atual) {
  select.replaceChildren(
    ...todasCategorias(atual).map((c) => el("option", { value: c, selected: c === atual }, c)),
    el("option", { value: "__nova" }, "+ Nova categoria…"),
  );
  select.dataset.anterior = select.value;
}

async function desenharMinhasCategorias() {
  const lista = $("#lista-cats");
  lista.replaceChildren(...(estado.minhasCats.length
    ? estado.minhasCats.map((c) => el("li", {},
      el("div", { class: "info" }, el("div", {}, c.nome)),
      el("button", {
        class: "secundario", type: "button", "aria-label": `Remover categoria ${c.nome}`,
        onclick: async () => {
          if (!confirm(`Remover a categoria "${c.nome}"? Os gastos já lançados nela continuam com esse nome.`)) return;
          try {
            await store.removerCategoria(c.id);
            estado.minhasCats = estado.minhasCats.filter((x) => x.id !== c.id);
            desenharMinhasCategorias();
            toast("Categoria removida.");
          } catch (e) {
            falha(e);
          }
        },
      }, "Remover")))
    : [el("li", { class: "vazio" }, "Nenhuma categoria criada. As 12 padrão sempre aparecem.")]));
}

function abrirGasto(l = null) {
  estado.editando = l;
  const f = $("#form-gasto");
  f.reset();
  $("#erro-gasto").textContent = "";
  $("#dlg-gasto-titulo").textContent = l ? (l.tipo === "fixo" ? "Gasto fixo do mês" : "Editar gasto") : "Lançar gasto";
  $("#excluir-gasto").hidden = !l;
  $("#linha-pago").hidden = !(l && l.tipo === "fixo");
  const hoje = hojeISO();
  const dentroDoMes = hoje.slice(0, 7) === estado.comp.slice(0, 7);
  f.valor.value = l ? String(Number(l.valor).toFixed(2)).replace(".", ",") : "";
  f.descricao.value = l ? l.descricao : "";
  f.data.value = l?.data || l?.vencimento || (dentroDoMes ? hoje : estado.comp);
  f.pago.checked = !!l?.pago;
  estado.categoria = l ? l.categoria : "Mercado";
  montarChips();
  $("#dlg-gasto").showModal();
  if (!l) setTimeout(() => f.valor.focus(), 50);
}

async function salvarGasto(ev) {
  ev.preventDefault();
  const f = ev.target;
  const valor = paraNumero(f.valor.value);
  if (!(valor > 0)) { $("#erro-gasto").textContent = "Informe um valor maior que zero."; return; }
  const descricao = f.descricao.value.trim();
  if (!descricao) { $("#erro-gasto").textContent = "Informe a descrição."; return; }
  const data = f.data.value;
  const botao = f.querySelector("button[type=submit]");
  botao.disabled = true;
  try {
    const l = estado.editando;
    if (l) {
      const patch = { valor, descricao, categoria: estado.categoria, data };
      if (l.tipo === "fixo") {
        patch.pago = f.pago.checked;
        if (!patch.pago) patch.data = null;
      } else {
        patch.competencia = competenciaDe(new Date(data + "T12:00:00"));
      }
      await store.atualizarLancamento(l.id, patch);
      toast("Alterado.");
    } else {
      const r = await store.inserirLancamento({
        competencia: competenciaDe(new Date(data + "T12:00:00")), data, descricao,
        categoria: estado.categoria, valor, tipo: "variavel", pago: true,
      });
      toast(r?.pendente ? "Sem internet: guardado para enviar depois." : `${fmt(valor)} lançado.`);
    }
    $("#dlg-gasto").close();
    await carregarMes();
  } catch (e) {
    $("#erro-gasto").textContent = "Não salvou: " + (e?.message || "erro");
  } finally {
    botao.disabled = false;
  }
}

async function excluirGasto() {
  const l = estado.editando;
  if (!l) return;
  const msg = l.tipo === "fixo"
    ? `Excluir só este mês de "${l.descricao}"? Os outros meses continuam. Para parar o fixo, use a aba Fixos.`
    : `Excluir "${l.descricao}" de ${fmt(l.valor)}?`;
  if (!confirm(msg)) return;
  try {
    await store.removerLancamento(l.id);
    $("#dlg-gasto").close();
    toast("Excluído.");
    await carregarMes();
  } catch (e) {
    falha(e);
  }
}

async function carregarFixos() {
  try {
    estado.fixos = await store.listarFixos();
    const total = estado.fixos.reduce((s, f) => s + Number(f.valor), 0);
    $("#lista-cad-fixos").replaceChildren(...(estado.fixos.length ? [
      ...estado.fixos.map((f) => el("li", { onclick: () => abrirFixo(f) },
        el("div", { class: "info" }, el("div", {}, f.descricao),
          el("small", {}, [f.categoria, f.dia_vencimento ? `dia ${f.dia_vencimento}` : "dia não informado"].join(" · "))),
        el("span", { class: "valor" }, fmt(f.valor)))),
      el("li", { class: "vazio" }, `Total: ${fmt(total)} por mês`),
    ] : [el("li", { class: "vazio" }, "Nenhum gasto fixo cadastrado.")]));
  } catch (e) {
    falha(e);
  }
}

async function abrirFixo(fixo = null) {
  estado.editandoFixo = fixo;
  const f = $("#form-fixo");
  f.reset();
  $("#erro-fixo").textContent = "";
  $("#campos-novo").hidden = !!fixo;
  $("#campos-editar").hidden = !fixo;
  $("#encerrar-fixo").hidden = !fixo;
  $("#dlg-fixo-titulo").textContent = fixo ? fixo.descricao : "Novo gasto fixo";
  montarSelectCategorias(f.categoria, CATEGORIAS[0]);
  f.inicio.value = estado.comp.slice(0, 7);
  f.a_partir.value = estado.comp.slice(0, 7);
  if (fixo) {
    f.dia_edit.value = fixo.dia_vencimento || "";
    f.valor_edit.value = String(Number(fixo.valor).toFixed(2)).replace(".", ",");
    const ultimo = await store.ultimoMesDoFixo(fixo.id).catch(() => null);
    $("#fixo-info").textContent = `${fixo.categoria} · ${fmt(fixo.valor)} por mês · lançado até ${ultimo ? nomeMes(ultimo) : "—"}. ` +
      "O novo valor só muda os meses ainda não pagos.";
  }
  $("#dlg-fixo").showModal();
}

async function salvarFixo(ev) {
  ev.preventDefault();
  const f = ev.target;
  const fixo = estado.editandoFixo;
  const erro = (m) => { $("#erro-fixo").textContent = m; };
  const botao = f.querySelector("button[type=submit]");
  botao.disabled = true;
  try {
    if (!fixo) {
      const valor = paraNumero(f.valor.value);
      const descricao = f.descricao.value.trim();
      const meses = Number(f.meses.value);
      const dia = f.dia.value ? Number(f.dia.value) : null;
      if (!descricao) return erro("Informe a descrição.");
      if (!(valor > 0)) return erro("Informe um valor maior que zero.");
      if (!f.inicio.value) return erro("Informe o primeiro mês.");
      if (!(meses >= 1 && meses <= 60)) return erro("Meses entre 1 e 60.");
      await store.criarFixo({ descricao, categoria: f.categoria.value, valor, dia, inicio: `${f.inicio.value}-01`, meses });
      toast(`${descricao}: ${meses} meses lançados.`);
    } else {
      const dia = f.dia_edit.value ? Number(f.dia_edit.value) : null;
      const valor = paraNumero(f.valor_edit.value);
      const estender = Number(f.estender.value) || 0;
      if (!(valor > 0)) return erro("Informe um valor maior que zero.");
      if ((dia || null) !== (fixo.dia_vencimento || null)) await store.atualizarDia(fixo.id, dia);
      if (valor !== Number(fixo.valor)) {
        const qtd = await store.reajustarFixo(fixo.id, valor, `${f.a_partir.value}-01`);
        toast(`Novo valor aplicado em ${qtd} mês(es).`);
        fixo.valor = valor;
      }
      if (estender > 0) {
        fixo.dia_vencimento = dia;
        const ate = await store.estenderFixo(fixo, estender);
        toast(`Lançado até ${nomeMes(ate)}.`);
      }
    }
    $("#dlg-fixo").close();
    await Promise.all([carregarFixos(), carregarMes()]);
  } catch (e) {
    erro("Não salvou: " + (e?.message || "erro"));
  } finally {
    botao.disabled = false;
  }
}

async function encerrarFixo() {
  const fixo = estado.editandoFixo;
  const aPartir = `${$("#form-fixo").a_partir.value}-01`;
  if (!confirm(`Encerrar "${fixo.descricao}"? Os meses em aberto a partir de ${nomeMes(aPartir)} serão removidos. Os pagos ficam.`)) return;
  try {
    await store.encerrarFixo(fixo.id, aPartir);
    $("#dlg-fixo").close();
    toast("Fixo encerrado.");
    await Promise.all([carregarFixos(), carregarMes()]);
  } catch (e) {
    falha(e);
  }
}

function csvCampo(v) {
  const s = String(v ?? "");
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function exportar() {
  const tipo = $("#exp-periodo").value;
  let inicio = estado.comp;
  let fim = somaMeses(estado.comp, 1);
  if (tipo === "12") fim = somaMeses(estado.comp, 12);
  if (tipo === "ano") { inicio = `${estado.comp.slice(0, 4)}-01-01`; fim = `${Number(estado.comp.slice(0, 4)) + 1}-01-01`; }
  try {
    const linhas = await store.listarPeriodo(inicio, fim);
    const cab = ["Mês", "Data", "Vencimento", "Tipo", "Categoria", "Descrição", "Valor", "Pago"];
    const corpo = linhas.map((l) => [
      l.competencia.slice(5, 7) + "/" + l.competencia.slice(0, 4), dataBR(l.data), dataBR(l.vencimento),
      l.tipo === "fixo" ? "Fixo" : "Dia a dia", l.categoria, l.descricao,
      Number(l.valor).toFixed(2).replace(".", ","), l.pago ? "Sim" : "Não",
    ].map(csvCampo).join(";"));
    const blob = new Blob(["﻿" + [cab.join(";"), ...corpo].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = el("a", { href: URL.createObjectURL(blob), download: `gastos-${inicio.slice(0, 7)}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    toast(`${linhas.length} linhas exportadas.`);
  } catch (e) {
    falha(e);
  }
}

function desenharOrcMes() {
  const extras = (estado.ajustes || []).reduce((s, a) => s + Number(a.valor), 0);
  $("#dlg-orc-titulo").textContent = `Orçamento de ${nomeMes(estado.comp).toLowerCase()}`;
  $("#orc-resumo").textContent = `Base ${fmt(estado.orcamento)}` +
    (extras ? ` ${extras > 0 ? "+" : "−"} ajustes ${fmt(Math.abs(extras))} = ${fmt(estado.orcamento + extras)} neste mês.` : ". Sem ajustes neste mês.") +
    " O ajuste vale só para este mês.";
  $("#lista-ajustes").replaceChildren(...((estado.ajustes || []).length
    ? estado.ajustes.map((a) => el("li", {},
      el("div", { class: "info" }, el("div", {}, a.motivo)),
      el("span", { class: `valor ${Number(a.valor) > 0 ? "positivo" : "negativo"}` }, `${Number(a.valor) > 0 ? "+" : "−"} ${fmt(Math.abs(a.valor))}`),
      el("button", {
        class: "secundario", type: "button", "aria-label": `Remover ajuste ${a.motivo}`,
        onclick: async () => {
          if (!confirm(`Remover "${a.motivo}" de ${fmt(Math.abs(a.valor))} deste mês?`)) return;
          try {
            await store.removerAjuste(a.id);
            estado.ajustes = estado.ajustes.filter((x) => x.id !== a.id);
            desenharOrcMes();
            desenharMes();
            toast("Ajuste removido.");
          } catch (e) {
            falha(e);
          }
        },
      }, "Remover")))
    : [el("li", { class: "vazio" }, "Nenhum ajuste neste mês.")]));
}

function abrirOrcMes() {
  const f = $("#form-ajuste");
  f.reset();
  $("#erro-ajuste").textContent = "";
  $("#linha-motivo-outro").hidden = true;
  estado.sinalAjuste = 1;
  document.querySelectorAll("#sinal-ajuste button").forEach((b) => b.classList.toggle("sel", b.dataset.sinal === "1"));
  desenharOrcMes();
  $("#dlg-orc").showModal();
}

async function salvarAjuste(ev) {
  ev.preventDefault();
  const f = ev.target;
  const erro = (m) => { $("#erro-ajuste").textContent = m; };
  const valor = paraNumero(f.valor.value);
  if (!(valor > 0)) return erro("Informe um valor maior que zero.");
  const motivo = f.motivo.value === "__outro" ? f.motivo_outro.value.trim() : f.motivo.value;
  if (!motivo) return erro("Escreva o motivo.");
  const botao = f.querySelector("button[type=submit]");
  botao.disabled = true;
  try {
    const novo = await store.criarAjuste({ competencia: estado.comp, valor: valor * estado.sinalAjuste, motivo });
    estado.ajustes = [...(estado.ajustes || []), novo];
    f.valor.value = "";
    f.motivo_outro.value = "";
    erro("");
    desenharOrcMes();
    desenharMes();
    toast(`${motivo}: ${estado.sinalAjuste > 0 ? "+" : "−"} ${fmt(valor)} em ${nomeMes(estado.comp).toLowerCase()}.`);
  } catch (e) {
    erro("Não salvou: " + (e?.message || "erro"));
  } finally {
    botao.disabled = false;
  }
}

function aplicarModulo(ligado) {
  estado.mostrarContratos = !!ligado;
  $(".abas [data-aba=contratos]").hidden = !ligado;
  $("#chk-contratos").checked = !!ligado;
  if (!ligado && estado.aba === "contratos") trocarAba("mes");
}

const IR_TETO = 0.275; // alíquota máxima da tabela progressiva do IRPF

async function carregarContratos() {
  try {
    const [recs, contratos] = await Promise.all([store.listarRecebimentos(estado.comp), store.listarContratos()]);
    estado.recebimentos = recs;
    estado.contratos = contratos;
    desenharContratos();
  } catch (e) {
    if (/contratos|recebimentos/i.test(String(e?.message))) toast("Rode o 06-contratos.sql no Supabase para usar este módulo.");
    else falha(e);
  }
}

function desenharContratos() {
  const recs = estado.recebimentos || [];
  const previsto = recs.reduce((s, r) => s + Number(r.valor), 0);
  const recebido = recs.filter((r) => r.recebido).reduce((s, r) => s + Number(r.valor), 0);
  $("#c-previsto").textContent = fmt(previsto);
  $("#c-recebido").textContent = fmt(recebido);
  $("#c-aberto").textContent = fmt(previsto - recebido);
  $("#c-ir").textContent = recebido
    ? `IR a separar, se a renda for tributada a 27,5% junto com o salário: uns ${fmt(recebido * IR_TETO)} (estimativa, sem deduções).`
    : "";

  $("#lista-receb").replaceChildren(...(recs.length
    ? recs.sort((a, b) => String(a.contratos?.cliente).localeCompare(String(b.contratos?.cliente))).map((r) => el("li", {
      class: r.recebido ? "pago" : "", onclick: (ev) => { if (ev.target.type !== "checkbox") abrirRecebimento(r); },
    },
    el("input", { type: "checkbox", checked: r.recebido, "aria-label": `Marcar ${r.contratos?.cliente} como recebido`,
      onchange: (ev) => marcarRecebido(r, ev.target.checked) }),
    el("div", { class: "info" }, el("div", {}, r.contratos?.cliente || "—"),
      el("small", {}, r.recebido ? `recebido ${dataBR(r.recebido_em)}` : (r.previsto_em ? `previsto ${dataBR(r.previsto_em)}` : "a receber"))),
    el("span", { class: "valor" }, fmt(r.valor))))
    : [el("li", { class: "vazio" }, "Nenhum recebimento previsto neste mês.")]));

  const contratos = estado.contratos || [];
  $("#lista-contratos").replaceChildren(...(contratos.length
    ? contratos.map((c) => {
      const lista = c.recebimentos || [];
      const feitos = lista.filter((r) => r.recebido).length;
      const ultimo = lista.map((r) => r.competencia).sort().pop() || somaMeses(c.inicio, c.meses - 1);
      const faltam = Math.round((new Date(ultimo + "T12:00:00") - new Date(competenciaDe(new Date()) + "T12:00:00")) / (30.44 * 864e5));
      const aviso = !c.ativo ? "encerrado" : faltam < 0 ? "vencido" : faltam <= 2 ? `termina em ${faltam + 1} mês(es)` : "";
      return el("li", { class: c.ativo ? "" : "encerrado", onclick: () => abrirContrato(c) },
        el("div", { class: "info" }, el("div", {}, c.cliente),
          el("small", {}, `${nomeMes(c.inicio).toLowerCase()} a ${nomeMes(ultimo).toLowerCase()} · ${feitos} de ${lista.length} recebidos`),
          aviso ? el("small", { class: "alerta" }, ` · ${aviso}`) : ""),
        el("span", { class: "valor" }, fmt(c.valor)));
    })
    : [el("li", { class: "vazio" }, "Nenhum contrato. Toque em + Novo contrato.")]));
}

async function marcarRecebido(r, recebido) {
  try {
    await store.atualizarRecebimento(r.id, { recebido, recebido_em: recebido ? (r.recebido_em || hojeISO()) : null });
    toast(recebido ? `${r.contratos?.cliente}: recebido` : `${r.contratos?.cliente}: a receber`);
    await carregarContratos();
  } catch (e) {
    falha(e);
  }
}

function abrirRecebimento(r) {
  estado.recebEditando = r;
  const f = $("#form-receb");
  f.reset();
  $("#erro-receb").textContent = "";
  $("#dlg-receb-titulo").textContent = `${r.contratos?.cliente || "Recebimento"} · ${nomeMes(r.competencia).toLowerCase()}`;
  f.valor.value = Number(r.valor).toFixed(2).replace(".", ",");
  f.recebido.checked = !!r.recebido;
  f.data.value = r.recebido_em || "";
  $("#dlg-receb").showModal();
}

async function salvarRecebimento(ev) {
  ev.preventDefault();
  const f = ev.target;
  const valor = paraNumero(f.valor.value);
  if (!(valor > 0)) { $("#erro-receb").textContent = "Informe um valor maior que zero."; return; }
  const recebido = f.recebido.checked;
  try {
    await store.atualizarRecebimento(estado.recebEditando.id, {
      valor, recebido, recebido_em: recebido ? (f.data.value || hojeISO()) : null,
    });
    $("#dlg-receb").close();
    toast("Recebimento salvo.");
    await carregarContratos();
  } catch (e) {
    $("#erro-receb").textContent = "Não salvou: " + (e?.message || "erro");
  }
}

function abrirContrato(c = null) {
  estado.contratoEditando = c;
  const f = $("#form-contrato");
  f.reset();
  $("#erro-contrato").textContent = "";
  $("#contrato-novo").hidden = !!c;
  $("#contrato-editar").hidden = !c;
  $("#encerrar-contrato").hidden = !c || !c.ativo;
  $("#dlg-contrato-titulo").textContent = c ? c.cliente : "Novo contrato";
  f.inicio.value = estado.comp.slice(0, 7);
  f.a_partir.value = estado.comp.slice(0, 7);
  if (c) {
    const lista = c.recebimentos || [];
    const ultimo = lista.map((r) => r.competencia).sort().pop();
    f.valor_edit.value = Number(c.valor).toFixed(2).replace(".", ",");
    $("#contrato-info").textContent = `${fmt(c.valor)} por mês · ${lista.filter((r) => r.recebido).length} de ${lista.length} recebidos · ` +
      `vigência de ${nomeMes(c.inicio).toLowerCase()} a ${ultimo ? nomeMes(ultimo).toLowerCase() : "—"}` +
      (c.observacao ? ` · ${c.observacao}` : "") + (c.ativo ? "" : " · encerrado");
  }
  $("#dlg-contrato").showModal();
}

async function salvarContrato(ev) {
  ev.preventDefault();
  const f = ev.target;
  const erro = (m) => { $("#erro-contrato").textContent = m; };
  const c = estado.contratoEditando;
  const botao = f.querySelector("button[type=submit]");
  botao.disabled = true;
  try {
    if (!c) {
      const cliente = f.cliente.value.trim();
      const valor = paraNumero(f.valor.value);
      const meses = Number(f.meses.value);
      if (!cliente) return erro("Informe o cliente.");
      if (!(valor > 0)) return erro("Informe um valor maior que zero.");
      if (!f.inicio.value) return erro("Informe o primeiro mês.");
      if (!(meses >= 1 && meses <= 120)) return erro("Validade entre 1 e 120 meses.");
      await store.criarContrato({
        cliente, valor, inicio: `${f.inicio.value}-01`, meses,
        dia: f.dia.value ? Number(f.dia.value) : null, observacao: f.obs.value.trim(),
      });
      toast(`${cliente}: ${meses} meses a receber lançados.`);
    } else {
      const valor = paraNumero(f.valor_edit.value);
      const renovar = Number(f.renovar.value) || 0;
      if (!(valor > 0)) return erro("Informe um valor maior que zero.");
      if (valor !== Number(c.valor)) {
        await store.reajustarContrato(c.id, valor, `${f.a_partir.value}-01`);
        c.valor = valor;
        toast("Novo valor aplicado nos meses ainda não recebidos.");
      }
      if (renovar > 0) {
        const ate = await store.renovarContrato(c, renovar);
        toast(`Renovado até ${nomeMes(ate).toLowerCase()}.`);
      }
    }
    $("#dlg-contrato").close();
    await carregarContratos();
  } catch (e) {
    erro("Não salvou: " + (e?.message || "erro"));
  } finally {
    botao.disabled = false;
  }
}

async function encerrarContrato() {
  const c = estado.contratoEditando;
  const aPartir = `${$("#form-contrato").a_partir.value}-01`;
  if (!confirm(`Encerrar o contrato de ${c.cliente}? Os meses ainda não recebidos a partir de ${nomeMes(aPartir).toLowerCase()} saem da lista. Os recebidos ficam.`)) return;
  try {
    await store.encerrarContrato(c.id, aPartir);
    $("#dlg-contrato").close();
    toast("Contrato encerrado.");
    await carregarContratos();
  } catch (e) {
    falha(e);
  }
}

function trocarAba(aba) {
  estado.aba = aba;
  ["mes", "fixos", "contratos", "ajustes"].forEach((a) => { $(`#aba-${a}`).hidden = a !== aba; });
  if (aba === "contratos") carregarContratos();
  document.querySelectorAll(".abas button").forEach((b) => b.classList.toggle("ativa", b.dataset.aba === aba));
  $("#novo-gasto").hidden = aba !== "mes";
  if (aba === "fixos") carregarFixos();
  if (aba === "ajustes") desenharAjustes();
}

async function desenharAjustes() {
  const s = await store.sessao();
  $("#form-orc").orc.value = String(Number(estado.orcamento).toFixed(2)).replace(".", ",");
  $("#info-conta").textContent = modoDemo ? "Modo demonstração (sem conta)." : `Conectado como ${s?.user?.email || "—"}.`;
  const fila = pendentes().length;
  $("#info-fila").textContent = fila ? `${fila} gasto(s) aguardando internet para subir.` : "Tudo sincronizado.";
  await carregarCategorias();
  desenharMinhasCategorias();
}

async function sincronizar() {
  const n = await store.enviarFila().catch(() => 0);
  if (n) {
    toast(`${n} gasto(s) guardado(s) enviados.`);
    await carregarMes();
  }
}

function atualizarOnline() {
  $("#offline").hidden = navigator.onLine;
  if (navigator.onLine) sincronizar();
}

async function entrarNoApp() {
  $("#tela-login").hidden = true;
  $("#app").hidden = false;
  await sincronizar();
  await Promise.all([carregarMes(), carregarCategorias(), store.mostrarContratos().then(aplicarModulo)]);
}

async function iniciar() {
  $("#demo").hidden = !modoDemo;
  await store.iniciar();

  const mudarMes = (n) => {
    estado.comp = somaMeses(estado.comp, n);
    carregarMes();
    if (estado.aba === "contratos") carregarContratos();
  };
  $("#mes-ant").onclick = () => mudarMes(-1);
  $("#mes-prox").onclick = () => mudarMes(1);

  $("#chk-contratos").addEventListener("change", async (ev) => {
    const ligar = ev.target.checked;
    try {
      await store.salvarMostrarContratos(ligar);
      aplicarModulo(ligar);
      toast(ligar ? "Módulo Contratos ligado." : "Módulo Contratos escondido.");
    } catch (e) {
      ev.target.checked = !ligar;
      falha(e);
    }
  });
  $("#novo-contrato").onclick = () => abrirContrato();
  $("#cancelar-contrato").onclick = () => $("#dlg-contrato").close();
  $("#encerrar-contrato").onclick = encerrarContrato;
  $("#form-contrato").addEventListener("submit", salvarContrato);
  $("#cancelar-receb").onclick = () => $("#dlg-receb").close();
  $("#form-receb").addEventListener("submit", salvarRecebimento);
  $("#form-receb").recebido.addEventListener("change", (ev) => {
    const f = ev.target.form;
    if (ev.target.checked && !f.data.value) f.data.value = hojeISO();
  });
  $("#novo-gasto").onclick = () => abrirGasto();
  $("#form-gasto").addEventListener("submit", salvarGasto);
  $("#cancelar-gasto").onclick = () => $("#dlg-gasto").close();
  $("#excluir-gasto").onclick = excluirGasto;
  $("#novo-fixo").onclick = () => abrirFixo();
  $("#form-fixo").addEventListener("submit", salvarFixo);
  $("#cancelar-fixo").onclick = () => $("#dlg-fixo").close();
  $("#encerrar-fixo").onclick = encerrarFixo;
  $("#exportar").onclick = exportar;
  document.querySelectorAll(".abas button").forEach((b) => { b.onclick = () => trocarAba(b.dataset.aba); });

  $("#form-orc").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const v = paraNumero(ev.target.orc.value);
    if (!(v > 0)) return toast("Informe um valor maior que zero.");
    try {
      await store.salvarOrcamento(v);
      estado.orcamento = v;
      toast("Orçamento salvo.");
      desenharMes();
    } catch (e) {
      falha(e);
    }
  });

  $("#form-fixo").categoria.addEventListener("change", async (ev) => {
    const sel = ev.target;
    if (sel.value !== "__nova") { sel.dataset.anterior = sel.value; return; }
    const nome = await novaCategoria();
    montarSelectCategorias(sel, nome || sel.dataset.anterior);
  });

  $("#abrir-orc-mes").onclick = abrirOrcMes;
  $("#fechar-orc").onclick = () => $("#dlg-orc").close();
  $("#form-ajuste").addEventListener("submit", salvarAjuste);
  $("#form-ajuste").motivo.addEventListener("change", (ev) => {
    $("#linha-motivo-outro").hidden = ev.target.value !== "__outro";
    if (ev.target.value === "Desconto no salário") $("#sinal-ajuste [data-sinal='-1']").click();
  });
  document.querySelectorAll("#sinal-ajuste button").forEach((b) => {
    b.onclick = () => {
      estado.sinalAjuste = Number(b.dataset.sinal);
      document.querySelectorAll("#sinal-ajuste button").forEach((x) => x.classList.toggle("sel", x === b));
    };
  });

  $("#nova-cat").onclick = async () => {
    if (await novaCategoria()) desenharMinhasCategorias();
  };

  $("#form-senha").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    if (f.nova.value !== f.repete.value) return toast("As duas senhas não são iguais.");
    try {
      await store.trocarSenha(f.nova.value);
      f.reset();
      toast("Senha trocada.");
    } catch (e) {
      falha(e);
    }
  });

  $("#sair").onclick = async () => {
    await store.sair();
    location.reload();
  };

  $("#form-login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    $("#erro-login").textContent = "";
    try {
      await store.entrar(f.email.value.trim(), f.senha.value);
      f.senha.value = "";
      await entrarNoApp();
    } catch (e) {
      $("#erro-login").textContent = e.message;
    }
  });

  window.addEventListener("online", atualizarOnline);
  window.addEventListener("offline", atualizarOnline);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("#app").hidden) carregarMes(); });
  atualizarOnline();

  if (await store.sessao()) await entrarNoApp();
  else $("#tela-login").hidden = false;
}

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

iniciar().catch((e) => {
  document.body.prepend(el("p", { class: "aviso aviso-offline" }, "O app não abriu: " + (e?.message || e)));
});
