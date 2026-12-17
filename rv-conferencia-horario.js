/* ═══ Conferência pelo HORÁRIO da decisão judicial (prefixo rvch_) ══════════════════
   Pedido do Adriano (22/10/2026): toda saída de zona de INCLUSÃO é conferida contra o horário
   de recolhimento que a decisão judicial da pasta fixa. Regra da CME: SÁBADO conta como
   DOMINGO (recolhimento integral); se a decisão não citar o sábado, a conferência avisa.
   Leitura do texto: a mesma do cruzamento de justificativas (_rvjPasta / _rvjLerConteudo:
   texto do PDF ou OCR local, sem IA). As funções puras são testadas em node. */

const RVCH_DECISAO = /DECIS|ALVAR|SENTEN|ACORDAO|MEDIDAS? PROTETIVA|\bMPU\b|TERMO DE AUDI|MANDADO|DESPACHO|PRORROGA|PROGRESS|REGRESS|CONCESS|HARMONIZ|DOMICILIAR|^\d{6,}\.PDF$/;
const RVCH_FORA = /RECIBO|OFICIO|OFCIO|RELATORIO|COMPROVANTE|DECLARA|ATESTADO|JUSTIFICATIVA|\bRG\b|CNH|CTPS|FOTO|^\[TERMO-/;
const RVCH_MAX_DOCS = 4;   // decisões lidas por monitorado (mais recentes primeiro)

function _rvchNorm(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[\u{300}-\u{36f}]/gu, '').toUpperCase().replace(/\s+/g, ' ').trim(); }
const _RVCH_MESES = { JANEIRO: 1, FEVEREIRO: 2, MARCO: 3, ABRIL: 4, MAIO: 5, JUNHO: 6, JULHO: 7, AGOSTO: 8, SETEMBRO: 9, OUTUBRO: 10, NOVEMBRO: 11, DEZEMBRO: 12 };

/* Lê do texto da decisão o regime de recolhimento. Devolve null se não achar nada.
   (17/12/2026) r.duvidas lista o que a leitura NÃO garante; com dúvida a conferência nunca sugere retirar. */
// "das 23h30 às 5h30", "entre 23:30 e 05:30", "das 23h30 de um dia às 5h30 do dia seguinte", "das 20h às 6h"
const _RVCH_FAIXA = /\b(?:ENTRE|DAS?|DE)\s+(?:AS\s+)?(\d{1,2})\s*(?:(?::|HS?)\s*(\d{2}))?\s*(?:MIN(?:UTOS)?|HORAS?|HS?)?(?:\s*(?:DE UM DIA|DO DIA|DA NOITE|DA MANHA))?\s*(?:E|AS|A|ATE)\s+(?:AS\s+)?(\d{1,2})\s*(?:(?::|HS?)\s*(\d{2}))?\s*(?:MIN(?:UTOS)?|HORAS?|HS?)?/g;
const _RVCH_SAIDA = /SAIR|SAIDA|AUSENTAR|TRABALH|LABOR|ESTUD|AUTORIZAD|PERMITID|LIBERAD|EXERC/g;
const _RVCH_FICAR = /RECOLH|PERMANECER|NOTURN|RESIDENCIA|DOMICILI/g;
function _rvchUltimo(s, re) { let p = -1; for (const m of s.matchAll(re)) p = m.index; return p; }

// faixas de horário do trecho; "saida" = o texto logo antes fala de sair/trabalhar, não de ficar em casa
function _rvchFaixas(trecho) {
  const out = [], vistas = new Set();
  for (const m of trecho.matchAll(_RVCH_FAIXA)) {
    if (!/\d\s*(?::|H)/.test(m[0])) continue;   // "de 2 a 3 dias" não é horário
    const h1 = +m[1], m1 = +(m[2] || 0), h2 = +m[3], m2 = +(m[4] || 0);
    if (h1 > 24 || h2 > 24 || m1 > 59 || m2 > 59) continue;
    const de = h1 * 60 + m1, ate = h2 * 60 + m2;
    if (de === ate) continue;
    const antes = trecho.slice(Math.max(0, m.index - 70), m.index);
    const saida = _rvchUltimo(antes, _RVCH_SAIDA) > _rvchUltimo(antes, _RVCH_FICAR);
    const k = de + '-' + ate + '-' + saida;
    if (!vistas.has(k)) { vistas.add(k); out.push({ de, ate, saida }); }
  }
  return out;
}

function rvch_regraDoTexto(texto) {
  const T = _rvchNorm(texto);
  if (!T) return null;
  // trechos da condição de recolhimento: um em volta de CADA menção (no PDF do SEEU a condição
  // pode vir depois de tabelas intercaladas no meio do texto); trechos que se encostam viram um só
  const faixasTxt = [];
  for (const m of T.matchAll(/RECOLH|PERMANECER EM (SUA )?RESIDENCIA|PERIODO INTEGRAL|TEMPO INTEGRAL|NOTURN/g)) {
    const a = Math.max(0, m.index - 60), b = m.index + 420, u = faixasTxt[faixasTxt.length - 1];
    if (u && a <= u[1]) u[1] = Math.max(u[1], b); else faixasTxt.push([a, b]);
  }
  if (!faixasTxt.length) return null;
  const trecho = faixasTxt.map(([a, b]) => T.slice(a, b)).join(' … ');
  const r = { integral: false, noturno: null, domingosFeriados: false, sabado: false, sabadoCitado: /SABADO/.test(trecho), trecho: '', duvidas: [] };
  // "período integral" / "em tempo integral" / "recolhimento integral" (NÃO "integralmente aos domingos")
  if (/RECOLHER-SE[^.;]{0,80}(PERIODO|TEMPO) INTEGRAL|RECOLHIMENTO (DOMICILIAR )?(EM PERIODO |EM TEMPO )?INTEGRAL(?!MENTE)(?! (AOS|NOS|EM) )|PRISAO DOMICILIAR (EM )?(PERIODO|TEMPO) INTEGRAL/.test(trecho)) r.integral = true;
  const fx = _rvchFaixas(trecho), fica = fx.filter(f => !f.saida), sai = fx.filter(f => f.saida);
  const faixa = f => ({ de: f.de, ate: f.ate });
  if (fica.length === 1) r.noturno = faixa(fica[0]);
  else if (fica.length > 1) {
    const noite = fica.filter(f => f.de > f.ate);
    if (noite.length === 1) r.noturno = faixa(noite[0]);
    r.duvidas.push('a decisão traz mais de um horário');
  } else if (sai.length === 1) {
    r.noturno = { de: sai[0].ate, ate: sai[0].de };
    r.duvidas.push('o horário de recolhimento foi deduzido do horário em que ele pode sair');
  } else if (sai.length > 1) r.duvidas.push('a decisão traz mais de um horário de saída');
  if (r.noturno && r.noturno.de < r.noturno.ate) r.duvidas.push('o horário lido fica durante o dia (o recolhimento costuma ser à noite)');
  if (!r.noturno && !r.integral && /NOTURN/.test(trecho)) r.duvidas.push('a decisão cita recolhimento noturno, mas não consegui ler o horário');
  if (/INTEGRAL(MENTE)?[^.;]{0,40}DOMINGOS|DOMINGOS E FERIADOS|DOMINGOS, FERIADOS|FINAIS? DE SEMANA|FINS? DE SEMANA|SABADOS,? DOMINGOS/.test(trecho)) r.domingosFeriados = true;
  if (/SABADO/.test(trecho) && (r.domingosFeriados || /INTEGRAL/.test(trecho))) r.sabado = true;
  if (/FINAIS? DE SEMANA|FINS? DE SEMANA/.test(trecho)) { r.sabado = true; r.sabadoCitado = true; }
  if (!r.integral && !r.noturno && !r.domingosFeriados) return null;
  r.trecho = trecho.slice(0, 260);
  return r;
}

const _RVCH_MES_RE = 'JANEIRO|FEVEREIRO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO';
const _rvchIsoMes = x => x[3] + '-' + String(_RVCH_MESES[x[2]]).padStart(2, '0') + '-' + String(+x[1]).padStart(2, '0');
// Data da decisão: assinatura digital "em dd/mm/aaaa" ou o FECHAMENTO "Macapá, 3 de novembro de 2025".
// (17/12/2026) antes pegava a 1ª data por extenso do texto, que pode ser a de uma sentença antiga citada.
function rvch_dataDoTexto(texto) {
  const T = _rvchNorm(texto);
  const m = T.match(/ASSINADO DIGITALMENTE[^0-9]{0,120}EM (\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return m[3] + '-' + m[2] + '-' + m[1];
  let ult = null;
  for (const x of T.matchAll(new RegExp(',\\s*(?:EM\\s+)?(\\d{1,2}) DE (' + _RVCH_MES_RE + ') DE (\\d{4})', 'g'))) ult = x;
  if (!ult) for (const x of T.matchAll(new RegExp('\\b(\\d{1,2}) DE (' + _RVCH_MES_RE + ') DE (\\d{4})', 'g'))) ult = x;   // a de fechamento fica no fim
  return ult ? _rvchIsoMes(ult) : null;
}
// Data no nome do arquivo: "04.08.26 ALVARÁ…", "04-08-2026 …", "2026-08-04 …" (dia antes do mês)
function rvch_dataDoNome(nome) {
  const n = String(nome || '').replace(/^\[[^\]]*\]\s*/, ''), ok = (a, me, d) => me >= 1 && me <= 12 && d >= 1 && d <= 31 && a >= 2000 && a <= 2100;
  const iso = (a, me, d) => a + '-' + String(me).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  for (const m of n.matchAll(/(?:^|\D)(\d{4})[-_.](\d{2})[-_.](\d{2})(?!\d)/g)) if (ok(+m[1], +m[2], +m[3])) return iso(+m[1], +m[2], +m[3]);
  for (const m of n.matchAll(/(?:^|\D)(\d{1,2})[-_.](\d{1,2})[-_.](\d{4}|\d{2})(?!\d)/g)) {
    const a = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (ok(a, +m[2], +m[1])) return iso(a, +m[2], +m[1]);
  }
  return null;
}
function rvch_prazoDias(texto) { const m = _rvchNorm(texto).match(/PELO PRAZO DE (\d{1,4})\s*\(?/); return m ? +m[1] : null; }

function _rvchDescrever(r) {
  if (r.integral) return 'recolhimento em período integral';
  const hh = x => String(Math.floor(x / 60)).padStart(2, '0') + 'h' + (x % 60 ? String(x % 60).padStart(2, '0') : '');
  const p = [];
  if (r.noturno) p.push('recolhimento das ' + hh(r.noturno.de) + ' às ' + hh(r.noturno.ate) + ' nos dias úteis');
  if (r.domingosFeriados) p.push('integral aos ' + (r.sabadoCitado ? 'sábados, ' : '') + 'domingos e feriados');
  return p.join(' e ');
}

// O monitorado era obrigado a estar em casa nesse instante? (regra da CME: sábado = domingo)
function rvch_emRecolhimento(d, r) {
  if (r.integral) return true;
  const fer = typeof rvc_feriados === 'function' ? rvc_feriados(d.getFullYear())[d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()] : null;
  const dow = d.getDay(), fimSemana = dow === 0 || dow === 6;
  if ((fimSemana || fer) && r.domingosFeriados) return true;
  if (r.noturno) {
    const t = d.getHours() * 60 + d.getMinutes(), { de, ate } = r.noturno;
    return de > ate ? (t >= de || t < ate) : (t >= de && t < ate);
  }
  return false;
}

/* Confere UMA violação de zona de inclusão contra as decisões lidas da pasta.
   decs = [{ nome, data:'AAAA-MM-DD'|null, dataTexto, prazo:dias|null, regra }] (só as que têm regra);
   semRegra = [{ nome, data }] decisões da pasta que não deu para ler.
   (17/12/2026) "Retirar" (horario-fora) só com leitura clara; qualquer dúvida vira aviso "horario-incerto"
   (o quadro deixa "Manter" marcado) com "confira o horário na decisão". */
function rvch_conferir(v, decs, semRegra) {
  const ini = typeof rvc_data === 'function' ? rvc_data(v.ocorreu) : null;
  if (!ini || !decs || !decs.length) return [];
  const durMin = typeof rvc_duracaoMin === 'function' ? rvc_duracaoMin(v.duracao) : null;
  const fimD = (typeof rvc_data === 'function' && rvc_data(v.fim)) || (durMin != null ? new Date(ini.getTime() + durMin * 60000) : ini);
  const isoV = ini.getFullYear() + '-' + String(ini.getMonth() + 1).padStart(2, '0') + '-' + String(ini.getDate()).padStart(2, '0');
  // decisão em vigor: a mais recente com data até o dia da violação (sem data = a mais recente lida)
  const ord = decs.slice().sort((a, b) => String(b.data || '').localeCompare(String(a.data || '')));
  const dec = ord.find(d => d.data && d.data <= isoV) || ord[0];
  const out = [], fmt = iso => iso ? iso.split('-').reverse().join('/') : '';
  const fonte = '"' + dec.nome + '"' + (dec.data ? ' (' + fmt(dec.data) + ')' : '');
  const duvidas = (dec.regra.duvidas || []).slice();
  if (!dec.data) duvidas.push('a decisão lida não tem data');
  else if (dec.data > isoV) duvidas.push('a decisão lida é de depois da saída');
  if (dec.data && dec.dataTexto && Math.abs(new Date(dec.dataTexto) - new Date(dec.data)) > 60 * 864e5) duvidas.push('a data no nome do arquivo (' + fmt(dec.data) + ') não bate com a do texto (' + fmt(dec.dataTexto) + ')');
  const ilegivel = (semRegra || []).find(d => !d.data || (d.data <= isoV && (!dec.data || d.data >= dec.data)));
  if (ilegivel) duvidas.push('há decisão na pasta que não consegui ler e pode ser a que vale ("' + ilegivel.nome + '")');
  // passa o período minuto a minuto (no máximo 3 dias) e marca o que caiu no horário de recolhimento
  const fim = new Date(Math.min(fimD.getTime(), ini.getTime() + 3 * 864e5)), passos = [];
  for (let t = ini.getTime(); t <= fim.getTime(); t += 60000) passos.push(rvch_emRecolhimento(new Date(t), dec.regra));
  const dentro = passos.filter(Boolean).length, total = passos.length;
  const quando = i => new Date(ini.getTime() + i * 60000);
  const hm = d => (d.toDateString() !== ini.toDateString() ? String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' : '')
    + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const regraTxt = _rvchDescrever(dec.regra);
  if (dentro < total && !dec.regra.integral && !dec.regra.noturno) duvidas.push('a decisão lida não traz o horário de recolhimento dos dias úteis');
  if (!dentro) {
    // outra decisão da pasta põe essa saída dentro do horário? então as decisões não concordam
    const outra = ord.find(d => d !== dec && d.regra && passos.some((_, i) => rvch_emRecolhimento(quando(i), d.regra)));
    if (outra) duvidas.push('a decisão "' + outra.nome + '" põe essa saída dentro do horário de recolhimento');
  }
  const incerto = () => 'a leitura do horário não é segura: ' + duvidas.join('; ') + '. Confira o horário na decisão antes de retirar — por enquanto fica no relatório.';
  if (!dentro && duvidas.length) out.push({ nivel: 'aviso', codigo: 'horario-incerto', texto: 'Pela decisão ' + fonte + ' (' + regraTxt + ') a saída ficaria fora do horário de recolhimento, mas ' + incerto() });
  else if (!dentro) out.push({ nivel: 'trava', codigo: 'horario-fora', texto: 'Pela decisão ' + fonte + ' (' + regraTxt + '), nesse dia e horário ele NÃO era obrigado a estar em casa — a saída não é violação pela decisão. Confira a agenda da zona no AKILES.' });
  else {
    if (dentro < total) {
      const i0 = passos.indexOf(true);
      out.push({ nivel: 'aviso', codigo: 'horario-parcial', texto: i0 === 0
        ? 'A saída começa dentro do horário de recolhimento da decisão ' + fonte + ' (' + regraTxt + '), que vai até ' + hm(quando(passos.indexOf(false))) + '; o resto do período cai fora desse horário.'
        : 'Só parte da saída cai no horário de recolhimento da decisão ' + fonte + ' (' + regraTxt + '): a obrigação começa às ' + hm(quando(i0)) + '.' });
    } else out.push({ nivel: 'ok', codigo: 'horario-ok', texto: 'Horário confere com a decisão ' + fonte + ': ' + regraTxt + '.' });
    if (duvidas.length) out.push({ nivel: 'aviso', codigo: 'horario-incerto', texto: 'Atenção: ' + incerto() });
  }
  const dow = ini.getDay();
  if (dow === 6 && !dec.regra.integral && !dec.regra.sabadoCitado) out.push({ nivel: 'aviso', codigo: 'sabado-nao-citado', texto: 'A decisão não cita o sábado; pela regra da CME o sábado conta como domingo (recolhimento integral).' });
  if (dec.data && dec.prazo) {
    const venc = new Date(dec.data + 'T00:00:00'); venc.setDate(venc.getDate() + dec.prazo);
    if (ini > venc) out.push({ nivel: 'aviso', codigo: 'decisao-vencida', texto: 'A decisão ' + fonte + ' valia por ' + dec.prazo + ' dias (até ' + venc.toLocaleDateString('pt-BR') + '); não há decisão mais nova na pasta — confira a prorrogação.' });
  }
  return out;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { rvch_regraDoTexto, rvch_dataDoTexto, rvch_dataDoNome, rvch_prazoDias, rvch_emRecolhimento, rvch_conferir };

/* ───────── leitura das decisões da pasta (navegador) ───────── */
// Para cada grupo com violação de zona de inclusão: lista a pasta, lê as decisões (mais recentes primeiro)
// e devolve { nomeDoMonitorado: { decs: [...], avisos: [...] } }.
async function rvch_lerDecisoes(grupos, progresso) {
  const out = {}, cache = {};
  if (typeof _rvjPasta !== 'function' || typeof _rvjLerConteudo !== 'function') return out;
  for (const g of grupos) {
    if (!g.some(v => /INCLUS/.test(_rvchNorm(v.tipo)))) continue;
    const nome = g[0].nome, r = out[nome] = { decs: [], semRegra: [], avisos: [] };
    if (progresso) progresso('Lendo as decisões judiciais de ' + nome + '…');
    const pasta = await _rvjPasta(nome, cache);
    if (pasta.erro) { r.avisos.push('Não consegui abrir a pasta para conferir o horário da decisão (' + pasta.erro + ').'); continue; }
    const vistos = new Set();
    const cands = (pasta.arquivos || []).filter(a => {
      const n = _rvchNorm(String(a.nome || '').replace(/^\[DECISAO-[^\]]*\]\s*/i, 'DECISAO '));
      if (!RVCH_DECISAO.test(n) || RVCH_FORA.test(n) || /\.KEEP$/.test(n)) return false;
      const k = a.nome + '|' + a.tamanho; if (vistos.has(k)) return false; vistos.add(k); return true;
    // (17/12/2026) mais recentes pela data do documento (no nome do arquivo) e, sem ela, pela data do envio
    }).map(a => ({ a, dataNome: rvch_dataDoNome(a.nome), enviado: /^\d{4}-\d{2}-\d{2}/.test(String(a.enviado || '')) ? String(a.enviado).slice(0, 10) : null }))
      .sort((x, y) => String(y.dataNome || y.enviado || '').localeCompare(String(x.dataNome || x.enviado || ''))).slice(0, RVCH_MAX_DOCS);
    if (!cands.length) { r.avisos.push('Sem decisão judicial na pasta para conferir o horário de recolhimento.'); continue; }
    for (const { a, dataNome, enviado } of cands) {
      const lido = await _rvjLerConteudo(a);
      const regra = lido && lido.texto ? rvch_regraDoTexto(lido.texto) : null;
      const dataTexto = lido && lido.texto ? rvch_dataDoTexto(lido.texto) : null, nomeLimpo = String(a.nome).replace(/^\[[^\]]+\]\s*/, '');
      const data = dataNome || dataTexto || enviado;
      if (regra) r.decs.push({ nome: nomeLimpo, data, dataTexto: dataNome ? dataTexto : null, prazo: rvch_prazoDias(lido.texto), regra, qualidade: lido.qualidade });
      else r.semRegra.push({ nome: nomeLimpo, data });
    }
    if (!r.decs.length) r.avisos.push('Não consegui ler o horário de recolhimento nas decisões da pasta (' + cands.map(c => c.a.nome).slice(0, 2).join(', ') + ') — confira à mão.');
  }
  return out;
}
