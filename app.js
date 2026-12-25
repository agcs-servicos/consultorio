(() => {
  "use strict";
  const C = window.CONFIG, api = criarApi();
  const $ = (s, r = document) => r.querySelector(s);
  const app = $("#app"), modal = $("#modal");
  const S = { pacientes: [], servicos: [], materiais: [], orcamentos: [], fichas: [], cfg: {}, agenda: new Map(), busca: "", arquivados: false, dente: null, atend: [] };

  // ---------- utilidades ----------
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const semAcento = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const reais = (n) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const num = (n) => Number(n || 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  const hoje = () => isoLocal(new Date());
  const maisDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoLocal(d); };
  const data = (s) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "");
  const digitos = (s) => String(s ?? "").replace(/\D/g, "");
  const uuid = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16));
  // aceita 1.250,50 · 1250,5 · 1250.50 · 1.250; vazio = null; inválido = NaN
  function lerNum(s) {
    s = String(s ?? "").replace(/[R$\s]/g, "");
    if (!s) return null;
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }
  const paraCampo = (n) => (n == null ? "" : String(n).replace(".", ","));
  function idade(nasc) {
    if (!nasc) return null;
    const [a, m, d] = nasc.split("-").map(Number), h = new Date();
    return h.getFullYear() - a - (h.getMonth() + 1 < m || (h.getMonth() + 1 === m && h.getDate() < d) ? 1 : 0);
  }
  function cpfValido(c) {
    if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
    const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += c[i] * (n + 1 - i); return ((s * 10) % 11) % 10; };
    return dv(9) === +c[9] && dv(10) === +c[10];
  }
  const fmtCpf = (c) => (c ? c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : "");
  const fmtTel = (t) => { const d = digitos(t); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : t || ""; };
  const zap = (t) => { const d = digitos(t); return d.length === 10 || d.length === 11 ? "55" + d : d.length >= 12 ? d : null; };
  const achar = (t, id) => S[t].find((x) => x.id === id);

  let tAviso;
  function aviso(txt, erro) {
    const a = $("#aviso");
    // dentro do dialog para aparecer por cima dele
    (modal.open ? modal : document.body).append(a);
    a.textContent = txt; a.className = "vis" + (erro ? " erro" : "");
    clearTimeout(tAviso); tAviso = setTimeout(() => (a.className = ""), erro ? 7000 : 3000);
  }
  function mensagem(e) {
    const m = e?.message || String(e);
    if (/Invalid login/i.test(m)) return "E-mail ou senha incorretos.";
    if (/pacientes_cpf_unico/.test(m)) return "Já existe um paciente com este CPF.";
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "Sem conexão com o servidor. Nada foi perdido: confira a internet e tente de novo.";
    if (/rate limit/i.test(m)) return "Muitas tentativas. Aguarde alguns minutos.";
    if (/at least|weak|should contain/i.test(m)) return "Senha fraca. Use uma mais longa, com letras e números.";
    if (/JWT|session/i.test(m)) return "Sua sessão expirou. Entre de novo.";
    return m;
  }

  // ---------- login ----------
  function telaLogin() {
    app.innerHTML = `<main class="login"><form id="flogin">
      <h1>${esc(C.nome)}</h1><p>Entre para acessar pacientes e estoque.</p>
      <label>E-mail<input name="email" type="email" autocomplete="username" required></label>
      <label>Senha<input name="senha" type="password" autocomplete="current-password" required></label>
      <button class="btn">Entrar</button>
      <button type="button" class="link" data-act="esqueci">Esqueci a senha</button></form></main>`;
    $("#flogin").onsubmit = (ev) => enviar(ev, async (f) => { await api.entrar(f.email.trim(), f.senha); marcarUso(true); await iniciar(); });
  }
  function telaNovaSenha() {
    app.innerHTML = `<main class="login"><form id="fsenha"><h1>Nova senha</h1><p>Mínimo de 10 caracteres.</p>
      <label>Nova senha<input name="senha" type="password" autocomplete="new-password" minlength="10" required></label>
      <button class="btn">Salvar senha</button></form></main>`;
    $("#fsenha").onsubmit = (ev) => enviar(ev, async (f) => { await api.trocarSenha(f.senha); aviso("Senha alterada."); marcarUso(true); await iniciar(); });
  }
  // executa um formulário travando o botão, para não salvar duas vezes
  async function enviar(ev, fn) {
    ev.preventDefault();
    const form = ev.target, b = $("button.btn:not([type=button])", form);
    if (b.disabled) return;
    b.disabled = true;
    try { await fn(Object.fromEntries(new FormData(form)), form); }
    catch (e) { aviso(mensagem(e), true); }
    finally { b.disabled = false; }
  }

  // sai sozinho depois de 2 horas sem uso (dados de saúde em aparelho esquecido aberto)
  const LIMITE = 2 * 3600e3;
  let ultimoGravado = 0;
  function marcarUso(forcar) {
    const n = Date.now();
    if (!forcar && n - ultimoGravado < 30e3) return;
    ultimoGravado = n;
    try { localStorage.setItem("consultorio_uso", n); } catch {}
  }
  const venceu = () => { try { const u = +localStorage.getItem("consultorio_uso"); return !u || Date.now() - u > LIMITE; } catch { return false; } };
  async function checarInatividade() {
    if (api.demo || !$(".casca")) return false;
    if (!venceu()) return false;
    await sair(); aviso("Você saiu por inatividade."); return true;
  }
  async function sair(manual) {
    if (manual) await desligarAvisos().catch(() => {}); // saiu de propósito: este aparelho para de avisar
    await api.sair(); fechar(true);
    Object.assign(S, { pacientes: [], servicos: [], materiais: [], orcamentos: [], fichas: [], cfg: {}, atend: [] });
    telaLogin();
  }

  // ---------- casca ----------
  const MENU = [["inicio", "Início"], ["agenda", "Agenda"], ["pacientes", "Pacientes"], ["orcamentos", "Orçamentos"], ["servicos", "Serviços"], ["materiais", "Materiais"], ["painel", "Painel"]];
  const ICONE = {
    inicio: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
    agenda: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
    pacientes: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 20c1-4 4-6 8-6s7 2 8 6z",
    orcamentos: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7",
    servicos: "M7 3c3 0 3 1.5 5 1.5S14 3 17 3s4 3 3.500 6.500C20 13 18.500 13 18 17s-1 4-2 4-1.500-6-4-6-3 6-4 6-1.500 0-2-4-2-4-2.500-7.500S4 3 7 3z",
    painel: "M4 20V11M10 20V4M16 20v-7M22 20H2",
    materiais: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  };
  function casca() {
    app.innerHTML = `<div class="casca"><nav><strong class="marca">${esc(C.nome)}</strong>
      ${MENU.map(([k, t]) => `<a href="#/${k}" data-nav="${k}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONE[k]}"/></svg>${t}</a>`).join("")}
      <button class="conta" data-act="conta" aria-label="Conta e backup"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h14M5 12h14M5 18h14"/></svg>Mais</button></nav>
      <div class="corpo">${api.demo ? '<p class="demo">Demonstração com pacientes fictícios. O que você mudar aqui some ao recarregar a página.</p>' : ""}<main id="tela"></main></div></div>`;
  }
  const recarregar = async (...ts) => { await Promise.all(ts.map(async (t) => (S[t] = await api.listar(t)))); };
  const TUDO = ["pacientes", "servicos", "materiais", "orcamentos"];
  const carregarTudo = async () => { const [c, f] = await Promise.all([api.lerConfig(), api.fichas(), recarregar(...TUDO)]); S.cfg = c; S.fichas = f; };
  async function iniciar() {
    if (!(await api.autorizado())) {
      app.innerHTML = `<main class="login"><div class="caixa"><h1>Acesso não liberado</h1><p>O login funcionou, mas este e-mail não está na equipe. Rode o último bloco do arquivo banco.sql com este e-mail.</p><button class="btn" data-act="sair">Voltar</button></div></main>`;
      return;
    }
    await carregarTudo();
    casca(); await rota();
  }

  let vez = 0;
  async function rota(manterRolagem) {
    if (tokenFicha()) return telaFicha();
    if (!$("#tela")) return;
    const minha = ++vez;
    const [, nome = "inicio", id] = location.hash.split("/");
    const tela = { inicio, agenda, pacientes, paciente, fichas, orcamentos, orcamento, servicos, materiais, painel }[nome] || inicio;
    document.querySelectorAll("[data-nav]").forEach((a) => a.toggleAttribute("aria-current", a.dataset.nav === ({ paciente: "pacientes", fichas: "pacientes", orcamento: "orcamentos" }[nome] || nome || "inicio")));
    try {
      const html = await tela(id);
      if (minha !== vez) return; // trocou de tela enquanto carregava
      $("#tela").innerHTML = html;
      if (!manterRolagem) scrollTo(0, 0);
    } catch (e) {
      if (minha === vez) $("#tela").innerHTML = `<h1>Não carregou</h1><p>${esc(mensagem(e))}</p><button class="btn" data-act="tentar">Tentar de novo</button>`;
    }
  }
  const nomePac = (id) => esc(achar("pacientes", id)?.nome || "Paciente");
  const vazio = (t, b = "") => `<div class="vazio"><p>${t}</p>${b}</div>`;

  // ---------- início ----------
  const alertaMat = (m) => {
    const a = [];
    if (+m.quantidade < 0) a.push(["ruim", "Estoque negativo"]);
    else if (+m.quantidade <= +m.minimo && (+m.minimo > 0 || +m.quantidade === 0)) a.push(["ruim", +m.quantidade === 0 ? "Acabou" : "Repor"]);
    if (m.validade && m.validade < hoje()) a.push(["ruim", "Vencido"]);
    else if (m.validade && m.validade <= maisDias(60)) a.push(["medio", "Vence " + data(m.validade)]);
    return a;
  };
  const selos = (as) => as.map(([c, t]) => `<span class="selo ${c}">${t}</span>`).join("");
  // abre o WhatsApp com a mensagem pronta, sem citar tratamento; quem envia é a pessoa
  function chamar(pid) {
    const p = achar("pacientes", pid), z = zap(p?.telefone);
    if (!z) return "";
    const oi = p.responsavel ? `Olá! Aqui é do consultório da ${C.nome}. Está na hora do retorno de ${p.nome.split(" ")[0]}.` : `Olá, ${p.nome.split(" ")[0]}! Aqui é do consultório da ${C.nome}. Está na hora do seu retorno.`;
    return `<a class="btn claro mini chamar" target="_blank" rel="noopener" href="https://wa.me/${z}?text=${encodeURIComponent(oi + " Qual o melhor dia e horário para você?")}">Chamar</a>`;
  }
  async function inicio() {
    const [ag, rec, ret] = await Promise.all([api.agenda(instante(hoje(), "00:00"), instante(somaDias(hoje(), 1), "00:00")), api.recentes(), api.retornos(maisDias(-30), maisDias(30))]);
    const alertas = S.materiais.filter((m) => m.ativo && alertaMat(m).length);
    const ativos = S.pacientes.filter((p) => p.ativo).length;
    return `<header class="topo"><div><h1>Início</h1><p class="sub">${new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })} · ${ativos} ${ativos === 1 ? "paciente" : "pacientes"}</p></div>
      <div class="acoes"><button class="btn claro" data-act="novo-pac">Novo paciente</button><button class="btn" data-act="marcar">Marcar consulta</button></div></header>
      ${faixaFichas()}
      <section><h2>Consultas de hoje</h2>${ag.filter((x) => x.situacao !== "cancelado").length ? listaAgenda(ag.filter((x) => x.situacao !== "cancelado")) : vazio("Nenhuma consulta marcada para hoje.")}</section>
      <div class="colunas"><section><h2>Retornos</h2>${ret.length ? `<ul class="lista">${ret.map((r) => `<li class="mat"><a href="#/paciente/${r.paciente_id}"><span><b>${nomePac(r.paciente_id)}</b><small>último atendimento em ${data(r.data)}</small></span><span class="${r.retorno < hoje() ? "txt-ruim" : ""}">${r.retorno === hoje() ? "Hoje" : data(r.retorno)}</span></a>${chamar(r.paciente_id)}</li>`).join("")}</ul>` : vazio("Nenhum retorno marcado para os próximos 30 dias.")}</section>
      <section><h2>Materiais para olhar</h2>${alertas.length ? `<ul class="lista">${alertas.map((m) => `<li><button data-act="mov" data-id="${m.id}"><span><b>${esc(m.nome)}</b><small>${num(m.quantidade)} ${esc(m.unidade)}</small></span><span>${selos(alertaMat(m))}</span></button></li>`).join("")}</ul>` : vazio("Estoque em ordem.")}</section></div>
      <section><h2>Últimos atendimentos</h2>${rec.length ? `<ul class="lista">${rec.map((a) => `<li><a href="#/paciente/${a.paciente_id}"><span><b>${nomePac(a.paciente_id)}</b><small>${esc(a.itens.map((i) => i.nome).join(", ") || "Sem serviço lançado")}</small></span><span>${data(a.data)}</span></a></li>`).join("")}</ul>` : vazio("Os atendimentos aparecem aqui depois do primeiro registro.")}</section>`;
  }

  // ---------- listas ----------
  const filtra = (t, campos) => {
    const q = semAcento(S.busca), qd = digitos(S.busca);
    return S[t].filter((x) => x.ativo === !S.arquivados && (!q || campos.some((c) => semAcento(x[c]).includes(q)) || (qd.length > 2 && (digitos(x.cpf).includes(qd) || digitos(x.telefone).includes(qd)))));
  };
  const barra = (dica) => `<div class="barra"><input type="search" id="busca" placeholder="${dica}" aria-label="${dica}" value="${esc(S.busca)}">
    <label class="chk"><input type="checkbox" id="arq" ${S.arquivados ? "checked" : ""}> Arquivados</label></div>`;
  const LISTAS = {
    pacientes: () => {
      const l = filtra("pacientes", ["nome", "responsavel"]);
      return l.length ? `<ul class="lista">${l.map((p) => `<li><a href="#/paciente/${p.id}"><span><b>${esc(p.nome)}</b><small>${[idade(p.nascimento) != null ? idade(p.nascimento) + " anos" : "", fmtTel(p.telefone)].filter(Boolean).map(esc).join(" · ")}</small></span>${p.alergias ? '<span class="selo ruim">Alergia</span>' : ""}</a></li>`).join("")}</ul>`
        : vazio(S.busca ? "Ninguém encontrado com essa busca." : S.arquivados ? "Nenhum paciente arquivado." : "Cadastre o primeiro paciente para começar o histórico.");
    },
    servicos: () => {
      const l = filtra("servicos", ["nome", "categoria"]);
      return l.length ? `<ul class="lista">${l.map((s) => `<li><button data-act="ed-serv" data-id="${s.id}"><span><b>${esc(s.nome)}</b><small>${[s.categoria, s.duracao_min ? s.duracao_min + " min" : "", s.materiais.length ? s.materiais.length + (s.materiais.length > 1 ? " materiais" : " material") : ""].filter(Boolean).map(esc).join(" · ")}</small></span><span class="valor">${s.preco == null ? '<em>sem preço</em>' : reais(s.preco)}</span></button></li>`).join("")}</ul>`
        : S.busca || S.arquivados ? vazio("Nada encontrado.") : vazio("Cadastre os serviços que você faz, com o preço de cada um.", '<button class="btn claro" data-act="servicos-comuns">Adicionar lista de serviços comuns</button>');
    },
    materiais: () => {
      const l = filtra("materiais", ["nome", "categoria", "fornecedor", "lote"]);
      return l.length ? `<ul class="lista">${l.map((m) => `<li class="mat"><button data-act="ed-mat" data-id="${m.id}"><span><b>${esc(m.nome)}</b><small>${[m.categoria, m.custo != null ? reais(m.custo) + "/" + m.unidade : ""].filter(Boolean).map(esc).join(" · ")}</small></span><span>${selos(alertaMat(m))} <span class="valor">${num(m.quantidade)} ${esc(m.unidade)}</span></span></button><button class="btn claro mini" data-act="mov" data-id="${m.id}" aria-label="Movimentar ${esc(m.nome)}">Entrada / saída</button></li>`).join("")}</ul>`
        : vazio(S.busca || S.arquivados ? "Nada encontrado." : "Cadastre os materiais para controlar estoque e validade.");
    },
  };
  const pagina = (t, titulo, botao, act, dica) => `<header class="topo"><h1>${titulo}</h1><button class="btn" data-act="${act}">${botao}</button></header>${barra(dica)}<div id="lista" data-t="${t}">${LISTAS[t]()}</div>`;
  const faixaFichas = () => { const n = S.fichas.filter((f) => f.situacao === "recebida").length; return n ? `<a class="chegou" href="#/fichas"><b>${n === 1 ? "1 ficha recebida" : n + " fichas recebidas"}</b> <span>Conferir</span></a>` : ""; };
  const pacientes = () => faixaFichas() + pagina("pacientes", "Pacientes", "Novo paciente", "novo-pac", "Buscar por nome, CPF ou telefone")
    .replace('<div id="lista"', `<p class="faixa"><button class="link" data-act="nova-ficha">Enviar ficha para o paciente preencher</button><a class="link" href="#/fichas">Ver fichas enviadas</a></p><div id="lista"`);
  const servicos = () => pagina("servicos", "Serviços", "Novo serviço", "ed-serv", "Buscar serviço");
  const materiais = () => pagina("materiais", "Materiais", "Novo material", "ed-mat", "Buscar material, fornecedor ou lote");

  // ---------- ficha do paciente ----------
  const seq = (q, de, ate) => { const o = []; for (let i = de; de < ate ? i <= ate : i >= ate; i += de < ate ? 1 : -1) o.push(q * 10 + i); return o; };
  const ARCOS = [[[...seq(1, 8, 1)], [...seq(2, 1, 8)]], [[...seq(4, 8, 1)], [...seq(3, 1, 8)]]];
  const LEITE = [[[...seq(5, 5, 1)], [...seq(6, 1, 5)]], [[...seq(8, 5, 1)], [...seq(7, 1, 5)]]];
  const TODOS = [...ARCOS, ...LEITE].flat(2);
  function odontograma(p) {
    const n = {};
    S.atend.filter((a) => !a.anulado).forEach((a) => a.itens.forEach((i) => i.dente && (n[i.dente] = (n[i.dente] || 0) + 1)));
    const usaLeite = (idade(p.nascimento) ?? 99) < 14 || LEITE.flat(2).some((d) => n[d]);
    const fila = (g) => `<div class="arco">${g.map((l) => `<div>${l.map((d) => `<button data-act="dente" data-d="${d}" class="${n[d] ? "tem" : ""}" aria-pressed="${S.dente === String(d)}" aria-label="Dente ${d}, ${n[d] || 0} registros">${d}</button>`).join("")}</div>`).join("")}</div>`;
    return `<section class="odonto"><h2>Dentes</h2><p class="sub">Os azuis já têm registro. Toque em um para ver só o histórico dele.</p>${ARCOS.map(fila).join("")}${usaLeite ? `<p class="sub leite">De leite</p>${LEITE.map(fila).join("")}` : ""}</section>`;
  }
  function historico() {
    const l = S.dente ? S.atend.filter((a) => a.itens.some((i) => i.dente === S.dente)) : S.atend;
    if (!l.length) return vazio(S.dente ? `Nenhum registro no dente ${S.dente}.` : "Nenhum atendimento ainda. O primeiro registro abre o histórico deste paciente.");
    return l.map((a) => {
      const falta = a.valor - a.pago;
      return `<article class="atend ${a.anulado ? "anulado" : ""}"><header><h3>${data(a.data)}</h3>${a.anulado ? '<span class="selo ruim">Anulado</span>' : falta > 0.004 ? `<span class="selo medio">Falta ${reais(falta)}</span>` : ""}
        ${a.anulado ? "" : `<span class="acoes"><button class="link" data-act="ed-atend" data-id="${a.id}">Editar</button><button class="link" data-act="anular" data-id="${a.id}">Anular</button></span>`}</header>
        ${a.anulado ? `<p class="txt-ruim">Motivo: ${esc(a.anulado_motivo)}</p>` : ""}
        ${a.itens.length ? `<ul class="itens">${a.itens.map((i) => `<li><span>${esc(i.nome)}${i.dente ? ` <b>dente ${esc(i.dente)}</b>` : ""}</span><span>${reais(i.preco)}</span></li>`).join("")}</ul>` : ""}
        ${a.descricao ? `<p class="evolucao">${esc(a.descricao)}</p>` : ""}
        <p class="sub">${[`Total ${reais(a.valor)}`, `pago ${reais(a.pago)}${a.forma_pagamento ? " em " + esc(a.forma_pagamento) : ""}`, a.retorno ? "retorno " + data(a.retorno) : "", a.atualizado_em && !a.anulado ? "editado em " + new Date(a.atualizado_em).toLocaleDateString("pt-BR") : ""].filter(Boolean).join(" · ")}</p>
        ${a.materiais.length ? `<p class="sub nao-imprime">Materiais: ${a.materiais.map((m) => `${esc(achar("materiais", m.material_id)?.nome)} (${num(m.quantidade)})`).join(", ")}</p>` : ""}</article>`;
    }).join("");
  }
  async function paciente(id) {
    const p = achar("pacientes", id);
    if (!p) return `<h1>Paciente não encontrado</h1><a href="#/pacientes">Voltar para a lista</a>`;
    if (S.atend.pid !== id) S.dente = null;
    const [l, prox] = await Promise.all([api.atendimentos(id), api.agendaPaciente(id, new Date().toISOString())]); l.pid = id; S.atend = l;
    const marcadas = prox.filter((x) => x.situacao !== "cancelado"); marcadas.forEach((x) => S.agenda.set(x.id, x));
    const abertos = l.filter((a) => !a.anulado).reduce((s, a) => s + Math.max(0, a.valor - a.pago), 0);
    const an = idade(p.nascimento), z = zap(p.telefone);
    const campo = (t, v) => (v ? `<div><dt>${t}</dt><dd>${v}</dd></div>` : "");
    return `<a class="voltar nao-imprime" href="#/pacientes">‹ Pacientes</a>
      <p class="so-imprime cab">${[C.nome, C.cro && "CRO " + C.cro, C.cidade].filter(Boolean).map(esc).join(" · ")}<br>Prontuário impresso em ${data(hoje())}</p>
      <header class="topo"><div><h1>${esc(p.nome)}</h1><p class="sub">${[an != null ? `${an} ${an === 1 ? "ano" : "anos"}` : "", p.ativo ? "" : "Arquivado", abertos > 0.004 ? `<b class="txt-ruim">${reais(abertos)} em aberto</b>` : ""].filter(Boolean).join(" · ")}</p></div>
      <div class="acoes"><button class="btn claro" data-act="ed-pac" data-id="${id}">Editar cadastro</button><button class="btn claro" data-act="nova-ficha" data-pid="${id}">Pedir atualização</button><button class="btn claro" data-act="imprimir">Imprimir</button><button class="btn" data-act="novo-atend">Novo atendimento</button></div></header>
      ${p.alergias ? `<p class="alergia"><b>Alergia</b> ${esc(p.alergias)}</p>` : ""}
      <dl class="ficha">${campo("Doenças e condições", esc(p.condicoes))}${campo("Medicamentos em uso", esc(p.medicamentos))}${campo("Telefone", p.telefone ? (z ? `<a href="https://wa.me/${z}" target="_blank" rel="noopener">${esc(fmtTel(p.telefone))}</a>` : esc(p.telefone)) : "")}${campo("Nascimento", data(p.nascimento))}${campo("CPF", fmtCpf(p.cpf))}${campo("Responsável", esc(p.responsavel))}${campo("E-mail", esc(p.email))}${campo("Endereço", esc(p.endereco))}${campo("Observações", esc(p.observacoes))}</dl>
      <section class="nao-imprime"><div class="linha-t"><h2>Próximas consultas</h2><button class="link" data-act="marcar" data-pid="${id}">+ Marcar consulta</button></div>${marcadas.length ? `<ul class="lista">${marcadas.map((x) => `<li><button data-act="ed-agenda" data-id="${x.id}"><span><b>${diaLongo(diaDe(x.inicio))}, ${horaDe(x.inicio)}</b><small>${esc(achar("servicos", x.servico_id)?.nome || "")}</small></span>${seloAg(x)}</button></li>`).join("")}</ul>` : '<p class="sub">Nenhuma consulta marcada.</p>'}</section>
      <section class="nao-imprime"><div class="linha-t"><h2>Orçamentos</h2><button class="link" data-act="novo-orc" data-pid="${id}">+ Novo orçamento</button></div>${listaOrc(S.orcamentos.filter((o) => o.paciente_id === id), true) || '<p class="sub">Nenhum orçamento para este paciente.</p>'}</section>
      <div class="ficha-corpo">${odontograma(p)}<section><h2 id="hist-t">${S.dente ? `Histórico do dente ${S.dente}` : "Histórico"}</h2><div id="hist">${historico()}</div></section></div>
      <p class="so-imprime assina">______________________________<br>${esc(C.nome)}${C.cro ? " · CRO " + esc(C.cro) : ""}</p>`;
  }

  // ---------- janelas ----------
  let sujo = false;
  function abrir(titulo, corpo, botao = "Salvar", extra = "") {
    sujo = false;
    document.body.append($("#aviso"));
    modal.innerHTML = `<form novalidate><header><h2>${titulo}</h2><button type="button" class="x" data-act="fechar" aria-label="Fechar">×</button></header><div class="campos">${corpo}</div><footer>${extra}<button type="button" class="btn claro" data-act="fechar">Cancelar</button><button class="btn">${botao}</button></footer></form>`;
    if (!modal.open) modal.showModal();
    return $("form", modal);
  }
  function fechar(forcar) {
    if (!modal.open) return true;
    if (!forcar && sujo && !confirm("Fechar sem salvar?")) return false;
    document.body.append($("#aviso")); modal.close(); modal.innerHTML = ""; sujo = false; return true;
  }
  modal.addEventListener("cancel", (e) => { e.preventDefault(); fechar(); });
  modal.addEventListener("input", () => (sujo = true));
  const cx = (rot, nome, v, a = "", cl = "") => `<label class="${cl}">${rot}<input name="${nome}" value="${esc(v)}" ${a}></label>`;
  const area = (rot, nome, v, a = "") => `<label class="larga">${rot}<textarea name="${nome}" rows="2" ${a}>${esc(v)}</textarea></label>`;
  const nulo = (v) => (String(v ?? "").trim() || null);
  function exigir(cond, msg, campo) { if (!cond) { $(`[name="${campo}"]`, modal)?.focus(); throw new Error(msg); } }
  function valorDe(f, campo, rotulo) { const n = lerNum(f[campo]); exigir(!Number.isNaN(n), `${rotulo}: use só números, por exemplo 150,00.`, campo); return n; }
  const botaoArq = (x) => (x ? `<button type="button" class="link esq" data-act="arquivar" data-id="${x.id}">${x.ativo ? "Arquivar" : "Desarquivar"}</button>` : "");

  function formPaciente(id) {
    const p = achar("pacientes", id), v = p || {}, novoId = uuid();
    const f = abrir(p ? "Editar cadastro" : "Novo paciente", cx("Nome completo", "nome", v.nome, 'autocomplete="off"', "larga") +
      cx("Nascimento", "nascimento", v.nascimento, `type="date" max="${hoje()}"`) + cx("CPF", "cpf", fmtCpf(v.cpf), 'inputmode="numeric" autocomplete="off"') +
      cx("Telefone / WhatsApp", "telefone", fmtTel(v.telefone), 'type="tel" autocomplete="off"') + cx("E-mail", "email", v.email, 'type="email" autocomplete="off"') +
      cx("Responsável (se menor de idade)", "responsavel", v.responsavel, "", "larga") + cx("Endereço", "endereco", v.endereco, 'autocomplete="off"', "larga") +
      "<h3>Saúde</h3>" + area("Alergias", "alergias", v.alergias, 'placeholder="Deixe vazio se não tiver"') + area("Doenças e condições", "condicoes", v.condicoes, 'placeholder="Diabetes, hipertensão, gestação…"') +
      area("Medicamentos em uso", "medicamentos", v.medicamentos) + area("Observações", "observacoes", v.observacoes), "Salvar", botaoArq(p));
    f.dataset.t = "pacientes";
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      exigir(d.nome.trim(), "Preencha o nome do paciente.", "nome");
      const cpf = digitos(d.cpf) || null;
      exigir(!cpf || cpfValido(cpf), "Este CPF não é válido. Confira os números.", "cpf");
      exigir(!d.nascimento || d.nascimento <= hoje(), "A data de nascimento está no futuro.", "nascimento");
      const o = { id: p ? id : novoId, cpf, nascimento: d.nascimento || null };
      for (const c of ["nome", "telefone", "email", "responsavel", "endereco", "alergias", "condicoes", "medicamentos", "observacoes"]) o[c] = nulo(d[c]);
      const igual = !p && S.pacientes.find((x) => semAcento(x.nome) === semAcento(o.nome));
      if (igual && !confirm(`Já existe um cadastro com o nome ${igual.nome}. Cadastrar outro mesmo assim?`)) return;
      await api.salvar("pacientes", o, !p); await recarregar("pacientes");
      fechar(true); aviso("Cadastro salvo.");
      const alvo = "#/paciente/" + o.id;
      if (location.hash === alvo) await rota(true); else location.hash = alvo;
    });
  }

  // linhas repetíveis de material (usadas em serviço e atendimento)
  const opcoes = (t, sel) => S[t].filter((x) => x.ativo || x.id === sel).map((x) => `<option value="${x.id}" ${x.id === sel ? "selected" : ""}>${esc(x.nome)}${t === "materiais" ? ` (${esc(x.unidade)})` : ""}</option>`).join("");
  const linhaMat = (m = {}) => `<div class="linha lmat"><select data-c="material_id" aria-label="Material"><option value="">Escolha o material</option>${opcoes("materiais", m.material_id)}</select><input data-c="quantidade" inputmode="decimal" placeholder="Qtd" aria-label="Quantidade" value="${paraCampo(m.quantidade)}"><button type="button" class="x" data-act="tira" aria-label="Remover linha">×</button></div>`;
  function lerMats() {
    const soma = new Map();
    modal.querySelectorAll(".lmat").forEach((l) => {
      const id = $("select", l).value, q = lerNum($("input", l).value);
      if (!id && q == null) return;
      if (!id) throw new Error("Escolha o material da linha ou remova a linha.");
      if (!(q > 0)) { $("input", l).focus(); throw new Error(`Informe a quantidade de ${achar("materiais", id).nome}.`); }
      soma.set(id, +((soma.get(id) || 0) + q).toFixed(4));
    });
    return [...soma].map(([material_id, quantidade]) => ({ material_id, quantidade }));
  }
  const blocoMats = (l, texto) => `<fieldset class="larga"><legend>${texto}</legend><div id="mats">${l.map(linhaMat).join("")}</div>${S.materiais.length ? '<button type="button" class="link" data-act="mais-mat">+ Adicionar material</button>' : '<p class="sub">Nenhum material cadastrado ainda.</p>'}</fieldset>`;

  function formServico(id) {
    const s = achar("servicos", id), v = s || { materiais: [] }, novoId = uuid();
    const f = abrir(s ? "Editar serviço" : "Novo serviço", cx("Nome", "nome", v.nome, "", "larga") + cx("Categoria", "categoria", v.categoria, 'list="cats"') +
      `<datalist id="cats">${[...new Set(S.servicos.map((x) => x.categoria).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join("")}</datalist>` +
      cx("Preço (R$)", "preco", paraCampo(v.preco), 'inputmode="decimal"') + cx("Duração (minutos)", "duracao_min", v.duracao_min, 'inputmode="numeric"') +
      area("Observações", "observacoes", v.observacoes) + blocoMats(v.materiais, "Material gasto em cada um (entra sozinho no atendimento)"), "Salvar", botaoArq(s));
    f.dataset.t = "servicos";
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      exigir(d.nome.trim(), "Preencha o nome do serviço.", "nome");
      const preco = valorDe(d, "preco", "Preço"), dur = valorDe(d, "duracao_min", "Duração");
      exigir(dur == null || (Number.isInteger(dur) && dur > 0), "A duração precisa ser em minutos inteiros.", "duracao_min");
      await api.salvar("servicos", { id: s ? id : novoId, nome: d.nome.trim(), categoria: nulo(d.categoria), preco, duracao_min: dur, observacoes: nulo(d.observacoes), materiais: lerMats() }, !s);
      await recarregar("servicos"); fechar(true); aviso("Serviço salvo."); await rota(true);
    });
  }

  function formMaterial(id) {
    const m = achar("materiais", id), v = m || { unidade: "un" }, novoId = uuid();
    let criado = false;
    const f = abrir(m ? "Editar material" : "Novo material", cx("Nome", "nome", v.nome, "", "larga") + cx("Categoria", "categoria", v.categoria) + cx("Unidade", "unidade", v.unidade, 'placeholder="un, caixa, seringa, ml"') +
      (m ? "" : cx("Quantidade que tem hoje", "quantidade", "", 'inputmode="decimal"')) + cx("Avisar quando chegar em", "minimo", paraCampo(v.minimo), 'inputmode="decimal"') +
      cx("Custo por unidade (R$)", "custo", paraCampo(v.custo), 'inputmode="decimal"') + cx("Validade", "validade", v.validade, 'type="date"') + cx("Lote", "lote", v.lote) + cx("Fornecedor", "fornecedor", v.fornecedor) +
      (m ? '<p class="sub larga">A quantidade muda em "Entrada / saída", para ficar tudo registrado.</p>' : ""), "Salvar", botaoArq(m));
    f.dataset.t = "materiais";
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      exigir(d.nome.trim(), "Preencha o nome do material.", "nome");
      const o = { id: m ? id : novoId, nome: d.nome.trim(), unidade: nulo(d.unidade) || "un", minimo: valorDe(d, "minimo", "Quantidade de aviso") ?? 0, custo: valorDe(d, "custo", "Custo"), validade: d.validade || null };
      for (const c of ["categoria", "lote", "fornecedor"]) o[c] = nulo(d[c]);
      const q = m ? null : valorDe(d, "quantidade", "Quantidade");
      await api.salvar("materiais", o, !m && !criado); criado = true;
      if (q) await api.movimentar(o.id, q, "Estoque inicial");
      await recarregar("materiais"); fechar(true); aviso("Material salvo."); await rota(true);
    });
  }

  async function formMov(id) {
    const m = achar("materiais", id), hist = await api.movimentos(id);
    const f = abrir(esc(m.nome), `<p class="larga saldo">Tem <b>${num(m.quantidade)} ${esc(m.unidade)}</b> em estoque</p>
      <label>O que aconteceu<select name="tipo"><option value="Compra">Entrada: compra</option><option value="Uso">Saída: uso</option><option value="Perda ou vencimento">Saída: perda ou vencimento</option><option value="Contagem">Contei e a quantidade certa é…</option></select></label>` +
      cx("Quantidade", "q", "", 'inputmode="decimal"') + (hist.length ? `<div class="larga"><h3>Movimentações</h3><ul class="movs">${hist.map((h) => `<li><span>${new Date(h.criado_em).toLocaleDateString("pt-BR")} ${esc(h.motivo)}</span><b class="${h.delta < 0 ? "txt-ruim" : "txt-bom"}">${h.delta > 0 ? "+" : ""}${num(h.delta)}</b></li>`).join("")}</ul></div>` : ""), "Registrar");
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      const q = valorDe(d, "q", "Quantidade");
      exigir(q != null && (q > 0 || d.tipo === "Contagem"), "Informe a quantidade.", "q");
      let delta = d.tipo === "Compra" ? q : -q;
      if (d.tipo === "Contagem") {
        await recarregar("materiais"); // usa o saldo mais recente
        delta = +(q - achar("materiais", id).quantidade).toFixed(4);
        if (!delta) { fechar(true); return aviso("A quantidade já estava certa."); }
      }
      await api.movimentar(id, delta, d.tipo);
      await recarregar("materiais"); fechar(true); aviso("Estoque atualizado."); await rota(true);
    });
  }

  // ---------- atendimento ----------
  const linhaServ = (i = {}) => `<div class="linha lserv" ${i.nome ? `data-nome="${esc(i.nome)}"` : ""}><select data-c="servico_id" aria-label="Serviço"><option value="">Escolha o serviço</option>${opcoes("servicos", i.servico_id)}</select>
    <select data-c="dente" aria-label="Dente"><option value="">Dente</option>${TODOS.map((d) => `<option ${String(d) === i.dente ? "selected" : ""}>${d}</option>`).join("")}</select>
    <input data-c="preco" inputmode="decimal" placeholder="R$" aria-label="Preço" value="${paraCampo(i.preco)}"><button type="button" class="x" data-act="tira" aria-label="Remover linha">×</button></div>`;
  function somaServicos() {
    let t = 0; modal.querySelectorAll('.lserv [data-c="preco"]').forEach((e) => (t += lerNum(e.value) || 0));
    return +t.toFixed(2);
  }
  // Os materiais seguem os serviços escolhidos até a pessoa mexer neles à mão.
  function sugerirMats() {
    if (modal.dataset.manual) return;
    const soma = new Map();
    modal.querySelectorAll('.lserv [data-c="servico_id"]').forEach((e) => (achar("servicos", e.value)?.materiais || []).forEach((m) => {
      if (achar("materiais", m.material_id)?.ativo) soma.set(m.material_id, +((soma.get(m.material_id) || 0) + m.quantidade).toFixed(4));
    }));
    $("#mats", modal).innerHTML = [...soma].map(([material_id, quantidade]) => linhaMat({ material_id, quantidade })).join("");
  }
  function atualizaTotal() { const t = $("#total", modal); if (t) t.textContent = reais(somaServicos()); }
  function formAtend(a, base) {
    const pid = a ? a.paciente_id : base ? base.pid : location.hash.split("/")[2], p = achar("pacientes", pid), novoId = uuid();
    const v = a || { data: hoje(), itens: base ? base.itens : [{ dente: S.dente }], materiais: [], forma_pagamento: base?.forma };
    const formas = ["Pix", "Dinheiro", "Cartão de débito", "Cartão de crédito", ...Object.keys(S.cfg.parcelas || {}).map((k) => `Crédito em ${k}x`), "Convênio", "Outro"];
    if (v.forma_pagamento && !formas.includes(v.forma_pagamento)) formas.push(v.forma_pagamento);
    const f = abrir(`${a ? "Editar atendimento" : "Novo atendimento"} <small>${esc(p.nome)}</small>`, (p.alergias ? `<p class="alergia larga"><b>Alergia</b> ${esc(p.alergias)}</p>` : "") +
      cx("Data", "data", v.data, `type="date" max="${hoje()}" required`) + cx("Retorno em", "retorno", v.retorno, 'type="date"') +
      `<fieldset class="larga"><legend>Serviços feitos</legend><div id="servs">${v.itens.map(linhaServ).join("")}</div><button type="button" class="link" data-act="mais-serv">+ Adicionar serviço</button></fieldset>` +
      `<label class="larga">O que foi feito<textarea name="descricao" rows="4" placeholder="Evolução, achados, orientações">${esc(v.descricao)}</textarea></label>` +
      blocoMats(v.materiais, "Material usado (sai do estoque)") +
      `<p class="larga saldo">Total <b id="total"></b></p>` + cx("Valor pago (R$)", "pago", a ? paraCampo(v.pago) : "", 'inputmode="decimal" placeholder="0,00"') +
      `<label>Forma de pagamento<select name="forma_pagamento"><option value="">Não informado</option>${formas.map((x) => `<option ${x === v.forma_pagamento ? "selected" : ""}>${x}</option>`).join("")}</select></label>` +
      '<button type="button" class="link larga" data-act="pagou-tudo">Pagou o valor total</button>', a ? "Salvar alterações" : "Salvar atendimento");
    modal.dataset.manual = a ? "1" : "";
    if (base) { sugerirMats(); sujo = true; }
    atualizaTotal();
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      exigir(d.data && d.data <= hoje(), "Confira a data do atendimento: ela não pode estar vazia nem no futuro.", "data");
      exigir(!d.retorno || d.retorno >= d.data, "O retorno está antes do atendimento.", "retorno");
      const itens = [];
      modal.querySelectorAll(".lserv").forEach((l) => {
        const g = (c) => $(`[data-c="${c}"]`, l), sid = g("servico_id").value, preco = lerNum(g("preco").value);
        if (!sid && !g("dente").value && preco == null) return;
        if (!sid) throw new Error("Escolha o serviço da linha ou remova a linha.");
        if (Number.isNaN(preco)) { g("preco").focus(); throw new Error("Preço: use só números, por exemplo 150,00."); }
        itens.push({ servico_id: sid, nome: l.dataset.nome || achar("servicos", sid).nome, dente: g("dente").value || null, preco: preco ?? 0 });
      });
      exigir(itens.length || d.descricao.trim(), "Escolha um serviço ou escreva o que foi feito.", "descricao");
      const valor = +itens.reduce((s, i) => s + i.preco, 0).toFixed(2), pago = valorDe(d, "pago", "Valor pago") ?? 0;
      if (pago > valor && !confirm(`O valor pago (${reais(pago)}) é maior que o total (${reais(valor)}). Salvar assim?`)) return;
      await api.salvarAtendimento({ id: a ? a.id : novoId, paciente_id: pid, data: d.data, retorno: d.retorno || null, descricao: nulo(d.descricao), valor, pago, forma_pagamento: nulo(d.forma_pagamento), itens, materiais: lerMats() });
      await recarregar("materiais"); if (base?.agenda) await api.salvar("agenda", { id: base.agenda, situacao: "atendido" }, false);
      fechar(true);
      const neg = S.materiais.filter((m) => +m.quantidade < 0).map((m) => m.nome);
      aviso(neg.length ? `Atendimento salvo. Confira o estoque de: ${neg.join(", ")}.` : "Atendimento salvo.");
      if (base) location.hash = "#/paciente/" + pid; else await rota(true);
    });
  }

  // ---------- ficha preenchida pelo paciente ----------
  const tokenFicha = () => (location.hash.match(/^#\/ficha\/([\w-]+)$/) || [])[1];
  const linkFicha = (f) => location.href.split(/[?#]/)[0] + "#/ficha/" + f.token;
  const venceuFicha = (f) => new Date(f.expira_em) < new Date();
  function fichas() {
    const rec = S.fichas.filter((f) => f.situacao === "recebida"), env = S.fichas.filter((f) => f.situacao === "enviada");
    return `<a class="voltar" href="#/pacientes">‹ Pacientes</a><header class="topo"><h1>Fichas</h1><button class="btn" data-act="nova-ficha">Enviar ficha</button></header>
      <section><h2>Recebidas</h2>${rec.length ? `<ul class="lista">${rec.map((f) => `<li class="mat"><button data-act="conferir" data-id="${f.id}"><span><b>${esc(f.dados.nome)}</b><small>recebida em ${new Date(f.recebida_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}${f.paciente_id ? " · atualização de cadastro" : ""}</small></span></button><button class="btn mini" data-act="conferir" data-id="${f.id}">Conferir</button></li>`).join("")}</ul>` : vazio("Nenhuma ficha esperando conferência.")}</section>
      <section><h2>Esperando o paciente</h2>${env.length ? `<ul class="lista">${env.map((f) => `<li class="mat"><button data-act="link-ficha" data-id="${f.id}"><span><b>${esc(f.nome)}</b><small>${venceuFicha(f) ? "link vencido" : "vale até " + new Date(f.expira_em).toLocaleDateString("pt-BR")}</small></span>${venceuFicha(f) ? '<span class="selo ruim">Vencido</span>' : ""}</button>${venceuFicha(f) ? `<button class="btn claro mini" data-act="descartar-ficha" data-id="${f.id}">Descartar</button>` : `<button class="btn claro mini" data-act="link-ficha" data-id="${f.id}">Enviar de novo</button>`}</li>`).join("")}</ul>` : vazio("Nenhum link aberto.")}</section>`;
  }
  function formEnviarFicha(pid) {
    const p = achar("pacientes", pid);
    const f = abrir(p ? "Pedir atualização" : "Enviar ficha", '<p class="sub larga">Cria um link só deste paciente, que vale 7 dias e pode ser usado uma vez.</p>' +
      cx("Nome", "nome", p?.nome, `autocomplete="off" ${p ? "readonly" : ""}`, "larga") + cx("WhatsApp de quem vai preencher", "telefone", fmtTel(p?.telefone), 'type="tel" autocomplete="off"', "larga"), "Criar link");
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      exigir(d.nome.trim(), "Preencha o nome do paciente.", "nome"); exigir(zap(d.telefone), "Confira o telefone, com DDD.", "telefone");
      const n = await api.criarFicha({ nome: d.nome.trim(), telefone: digitos(d.telefone), paciente_id: p ? p.id : null });
      S.fichas = await api.fichas(); await rota(true); mostrarLink(n);
    });
  }
  function mostrarLink(n) {
    if (venceuFicha(n)) return aviso("Este link venceu. Crie outro para o paciente.", true);
    const txt = `Olá! Aqui é do consultório da ${C.nome}. Para agilizar o atendimento de ${n.nome.split(" ")[0]}, preencha a ficha neste link: ${linkFicha(n)}\n\nEle é individual e vale até ${new Date(n.expira_em).toLocaleDateString("pt-BR")}.`;
    const f = abrir("Link pronto", `<div class="larga menu"><p>Envie para ${esc(n.nome)}. Quando a ficha chegar, ela aparece em Fichas.</p><a class="btn" target="_blank" rel="noopener" href="https://wa.me/${zap(n.telefone)}?text=${encodeURIComponent(txt)}">Abrir no WhatsApp</a><button type="button" class="btn claro" data-act="copiar-link" data-link="${esc(linkFicha(n))}">Copiar link</button><button type="button" class="link" data-act="descartar-ficha" data-id="${n.id}">Cancelar este link</button></div>`);
    $("footer", f).remove();
  }
  const SEM = "Não tem";
  function conferirFicha(id) {
    const n = S.fichas.find((f) => f.id === id), d = n.dados;
    // é de um paciente que já existe? pelo pedido ou pelo CPF
    const p = achar("pacientes", n.paciente_id) || (d.cpf && S.pacientes.find((x) => x.cpf === d.cpf));
    const novoId = p ? p.id : uuid(), igual = !p && S.pacientes.find((x) => semAcento(x.nome) === semAcento(d.nome));
    const saude = ["alergias", "condicoes", "medicamentos"];
    // o cadastro atual nunca é apagado por resposta vazia ou "não tem": quem decide é a dentista
    const v = {}, nota = {};
    for (const c of ["nome", "nascimento", "cpf", "telefone", "email", "endereco", "responsavel", ...saude, "observacoes"]) {
      const resp = d[c] || null, nao = saude.includes(c) && resp === SEM, atual = p?.[c] || null, novo = nao ? null : resp;
      v[c] = novo ?? atual;
      const muda = c === "telefone" || c === "cpf" ? digitos(novo) !== digitos(atual) : semAcento(novo) !== semAcento(atual);
      if (p && atual && nao) nota[c] = "O paciente respondeu que não tem. Mantive o que já estava.";
      else if (p && novo && muda) nota[c] = atual ? `Antes: ${c === "nascimento" ? data(atual) : c === "cpf" ? fmtCpf(atual) : atual}` : "Novo";
      else if (nao) nota[c] = "Respondeu que não tem.";
    }
    const com = (html, c) => (nota[c] ? html.replace("</label>", `<span class="nota">${esc(nota[c])}</span></label>`) : html);
    const f = abrir(p ? "Conferir atualização" : "Conferir ficha", `<p class="sub larga">${p ? `Vai atualizar o cadastro de <b>${esc(p.nome)}</b>.` : "Vai criar um cadastro novo."} Corrija o que precisar antes de aprovar.</p>` +
      (igual ? `<p class="falta larga">Já existe um cadastro com este nome. Se for a mesma pessoa, descarte esta ficha e use "Pedir atualização" no cadastro dela.</p>` : "") +
      "<h3>Saúde</h3>" + com(area("Alergias", "alergias", v.alergias), "alergias") + com(area("Doenças e condições", "condicoes", v.condicoes), "condicoes") + com(area("Medicamentos em uso", "medicamentos", v.medicamentos), "medicamentos") +
      "<h3>Dados</h3>" + com(cx("Nome completo", "nome", v.nome, "", "larga"), "nome") + com(cx("Nascimento", "nascimento", v.nascimento, 'type="date"'), "nascimento") + com(cx("CPF", "cpf", fmtCpf(v.cpf), 'inputmode="numeric"'), "cpf") +
      com(cx("Telefone / WhatsApp", "telefone", fmtTel(v.telefone), 'type="tel"'), "telefone") + com(cx("E-mail", "email", v.email, 'type="email"'), "email") + com(cx("Responsável", "responsavel", v.responsavel, "", "larga"), "responsavel") + com(cx("Endereço", "endereco", v.endereco, "", "larga"), "endereco") + com(area("Observações", "observacoes", v.observacoes), "observacoes"),
      "Aprovar", `<button type="button" class="link esq" data-act="descartar-ficha" data-id="${id}">Descartar</button>`);
    f.onsubmit = (ev) => enviar(ev, async (x) => {
      exigir(x.nome.trim(), "Preencha o nome do paciente.", "nome");
      const cpf = digitos(x.cpf) || null; exigir(!cpf || cpfValido(cpf), "Este CPF não é válido. Confira os números.", "cpf");
      exigir(!x.nascimento || x.nascimento <= hoje(), "A data de nascimento está no futuro.", "nascimento");
      const o = { cpf, nascimento: x.nascimento || null };
      for (const c of ["nome", "telefone", "email", "responsavel", "endereco", "alergias", "condicoes", "medicamentos", "observacoes"]) o[c] = nulo(x[c]);
      await api.aprovarFicha(id, novoId, o); S.fichas = await api.fichas(); await recarregar("pacientes");
      fechar(true); aviso(p ? "Cadastro atualizado." : "Paciente cadastrado."); location.hash = "#/paciente/" + novoId;
    });
  }

  // Tela que o paciente vê. Não carrega nem mostra nada do consultório além do primeiro nome dele.
  const DOENCAS = ["Diabetes", "Pressão alta", "Problema no coração", "Asma ou bronquite", "Problema de coagulação ou sangramento", "Problema nos rins", "Problema no fígado", "Convulsões", "Gravidez"];
  async function telaFicha() {
    const token = tokenFicha(), miolo = (h) => (app.innerHTML = `<main class="publica"><header><strong>${esc(C.nome)}</strong></header><div class="papel">${h}</div></main>`);
    miolo("<p>Abrindo a ficha…</p>");
    let r;
    try { r = await api.fichaAbrir(token); } catch (e) { return miolo(`<h1>Não abriu</h1><p>${esc(mensagem(e))}</p><button class="btn" onclick="location.reload()">Tentar de novo</button>`); }
    if (!r.ok) return miolo("<h1>Este link não vale mais</h1><p>Ele já foi usado ou passou do prazo. Peça outro ao consultório.</p>");
    const termo = `Autorizo o consultório da ${C.nome} a guardar e usar os dados desta ficha, inclusive os de saúde, para o atendimento odontológico, conforme a Lei Geral de Proteção de Dados (LGPD). Posso pedir ao consultório para ver, corrigir ou, quando a lei permitir, apagar estes dados. Se preencho por outra pessoa, declaro que sou responsável por ela.`;
    const simNao = (nome, perg, dica) => `<fieldset class="larga"><legend>${perg}</legend><div class="opcoes"><label><input type="radio" name="tem_${nome}" value="nao"> Não</label><label><input type="radio" name="tem_${nome}" value="sim"> Sim</label></div><label class="quais" hidden>Quais?<textarea name="${nome}" rows="2" maxlength="900" placeholder="${dica}"></textarea></label></fieldset>`;
    miolo(`<h1>Olá, ${esc(r.nome)}!</h1><p class="sub">Preencha com calma. Só o consultório recebe estas respostas.</p>
      <form id="ficha" novalidate class="campos">${cx("Nome completo do paciente", "nome", "", 'autocomplete="name" maxlength="200"', "larga")}${cx("Data de nascimento", "nascimento", "", `type="date" autocomplete="bday" max="${hoje()}"`)}${cx("CPF (opcional)", "cpf", "", 'inputmode="numeric"')}
      ${cx("Telefone com DDD", "telefone", "", 'type="tel" autocomplete="tel"')}${cx("E-mail (opcional)", "email", "", 'type="email" autocomplete="email" maxlength="200"')}${cx("Endereço (opcional)", "endereco", "", 'autocomplete="street-address" maxlength="300"', "larga")}
      ${cx("Nome do responsável (se o paciente for menor de 18)", "responsavel", "", 'maxlength="200"', "larga")}<h3>Saúde</h3>
      ${simNao("alergias", "Tem alergia a algum remédio, anestesia, látex ou outra coisa?", "Ex.: dipirona, penicilina")}
      <fieldset class="larga"><legend>Tem ou já teve algum destes?</legend><div class="opcoes coluna">${DOENCAS.map((x) => `<label><input type="checkbox" name="doenca" value="${x}"> ${x}</label>`).join("")}<label><input type="checkbox" name="nenhuma" value="1"> Nenhum destes</label></div><label>Outra doença ou cirurgia (opcional)<input name="outra" maxlength="400"></label></fieldset>
      ${simNao("medicamentos", "Usa algum remédio todos os dias?", "Nome dos remédios")}
      ${area("Quer contar mais alguma coisa? (opcional)", "observacoes", "", 'maxlength="900"')}
      <label class="termo larga"><input type="checkbox" name="aceito" value="1"><span>${esc(termo)}</span></label><button class="btn larga">Enviar ficha</button></form>`);
    const f = $("#ficha"), erro = (m, c) => { const e = f.querySelector(`[name="${c}"]`); e?.focus(); e?.scrollIntoView({ block: "center" }); throw new Error(m); };
    f.onchange = (e) => {
      if (e.target.name.startsWith("tem_")) { const q = $(".quais", e.target.closest("fieldset")); q.hidden = e.target.value !== "sim"; }
      if (e.target.name === "nenhuma" && e.target.checked) f.querySelectorAll('[name="doenca"]').forEach((x) => (x.checked = false));
      if (e.target.name === "doenca" && e.target.checked) f.elements.nenhuma.checked = false;
    };
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      if (d.nome.trim().split(/\s+/).length < 2) erro("Escreva o nome completo.", "nome");
      const an = d.nascimento ? idade(d.nascimento) : null;
      if (an == null || an < 0 || an > 120) erro("Confira a data de nascimento.", "nascimento");
      const cpf = digitos(d.cpf); if (cpf && !cpfValido(cpf)) erro("Este CPF não é válido. Confira os números.", "cpf");
      if (!zap(d.telefone)) erro("Confira o telefone, com DDD.", "telefone");
      if (an < 18 && !d.responsavel.trim()) erro("Escreva o nome do responsável.", "responsavel");
      const o = { nome: d.nome.trim(), nascimento: d.nascimento, cpf: cpf || null, telefone: digitos(d.telefone), email: nulo(d.email), endereco: nulo(d.endereco), responsavel: nulo(d.responsavel), observacoes: nulo(d.observacoes) };
      for (const [c, r2] of [["alergias", "alergia"], ["medicamentos", "remédio"]]) {
        if (!d["tem_" + c]) erro(c === "alergias" ? "Responda se tem alergia." : "Responda se usa algum remédio.", "tem_" + c);
        if (d["tem_" + c] === "sim" && !d[c].trim()) erro(`Escreva qual ${r2}.`, c);
        o[c] = d["tem_" + c] === "sim" ? d[c].trim() : SEM;
      }
      const ds = [...f.querySelectorAll('[name="doenca"]:checked')].map((x) => x.value); if (d.outra.trim()) ds.push(d.outra.trim());
      if (!ds.length && !d.nenhuma) erro('Marque as doenças ou "Nenhum destes".', "doenca");
      o.condicoes = ds.length ? ds.join(", ") : SEM;
      if (!d.aceito) erro("Para enviar, marque a autorização no fim da ficha.", "aceito");
      if (!(await api.fichaEnviar(token, o, termo))) return miolo("<h1>Este link não vale mais</h1><p>Ele já foi usado ou passou do prazo. Peça outro ao consultório.</p>");
      miolo("<h1>Ficha enviada</h1><p>Obrigado! O consultório já recebeu. Pode fechar esta página.</p>"); scrollTo(0, 0);
    });
  }

  // ---------- agenda ----------
  // O consultório fica na Bahia: os horários valem lá, mesmo com o aparelho em outro fuso.
  const FUSO = "America/Bahia", instante = (d, h) => new Date(`${d}T${h}:00-03:00`).toISOString();
  const diaDe = (iso) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: FUSO });
  const horaDe = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
  const somaDias = (d, n) => { const [a, m, x] = d.split("-").map(Number); return isoLocal(new Date(a, m - 1, x + n)); };
  const emData = (d) => { const [a, m, x] = d.split("-").map(Number); return new Date(a, m - 1, x); };
  const diaLongo = (d) => emData(d).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const SITAG = { marcado: ["medio", "A confirmar"], confirmado: ["bom", "Confirmado"], atendido: ["neutro", "Atendido"], faltou: ["ruim", "Faltou"], cancelado: ["ruim", "Cancelado"] };
  const seloAg = (x) => `<span class="selo ${SITAG[x.situacao][0]}">${SITAG[x.situacao][1]}</span>`;
  const ativa = (x) => x.situacao === "marcado" || x.situacao === "confirmado";
  function linkConfirmar(x) {
    const p = achar("pacientes", x.paciente_id), z = zap(p?.telefone);
    if (!z || x.situacao !== "marcado") return "";
    const nome = p.nome.split(" ")[0], d = diaDe(x.inicio), quando = `${d === hoje() ? "hoje" : diaLongo(d)}, às ${horaDe(x.inicio)}`;
    const txt = p.responsavel ? `Olá! Aqui é do consultório da ${C.nome}. Podemos confirmar a consulta de ${nome} ${quando}?` : `Olá, ${nome}! Aqui é do consultório da ${C.nome}. Podemos confirmar sua consulta ${quando}?`;
    return `<a class="btn claro mini chamar" target="_blank" rel="noopener" href="https://wa.me/${z}?text=${encodeURIComponent(txt)}">WhatsApp</a>`;
  }
  function listaAgenda(l) {
    l.forEach((x) => S.agenda.set(x.id, x));
    return `<ul class="lista horarios">${l.map((x) => `<li class="mat ${ativa(x) ? "" : "passou"}"><button data-act="ed-agenda" data-id="${x.id}"><span class="hora">${horaDe(x.inicio)}<small>${x.duracao_min} min</small></span><span class="quem"><b>${nomePac(x.paciente_id)}</b><small>${[achar("servicos", x.servico_id)?.nome, x.observacoes].filter(Boolean).map(esc).join(" · ")}</small></span>${seloAg(x)}</button>${ativa(x) ? `<span class="acoes">${linkConfirmar(x)}${diaDe(x.inicio) <= hoje() ? `<button class="btn claro mini" data-act="atender" data-id="${x.id}">Atender</button>` : ""}</span>` : ""}</li>`).join("")}</ul>`;
  }
  async function agenda(d) {
    const sel = /^\d{4}-\d{2}-\d{2}$/.test(d || "") ? d : hoje(), seg = somaDias(sel, -((emData(sel).getDay() + 6) % 7));
    const l = await api.agenda(instante(seg, "00:00"), instante(somaDias(seg, 7), "00:00"));
    const doDia = l.filter((x) => diaDe(x.inicio) === sel), n = doDia.filter((x) => x.situacao !== "cancelado").length;
    return `<header class="topo"><div><h1>Agenda</h1><p class="sub">${diaLongo(sel)}${n ? ` · ${n} ${n === 1 ? "consulta" : "consultas"}` : ""}</p></div><button class="btn" data-act="marcar" data-dia="${sel}">Marcar consulta</button></header>
      <div class="nav-dia"><a class="btn claro" href="#/agenda/${somaDias(sel, -7)}" aria-label="Semana anterior">‹</a><a class="btn claro" href="#/agenda/${hoje()}">Hoje</a><a class="btn claro" href="#/agenda/${somaDias(sel, 7)}" aria-label="Próxima semana">›</a><input type="date" id="ir-dia" value="${sel}" aria-label="Ir para o dia"></div>
      <div class="semana">${Array.from({ length: 7 }, (_, i) => somaDias(seg, i)).map((x) => { const q = l.filter((y) => diaDe(y.inicio) === x && y.situacao !== "cancelado").length; return `<a href="#/agenda/${x}" ${x === sel ? 'aria-current="date"' : ""} class="${x === hoje() ? "hoje" : ""}" aria-label="${diaLongo(x)}, ${q} consultas"><small>${emData(x).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")}</small><b>${+x.slice(8)}</b><i>${q || ""}</i></a>`; }).join("")}</div>
      ${doDia.length ? listaAgenda(doDia) : vazio("Nenhuma consulta neste dia.")}
      <p class="faixa"><button class="link" data-act="avisos">Avisos no celular</button><span class="sub">Receba uma notificação antes de cada consulta.</span></p>`;
  }
  function formAgenda(id, pid, dia) {
    const x = S.agenda.get(id), novoId = uuid();
    const v = x || { paciente_id: pid, situacao: "marcado" }, d0 = x ? diaDe(x.inicio) : dia && dia >= hoje() ? dia : hoje();
    const f = abrir(x ? "Consulta" : "Marcar consulta", `<label class="larga">Paciente<select name="paciente_id"><option value="">Escolha o paciente</option>${opcoes("pacientes", v.paciente_id)}</select></label>` +
      cx("Dia", "dia", d0, 'type="date"') + cx("Hora", "hora", x ? horaDe(x.inicio) : "", 'type="time" step="300"') +
      `<label>Serviço<select name="servico_id"><option value="">Não definido</option>${opcoes("servicos", v.servico_id)}</select></label>` + cx("Duração (minutos)", "duracao", v.duracao_min ?? 60, 'inputmode="numeric"') +
      (x ? `<label class="larga">Situação<select name="situacao">${Object.entries(SITAG).map(([k, [, t]]) => `<option value="${k}" ${k === v.situacao ? "selected" : ""}>${t}</option>`).join("")}</select></label>` : "") + area("Observações", "observacoes", v.observacoes), "Salvar",
      x ? `<a class="link esq" href="#/paciente/${x.paciente_id}">Ver ficha</a>` : "");
    $('[name="servico_id"]', f).onchange = (e) => { const m = achar("servicos", e.target.value)?.duracao_min; if (m) $('[name="duracao"]', f).value = m; };
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      exigir(d.paciente_id, S.pacientes.some((p) => p.ativo) ? "Escolha o paciente." : "Cadastre o paciente primeiro, em Pacientes.", "paciente_id");
      exigir(d.dia, "Escolha o dia.", "dia"); exigir(/^\d{2}:\d{2}/.test(d.hora), "Escolha a hora.", "hora");
      const dur = lerNum(d.duracao); exigir(Number.isInteger(dur) && dur >= 5 && dur <= 720, "A duração precisa ficar entre 5 e 720 minutos.", "duracao");
      const ini = instante(d.dia, d.hora.slice(0, 5)), t0 = Date.parse(ini), t1 = t0 + dur * 6e4, sit = d.situacao || "marcado";
      if (!x && t0 < Date.now() && !confirm("Este horário já passou. Salvar assim?")) return;
      if (sit === "marcado" || sit === "confirmado") {
        const perto = await api.agenda(new Date(t0 - 720 * 6e4).toISOString(), new Date(t1).toISOString());
        const c = perto.find((y) => y.id !== x?.id && ativa(y) && Date.parse(y.inicio) < t1 && Date.parse(y.inicio) + y.duracao_min * 6e4 > t0);
        if (c && !confirm(`Já tem ${achar("pacientes", c.paciente_id)?.nome} às ${horaDe(c.inicio)}, por ${c.duracao_min} min. Marcar mesmo assim?`)) return;
      }
      await api.salvar("agenda", { id: x ? id : novoId, paciente_id: d.paciente_id, servico_id: d.servico_id || null, inicio: ini, duracao_min: dur, situacao: sit, observacoes: nulo(d.observacoes) }, !x);
      fechar(true); aviso(x ? "Consulta atualizada." : `Consulta marcada para ${data(d.dia)} às ${d.hora.slice(0, 5)}.`);
      const alvo = "#/agenda/" + d.dia;
      if (location.hash.startsWith("#/agenda") && location.hash !== alvo) location.hash = alvo; else await rota(true);
    });
  }
  function atender(id) {
    const x = S.agenda.get(id), s = achar("servicos", x.servico_id);
    formAtend(null, { pid: x.paciente_id, agenda: id, itens: [s ? { servico_id: s.id, nome: s.nome, preco: s.preco } : {}] });
  }

  // ---------- painel ----------
  const nomeMes = (m, op = { month: "long", year: "numeric" }) => emData(m + "-01").toLocaleDateString("pt-BR", op);
  const curtoMes = (m) => nomeMes(m, { month: "short" }).replace(".", "");
  const somaMes = (m, n) => { const [a, x] = m.split("-").map(Number); return isoLocal(new Date(a, x - 1 + n, 1)).slice(0, 7); };
  const inteiro = (n) => (n < 0 ? "−" : "") + "R$ " + Math.abs(Math.round(n)).toLocaleString("pt-BR");
  const pct = (v, t) => (t > 0 ? Math.round((v / t) * 100) + "%" : "");
  let despDoMes = [];
  // colunas de faturamento e custos, mês a mês; o lucro vai escrito embaixo de cada mês
  function grafico(ms, sel) {
    const maior = Math.max(1, ...ms.map((x) => Math.max(x.r.faturado, x.r.custo))), p10 = 10 ** Math.floor(Math.log10(maior)), passo = [0.25, 0.5, 1, 2, 2.5].map((k) => k * p10).find((k) => maior / k <= 4), topo = Math.ceil(maior / passo) * passo;
    const marcas = []; for (let v = 0; v <= topo + 1e-6; v += passo) marcas.push(v);
    const rot = (v) => (v >= 1000 ? (v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " mil" : Math.round(v).toLocaleString("pt-BR"));
    return `<div class="graf"><div class="area"><div class="eixo" aria-hidden="true">${marcas.map((v) => `<span style="bottom:${(v / topo) * 100}%">${rot(v)}</span>`).join("")}</div>
      <div class="plano">${marcas.map((v) => `<i class="grade" style="bottom:${(v / topo) * 100}%"></i>`).join("")}${ms.map(({ m, r }) => `<a class="col" href="#/painel/${m}" ${m === sel ? 'aria-current="true"' : ""} aria-label="${nomeMes(m)}: faturamento ${inteiro(r.faturado)}, custos ${inteiro(r.custo)}, ${r.lucro < 0 ? "prejuízo" : "lucro"} ${inteiro(Math.abs(r.lucro))}">
        <span class="b fat" style="height:${(r.faturado / topo) * 100}%"></span><span class="b cus" style="height:${(r.custo / topo) * 100}%"></span>
        <span class="dica"><b>${nomeMes(m)}</b><span><i class="cor fat"></i>Faturamento <em>${inteiro(r.faturado)}</em></span><span><i class="cor cus"></i>Custos <em>${inteiro(r.custo)}</em></span><span>${r.lucro < 0 ? "Prejuízo" : "Lucro"} <em>${inteiro(Math.abs(r.lucro))}</em></span><span>Atendimentos <em>${r.n}</em></span></span></a>`).join("")}</div></div>
      <div class="pes">${ms.map(({ m, r }) => `<span class="${m === sel ? "sel" : ""}"><b>${curtoMes(m)}</b><small class="${r.lucro < 0 ? "txt-ruim" : ""}">${r.n || r.custo ? inteiro(r.lucro).replace("R$ ", "<i>R$ </i>") : "–"}</small></span>`).join("")}</div>
      <p class="legenda"><span><i class="cor fat"></i>Faturamento</span><span><i class="cor cus"></i>Custos</span><span>O valor embaixo do mês é o lucro</span></p></div>`;
  }
  const barras = (l, cor, total) => { const mx = Math.max(...l.map((x) => x.valor)); return `<ul class="barras">${l.map((x) => `<li><span class="nome">${esc(x.nome)}${x.obs ? ` <small>${esc(x.obs)}</small>` : ""}</span><span class="num">${inteiro(x.valor)} <small>${pct(x.valor, total)}</small></span><span class="trilho"><i class="${cor}" style="width:${Math.max(0.5, (x.valor / mx) * 100)}%"></i></span></li>`).join("")}</ul>`; };
  function agrupar(l, max) {
    const m = new Map(); l.forEach(([k, v]) => { const x = m.get(k) || { nome: k, valor: 0, n: 0 }; x.valor += v; x.n++; m.set(k, x); });
    const o = [...m.values()].filter((x) => x.valor > 0).sort((a, b) => b.valor - a.valor);
    if (o.length > max) { const r = o.splice(max - 1); o.push({ nome: `Outros (${r.length})`, valor: r.reduce((t, x) => t + x.valor, 0), n: r.reduce((t, x) => t + x.n, 0) }); }
    return o;
  }
  async function painel(mm) {
    const atual = hoje().slice(0, 7), sel = /^\d{4}-(0[1-9]|1[0-2])$/.test(mm || "") && mm <= atual ? mm : atual;
    // seis meses terminando no escolhido, ou no atual quando ele estiver dentro dos últimos seis
    const fim = sel >= somaMes(atual, -5) ? atual : sel, lista = Array.from({ length: 6 }, (_, i) => somaMes(fim, i - 5));
    const { atend, desp } = await api.periodo(lista[0] + "-01", somaDias(somaMes(fim, 1) + "-01", -1));
    const de = (l, m) => l.filter((x) => x.data.slice(0, 7) === m);
    const ms = lista.map((m) => ({ m, r: Calculo.mes(de(atend, m), de(desp, m), S.cfg, S.servicos, S.materiais) }));
    const i = lista.indexOf(sel), r = ms[i].r, ant = ms[i - 1], doMes = de(atend, sel); despDoMes = de(desp, sel);
    const cartao = (t, v, ob, k, cl = "") => `<div class="kpi ${cl}"><span>${t}</span><strong>${v}</strong><small>${ob}</small>${ant ? `<small>${curtoMes(ant.m)}: ${k(ant.r)}</small>` : ""}</div>`;
    const serv = agrupar(doMes.flatMap((a) => a.itens.map((x) => [x.nome, +x.preco])), 6).map((x) => ({ ...x, obs: `${x.n}x` })), formas = agrupar(doMes.map((a) => [a.forma_pagamento || "Não informado", +a.pago]), 6);
    const dev = agrupar(atend.map((a) => [a.paciente_id, Math.max(0, a.valor - a.pago)]).filter((x) => x[1] > 0.004), 99);
    const vaz = !r.n && !despDoMes.length;
    return `<header class="topo"><div><h1>Painel</h1><p class="sub">${sel === atual ? "Mês em andamento: os custos fixos do mês inteiro já estão na conta." : "Mês fechado."}</p></div><button class="btn" data-act="despesa">Lançar despesa</button></header>
      <div class="nav-dia"><a class="btn claro" href="#/painel/${somaMes(sel, -1)}" aria-label="Mês anterior">‹</a><span class="mes">${nomeMes(sel)}</span>${sel < atual ? `<a class="btn claro" href="#/painel/${somaMes(sel, 1)}" aria-label="Próximo mês">›</a>` : ""}</div>
      ${r.falta.length ? `<p class="falta">O lucro pode estar alto demais: falta informar ${esc(r.falta.length > 1 ? r.falta.slice(0, -1).join(", ") + " e " + r.falta.at(-1) : r.falta[0])}. <button class="link curto" data-act="custos">Abrir custos e taxas</button></p>` : ""}
      ${vaz ? `<section>${vazio("Nenhum atendimento ou despesa neste mês. Registre os atendimentos e os números aparecem aqui sozinhos.")}</section>` : `<div class="kpis">
        ${cartao(r.lucro < 0 ? "Prejuízo" : "Lucro", inteiro(Math.abs(r.lucro)), r.lucro > 0 && r.faturado ? `${pct(r.lucro, r.faturado)} do faturamento` : r.lucro < 0 ? "os custos passaram do faturamento" : "&nbsp;", (x) => inteiro(x.lucro), r.lucro < 0 ? "ruim" : "forte")}
        ${cartao("Faturamento", inteiro(r.faturado), r.faturado - r.recebido > 0.5 ? `falta receber ${inteiro(r.faturado - r.recebido)}` : "tudo recebido", (x) => inteiro(x.faturado))}
        ${cartao("Custos", inteiro(r.custo), r.faturado ? `${pct(r.custo, r.faturado)} do faturamento` : "&nbsp;", (x) => inteiro(x.custo))}
        ${cartao("Atendimentos", r.n, r.n ? `média de ${inteiro(r.faturado / r.n)} cada` : "&nbsp;", (x) => x.n)}</div>`}
      ${ms.every((x) => !x.r.n && !x.r.custo) ? "" : `<section class="cartao"><h2>Faturamento e custos nos últimos 6 meses</h2>${grafico(ms, sel)}<details><summary>Ver em tabela</summary><div class="rola"><table class="conta-t"><thead><tr><th>Mês</th><th>Atend.</th><th>Faturamento</th><th>Custos</th><th>Lucro</th></tr></thead><tbody>${ms.map(({ m, r: x }) => `<tr><td>${curtoMes(m)}</td><td>${x.n}</td><td>${inteiro(x.faturado)}</td><td>${inteiro(x.custo)}</td><td class="${x.lucro < 0 ? "txt-ruim" : ""}">${inteiro(x.lucro)}</td></tr>`).join("")}</tbody></table></div></details></section>`}
      ${vaz ? "" : `<div class="colunas"><section class="cartao"><h2>Para onde foi o dinheiro</h2>${r.custos.length ? barras(r.custos.map((c) => ({ ...c, obs: c.modo === "calculado" ? "" : c.modo })), "cus", r.faturado) : '<p class="sub">Nenhum custo neste mês.</p>'}<p class="sub">Porcentagem do faturamento. "Estimado" vira "lançado" quando você registra a despesa real.</p></section>
      <section class="cartao"><h2>O que mais faturou</h2>${serv.length ? barras(serv, "fat", serv.reduce((t, x) => t + x.valor, 0)) : '<p class="sub">Nenhum serviço com valor neste mês.</p>'}</section>
      <section class="cartao"><h2>Como os pacientes pagaram</h2>${formas.length ? barras(formas, "fat", r.recebido) : '<p class="sub">Nada recebido neste mês.</p>'}</section>
      <section class="cartao"><h2>Quem ainda deve</h2>${dev.length ? `<ul class="lista">${dev.slice(0, 6).map((x) => `<li><a href="#/paciente/${x.nome}"><b>${nomePac(x.nome)}</b><span class="valor">${reais(x.valor)}</span></a></li>`).join("")}</ul>${dev.length > 6 ? `<p class="sub">E mais ${dev.length - 6}.</p>` : ""}<p class="sub">Atendimentos dos 6 meses do gráfico.</p>` : '<p class="sub">Ninguém. Tudo recebido nos 6 meses do gráfico.</p>'}</section></div>
      <section><h2>Despesas lançadas em ${nomeMes(sel, { month: "long" })}</h2>${despDoMes.length ? `<ul class="lista">${despDoMes.map((x) => `<li><button data-act="despesa" data-id="${x.id}"><span><b>${esc(x.categoria)}</b><small>${data(x.data)}${x.descricao ? " · " + esc(x.descricao) : ""}</small></span><span class="valor">${reais(x.valor)}</span></button></li>`).join("")}</ul>` : vazio("Nenhuma despesa lançada.")}</section>
      <details class="cartao"><summary>Como esta conta é feita</summary><ul class="passos"><li><b>Faturamento:</b> valor dos atendimentos do mês, mesmo que ainda não pagos. Anulados não entram.</li><li><b>Material:</b> o que saiu em cada atendimento, pelo custo do dia.</li><li><b>Aluguel:</b> estimado pelo tempo dos serviços feitos. Se você lançar o aluguel pago, vale o lançado.</li><li><b>Imposto e taxa do cartão:</b> estimados pelas porcentagens de Custos e taxas, ou o valor lançado.</li><li><b>Custos fixos:</b> os cadastrados hoje em Custos e taxas, iguais em todos os meses com movimento.</li><li><b>Lucro:</b> o que sobra para você, já incluindo o pagamento do seu trabalho.</li></ul></details>`}`;
  }
  function formDespesa(id) {
    const x = despDoMes.find((d) => d.id === id), v = x || { data: hoje() }, novoId = uuid();
    const cats = ["Aluguel da sala", "Laboratório", "Taxa do cartão", "Imposto", "Equipamento", "Marketing", "Cursos", "Outros"];
    const f = abrir(x ? "Editar despesa" : "Lançar despesa", `<label>Tipo<select name="categoria">${cats.map((c) => `<option ${c === v.categoria ? "selected" : ""}>${c}</option>`).join("")}</select></label>` + cx("Valor (R$)", "valor", paraCampo(v.valor), 'inputmode="decimal"') + cx("Data", "data", v.data, `type="date" max="${hoje()}"`) + cx("Descrição (opcional)", "descricao", v.descricao) +
      '<p class="sub larga">Não lance aqui compra de material nem custos fixos: eles já entram na conta sozinhos.</p>', "Salvar", x ? `<button type="button" class="link esq" data-act="apagar-despesa" data-id="${x.id}">Apagar</button>` : "");
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      const valor = valorDe(d, "valor", "Valor"); exigir(valor > 0, "Informe o valor.", "valor"); exigir(d.data && d.data <= hoje(), "Confira a data.", "data");
      await api.salvar("despesas", { id: x ? id : novoId, data: d.data, categoria: d.categoria, descricao: nulo(d.descricao), valor }, !x);
      fechar(true); aviso("Despesa salva.");
      const alvo = "#/painel/" + d.data.slice(0, 7); if (location.hash.startsWith("#/painel") && location.hash !== alvo) location.hash = alvo; else await rota(true);
    });
  }

  // ---------- avisos no aparelho ----------
  const podeAvisar = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const ehIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const inscricao = async () => { if (!podeAvisar()) return null; const r = await navigator.serviceWorker.getRegistration(); return r ? r.pushManager.getSubscription() : null; };
  async function desligarAvisos() {
    if (api.demo) return;
    const s = await inscricao();
    if (s) { await api.avisos.remover(s.endpoint); await s.unsubscribe(); }
  }
  async function formAvisos() {
    if (api.demo || !podeAvisar()) {
      const txt = api.demo ? "<p>Na demonstração os avisos ficam desligados. No site de verdade, ela liga por aqui.</p>"
        : ehIphone() ? "<p>No iPhone, o aviso só funciona pelo ícone na tela de início:</p><ol><li>Abra este site no Safari.</li><li>Toque em Compartilhar e em <b>Adicionar à Tela de Início</b>.</li><li>Abra pelo ícone novo, entre com seu e-mail e senha e volte aqui.</li></ol><p>Precisa do iOS 16.4 ou mais novo.</p>"
        : "<p>Este navegador não recebe avisos. Use o Chrome, o Edge ou o Safari atualizado.</p>";
      const f = abrir("Avisos no celular", `<div class="larga passos">${txt}</div>`); $("footer", f).remove(); return;
    }
    const s = await inscricao(), v = (s && Notification.permission === "granted" && await api.avisos.ler(s.endpoint)) || null;
    const op = (l, sel) => l.map(([k, t]) => `<option value="${k}" ${String(k) === String(sel) ? "selected" : ""}>${t}</option>`).join("");
    const f = abrir("Avisos neste aparelho", `<p class="sub larga">${v ? "Ligados. Mude o que quiser e salve." : "Escolha o que quer receber e toque em Ligar avisos. Faça isso em cada aparelho."} A notificação mostra só a hora e o primeiro nome.</p>
      <label class="larga">Antes de cada consulta<select name="ante">${op([["", "Não avisar"], [10, "10 minutos antes"], [15, "15 minutos antes"], [30, "30 minutos antes"], [60, "1 hora antes"], [120, "2 horas antes"]], v ? v.antecedencia_min ?? "" : 30)}</select></label>
      <label class="larga">Resumo do dia<select name="resumo">${op([["", "Não enviar"], ["06:00", "Às 6h"], ["07:00", "Às 7h"], ["08:00", "Às 8h"]], v ? (v.resumo_hora || "").slice(0, 5) : "07:00")}</select></label>`, v ? "Salvar" : "Ligar avisos",
      v ? '<button type="button" class="link esq" data-act="desligar-avisos">Desligar</button>' : "");
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      exigir(d.ante || d.resumo, "Escolha pelo menos um aviso.", "ante");
      // o iPhone exige que o pedido de permissão venha direto do toque
      if (await Notification.requestPermission() !== "granted") throw new Error("O aparelho não deixou enviar avisos. Libere nas configurações de notificação e tente de novo.");
      const publica = await api.avisos.chave();
      const reg = await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready;
      const chave = Uint8Array.from(atob(publica.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave }));
      await api.avisos.salvar(sub.toJSON(), d.ante ? +d.ante : null, d.resumo || null);
      fechar(true);
      if (v) return aviso("Avisos salvos.");
      await api.avisos.teste(sub.endpoint); aviso("Avisos ligados. Um aviso de teste chega em instantes.");
    });
  }

  // ---------- orçamento ----------
  const SIT = { aberto: ["medio", "Aguardando"], aprovado: ["bom", "Aprovado"], recusado: ["ruim", "Recusado"] };
  const seloSit = (o) => (o.situacao === "aberto" && o.validade && o.validade < hoje() ? '<span class="selo ruim">Vencido</span>' : `<span class="selo ${SIT[o.situacao][0]}">${SIT[o.situacao][1]}</span>`);
  const formaDe = (o) => o.calculo.formas.find((f) => f.id === o.forma);
  const nomeItem = (i) => `${i.nome}${i.dente ? `, dente ${i.dente}` : ""}${i.qtd > 1 ? ` (${i.qtd}x)` : ""}`;
  const listaOrc = (l, semNome) => l.length ? `<ul class="lista">${l.map((o) => `<li><a href="#/orcamento/${o.id}"><span><b>${semNome ? data(o.data) : nomePac(o.paciente_id)}</b><small>${semNome ? "" : data(o.data) + " · "}${esc(o.itens.map(nomeItem).join("; "))}</small></span><span>${seloSit(o)} <span class="valor">${reais(formaDe(o)?.total ?? o.valor)}</span></span></a></li>`).join("")}</ul>` : "";
  LISTAS.orcamentos = () => {
    const q = semAcento(S.busca), l = S.orcamentos.filter((o) => (o.situacao === "recusado") === S.arquivados && (!q || semAcento(achar("pacientes", o.paciente_id)?.nome).includes(q)));
    return listaOrc(l) || vazio(S.busca || S.arquivados ? "Nada encontrado." : "Monte o primeiro orçamento: escolha o paciente e os procedimentos, e a conta sai pronta.");
  };
  function orcamentos() {
    return pagina("orcamentos", "Orçamentos", "Novo orçamento", "novo-orc", "Buscar por paciente").replace("Arquivados", "Recusados")
      .replace('<div id="lista"', `<p class="faixa"><button class="link" data-act="custos">Custos e taxas</button><span class="sub">Aluguel, custos fixos, imposto, lucro, descontos e taxas do cartão usados na conta.</span></p><div id="lista"`);
  }
  const textoForma = (f) => (f.n > 1 ? `${f.n}x de ${reais(f.parcela)}` : reais(f.total));
  const tabelaCusto = (c) => `<table class="conta-t"><tbody>${[["Material", c.materiais], [`Aluguel da sala (${num(c.minutos)} min)`, c.aluguel], ["Custos fixos", c.fixos], ["Hora de trabalho", c.trabalho], ["Laboratório e outros", c.laboratorio]].map(([t, v]) => `<tr><td>${t}</td><td>${reais(v)}</td></tr>`).join("")}<tr class="tot"><td>Custo total</td><td>${reais(c.custo)}</td></tr></tbody></table>`;
  const tabelaFormas = (fs) => `<table class="conta-t"><thead><tr><th>Pagamento</th><th>Paciente paga</th><th>Sobra para você</th></tr></thead><tbody>${fs.map((f) => `<tr><td>${f.nome}${f.desconto ? ` <small>${num(f.desconto)}% de desconto</small>` : ""}${f.taxa ? ` <small>taxa de ${num(f.taxa)}%</small>` : ""}</td><td>${textoForma(f)}${f.n > 1 ? `<small>total ${reais(f.total)}</small>` : ""}</td><td class="${f.lucro < 0 ? "txt-ruim" : ""}">${reais(f.lucro)}</td></tr>`).join("")}</tbody></table>`;
  const faltas = (l) => (l.length ? `<p class="falta">A conta ainda não inclui ${esc(l.length > 1 ? l.slice(0, -1).join(", ") + " e " + l.at(-1) : l[0])}. O valor pode ficar baixo demais.</p>` : "");

  const linhaOrc = (i = {}) => `<div class="linha lorc" ${i.nome ? `data-nome="${esc(i.nome)}"` : ""}><select data-c="servico_id" aria-label="Procedimento"><option value="">Escolha o procedimento</option>${opcoes("servicos", i.servico_id)}</select>
    <select data-c="dente" aria-label="Dente"><option value="">Dente</option>${TODOS.map((d) => `<option ${String(d) === i.dente ? "selected" : ""}>${d}</option>`).join("")}</select>
    <input data-c="qtd" inputmode="numeric" aria-label="Quantidade de vezes" title="Quantas vezes" value="${i.qtd ?? 1}"><input data-c="minutos" inputmode="numeric" placeholder="min" title="Minutos cada" aria-label="Minutos cada" value="${i.minutos ?? ""}"><button type="button" class="x" data-act="tira" aria-label="Remover linha">×</button></div>`;
  function lerItensOrc(rigor) {
    const l = [];
    modal.querySelectorAll(".lorc").forEach((el) => {
      const g = (c) => $(`[data-c="${c}"]`, el), sid = g("servico_id").value;
      if (!sid) { if (rigor && g("dente").value) throw new Error("Escolha o procedimento da linha ou remova a linha."); return; }
      const qtd = lerNum(g("qtd").value), min = lerNum(g("minutos").value), nome = el.dataset.nome || achar("servicos", sid).nome;
      if (rigor && !(Number.isInteger(qtd) && qtd > 0)) { g("qtd").focus(); throw new Error(`Confira a quantidade de ${nome}.`); }
      if (rigor && Number.isNaN(min)) { g("minutos").focus(); throw new Error(`Confira os minutos de ${nome}.`); }
      l.push({ servico_id: sid, nome, dente: g("dente").value || null, qtd: qtd > 0 ? qtd : 1, minutos: min || null });
    });
    return l;
  }
  function fazerConta(itens, lab, valor) {
    const c = Calculo.custos(itens, lab, S.cfg, S.servicos, S.materiais);
    const v = valor ?? c.sugerido ?? 0;
    return { ...c, valor: v, formas: Calculo.formas(v, S.cfg).map((f) => ({ ...f, lucro: Calculo.lucro(f, c.custo, S.cfg) })) };
  }
  function contaOrc() {
    const itens = lerItensOrc(false), lab = lerNum($('[name="laboratorio"]', modal).value) || 0, campo = $('[name="valor"]', modal);
    const manual = modal.dataset.valor === "1";
    const r = fazerConta(itens, lab, manual ? lerNum(campo.value) || 0 : undefined);
    if (!manual) campo.value = itens.length && r.sugerido != null ? paraCampo(r.sugerido) : "";
    const tab = itens.reduce((t, i) => t + (achar("servicos", i.servico_id)?.preco || 0) * i.qtd, 0);
    $("#conta", modal).innerHTML = !itens.length ? '<p class="sub">Escolha um procedimento para ver a conta.</p>' : `${faltas(r.falta)}${tabelaCusto(r)}
      <p class="sub">Valor calculado pelos custos: <b>${r.sugerido == null ? "confira imposto e lucro" : reais(r.sugerido)}</b>${tab ? ` · preço da sua tabela: <b>${reais(tab)}</b>` : ""}${manual ? ' <button type="button" class="link" data-act="usar-sugerido">Usar o calculado</button>' : ""}</p>
      ${r.valor > 0 && r.valor < r.custo ? '<p class="falta">Este valor não cobre os custos.</p>' : ""}${tabelaFormas(r.formas)}`;
  }
  function formOrc(id, pid) {
    const o = achar("orcamentos", id), novoId = uuid(), v = o || { data: hoje(), validade: maisDias(S.cfg.validade_dias ?? 30), itens: [{}], paciente_id: pid };
    const f = abrir(o ? "Editar orçamento" : "Novo orçamento", `<label class="larga">Paciente<select name="paciente_id" ${o ? "disabled" : ""}><option value="">Escolha o paciente</option>${opcoes("pacientes", v.paciente_id)}</select></label>` +
      cx("Data", "data", v.data, 'type="date"') + cx("Válido até", "validade", v.validade, 'type="date"') +
      `<fieldset class="larga"><legend>Procedimentos: dente, quantas vezes e minutos</legend><div id="itens">${v.itens.map(linhaOrc).join("")}</div><button type="button" class="link" data-act="mais-orc">+ Adicionar procedimento</button></fieldset>` +
      cx("Laboratório e outros custos (R$)", "laboratorio", v.laboratorio ? paraCampo(v.laboratorio) : "", 'inputmode="decimal" placeholder="0,00"') + cx("Valor do orçamento (R$)", "valor", o ? paraCampo(v.valor) : "", 'inputmode="decimal"') +
      '<div class="larga" id="conta"></div>' + area("Observações para o paciente", "observacoes", v.observacoes), "Salvar orçamento");
    modal.dataset.valor = o ? "1" : "";
    contaOrc();
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      const pac = o ? o.paciente_id : d.paciente_id;
      exigir(pac, "Escolha o paciente.", "paciente_id"); exigir(d.data, "Preencha a data.", "data");
      exigir(!d.validade || d.validade >= d.data, "A validade está antes da data do orçamento.", "validade");
      const itens = lerItensOrc(true), lab = valorDe(d, "laboratorio", "Laboratório") ?? 0, valor = valorDe(d, "valor", "Valor do orçamento");
      exigir(itens.length, "Escolha pelo menos um procedimento.", "valor"); exigir(valor > 0, "Informe o valor do orçamento.", "valor");
      const r = fazerConta(itens, lab, valor), oid = o ? o.id : novoId;
      if (valor < r.custo && !confirm(`O valor (${reais(valor)}) está abaixo do custo (${reais(r.custo)}). Salvar assim?`)) return;
      // mudou a conta de um orçamento aprovado: volta para aguardando, para o paciente aprovar de novo
      await api.salvar("orcamentos", { id: oid, paciente_id: pac, data: d.data, validade: d.validade || null, itens, laboratorio: lab, valor, observacoes: nulo(d.observacoes), calculo: r, situacao: "aberto", forma: null }, !o);
      await recarregar("orcamentos"); fechar(true); aviso("Orçamento salvo.");
      if (location.hash === "#/orcamento/" + oid) await rota(true); else location.hash = "#/orcamento/" + oid;
    });
  }
  // Resumo para o paciente: nunca leva custos nem lucro.
  function textoPaciente(o, p) {
    const fs = o.calculo.formas, av = fs.filter((f) => f.n === 1), pa = fs.filter((f) => f.n > 1);
    return [`Olá, ${(p.responsavel || p.nome).split(" ")[0]}! Segue o orçamento da ${C.nome}${p.responsavel ? " para " + p.nome.split(" ")[0] : ""}:`, "", ...o.itens.map((i) => "• " + nomeItem(i)), "", "Formas de pagamento:",
      ...av.map((f) => `• ${f.nome}: ${reais(f.total)}`), ...pa.map((f) => `• Cartão em ${textoForma(f)}`), ...(o.observacoes ? ["", o.observacoes] : []), ...(o.validade ? ["", `Válido até ${data(o.validade)}.`] : [])].join("\n");
  }
  async function orcamento(id) {
    const o = achar("orcamentos", id);
    if (!o) return `<h1>Orçamento não encontrado</h1><a href="#/orcamentos">Voltar para a lista</a>`;
    const p = achar("pacientes", o.paciente_id), z = zap(p.telefone), c = o.calculo, f = formaDe(o);
    return `<a class="voltar nao-imprime" href="#/orcamentos">‹ Orçamentos</a><p class="so-imprime cab">${[C.nome, C.cro && "CRO " + C.cro, C.cidade].filter(Boolean).map(esc).join(" · ")}</p>
      <header class="topo"><div><h1>Orçamento</h1><p class="sub"><a href="#/paciente/${p.id}">${esc(p.nome)}</a> · ${data(o.data)}${o.validade ? " · válido até " + data(o.validade) : ""} <span class="nao-imprime">${seloSit(o)}</span></p></div>
      <div class="acoes"><button class="btn claro" data-act="ed-orc" data-id="${id}">Editar</button><button class="btn claro" data-act="imprimir">Imprimir</button>${z ? `<a class="btn claro chamar" target="_blank" rel="noopener" href="https://wa.me/${z}?text=${encodeURIComponent(textoPaciente(o, p))}">WhatsApp</a>` : ""}
      ${o.situacao === "aprovado" ? `<button class="btn" data-act="orc-atend" data-id="${id}">Lançar atendimento</button>` : `<button class="btn" data-act="aprovar" data-id="${id}">Paciente aprovou</button>`}</div></header>
      ${f ? `<p class="aprovado">Aprovado em ${f.nome}: <b>${textoForma(f)}</b>${f.n > 1 ? ` (total ${reais(f.total)})` : ""}</p>` : ""}
      <section><h2>Procedimentos</h2><ul class="lista simples">${o.itens.map((i) => `<li>${esc(nomeItem(i))}</li>`).join("")}</ul></section>
      <section><h2>Formas de pagamento</h2><table class="conta-t caixa-t"><tbody>${c.formas.map((x) => `<tr><td>${x.nome}${x.desconto ? ` <small>${num(x.desconto)}% de desconto</small>` : ""}</td><td><b>${textoForma(x)}</b>${x.n > 1 ? `<small>total ${reais(x.total)}</small>` : ""}</td></tr>`).join("")}</tbody></table></section>
      ${o.observacoes ? `<section><h2>Observações</h2><p class="evolucao">${esc(o.observacoes)}</p></section>` : ""}
      <section class="interno nao-imprime"><h2>Só você vê</h2><p class="sub">Esta parte não sai na impressão nem no WhatsApp.</p>${faltas(c.falta)}${tabelaCusto(c)}${tabelaFormas(c.formas)}</section>
      ${o.situacao === "aberto" ? `<button class="link nao-imprime" data-act="situacao" data-s="recusado" data-id="${id}">Marcar como recusado</button>` : `<button class="link nao-imprime" data-act="situacao" data-s="aberto" data-id="${id}">Voltar para aguardando</button>`}
      <p class="so-imprime assina">______________________________<br>${esc(C.nome)}${C.cro ? " · CRO " + esc(C.cro) : ""}</p>`;
  }
  function aprovarOrc(id) {
    const o = achar("orcamentos", id);
    const f = abrir("Paciente aprovou", `<label class="larga">Como vai pagar<select name="forma">${o.calculo.formas.map((x) => `<option value="${x.id}">${x.nome}: ${textoForma(x)}</option>`).join("")}</select></label>`, "Aprovar");
    f.onsubmit = (ev) => enviar(ev, async (d) => { await api.salvar("orcamentos", { id, situacao: "aprovado", forma: d.forma }, false); await recarregar("orcamentos"); fechar(true); aviso("Orçamento aprovado."); await rota(true); });
  }
  // Leva os procedimentos para o atendimento, dividindo o total aprovado conforme o preço de tabela ou o tempo de cada um.
  function orcEmAtend(id) {
    const o = achar("orcamentos", id), f = formaDe(o), total = Math.round((f?.total ?? o.valor) * 100);
    const l = o.itens.flatMap((i) => Array.from({ length: i.qtd }, () => ({ ...i })));
    const precos = l.map((i) => achar("servicos", i.servico_id)?.preco || 0);
    const pesos = precos.every((x) => x > 0) ? precos : l.every((i) => i.minutos > 0) ? l.map((i) => i.minutos) : l.map(() => 1);
    const soma = pesos.reduce((a, b) => a + b, 0);
    let resto = total;
    const itens = l.map((i, k) => { const c = k === l.length - 1 ? resto : Math.round(total * pesos[k] / soma); resto -= c; return { servico_id: i.servico_id, nome: i.nome, dente: i.dente, preco: c / 100 }; });
    formAtend(null, { pid: o.paciente_id, itens, forma: { pix: "Pix", dinheiro: "Dinheiro", debito: "Cartão de débito" }[o.forma] || (/^\d+x$/.test(o.forma) ? `Crédito em ${o.forma}` : o.forma ? "Cartão de crédito" : null) });
    $(".campos", modal).insertAdjacentHTML("afterbegin", '<p class="sub larga">Deixe só o que foi feito hoje. O restante fica para o próximo atendimento.</p>');
  }

  const linhaFixo = (x = {}) => `<div class="linha lfixo"><input data-c="nome" placeholder="Ex.: contador, internet, CRO" aria-label="Custo fixo" value="${esc(x.nome)}"><input data-c="valor" inputmode="decimal" placeholder="R$ por mês" aria-label="Valor por mês" value="${paraCampo(x.valor)}"><button type="button" class="x" data-act="tira" aria-label="Remover linha">×</button></div>`;
  function formCustos() {
    const c = S.cfg, n = (r, k, ph = "") => cx(r, k, paraCampo(c[k]), `inputmode="decimal" placeholder="${ph}"`);
    const f = abrir("Custos e taxas", '<p class="sub larga">Usados nos próximos orçamentos. Os já salvos não mudam. Se um item não existe, ponha 0.</p><h3>Sala e trabalho</h3>' +
      n("Aluguel da sala (R$)", "aluguel_valor") + n("Esse valor paga quantas horas?", "aluguel_horas", "turno = 4") + n("Valor da sua hora de trabalho (R$)", "hora_trabalho") + n("Horas de atendimento por mês", "horas_mes") +
      `<fieldset class="larga"><legend>Custos fixos por mês (sem o aluguel)</legend><div id="fixos">${(c.fixos?.length ? c.fixos : [{}]).map(linhaFixo).join("")}</div><button type="button" class="link" data-act="mais-fixo">+ Adicionar custo</button></fieldset>` +
      "<h3>Preço</h3>" + n("Imposto (% do preço)", "imposto") + n("Lucro desejado (% do preço)", "margem") + cx("Validade do orçamento (dias)", "validade_dias", c.validade_dias ?? 30, 'inputmode="numeric"', "larga") +
      "<h3>Desconto à vista (%)</h3>" + n("Pix", "desc_pix", "0") + n("Dinheiro", "desc_dinheiro", "0") + n("Débito", "desc_debito", "0") + n("Crédito à vista", "desc_credito", "0") +
      '<h3>Taxas da maquininha (%)</h3><p class="sub larga">Deixe vazio o que não oferece. No parcelado, a taxa entra no preço do paciente.</p>' + n("Débito", "taxa_debito") + n("Crédito à vista", "taxa_credito") +
      `<div class="larga parc">${Array.from({ length: 11 }, (_, i) => i + 2).map((k) => cx(k + "x", "p" + k, paraCampo(c.parcelas?.[k]), 'inputmode="decimal"')).join("")}</div>`);
    f.onsubmit = (ev) => enviar(ev, async (d) => {
      const o = { parcelas: {}, fixos: [] };
      const pct = (k, r) => { const v = valorDe(d, k, r); exigir(v == null || v < 100, `${r}: a porcentagem precisa ser menor que 100.`, k); return v; };
      for (const [k, r] of [["aluguel_valor", "Aluguel"], ["aluguel_horas", "Horas do aluguel"], ["hora_trabalho", "Hora de trabalho"], ["horas_mes", "Horas por mês"], ["validade_dias", "Validade"]]) o[k] = valorDe(d, k, r);
      for (const [k, r] of [["imposto", "Imposto"], ["margem", "Lucro"], ["desc_pix", "Desconto no Pix"], ["desc_dinheiro", "Desconto em dinheiro"], ["desc_debito", "Desconto no débito"], ["desc_credito", "Desconto no crédito"], ["taxa_debito", "Taxa do débito"], ["taxa_credito", "Taxa do crédito"]]) o[k] = pct(k, r);
      exigir((o.imposto || 0) + (o.margem || 0) < 100, "Imposto e lucro somados precisam ficar abaixo de 100%.", "margem");
      exigir(o.validade_dias == null || Number.isInteger(o.validade_dias), "A validade precisa ser em dias inteiros.", "validade_dias");
      for (let k = 2; k <= 12; k++) { const t = pct("p" + k, `Taxa em ${k}x`); if (t != null) o.parcelas[k] = t; }
      modal.querySelectorAll(".lfixo").forEach((l) => {
        const nome = $('[data-c="nome"]', l).value.trim(), valor = lerNum($('[data-c="valor"]', l).value);
        if (!nome && valor == null) return;
        if (valor == null || Number.isNaN(valor)) { $('[data-c="valor"]', l).focus(); throw new Error(`Confira o valor de ${nome || "um custo fixo"}.`); }
        o.fixos.push({ nome: nome || "Outro", valor });
      });
      await api.salvarConfig(o); S.cfg = o; fechar(true); aviso("Custos salvos."); await rota(true);
    });
  }

  const COMUNS = [["Consulta / avaliação", "Clínica geral"], ["Limpeza (profilaxia)", "Prevenção"], ["Aplicação de flúor", "Prevenção"], ["Raspagem", "Periodontia"], ["Restauração em resina", "Restauração"], ["Tratamento de canal", "Endodontia"], ["Extração simples", "Cirurgia"], ["Extração de siso", "Cirurgia"], ["Clareamento", "Estética"], ["Faceta em resina", "Estética"], ["Coroa", "Prótese"], ["Prótese removível", "Prótese"], ["Urgência", "Clínica geral"]];

  // ---------- ações ----------
  const ACOES = {
    sair: () => sair(true), fechar: () => fechar(), tentar: async () => { await carregarTudo(); await rota(); },
    "novo-pac": () => formPaciente(), "ed-pac": (b) => formPaciente(b.dataset.id),
    "ed-serv": (b) => formServico(b.dataset.id), "ed-mat": (b) => formMaterial(b.dataset.id), mov: (b) => formMov(b.dataset.id),
    despesa: (b) => formDespesa(b.dataset.id),
    "apagar-despesa": async (b) => { if (!confirm("Apagar esta despesa?")) return; await api.apagarDespesa(b.dataset.id); fechar(true); aviso("Despesa apagada."); await rota(true); },
    "nova-ficha": (b) => formEnviarFicha(b.dataset.pid), "link-ficha": (b) => mostrarLink(S.fichas.find((f) => f.id === b.dataset.id)), conferir: (b) => conferirFicha(b.dataset.id),
    "copiar-link": async (b) => { await navigator.clipboard.writeText(b.dataset.link); aviso("Link copiado."); },
    "descartar-ficha": async (b) => { if (!confirm("Descartar esta ficha? O que o paciente preencheu será apagado.")) return; await api.descartarFicha(b.dataset.id); S.fichas = await api.fichas(); fechar(true); aviso("Ficha descartada."); await rota(true); },
    marcar: (b) => formAgenda(null, b.dataset.pid, b.dataset.dia), "ed-agenda": (b) => formAgenda(b.dataset.id), atender: (b) => atender(b.dataset.id),
    avisos: () => formAvisos(), "desligar-avisos": async () => { await desligarAvisos(); fechar(true); aviso("Avisos desligados neste aparelho."); },
    "novo-atend": () => formAtend(), "ed-atend": (b) => formAtend(S.atend.find((a) => a.id === b.dataset.id)),
    "novo-orc": (b) => (S.servicos.some((s) => s.ativo) && S.pacientes.some((p) => p.ativo) ? formOrc(null, b.dataset.pid) : aviso("Cadastre pelo menos um paciente e um serviço antes.", true)),
    "ed-orc": (b) => formOrc(b.dataset.id), custos: () => formCustos(),
    "mais-orc": () => { sujo = true; $("#itens", modal).insertAdjacentHTML("beforeend", linhaOrc()); },
    "mais-fixo": () => { sujo = true; $("#fixos", modal).insertAdjacentHTML("beforeend", linhaFixo()); },
    "usar-sugerido": () => { modal.dataset.valor = ""; sujo = true; contaOrc(); },
    situacao: async (b) => { await api.salvar("orcamentos", { id: b.dataset.id, situacao: b.dataset.s, ...(b.dataset.s === "aprovado" ? {} : { forma: null }) }, false); await recarregar("orcamentos"); await rota(true); },
    aprovar: (b) => aprovarOrc(b.dataset.id), "orc-atend": (b) => orcEmAtend(b.dataset.id),
    imprimir: () => window.print(),
    dente: (b) => {
      S.dente = S.dente === b.dataset.d ? null : b.dataset.d;
      document.querySelectorAll("[data-act=dente]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.d === S.dente));
      $("#hist-t").textContent = S.dente ? `Histórico do dente ${S.dente}` : "Histórico"; $("#hist").innerHTML = historico();
    },
    "mais-mat": () => { modal.dataset.manual = "1"; sujo = true; $("#mats", modal).insertAdjacentHTML("beforeend", linhaMat()); },
    "mais-serv": () => { sujo = true; $("#servs", modal).insertAdjacentHTML("beforeend", linhaServ()); },
    tira: (b) => { const l = b.closest(".linha"), serv = l.classList.contains("lserv"); l.remove(); sujo = true; if ($("#conta", modal)) contaOrc(); else if (serv) { sugerirMats(); atualizaTotal(); } else modal.dataset.manual = "1"; },
    "pagou-tudo": () => { $('[name="pago"]', modal).value = paraCampo(somaServicos().toFixed(2)); sujo = true; },
    anular: (b) => {
      const id = b.dataset.id;
      const f = abrir("Anular atendimento", '<p class="larga">O registro continua no histórico, marcado como anulado, e o material volta ao estoque.</p>' + cx("Motivo", "motivo", "", "", "larga"), "Anular atendimento");
      f.onsubmit = (ev) => enviar(ev, async (d) => { exigir(d.motivo.trim(), "Escreva o motivo.", "motivo"); await api.anular(id, d.motivo.trim()); await recarregar("materiais"); fechar(true); aviso("Atendimento anulado."); await rota(true); });
    },
    arquivar: async (b) => {
      const t = b.closest("form").dataset.t, x = achar(t, b.dataset.id);
      await api.salvar(t, { id: x.id, ativo: !x.ativo }, false); await recarregar(t); fechar(true); aviso(x.ativo ? "Arquivado. Continua disponível no filtro Arquivados." : "Desarquivado."); await rota();
    },
    "servicos-comuns": async (b) => {
      b.disabled = true;
      for (const [nome, categoria] of COMUNS) await api.salvar("servicos", { id: uuid(), nome, categoria, preco: null, materiais: [] }, true);
      await recarregar("servicos"); aviso("Lista adicionada. Toque em cada serviço para pôr o preço."); await rota();
    },
    conta: () => {
      const f = abrir("Mais", `<div class="larga menu"><a class="btn so-cel" href="#/painel">Painel do consultório</a><a class="btn claro so-cel" href="#/servicos">Serviços</a><a class="btn claro so-cel" href="#/materiais">Materiais</a><button type="button" class="btn claro" data-act="avisos">Avisos no celular</button><button type="button" class="btn claro" data-act="custos">Custos e taxas</button><button type="button" class="btn claro" data-act="backup">Baixar cópia dos dados</button><p class="sub">Baixa um arquivo com tudo. Contém dados de saúde: guarde em lugar protegido.</p>${api.demo ? "" : '<button type="button" class="btn claro" data-act="mudar-senha">Trocar senha</button><button type="button" class="btn claro" data-act="sair">Sair</button>'}</div>`);
      $("footer", f).remove();
    },
    "mudar-senha": () => { fechar(true); telaNovaSenha(); },
    backup: async (b) => {
      b.disabled = true;
      try {
        const url = URL.createObjectURL(new Blob([JSON.stringify({ gerado_em: new Date().toISOString(), ...(await api.backup()) }, null, 1)], { type: "application/json" }));
        const a = Object.assign(document.createElement("a"), { href: url, download: `consultorio-copia-${hoje()}.json` });
        a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      } finally { b.disabled = false; }
    },
    esqueci: async () => {
      const e = $('[name="email"]').value.trim();
      if (!e) { $('[name="email"]').focus(); return aviso("Escreva o e-mail primeiro.", true); }
      await api.recuperar(e); aviso("Se este e-mail tiver acesso, o link para criar outra senha chega em alguns minutos.");
    },
  };
  document.addEventListener("click", async (ev) => {
    marcarUsoSeguro();
    const b = ev.target.closest("[data-act]");
    if (!b) return;
    try { await ACOES[b.dataset.act](b); } catch (e) { b.disabled = false; aviso(mensagem(e), true); }
  });
  document.addEventListener("input", (ev) => {
    const e = ev.target;
    if (e.id === "busca") { S.busca = e.value; const l = $("#lista"); l.innerHTML = LISTAS[l.dataset.t](); }
    if (e.dataset.c === "preco") atualizaTotal();
    if (e.closest(".lmat")) modal.dataset.manual = "1";
    if (modal.open && $("#conta", modal)) { if (e.name === "valor") modal.dataset.valor = "1"; contaOrc(); }
  });
  document.addEventListener("change", (ev) => {
    const e = ev.target;
    if (e.id === "ir-dia" && e.value) location.hash = "#/agenda/" + e.value;
    if (e.id === "arq") { S.arquivados = e.checked; const l = $("#lista"); l.innerHTML = LISTAS[l.dataset.t](); }
    if (e.dataset.c === "servico_id" && e.closest(".lorc")) {
      const l = e.closest(".linha"); delete l.dataset.nome;
      $('[data-c="minutos"]', l).value = achar("servicos", e.value)?.duracao_min ?? "";
      contaOrc();
    } else if (e.dataset.c === "servico_id") {
      const l = e.closest(".linha"); delete l.dataset.nome;
      $('[data-c="preco"]', l).value = paraCampo(achar("servicos", e.value)?.preco);
      sugerirMats(); atualizaTotal();
    }
  });
  addEventListener("hashchange", () => {
    fechar(true); S.busca = ""; S.arquivados = false;
    if (!tokenFicha() && $(".publica")) return partir();
    rota();
  });
  const marcarUsoSeguro = () => { if (!api.demo && !venceu()) marcarUso(); };
  document.addEventListener("keydown", marcarUsoSeguro);
  setInterval(checarInatividade, 60e3);
  // com o site aberto, procura fichas novas a cada 20 segundos
  setInterval(async () => {
    if (api.demo || document.hidden || !$(".casca") || venceu()) return;
    try {
      const novas = await api.fichas(), tinha = new Set(S.fichas.filter((f) => f.situacao === "recebida").map((f) => f.id));
      const chegou = novas.filter((f) => f.situacao === "recebida" && !tinha.has(f.id));
      if (!chegou.length || !$(".casca")) return;
      S.fichas = novas;
      aviso(chegou.length === 1 ? `${chegou[0].dados.nome.split(" ")[0]} enviou a ficha. Veja em Pacientes.` : `${chegou.length} fichas recebidas. Veja em Pacientes.`);
      if (!modal.open && document.activeElement?.id !== "busca" && /^#\/(inicio|pacientes|fichas)?$/.test(location.hash || "#/")) await rota(true);
    } catch {}
  }, 20e3);
  document.addEventListener("visibilitychange", async () => {
    // ao voltar para o site, busca o que mudou em outro aparelho
    if (document.hidden || !$(".casca") || modal.open || api.demo) return;
    if (await checarInatividade()) return;
    try { await carregarTudo(); if (!modal.open && document.activeElement?.id !== "busca") await rota(true); } catch {}
  });

  if (podeAvisar() && !api.demo && !tokenFicha()) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
    navigator.serviceWorker.addEventListener("message", (e) => { if (e.data?.abrir) location.hash = new URL(e.data.abrir).hash; });
  }
  // ---------- partida ----------
  let recuperando = /type=recovery/.test(location.hash + location.search);
  api.aoMudarLogin((ev) => {
    if (ev === "PASSWORD_RECOVERY") { recuperando = true; telaNovaSenha(); }
    if (ev === "SIGNED_OUT" && $(".casca")) { fechar(true); telaLogin(); }
  });
  async function partir() {
    if (tokenFicha()) return telaFicha();
    try {
      const logado = await api.logado();
      if (recuperando && logado) return telaNovaSenha();
      if (!logado) return telaLogin();
      if (!api.demo && venceu()) { await api.sair(); return telaLogin(); }
      await iniciar();
    } catch (e) {
      app.innerHTML = `<main class="login"><div class="caixa"><h1>Não abriu</h1><p>${esc(mensagem(e))}</p><button class="btn" onclick="location.reload()">Tentar de novo</button></div></main>`;
    }
  }
  partir();
})();
