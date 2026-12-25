// Conta do orçamento. Sem tela e sem banco, para poder ser testada sozinha.
(function (raiz) {
  const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const tem = (v) => v !== null && v !== undefined && v !== "";

  // itens: [{servico_id, nome, dente, qtd, minutos}]
  function custos(itens, laboratorio, cfg, servicos, materiais) {
    const falta = new Set();
    let mat = 0, minutos = 0;
    for (const i of itens) {
      const s = servicos.find((x) => x.id === i.servico_id);
      const q = i.qtd || 1;
      minutos += (i.minutos || 0) * q;
      if (!i.minutos) falta.add(`o tempo de ${i.nome}`);
      if (s && !s.materiais.length) falta.add(`o material gasto em ${i.nome}`);
      for (const m of s ? s.materiais : []) {
        const mm = materiais.find((x) => x.id === m.material_id);
        if (!mm || !tem(mm.custo)) falta.add(`o custo de ${mm ? mm.nome : "um material"}`);
        else mat += mm.custo * m.quantidade * q;
      }
    }
    const horas = minutos / 60;
    if (!tem(cfg.aluguel_valor) || !(cfg.aluguel_horas > 0)) falta.add("o aluguel da sala");
    const somaFixos = (cfg.fixos || []).reduce((t, f) => t + (f.valor || 0), 0);
    if (!(cfg.fixos || []).length) falta.add("os custos fixos do mês");
    else if (!(cfg.horas_mes > 0)) falta.add("as horas trabalhadas no mês");
    if (!tem(cfg.hora_trabalho)) falta.add("o valor da hora de trabalho");
    if (!tem(cfg.imposto)) falta.add("o imposto");
    if (!tem(cfg.margem)) falta.add("a margem de lucro");
    const o = {
      minutos,
      materiais: r2(mat),
      aluguel: r2(cfg.aluguel_horas > 0 ? (cfg.aluguel_valor || 0) / cfg.aluguel_horas * horas : 0),
      fixos: r2(cfg.horas_mes > 0 ? somaFixos / cfg.horas_mes * horas : 0),
      trabalho: r2((cfg.hora_trabalho || 0) * horas),
      laboratorio: r2(laboratorio || 0),
    };
    o.custo = r2(o.materiais + o.aluguel + o.fixos + o.trabalho + o.laboratorio);
    const sobra = 1 - ((cfg.imposto || 0) + (cfg.margem || 0)) / 100;
    // imposto e lucro são porcentagens do preço, por isso a divisão; arredonda para o real de cima
    o.sugerido = sobra > 0 ? Math.ceil(r2(o.custo / sobra)) : null;
    o.falta = [...falta];
    return o;
  }

  // Quanto o paciente paga em cada forma, a partir do valor do orçamento.
  function formas(valor, cfg) {
    const l = [];
    const avista = (id, nome, desc, taxa) => l.push({ id, nome, n: 1, desconto: desc || 0, taxa: taxa || 0, total: r2(valor * (1 - (desc || 0) / 100)) });
    avista("pix", "Pix", cfg.desc_pix, 0);
    avista("dinheiro", "Dinheiro", cfg.desc_dinheiro, 0);
    if (tem(cfg.taxa_debito)) avista("debito", "Cartão de débito", cfg.desc_debito, cfg.taxa_debito);
    if (tem(cfg.taxa_credito)) avista("credito", "Crédito à vista", cfg.desc_credito, cfg.taxa_credito);
    for (let n = 2; n <= 12; n++) {
      const t = (cfg.parcelas || {})[n];
      if (!tem(t)) continue;
      // embute a taxa: descontada a taxa da maquininha, sobra o valor do orçamento
      const parcela = Math.ceil(r2(valor / (1 - t / 100) * 100) / n - 1e-6) / 100;
      l.push({ id: n + "x", nome: `Crédito em ${n}x`, n, desconto: 0, taxa: t, parcela, total: r2(parcela * n) });
    }
    return l;
  }

  // O que sobra depois da taxa do cartão, do imposto e de todos os custos.
  const lucro = (f, custo, cfg) => r2(f.total * (1 - (f.taxa + (cfg.imposto || 0)) / 100) - custo);

  // Taxa da maquininha conforme a forma de pagamento gravada no atendimento.
  function taxaDe(forma, cfg) {
    const n = /^Crédito em (\d+)x$/.exec(forma || "");
    if (n) return (cfg.parcelas || {})[n[1]];
    if (forma === "Cartão de débito") return cfg.taxa_debito;
    if (forma === "Cartão de crédito") return cfg.taxa_credito;
    return 0;
  }

  // Resultado de um mês. O que foi lançado em despesas vale no lugar da estimativa da mesma categoria.
  function mes(atend, despesas, cfg, servicos, materiais) {
    const falta = new Set(), soma = (l, f) => l.reduce((t, x) => t + f(x), 0);
    const faturado = r2(soma(atend, (a) => +a.valor)), recebido = r2(soma(atend, (a) => +a.pago));
    const desp = {};
    for (const d of despesas) desp[d.categoria] = r2((desp[d.categoria] || 0) + +d.valor);
    let mat = 0, min = 0, cartao = 0;
    for (const a of atend) {
      for (const m of a.materiais) {
        const mm = materiais.find((x) => x.id === m.material_id), c = m.custo_unit ?? mm?.custo;
        if (!tem(c)) falta.add(`o custo de ${mm ? mm.nome : "um material"}`); else mat += c * m.quantidade;
      }
      for (const i of a.itens) {
        const s = servicos.find((x) => x.id === i.servico_id);
        if (s && !s.duracao_min) falta.add(`o tempo de ${s.nome}`);
        min += s?.duracao_min || 0;
      }
      const t = taxaDe(a.forma_pagamento, cfg);
      if (!tem(t)) { if (+a.pago) falta.add(`a taxa de ${a.forma_pagamento.toLowerCase()}`); } else cartao += +a.pago * t / 100;
    }
    const custos = [], ativo = atend.length || despesas.length;
    const por = (nome, valor, modo) => { if (valor > 0) custos.push({ nome, valor: r2(valor), modo }); };
    const estima = (nome, valor) => (desp[nome] ? por(nome, desp[nome], "lançado") : por(nome, valor, "estimado"));
    por("Material", mat, "calculado");
    if (!desp["Aluguel da sala"] && atend.length && !(tem(cfg.aluguel_valor) && cfg.aluguel_horas > 0)) falta.add("o aluguel da sala");
    estima("Aluguel da sala", cfg.aluguel_horas > 0 ? (cfg.aluguel_valor || 0) / cfg.aluguel_horas * min / 60 : 0);
    if (ativo) por("Custos fixos", soma(cfg.fixos || [], (f) => f.valor || 0), "calculado");
    if (ativo && !(cfg.fixos || []).length) falta.add("os custos fixos do mês");
    if (!desp.Imposto && atend.length && !tem(cfg.imposto)) falta.add("o imposto");
    estima("Imposto", faturado * (cfg.imposto || 0) / 100);
    estima("Taxa do cartão", cartao);
    for (const [n, v] of Object.entries(desp)) if (!["Aluguel da sala", "Imposto", "Taxa do cartão"].includes(n)) por(n, v, "lançado");
    custos.sort((a, b) => b.valor - a.valor);
    const custo = r2(soma(custos, (c) => c.valor));
    return { n: atend.length, faturado, recebido, custos, custo, lucro: r2(faturado - custo), falta: [...falta] };
  }

  raiz.Calculo = { custos, formas, lucro, mes, taxaDe };
})(typeof window === "undefined" ? globalThis : window);
