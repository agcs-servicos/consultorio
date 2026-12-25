// Camada de dados: Supabase quando configurado, memória no modo demonstração.
(() => {
  const C = window.CONFIG;
  const COLS_MATERIAL = ["id", "nome", "categoria", "unidade", "minimo", "custo", "fornecedor", "lote", "validade", "ativo"];

  function supabaseApi() {
    const sb = supabase.createClient(C.supabaseUrl.trim(), C.supabaseKey.trim());
    const ok = (r) => { if (r.error) throw r.error; return r.data; };
    // O Supabase devolve no máximo 1000 linhas por vez; busca em páginas até acabar.
    async function todas(montar) {
      const out = [];
      for (let i = 0; ; i += 1000) {
        const lote = ok(await montar().range(i, i + 999));
        out.push(...lote);
        if (lote.length < 1000) return out;
      }
    }
    const COMPLETO = "*, itens:atendimento_itens(*), materiais:atendimento_materiais(*)";
    return {
      demo: false,
      aoMudarLogin: (f) => sb.auth.onAuthStateChange((ev) => setTimeout(() => f(ev), 0)),
      logado: async () => !!(await sb.auth.getSession()).data.session,
      entrar: async (email, password) => ok(await sb.auth.signInWithPassword({ email, password })),
      sair: () => sb.auth.signOut({ scope: "local" }),
      recuperar: async (email) => ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split(/[?#]/)[0] })),
      trocarSenha: async (password) => ok(await sb.auth.updateUser({ password })),
      autorizado: async () => ok(await sb.rpc("eh_equipe")),
      listar: (t) => todas(() => { const q = sb.from(t).select("*"); return (t === "orcamentos" ? q.order("data", { ascending: false }).order("criado_em", { ascending: false }) : q.order("nome")).order("id"); }),
      lerConfig: async () => ok(await sb.from("configuracao").select("dados").eq("id", 1).maybeSingle())?.dados || {},
      salvarConfig: async (dados) => ok(await sb.from("configuracao").upsert({ id: 1, dados })),
      salvar: async (t, obj, novo) => novo
        ? ok(await sb.from(t).insert(obj))
        : ok(await sb.from(t).update(obj).eq("id", obj.id)),
      atendimentos: (pid) => todas(() => sb.from("atendimentos").select(COMPLETO).eq("paciente_id", pid)
        .order("data", { ascending: false }).order("criado_em", { ascending: false }).order("id")),
      recentes: async () => ok(await sb.from("atendimentos").select("*, itens:atendimento_itens(nome)")
        .eq("anulado", false).order("data", { ascending: false }).order("criado_em", { ascending: false }).limit(8)),
      retornos: async (de, ate) => ok(await sb.from("atendimentos").select("id, paciente_id, retorno, data")
        .eq("anulado", false).gte("retorno", de).lte("retorno", ate).order("retorno").limit(200)),
      salvarAtendimento: async (p) => ok(await sb.rpc("salvar_atendimento", { p })),
      anular: async (p_id, p_motivo) => ok(await sb.rpc("anular_atendimento", { p_id, p_motivo })),
      agenda: async (de, ate) => ok(await sb.from("agenda").select("*").gte("inicio", de).lt("inicio", ate).order("inicio").limit(1000)),
      agendaPaciente: async (pid, de) => ok(await sb.from("agenda").select("*").eq("paciente_id", pid).gte("inicio", de).order("inicio").limit(50)),
      periodo: async (de, ate) => {
        const [atend, desp] = await Promise.all([
          todas(() => sb.from("atendimentos").select("id, paciente_id, data, valor, pago, forma_pagamento, itens:atendimento_itens(servico_id, nome, preco), materiais:atendimento_materiais(material_id, quantidade, custo_unit)").eq("anulado", false).gte("data", de).lte("data", ate).order("data").order("id")),
          todas(() => sb.from("despesas").select("*").gte("data", de).lte("data", ate).order("data", { ascending: false }).order("id")),
        ]);
        return { atend, desp };
      },
      apagarDespesa: async (id) => ok(await sb.from("despesas").delete().eq("id", id)),
      fichas: async () => ok(await sb.from("fichas").select("*").in("situacao", ["enviada", "recebida"]).order("criado_em", { ascending: false }).limit(500)),
      criarFicha: async (f) => ok(await sb.from("fichas").insert(f).select().single()),
      descartarFicha: async (id) => ok(await sb.from("fichas").update({ situacao: "descartada", dados: null }).eq("id", id)),
      aprovarFicha: async (p_ficha, p_paciente, p) => ok(await sb.rpc("aprovar_ficha", { p_ficha, p_paciente, p })),
      fichaAbrir: async (p_token) => ok(await sb.rpc("ficha_abrir", { p_token })),
      fichaEnviar: async (p_token, p, p_consentimento) => ok(await sb.rpc("ficha_enviar", { p_token, p, p_consentimento })),
      avisos: {
        chave: async () => ok(await sb.functions.invoke("avisos", { body: { acao: "chave" } })).publica,
        teste: async (endpoint) => ok(await sb.functions.invoke("avisos", { body: { acao: "teste", endpoint } })),
        ler: async (endpoint) => ok(await sb.from("inscricoes").select("antecedencia_min, resumo_hora").eq("endpoint", endpoint).maybeSingle()),
        salvar: async (s, p_antecedencia, p_resumo) => ok(await sb.rpc("salvar_inscricao", { p_endpoint: s.endpoint, p_p256dh: s.keys.p256dh, p_auth: s.keys.auth, p_antecedencia, p_resumo })),
        remover: async (endpoint) => ok(await sb.from("inscricoes").delete().eq("endpoint", endpoint)),
      },
      movimentar: async (material_id, delta, motivo) => ok(await sb.from("movimentos").insert({ material_id, delta, motivo })),
      movimentos: async (id) => ok(await sb.from("movimentos").select("*").eq("material_id", id).order("id", { ascending: false }).limit(50)),
      backup: async () => {
        const chave = { atendimento_materiais: "atendimento_id" };
        const out = {};
        for (const t of ["pacientes", "servicos", "materiais", "atendimentos", "atendimento_itens", "atendimento_materiais", "movimentos", "atendimento_versoes", "orcamentos", "configuracao", "agenda", "fichas", "despesas"]) {
          out[t] = await todas(() => {
            const q = sb.from(t).select("*").order(chave[t] || "id");
            return t === "atendimento_materiais" ? q.order("material_id") : q;
          });
        }
        return out;
      },
    };
  }

  function demoApi() {
    const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoLocal(d); };
    const cp0 = (x) => structuredClone(x);
    const M = (id, nome, categoria, unidade, quantidade, minimo, custo, validade) =>
      ({ id, nome, categoria, unidade, quantidade, minimo, custo, validade, fornecedor: null, lote: null, ativo: true });
    const S = (id, nome, categoria, preco, duracao_min, materiais) => ({ id, nome, categoria, preco, duracao_min, materiais, observacoes: null, ativo: true });
    const P = (id, nome, nascimento, telefone, extra) => ({ id, nome, nascimento, telefone, cpf: null, email: null, endereco: null,
      responsavel: null, alergias: null, medicamentos: null, condicoes: null, observacoes: null, ativo: true, ...extra });
    const db = {
      materiais: [
        M("m1", "Resina composta A2", "Restauração", "seringa", 4, 2, 89.9, dia(300)),
        M("m2", "Anestésico (tubete)", "Anestesia", "un", 12, 20, 3.2, dia(200)),
        M("m3", "Luva de procedimento M", "Descartáveis", "caixa", 6, 2, 38, null),
        M("m4", "Ácido fosfórico 37%", "Restauração", "seringa", 3, 1, 12.5, dia(25)),
        M("m5", "Pasta profilática", "Prevenção", "un", 2, 1, 14, dia(400)),
      ],
      servicos: [
        S("s1", "Consulta / avaliação", "Clínica geral", 120, 30, []),
        S("s2", "Limpeza (profilaxia)", "Prevenção", 180, 45, [{ material_id: "m5", quantidade: 0.1 }]),
        S("s3", "Restauração em resina", "Restauração", 250, 60, [{ material_id: "m1", quantidade: 0.2 }, { material_id: "m2", quantidade: 1 }]),
      ],
      pacientes: [
        P("p1", "Ana Exemplo", "1988-04-12", "71900000001", { alergias: "Penicilina", condicoes: "Hipertensão", medicamentos: "Losartana" }),
        P("p2", "Bruno Exemplo", "1995-09-30", "71900000002"),
        P("p3", "Caio Exemplo", "2017-01-20", "71900000003", { responsavel: "Débora Exemplo (mãe)" }),
      ],
      atendimentos: [
        { id: "a1", paciente_id: "p1", data: dia(-20), descricao: "Avaliação inicial. Cárie oclusal no 16 e no 26.", valor: 120, pago: 120, forma_pagamento: "Pix", retorno: null, anulado: false,
          itens: [{ servico_id: "s1", nome: "Consulta / avaliação", dente: null, preco: 120 }], materiais: [] },
        { id: "a2", paciente_id: "p1", data: dia(-6), descricao: "Restauração classe I em resina A2. Sem intercorrências.", valor: 250, pago: 100, forma_pagamento: "Cartão de crédito", retorno: dia(5), anulado: false,
          itens: [{ servico_id: "s3", nome: "Restauração em resina", dente: "16", preco: 250 }], materiais: [{ material_id: "m1", quantidade: 0.2 }, { material_id: "m2", quantidade: 1 }] },
        { id: "a3", paciente_id: "p3", data: dia(-2), descricao: "Profilaxia e orientação de higiene.", valor: 180, pago: 180, forma_pagamento: "Pix", retorno: dia(-1), anulado: false,
          itens: [{ servico_id: "s2", nome: "Limpeza (profilaxia)", dente: null, preco: 180 }], materiais: [{ material_id: "m5", quantidade: 0.1 }] },
      ],
      movimentos: [],
      despesas: [],
      fichas: [{ id: "f1", token: "demo1", paciente_id: "p1", nome: "Ana Exemplo", telefone: "71900000001", situacao: "recebida", recebida_em: new Date().toISOString(), expira_em: dia(7),
        dados: { nome: "Ana Exemplo", nascimento: "1988-04-12", cpf: null, telefone: "71900000001", email: "ana@exemplo.com", endereco: "Rua das Flores, 10", responsavel: null, alergias: "Não tem", condicoes: "Pressão alta, Diabetes", medicamentos: "Losartana, metformina", observacoes: null } }],
      orcamentos: [],
      agenda: [["p2", 0, "09:00", "s2", 45, "confirmado"], ["p1", 0, "10:00", "s3", 60, "marcado"], ["p3", 0, "14:30", "s1", 30, "marcado"], ["p1", 5, "10:00", "s3", 60, "marcado"], ["p2", 1, "08:30", "s1", 30, "marcado"]]
        .map(([paciente_id, n, h, servico_id, duracao_min, situacao], i) => ({ id: "g" + i, paciente_id, servico_id, inicio: new Date(`${dia(n)}T${h}:00-03:00`).toISOString(), duracao_min, situacao, observacoes: null })),
      config: { aluguel_valor: 200, aluguel_horas: 4, fixos: [{ nome: "Contador", valor: 150 }, { nome: "Internet e telefone", valor: 120 }, { nome: "CRO (rateado)", valor: 60 }], horas_mes: 60, hora_trabalho: 60, imposto: 6, margem: 25, validade_dias: 30,
        desc_pix: 5, desc_dinheiro: 5, desc_debito: 0, desc_credito: 0, taxa_debito: 1.5, taxa_credito: 3, parcelas: { 2: 4, 3: 5, 4: 6, 5: 7, 6: 8 } },
    };
    // meses anteriores fictícios, sempre iguais, para o painel ter o que mostrar
    [["p4", "Davi Exemplo"], ["p5", "Elisa Exemplo"], ["p6", "Fábio Exemplo"]].forEach(([id, nome]) => db.pacientes.push(P(id, nome, "1990-06-15", null)));
    [9, 12, 11, 15, 17].forEach((qtd, m) => {
      const h = new Date(), em = (n) => isoLocal(new Date(h.getFullYear(), h.getMonth() - 5 + m, n));
      for (let i = 0; i < qtd; i++) {
        const s = db.servicos[[0, 2, 1, 2, 0, 2, 1][(i + m) % 7]], devendo = i === 3 && m === 4;
        db.atendimentos.push({ id: `h${m}-${i}`, paciente_id: "p" + (4 + (i % 3)), data: em(2 + Math.floor(i * 1.5)), descricao: "Registro fictício.", valor: s.preco, pago: devendo ? 0 : s.preco, retorno: null, anulado: false,
          forma_pagamento: devendo ? null : ["Pix", "Cartão de crédito", "Pix", "Crédito em 3x", "Dinheiro"][i % 5], itens: [{ servico_id: s.id, nome: s.nome, dente: null, preco: s.preco }], materiais: cp0(s.materiais) });
      }
      db.despesas.push({ id: "d" + m, data: em(10), categoria: "Laboratório", descricao: "Prótese", valor: 120 + m * 30 });
      if (m > 2) db.despesas.push({ id: "e" + m, data: em(5), categoria: "Marketing", descricao: "Anúncio", valor: 150 });
    });
    const cp = (x) => structuredClone(x);
    const porData = (a, b) => b.data.localeCompare(a.data);
    const mover = (material_id, delta, motivo) => {
      const m = db.materiais.find((x) => x.id === material_id);
      m.quantidade = +(m.quantidade + delta).toFixed(4);
      db.movimentos.unshift({ material_id, delta, motivo, criado_em: new Date().toISOString() });
    };
    return {
      demo: true, aoMudarLogin() {}, logado: async () => true, autorizado: async () => true, sair: async () => {},
      listar: async (t) => cp(db[t]).sort((a, b) => (t === "orcamentos" ? b.data.localeCompare(a.data) : a.nome.localeCompare(b.nome))),
      lerConfig: async () => cp(db.config),
      salvarConfig: async (c) => { db.config = cp(c); },
      salvar: async (t, o, novo) => { novo ? db[t].push({ ativo: true, quantidade: 0, materiais: [], ...cp(o) }) : Object.assign(db[t].find((x) => x.id === o.id), cp(o)); },
      atendimentos: async (pid) => cp(db.atendimentos.filter((a) => a.paciente_id === pid).sort(porData)),
      recentes: async () => cp(db.atendimentos.filter((a) => !a.anulado).sort(porData).slice(0, 8)),
      retornos: async (de, ate) => cp(db.atendimentos.filter((a) => !a.anulado && a.retorno >= de && a.retorno <= ate).sort((a, b) => a.retorno.localeCompare(b.retorno))),
      salvarAtendimento: async (p) => {
        const velho = db.atendimentos.find((a) => a.id === p.id);
        (velho?.materiais || []).forEach((m) => mover(m.material_id, m.quantidade, "Edição de atendimento"));
        p.materiais.forEach((m) => mover(m.material_id, -m.quantidade, "Atendimento"));
        velho ? Object.assign(velho, cp(p), { atualizado_em: new Date().toISOString() }) : db.atendimentos.push({ ...cp(p), anulado: false });
      },
      anular: async (id, motivo) => {
        const a = db.atendimentos.find((x) => x.id === id);
        a.materiais.forEach((m) => mover(m.material_id, m.quantidade, "Atendimento anulado"));
        Object.assign(a, { anulado: true, anulado_motivo: motivo });
      },
      agenda: async (de, ate) => cp(db.agenda.filter((a) => Date.parse(a.inicio) >= Date.parse(de) && Date.parse(a.inicio) < Date.parse(ate)).sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio))),
      agendaPaciente: async (pid, de) => cp(db.agenda.filter((a) => a.paciente_id === pid && Date.parse(a.inicio) >= Date.parse(de)).sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio))),
      periodo: async (de, ate) => cp({ atend: db.atendimentos.filter((a) => !a.anulado && a.data >= de && a.data <= ate), desp: db.despesas.filter((x) => x.data >= de && x.data <= ate).sort(porData) }),
      apagarDespesa: async (id) => { db.despesas = db.despesas.filter((x) => x.id !== id); },
      fichas: async () => cp(db.fichas.filter((f) => f.situacao === "enviada" || f.situacao === "recebida")),
      criarFicha: async (f) => { const n = { id: "f" + Date.now(), token: "demo" + Date.now(), situacao: "enviada", expira_em: dia(7), ...f }; db.fichas.unshift(n); return cp(n); },
      descartarFicha: async (id) => { db.fichas.find((f) => f.id === id).situacao = "descartada"; },
      aprovarFicha: async (fid, pid, p) => { const x = db.pacientes.find((y) => y.id === pid); x ? Object.assign(x, cp(p)) : db.pacientes.push({ id: pid, ativo: true, ...cp(p) }); db.fichas.find((f) => f.id === fid).situacao = "aprovada"; },
      fichaAbrir: async (t) => { const f = db.fichas.find((x) => x.token === t && x.situacao === "enviada"); return f ? { ok: true, nome: f.nome.split(" ")[0] } : { ok: false }; },
      fichaEnviar: async (t, p) => { const f = db.fichas.find((x) => x.token === t && x.situacao === "enviada"); if (!f) return false; Object.assign(f, { situacao: "recebida", dados: cp(p), recebida_em: new Date().toISOString() }); return true; },
      movimentar: async (id, delta, motivo) => mover(id, delta, motivo),
      movimentos: async (id) => cp(db.movimentos.filter((m) => m.material_id === id)),
      backup: async () => cp(db),
    };
  }

  window.isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  window.COLS_MATERIAL = COLS_MATERIAL;
  window.criarApi = () => (C.supabaseUrl && C.supabaseKey ? supabaseApi() : demoApi());
})();
