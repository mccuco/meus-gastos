import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

export const CATEGORIAS = [
  "Mercado", "Alimentação", "Transporte", "Combustível", "Saúde", "Casa",
  "Moradia", "Lazer", "Educação", "Assinaturas", "Pessoal", "Outros",
];

export const modoDemo = !SUPABASE_URL || !SUPABASE_ANON_KEY;

const FILA = "cg.fila";

export function competenciaDe(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

export function somaMeses(comp, n) {
  const [a, m] = comp.split("-").map(Number);
  return competenciaDe(new Date(a, m - 1 + n, 1));
}

export function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function vencimentoDe(comp, dia) {
  if (!dia) return null;
  const [a, m] = comp.split("-").map(Number);
  const ultimo = new Date(a, m, 0).getDate();
  return `${comp.slice(0, 8)}${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}

function lerFila() {
  try { return JSON.parse(localStorage.getItem(FILA) || "[]"); } catch { return []; }
}

function gravarFila(itens) {
  try { localStorage.setItem(FILA, JSON.stringify(itens)); } catch { /* sem armazenamento */ }
}

export function pendentes() {
  return lerFila();
}

const CACHE_CATS = "cg.categorias";

function lerCacheCats() {
  try { return JSON.parse(localStorage.getItem(CACHE_CATS) || "[]"); } catch { return []; }
}

function gravarCacheCats(lista) {
  try { localStorage.setItem(CACHE_CATS, JSON.stringify(lista)); } catch { /* sem armazenamento */ }
}

export function nomeCategoriaValido(nome) {
  const n = String(nome || "").trim().replace(/\s+/g, " ");
  if (!n || n.length > 30) return null;
  return n.charAt(0).toUpperCase() + n.slice(1);
}

function erroDeRede(e) {
  return !navigator.onLine || /fetch|network|Failed/i.test(String(e?.message || e));
}

class SupabaseStore {
  async iniciar() {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/+esm");
    this.db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }

  async sessao() {
    const { data } = await this.db.auth.getSession();
    return data.session;
  }

  async entrar(email, senha) {
    const { error } = await this.db.auth.signInWithPassword({ email, password: senha });
    if (error) throw new Error("E-mail ou senha não conferem.");
  }

  async sair() {
    await this.db.auth.signOut();
  }

  async trocarSenha(nova) {
    const { error } = await this.db.auth.updateUser({ password: nova });
    if (error) throw error;
  }

  async ok(promessa) {
    const { data, error } = await promessa;
    if (error) throw error;
    return data;
  }

  listarMes(comp) {
    return this.ok(this.db.from("lancamentos").select("*").eq("competencia", comp)
      .order("tipo").order("data", { ascending: false, nullsFirst: false }).order("criado_em", { ascending: false }));
  }

  listarPeriodo(inicio, fimExclusivo) {
    return this.ok(this.db.from("lancamentos").select("*")
      .gte("competencia", inicio).lt("competencia", fimExclusivo)
      .order("competencia").order("tipo").order("data"));
  }

  async inserirLancamento(l) {
    try {
      return await this.ok(this.db.from("lancamentos").insert(l).select().single());
    } catch (e) {
      if (!erroDeRede(e)) throw e;
      gravarFila([...lerFila(), { ...l, _fila: crypto.randomUUID() }]);
      return { ...l, id: null, pendente: true };
    }
  }

  async enviarFila() {
    const fila = lerFila();
    if (!fila.length || !navigator.onLine) return 0;
    let enviados = 0;
    const resto = [];
    for (const item of fila) {
      const { _fila, ...l } = item;
      try {
        await this.ok(this.db.from("lancamentos").insert(l));
        enviados++;
      } catch {
        resto.push(item);
      }
    }
    gravarFila(resto);
    return enviados;
  }

  atualizarLancamento(id, patch) {
    return this.ok(this.db.from("lancamentos").update(patch).eq("id", id));
  }

  removerLancamento(id) {
    return this.ok(this.db.from("lancamentos").delete().eq("id", id));
  }

  listarFixos() {
    return this.ok(this.db.from("fixos").select("*").eq("ativo", true).order("valor", { ascending: false }));
  }

  criarFixo({ descricao, categoria, valor, dia, inicio, meses }) {
    return this.ok(this.db.rpc("criar_fixo", {
      p_descricao: descricao, p_categoria: categoria, p_valor: valor,
      p_dia: dia || null, p_inicio: inicio, p_meses: meses,
    }));
  }

  async atualizarDia(fixoId, dia) {
    await this.ok(this.db.from("fixos").update({ dia_vencimento: dia || null }).eq("id", fixoId));
    const futuros = await this.ok(this.db.from("lancamentos").select("id, competencia")
      .eq("fixo_id", fixoId).eq("pago", false));
    for (const l of futuros) {
      await this.ok(this.db.from("lancamentos").update({ vencimento: vencimentoDe(l.competencia, dia) }).eq("id", l.id));
    }
  }

  reajustarFixo(fixoId, valor, aPartir) {
    return this.ok(this.db.rpc("reajustar_fixo", { p_fixo: fixoId, p_valor: valor, p_a_partir: aPartir }));
  }

  async estenderFixo(fixo, meses) {
    const existentes = await this.ok(this.db.from("lancamentos").select("competencia")
      .eq("fixo_id", fixo.id).order("competencia", { ascending: false }).limit(1));
    const ultimo = existentes[0]?.competencia || competenciaDe(new Date());
    const novos = [];
    for (let i = 1; i <= meses; i++) {
      const comp = somaMeses(ultimo, i);
      novos.push({
        competencia: comp, vencimento: vencimentoDe(comp, fixo.dia_vencimento),
        descricao: fixo.descricao, categoria: fixo.categoria, valor: fixo.valor,
        tipo: "fixo", fixo_id: fixo.id,
      });
    }
    await this.ok(this.db.from("lancamentos").insert(novos));
    return somaMeses(ultimo, meses);
  }

  async encerrarFixo(fixoId, aPartir) {
    await this.ok(this.db.from("lancamentos").delete()
      .eq("fixo_id", fixoId).eq("pago", false).gte("competencia", aPartir));
    await this.ok(this.db.from("fixos").update({ ativo: false }).eq("id", fixoId));
  }

  async ultimoMesDoFixo(fixoId) {
    const r = await this.ok(this.db.from("lancamentos").select("competencia")
      .eq("fixo_id", fixoId).order("competencia", { ascending: false }).limit(1));
    return r[0]?.competencia || null;
  }

  async orcamento() {
    const r = await this.ok(this.db.from("config").select("orcamento_mensal").maybeSingle());
    return r ? Number(r.orcamento_mensal) : 6000;
  }

  async salvarOrcamento(valor) {
    const s = await this.sessao();
    return this.ok(this.db.from("config").upsert(
      { user_id: s.user.id, orcamento_mensal: valor, atualizado_em: new Date().toISOString() },
      { onConflict: "user_id" },
    ));
  }

  async listarCategorias() {
    try {
      const r = await this.ok(this.db.from("categorias").select("id, nome").order("nome"));
      gravarCacheCats(r);
      return r;
    } catch (e) {
      if (erroDeRede(e)) return lerCacheCats();
      if (/categorias/i.test(String(e?.message))) return [];
      throw e;
    }
  }

  async criarCategoria(nome) {
    try {
      return await this.ok(this.db.from("categorias").insert({ nome }).select("id, nome").single());
    } catch (e) {
      if (e?.code === "23505") throw new Error(`A categoria "${nome}" já existe.`);
      if (/categorias/i.test(String(e?.message)) && !erroDeRede(e)) {
        throw new Error("O banco ainda não tem a tabela de categorias: rode o 04-categorias.sql no Supabase.");
      }
      throw e;
    }
  }

  removerCategoria(id) {
    return this.ok(this.db.from("categorias").delete().eq("id", id));
  }

  async listarAjustes(comp) {
    try {
      return await this.ok(this.db.from("orcamento_ajustes").select("*").eq("competencia", comp).order("criado_em"));
    } catch (e) {
      if (/orcamento_ajustes/i.test(String(e?.message)) || erroDeRede(e)) return [];
      throw e;
    }
  }

  async criarAjuste(a) {
    try {
      return await this.ok(this.db.from("orcamento_ajustes").insert(a).select().single());
    } catch (e) {
      if (/orcamento_ajustes/i.test(String(e?.message)) && !erroDeRede(e)) {
        throw new Error("O banco ainda não tem a tabela de ajustes: rode o 05-orcamento-do-mes.sql no Supabase.");
      }
      throw e;
    }
  }

  removerAjuste(id) {
    return this.ok(this.db.from("orcamento_ajustes").delete().eq("id", id));
  }

  async mostrarContratos() {
    try {
      const r = await this.ok(this.db.from("config").select("mostrar_contratos").maybeSingle());
      return !!r?.mostrar_contratos;
    } catch {
      return false;
    }
  }

  async salvarMostrarContratos(valor) {
    const s = await this.sessao();
    try {
      return await this.ok(this.db.from("config").upsert(
        { user_id: s.user.id, mostrar_contratos: valor, atualizado_em: new Date().toISOString() },
        { onConflict: "user_id" },
      ));
    } catch (e) {
      if (/mostrar_contratos/i.test(String(e?.message))) {
        throw new Error("O banco ainda não tem o módulo Contratos: rode o 06-contratos.sql no Supabase.");
      }
      throw e;
    }
  }

  listarContratos() {
    return this.ok(this.db.from("contratos").select("*, recebimentos(competencia, recebido)")
      .order("ativo", { ascending: false }).order("cliente"));
  }

  criarContrato({ cliente, valor, inicio, meses, dia, observacao }) {
    return this.ok(this.db.rpc("criar_contrato", {
      p_cliente: cliente, p_valor: valor, p_inicio: inicio, p_meses: meses,
      p_dia: dia || null, p_observacao: observacao || null,
    }));
  }

  listarRecebimentos(comp) {
    return this.ok(this.db.from("recebimentos").select("*, contratos(cliente)")
      .eq("competencia", comp).order("previsto_em", { nullsFirst: false }));
  }

  atualizarRecebimento(id, patch) {
    return this.ok(this.db.from("recebimentos").update(patch).eq("id", id));
  }

  async renovarContrato(contrato, meses) {
    const ult = await this.ok(this.db.from("recebimentos").select("competencia")
      .eq("contrato_id", contrato.id).order("competencia", { ascending: false }).limit(1));
    const ultimo = ult[0]?.competencia || somaMeses(contrato.inicio, contrato.meses - 1);
    const novos = [];
    for (let i = 1; i <= meses; i++) {
      const comp = somaMeses(ultimo, i);
      novos.push({ contrato_id: contrato.id, competencia: comp, valor: contrato.valor, previsto_em: vencimentoDe(comp, contrato.dia_recebimento) });
    }
    await this.ok(this.db.from("recebimentos").insert(novos));
    await this.ok(this.db.from("contratos").update({ meses: contrato.meses + meses, ativo: true }).eq("id", contrato.id));
    return somaMeses(ultimo, meses);
  }

  async reajustarContrato(id, valor, aPartir) {
    await this.ok(this.db.from("contratos").update({ valor }).eq("id", id));
    await this.ok(this.db.from("recebimentos").update({ valor })
      .eq("contrato_id", id).eq("recebido", false).gte("competencia", aPartir));
  }

  async encerrarContrato(id, aPartir) {
    await this.ok(this.db.from("recebimentos").delete()
      .eq("contrato_id", id).eq("recebido", false).gte("competencia", aPartir));
    await this.ok(this.db.from("contratos").update({ ativo: false }).eq("id", id));
  }
}

class DemoStore {
  chave = "cg.demo";

  async iniciar() {
    if (!this.ler()) this.semear();
  }

  ler() {
    try { return JSON.parse(localStorage.getItem(this.chave)); } catch { return null; }
  }

  gravar(d) {
    try { localStorage.setItem(this.chave, JSON.stringify(d)); } catch { /* sem armazenamento */ }
  }

  semear() {
    this.gravar({ fixos: [], lancamentos: [], orcamento: 6000 });
    const inicio = competenciaDe(new Date());
    [["Aluguel de exemplo", "Moradia", 1500, 5], ["Internet de exemplo", "Casa", 120, 10]]
      .forEach(([descricao, categoria, valor, dia]) => this.criarFixo({ descricao, categoria, valor, dia, inicio, meses: 12 }));
    const d = this.ler();
    d.lancamentos.push({ id: crypto.randomUUID(), competencia: inicio, data: hojeISO(), vencimento: null,
      descricao: "Mercado de exemplo", categoria: "Mercado", valor: 230.5, tipo: "variavel", fixo_id: null,
      pago: true, criado_em: new Date().toISOString() });
    this.gravar(d);
  }

  async sessao() { return { user: { email: "demonstração" } }; }
  async entrar() {}
  async sair() {}
  async trocarSenha() {}
  async enviarFila() { return 0; }

  async listarMes(comp) {
    return this.ler().lancamentos.filter((l) => l.competencia === comp)
      .sort((a, b) => a.tipo.localeCompare(b.tipo) || String(b.data).localeCompare(String(a.data)));
  }

  async listarPeriodo(inicio, fim) {
    return this.ler().lancamentos.filter((l) => l.competencia >= inicio && l.competencia < fim)
      .sort((a, b) => a.competencia.localeCompare(b.competencia));
  }

  async inserirLancamento(l) {
    const d = this.ler();
    const novo = { id: crypto.randomUUID(), fixo_id: null, vencimento: null, criado_em: new Date().toISOString(), ...l };
    d.lancamentos.push(novo);
    this.gravar(d);
    return novo;
  }

  async atualizarLancamento(id, patch) {
    const d = this.ler();
    Object.assign(d.lancamentos.find((l) => l.id === id), patch);
    this.gravar(d);
  }

  async removerLancamento(id) {
    const d = this.ler();
    d.lancamentos = d.lancamentos.filter((l) => l.id !== id);
    this.gravar(d);
  }

  async listarFixos() {
    return this.ler().fixos.filter((f) => f.ativo).sort((a, b) => b.valor - a.valor);
  }

  async criarFixo({ descricao, categoria, valor, dia, inicio, meses }) {
    const d = this.ler();
    const fixo = { id: crypto.randomUUID(), descricao, categoria, valor, dia_vencimento: dia || null, ativo: true };
    d.fixos.push(fixo);
    const base = competenciaDe(new Date(inicio + "T12:00:00"));
    for (let i = 0; i < meses; i++) {
      const comp = somaMeses(base, i);
      d.lancamentos.push({ id: crypto.randomUUID(), competencia: comp, data: null, vencimento: vencimentoDe(comp, dia),
        descricao, categoria, valor, tipo: "fixo", fixo_id: fixo.id, pago: false, criado_em: new Date().toISOString() });
    }
    this.gravar(d);
    return fixo.id;
  }

  async atualizarDia(fixoId, dia) {
    const d = this.ler();
    d.fixos.find((f) => f.id === fixoId).dia_vencimento = dia || null;
    d.lancamentos.filter((l) => l.fixo_id === fixoId && !l.pago).forEach((l) => { l.vencimento = vencimentoDe(l.competencia, dia); });
    this.gravar(d);
  }

  async reajustarFixo(fixoId, valor, aPartir) {
    const d = this.ler();
    d.fixos.find((f) => f.id === fixoId).valor = valor;
    const alvo = d.lancamentos.filter((l) => l.fixo_id === fixoId && !l.pago && l.competencia >= aPartir);
    alvo.forEach((l) => { l.valor = valor; });
    this.gravar(d);
    return alvo.length;
  }

  async estenderFixo(fixo, meses) {
    const d = this.ler();
    const ultimo = d.lancamentos.filter((l) => l.fixo_id === fixo.id).map((l) => l.competencia).sort().pop() || competenciaDe(new Date());
    for (let i = 1; i <= meses; i++) {
      const comp = somaMeses(ultimo, i);
      d.lancamentos.push({ id: crypto.randomUUID(), competencia: comp, data: null, vencimento: vencimentoDe(comp, fixo.dia_vencimento),
        descricao: fixo.descricao, categoria: fixo.categoria, valor: fixo.valor, tipo: "fixo", fixo_id: fixo.id,
        pago: false, criado_em: new Date().toISOString() });
    }
    this.gravar(d);
    return somaMeses(ultimo, meses);
  }

  async encerrarFixo(fixoId, aPartir) {
    const d = this.ler();
    d.lancamentos = d.lancamentos.filter((l) => !(l.fixo_id === fixoId && !l.pago && l.competencia >= aPartir));
    d.fixos.find((f) => f.id === fixoId).ativo = false;
    this.gravar(d);
  }

  async ultimoMesDoFixo(fixoId) {
    return this.ler().lancamentos.filter((l) => l.fixo_id === fixoId).map((l) => l.competencia).sort().pop() || null;
  }

  async orcamento() { return this.ler().orcamento; }

  async salvarOrcamento(valor) {
    const d = this.ler();
    d.orcamento = valor;
    this.gravar(d);
  }

  async listarCategorias() {
    return [...(this.ler().categorias || [])].sort((a, b) => a.nome.localeCompare(b.nome));
  }

  async criarCategoria(nome) {
    const d = this.ler();
    d.categorias = d.categorias || [];
    if (d.categorias.some((c) => c.nome.toLowerCase() === nome.toLowerCase())) {
      throw new Error(`A categoria "${nome}" já existe.`);
    }
    const nova = { id: crypto.randomUUID(), nome };
    d.categorias.push(nova);
    this.gravar(d);
    return nova;
  }

  async removerCategoria(id) {
    const d = this.ler();
    d.categorias = (d.categorias || []).filter((c) => c.id !== id);
    this.gravar(d);
  }

  async listarAjustes(comp) {
    return (this.ler().ajustes || []).filter((a) => a.competencia === comp);
  }

  async criarAjuste(a) {
    const d = this.ler();
    const novo = { id: crypto.randomUUID(), criado_em: new Date().toISOString(), ...a };
    d.ajustes = [...(d.ajustes || []), novo];
    this.gravar(d);
    return novo;
  }

  async removerAjuste(id) {
    const d = this.ler();
    d.ajustes = (d.ajustes || []).filter((a) => a.id !== id);
    this.gravar(d);
  }

  async mostrarContratos() { return !!this.ler().mostrarContratos; }

  async salvarMostrarContratos(valor) {
    const d = this.ler();
    d.mostrarContratos = valor;
    this.gravar(d);
  }

  async listarContratos() {
    const d = this.ler();
    return (d.contratos || []).map((c) => ({
      ...c,
      recebimentos: (d.recebimentos || []).filter((r) => r.contrato_id === c.id)
        .map((r) => ({ competencia: r.competencia, recebido: r.recebido })),
    })).sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.cliente.localeCompare(b.cliente));
  }

  async criarContrato({ cliente, valor, inicio, meses, dia, observacao }) {
    const d = this.ler();
    const base = competenciaDe(new Date(inicio + "T12:00:00"));
    const c = { id: crypto.randomUUID(), cliente, valor, inicio: base, meses, dia_recebimento: dia || null,
      observacao: observacao || null, ativo: true };
    d.contratos = [...(d.contratos || []), c];
    d.recebimentos = d.recebimentos || [];
    for (let i = 0; i < meses; i++) {
      const comp = somaMeses(base, i);
      d.recebimentos.push({ id: crypto.randomUUID(), contrato_id: c.id, competencia: comp, valor,
        previsto_em: vencimentoDe(comp, dia), recebido: false, recebido_em: null });
    }
    this.gravar(d);
    return c.id;
  }

  async listarRecebimentos(comp) {
    const d = this.ler();
    return (d.recebimentos || []).filter((r) => r.competencia === comp).map((r) => ({
      ...r, contratos: { cliente: (d.contratos || []).find((c) => c.id === r.contrato_id)?.cliente },
    }));
  }

  async atualizarRecebimento(id, patch) {
    const d = this.ler();
    Object.assign(d.recebimentos.find((r) => r.id === id), patch);
    this.gravar(d);
  }

  async renovarContrato(contrato, meses) {
    const d = this.ler();
    const ultimo = d.recebimentos.filter((r) => r.contrato_id === contrato.id).map((r) => r.competencia).sort().pop()
      || somaMeses(contrato.inicio, contrato.meses - 1);
    for (let i = 1; i <= meses; i++) {
      const comp = somaMeses(ultimo, i);
      d.recebimentos.push({ id: crypto.randomUUID(), contrato_id: contrato.id, competencia: comp, valor: contrato.valor,
        previsto_em: vencimentoDe(comp, contrato.dia_recebimento), recebido: false, recebido_em: null });
    }
    const c = d.contratos.find((x) => x.id === contrato.id);
    c.meses += meses;
    c.ativo = true;
    this.gravar(d);
    return somaMeses(ultimo, meses);
  }

  async reajustarContrato(id, valor, aPartir) {
    const d = this.ler();
    d.contratos.find((c) => c.id === id).valor = valor;
    d.recebimentos.filter((r) => r.contrato_id === id && !r.recebido && r.competencia >= aPartir).forEach((r) => { r.valor = valor; });
    this.gravar(d);
  }

  async encerrarContrato(id, aPartir) {
    const d = this.ler();
    d.recebimentos = d.recebimentos.filter((r) => !(r.contrato_id === id && !r.recebido && r.competencia >= aPartir));
    d.contratos.find((c) => c.id === id).ativo = false;
    this.gravar(d);
  }
}

export const store = modoDemo ? new DemoStore() : new SupabaseStore();
