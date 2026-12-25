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

  raiz.Calculo = { custos, formas, lucro };
})(typeof window === "undefined" ? globalThis : window);
