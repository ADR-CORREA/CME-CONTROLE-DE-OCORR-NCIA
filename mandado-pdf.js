/* ═══ Mandado de Prisão — "Baixar PDF" com a ficha de cada monitorado (prefixo mpp_) ═══════════
   Pedido do Adriano (17/12/2026): baixar em PDF o cruzamento de mandados, com foto, nome, CPF,
   telefone, endereço, última localização e situação no AKILES de cada um.
   Usa SÓ o que a pasta do cruzamento já tem (ficha lida pelo robô, situação de agora, mandados da
   planilha do BNMP e a foto pela rota que a aba já usa). Nada novo no Worker nem no AKILES, nenhum
   serviço de fora: o endereço da última localização NÃO é consultado (só as coordenadas).
   O PDF é montado no navegador e baixa só no PC de quem clicou; o download vai ao registro de
   atividades só com a data da pasta e as contagens (sem nomes).
   Entram por padrão só os CONFIRMADOS com identidade conferida (mãe e/ou nascimento conferem e
   nada difere). Homônimo, "conferir à mão" e provável só entram se o operador marcar.
   Vítima (DPP/UPR) nunca entra. As funções puras são testadas em node. */

const MPP_MARCA = 'RESERVADO — uso policial / CME';
const MPP_SIT = { comunicando: ['COMUNICANDO', 'ok'], sem_comunicacao: ['SEM COMUNICAÇÃO', 'at'], descarregada: ['BATERIA DESCARREGADA', 'cr'], rompida: ['PULSEIRA ROMPIDA', 'cr'], sem_dado: ['SEM DADO DO AKILES', 'ne'] };
// cores do identidade.css (--idv-*)
const MPP_TINTA = { cr: [185, 28, 39], at: [133, 88, 0], ok: [23, 112, 47], ne: [77, 89, 103] };
const MPP_FUNDO = { cr: [255, 235, 233], at: [255, 248, 197], ok: [218, 251, 225], ne: [238, 242, 246] };

function _mppZ(n) { return String(n).padStart(2, '0'); }
function _mppDataHora(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return String(iso);
  return _mppZ(d.getDate()) + '/' + _mppZ(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + _mppZ(d.getHours()) + ':' + _mppZ(d.getMinutes());
}
function _mppHa(iso, agora) {
  if (!iso) return '';
  const h = ((agora ? +new Date(agora) : Date.now()) - new Date(iso)) / 36e5;
  if (isNaN(h)) return '';
  return h < 1 ? 'há ' + Math.max(1, Math.round(h * 60)) + ' min' : h < 48 ? 'há ' + Math.round(h) + ' h' : 'há ' + Math.round(h / 24) + ' dias';
}
// pasta "2026-12-17_101530" → { br:'17/12/2026 às 10:15', arq:'2026-12-17 1015' }
function mpp_dataPasta(data) {
  const m = String(data || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:_(\d{2})(\d{2}))?/);
  if (!m) return { br: String(data || ''), arq: String(data || '').replace(/[^\d-]/g, '') };
  return { br: m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' às ' + m[4] + ':' + m[5] : ''), arq: m[1] + '-' + m[2] + '-' + m[3] + (m[4] ? ' ' + m[4] + m[5] : '') };
}
function mpp_nomeArquivo(data) { return 'RESERVADO - MANDADOS DE PRISAO x MONITORADOS - ' + mpp_dataPasta(data).arq + '.pdf'; }

// Vítima com DPP/UPR (o cadastro do AKILES também a marca "Ativo"): nunca entra
function mpp_ehVitima(x) {
  const f = (x && x.ficha) || {};
  return /v[íi]tima/i.test(String(f.tipoMonitorado || '')) || /\(vt-|\bDPP\b|\bUPR\b/i.test([f.tipoMonitorado, f.grupo, f.dispositivo].filter(Boolean).join(' '));
}
// mesma regra do radar automático: mãe e/ou nascimento conferem e nada difere
function mpp_identidadeConferida(cf) { return !!cf && cf.mae !== 'difere' && cf.nasc !== 'difere' && (cf.mae === 'confere' || cf.nasc === 'confere'); }
function mpp_motivoFora(x) {
  const cf = x.conferencia || {};
  if (x.classe !== 'CONFIRMADO') return 'nome só parecido (provável ' + (x.score || '?') + '%)';
  if (cf.mae === 'difere' || cf.nasc === 'difere') return 'possível homônimo (mãe ou nascimento diferente)';
  if (!x.ficha || !x.ficha.encontrado) return 'sem ficha no AKILES para conferir a identidade';
  return 'identidade a conferir à mão (sem mãe nem nascimento para comparar)';
}
// índices da pasta: quem entra por padrão, quem só entra se o operador marcar, e as vítimas (nunca)
function mpp_separar(itens) {
  const padrao = [], opcionais = [], vitimas = [];
  (itens || []).forEach((x, i) => {
    if (!x) return;
    if (mpp_ehVitima(x)) vitimas.push(i);
    else if (x.classe === 'CONFIRMADO' && mpp_identidadeConferida(x.conferencia)) padrao.push(i);
    else opcionais.push(i);
  });
  return { padrao, opcionais, vitimas };
}

function _mppSituacao(f) {
  const sa = f.situacaoAkiles, uc = f.ultimaComunicacao || null;
  const cod = sa && MPP_SIT[sa.situacao] ? sa.situacao : 'sem_dado';
  const mv = uc && +uc.bateriaMv, batUc = mv > 1000 ? Math.max(0, Math.min(100, Math.round((mv - 3300) / 9))) : null;
  const lat = sa && sa.lat != null ? sa.lat : uc && uc.lat != null && uc.lat !== '' ? uc.lat : null;
  const lon = sa && sa.lon != null ? sa.lon : uc && uc.lon != null && uc.lon !== '' ? uc.lon : null;
  return {
    codigo: cod, rotulo: MPP_SIT[cod][0], cor: MPP_SIT[cod][1],
    lidaEm: sa ? (sa.lidoEm || f.situacaoLidaEm || f.coletadoEm || '') : '',
    ultimaComunicacao: (sa && sa.ultimaComunicacao) || (uc && uc.em) || '',
    lat: lat != null && isFinite(+lat) ? +lat : null, lon: lon != null && isFinite(+lon) ? +lon : null,
    gpsValido: sa ? sa.gpsValido : uc ? uc.gpsValido : undefined,
    bateria: sa && sa.bateria != null ? sa.bateria : batUc,
    carregando: sa ? !!sa.carregando : uc ? String(uc.carregando) === '1' : false,
    pulseira: !sa ? 'sem dado' : sa.rompida ? 'ROMPIDA (alerta aberto no AKILES)' : 'sem alerta de rompimento aberto',
    alertas: ((sa && sa.alertas) || []).map(a => String(a.tipo || '') + (a.desde ? ' (desde ' + String(a.desde).slice(0, 16) + ')' : '')).filter(Boolean),
  };
}
function mpp_pessoa(x, incluidoOperador) {
  const f = x.ficha || {}, q = f.qualificacao || {}, cf = x.conferencia || {};
  const conf = v => v === 'confere' ? 'confere' : v === 'difere' ? 'DIFERENTE' : 'sem dado';
  const procs = (f.processos || []).slice().sort((a, b) => (b.principal ? 1 : 0) - (a.principal ? 1 : 0));
  return {
    nome: f.nome || x.monitorado || '', nomeMandado: String(x.mandadoNome || x.monitorado || '').replace(/#/g, '·'),
    classe: x.classe, novo: !!x.novo, incluidoOperador: !!incluidoOperador, motivo: incluidoOperador ? mpp_motivoFora(x) : '',
    temFicha: !!f.encontrado, registro: f.registro || '', fotoChave: x.fotoChave || '',
    cpf: q.cpf || '', nascimento: q.nascimento || '', mae: q.mae || '', telefone: q.telefone || '',
    endereco: q.endereco || '', enderecoTrabalho: q.enderecoTrabalho || '',
    identidade: 'mãe ' + conf(cf.mae) + ' · nascimento ' + conf(cf.nasc),
    situacao: _mppSituacao(f),
    mandados: (x.mandados || []).map(m => ({ numero: m.numero || '', peca: m.peca || '', orgao: m.orgao || '', data: m.data || '', situacao: m.situacao || '' })),
    processos: procs.map(p => [p.processo + (p.principal ? ' (principal)' : ''), p.status].filter(Boolean).join(' — ')).filter(Boolean),
  };
}
// Monta o conteúdo do PDF (sem desenhar). escolhidos = índices da pasta marcados na tela.
function mpp_modelo(pasta, escolhidos, opts) {
  const d = pasta || {}, it = d.itens || [], rs = d.resumo || {}, o = opts || {};
  const sep = mpp_separar(it), pad = new Set(sep.padrao), vit = new Set(sep.vitimas);
  const idx = [...new Set(escolhidos || [])].filter(i => it[i] && !vit.has(i));
  const pessoas = idx.map(i => mpp_pessoa(it[i], !pad.has(i))).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const porSituacao = { comunicando: 0, sem_comunicacao: 0, descarregada: 0, rompida: 0, sem_dado: 0 };
  pessoas.forEach(p => { porSituacao[p.situacao.codigo]++; });
  const encontrados = it.length - sep.vitimas.length;
  return {
    capa: {
      dataCruzamento: mpp_dataPasta(d.data).br, planilha: rs.arquivoMandados || '', totalMandados: rs.totalMandados, monitoradosComparados: rs.monitoradosComparados,
      encontrados, confirmados: it.filter((x, i) => x && x.classe === 'CONFIRMADO' && !vit.has(i)).length, provaveis: it.filter((x, i) => x && x.classe !== 'CONFIRMADO' && !vit.has(i)).length,
      noPdf: pessoas.length, marcadosOperador: pessoas.filter(p => p.incluidoOperador).length, foraDoPdf: encontrados - pessoas.length, porSituacao,
      geradoEm: o.agora || new Date().toISOString(), geradoPor: o.quem || '',
    },
    pessoas, nomeArquivo: mpp_nomeArquivo(d.data), agora: o.agora || new Date().toISOString(),
  };
}

/* ── Desenho (jsPDF). fotos = { fotoChave: { dataUrl, w, h } } (JPEG). ── */
function mpp_desenhar(JsPDF, modelo, fotos) {
  const doc = new JsPDF({ unit: 'mm', format: 'a4' });
  const L = 14, R = 196, W = R - L, TOPO = 24, BASE = 280, c = modelo.capa, ft = fotos || {};
  const cor = (k, rgb) => doc['set' + k](rgb[0], rgb[1], rgb[2]);
  const TXT = [23, 32, 43], SEC = [77, 89, 103], BORDA = [205, 214, 224], QUADRO = [29, 48, 72], MARCA = [227, 182, 92];
  const fonte = (tam, peso) => { doc.setFont('helvetica', peso || 'normal'); doc.setFontSize(tam); };
  const quebra = (t, larg) => doc.splitTextToSize(String(t == null ? '' : t), larg);
  let y = TOPO;

  // ── capa ──
  fonte(20, 'bold'); cor('TextColor', TXT); doc.text('Mandados de prisão × monitorados', L, y + 6);
  fonte(11); cor('TextColor', SEC); doc.text('Ficha de cada monitorado com mandado de prisão — material reservado, uso policial', L, y + 13);
  y += 22;
  const linhaCapa = (rot, val) => { fonte(10); cor('TextColor', SEC); doc.text(rot, L, y); fonte(11, 'bold'); cor('TextColor', TXT); const v = quebra(val, W - 62); doc.text(v, L + 62, y); y += 6 * v.length; };
  linhaCapa('Cruzamento feito em', c.dataCruzamento);
  linhaCapa('Planilha do BNMP', c.planilha || '—');
  linhaCapa('Mandados na planilha', c.totalMandados != null ? String(c.totalMandados) : '—');
  linhaCapa('Monitorados comparados', c.monitoradosComparados != null ? String(c.monitoradosComparados) : '—');
  linhaCapa('Monitorados encontrados', c.encontrados + ' (' + c.confirmados + ' com nome exato, ' + c.provaveis + ' com nome parecido)');
  linhaCapa('Fichas neste PDF', c.noPdf + (c.marcadosOperador ? ' (' + c.marcadosOperador + ' incluída(s) pelo operador sem identidade conferida)' : ''));
  linhaCapa('Fora deste PDF', c.foraDoPdf + ' (homônimo, identidade a conferir ou nome só parecido)');
  y += 4;
  fonte(12, 'bold'); cor('TextColor', TXT); doc.text('Situação no AKILES de quem está no PDF', L, y); y += 4;
  const kpis = [['comunicando', 'Comunicando'], ['sem_comunicacao', 'Sem comunicação'], ['descarregada', 'Bateria descarregada'], ['rompida', 'Pulseira rompida'], ['sem_dado', 'Sem dado do AKILES']];
  const kw = (W - 4 * 3) / 5;
  kpis.forEach(([k, rot], i) => {
    const x = L + i * (kw + 3), n = c.porSituacao[k], t = MPP_SIT[k][1];
    cor('DrawColor', BORDA); cor('FillColor', [250, 251, 252]); doc.setLineWidth(0.3); doc.roundedRect(x, y, kw, 20, 1.5, 1.5, 'FD');
    cor('FillColor', MPP_TINTA[t]); doc.rect(x, y, 1.2, 20, 'F');
    fonte(20, 'bold'); cor('TextColor', n && (t === 'cr' || t === 'at') ? MPP_TINTA[t] : TXT); doc.text(String(n), x + 4, y + 9);
    fonte(9); cor('TextColor', SEC); doc.text(quebra(rot, kw - 6), x + 4, y + 14);
  });
  y += 28;
  fonte(10); cor('TextColor', SEC);
  const notas = [
    'Dados lidos do AKILES pelo robô no cruzamento (só leitura). A situação é a do momento da leitura, indicada em cada ficha: confira no AKILES antes de agir.',
    'Entram por padrão só os monitorados com nome exato no mandado e identidade conferida (mãe e/ou nascimento iguais e nada diferente). Quem foi incluído à mão pelo operador vem marcado na ficha.',
    'A última localização é a posição da última comunicação da tornozeleira (coordenadas); o endereço desse ponto não foi consultado.',
    'Gerado por ' + (c.geradoPor || '—') + ' em ' + _mppDataHora(c.geradoEm) + '. Não repasse este arquivo fora da finalidade de localizar quem tem mandado aberto.',
  ];
  notas.forEach(n => { const l = quebra(n, W); doc.text(l, L, y); y += 5 * l.length + 1.5; });

  // ── fichas ──
  const FOTO_W = 34, FOTO_H = 43, XD = L + FOTO_W + 6, WD = R - XD;
  function bloco(p, y0, pinta) {
    let yy = y0 + 6;
    const campo = (rot, val, x, larg) => {
      if (!val) return;
      fonte(8.5); const lr = quebra(rot, 30); fonte(10); const lv = quebra(val, larg - 32);
      if (pinta) { fonte(8.5); cor('TextColor', SEC); doc.text(lr, x, yy); fonte(10); cor('TextColor', TXT); doc.text(lv, x + 32, yy); }
      yy += 4.6 * Math.max(lv.length, lr.length) + 0.8;
    };
    const titulo = t => { yy += 2; if (pinta) { fonte(10.5, 'bold'); cor('TextColor', QUADRO); doc.text(t, L + 4, yy); cor('DrawColor', BORDA); doc.setLineWidth(0.2); doc.line(L + 4, yy + 1.4, R - 3, yy + 1.4); } yy += 6; };
    // cabeçalho: nome + etiquetas
    fonte(14, 'bold'); const ln = quebra(p.nome, WD - 3);
    if (pinta) { cor('TextColor', TXT); doc.text(ln, XD, yy + 1); }
    yy += 6.5 * ln.length;
    let xe = XD;
    const etq = (txt, t, cheia) => {
      fonte(8.5, 'bold'); const w = doc.getTextWidth(txt) + 5;
      if (xe + w > R - 2) { xe = XD; yy += 7; }
      if (pinta) { cor('FillColor', cheia ? MPP_TINTA[t] : MPP_FUNDO[t]); doc.rect(xe, yy - 3.8, w, 5.6, 'F'); cor('FillColor', MPP_TINTA[t]); doc.rect(xe, yy - 3.8, 0.9, 5.6, 'F'); cor('TextColor', cheia ? [255, 255, 255] : MPP_TINTA[t]); doc.text(txt, xe + 2.6, yy); }
      xe += w + 2;
    };
    etq(p.situacao.rotulo, p.situacao.cor);
    etq(p.classe === 'CONFIRMADO' ? 'MANDADO — NOME EXATO' : 'NOME PARECIDO', p.classe === 'CONFIRMADO' ? 'cr' : 'at');
    if (p.novo) etq('NOVO', 'cr', true);
    yy += 6;
    if (p.incluidoOperador) {
      fonte(9, 'bold'); const lm = quebra('Incluído pelo operador — ' + p.motivo + '. Confira a identidade antes de agir.', WD - 2);
      if (pinta) { cor('TextColor', MPP_TINTA.at); doc.text(lm, XD, yy); }
      yy += 4.4 * lm.length + 1.5;
    }
    campo('CPF', p.cpf, XD, WD); campo('Nascimento', p.nascimento, XD, WD); campo('Mãe', p.mae, XD, WD);
    campo('Telefone', p.telefone || (p.temFicha ? 'não informado no AKILES' : ''), XD, WD);
    campo('Endereço', p.endereco || (p.temFicha ? 'não informado no AKILES' : ''), XD, WD); campo('End. de trabalho', p.enderecoTrabalho, XD, WD);
    campo('Registro AKILES', p.registro || 'sem ficha no AKILES', XD, WD);
    // foto (ou o aviso)
    const fy = y0 + 4, fo = p.fotoChave && ft[p.fotoChave];
    if (pinta) {
      if (fo && fo.dataUrl) {
        const esc = Math.min(FOTO_W / (fo.w || FOTO_W), FOTO_H / (fo.h || FOTO_H)), w = (fo.w || FOTO_W) * esc, h = (fo.h || FOTO_H) * esc;
        doc.addImage(fo.dataUrl, 'JPEG', L + 4 + (FOTO_W - w) / 2, fy + (FOTO_H - h) / 2, w, h);
      } else {
        cor('FillColor', [238, 242, 246]); doc.rect(L + 4, fy, FOTO_W, FOTO_H, 'F'); fonte(9); cor('TextColor', SEC);
        doc.text(['sem foto', 'no AKILES'], L + 4 + FOTO_W / 2, fy + FOTO_H / 2 - 1, { align: 'center' });
      }
    }
    yy = Math.max(yy, fy + FOTO_H + 3);
    const s = p.situacao, XC = L + 4, WC = R - 3 - XC;
    titulo('Situação no AKILES' + (s.lidaEm ? ' (lida em ' + _mppDataHora(s.lidaEm) + ')' : ''));
    campo('Situação', s.rotulo, XC, WC);
    campo('Últ. comunicação', s.ultimaComunicacao ? _mppDataHora(s.ultimaComunicacao) + ' (' + _mppHa(s.ultimaComunicacao, modelo.agora) + ')' : 'sem dado', XC, WC);
    campo('Últ. localização', s.lat != null && s.lon != null ? s.lat.toFixed(6) + ', ' + s.lon.toFixed(6) + (s.gpsValido === false ? ' (GPS sem sinal válido)' : s.gpsValido ? ' (GPS válido)' : '') + (s.ultimaComunicacao ? ' — em ' + _mppDataHora(s.ultimaComunicacao) : '') : 'sem dado', XC, WC);
    campo('Bateria', s.bateria != null ? s.bateria + '%' + (s.carregando ? ' (carregando)' : '') : 'sem dado', XC, WC);
    campo('Pulseira', s.pulseira, XC, WC);
    if (s.alertas.length) campo('Alertas abertos', s.alertas.join(' · '), XC, WC);
    titulo('Mandado(s) de prisão (BNMP)');
    if (!p.mandados.length) campo('Mandado', 'sem detalhes na planilha', XC, WC);
    p.mandados.forEach((m, i) => campo(p.mandados.length > 1 ? 'Mandado ' + (i + 1) : 'Mandado', ['nº ' + (m.numero || '—'), m.peca, m.orgao, m.data && 'expedido em ' + m.data, m.situacao].filter(Boolean).join(' · '), XC, WC));
    campo('Nome no mandado', p.nomeMandado, XC, WC);
    campo('Identidade', p.identidade + ' (mandado × AKILES)', XC, WC);
    if (p.processos.length) campo('Processo(s)', p.processos.join('; '), XC, WC);
    return yy + 3 - y0;
  }
  doc.addPage(); y = TOPO;
  modelo.pessoas.forEach(p => {
    const h = bloco(p, y, false);
    if (y + h > BASE && y > TOPO) { doc.addPage(); y = TOPO; }
    cor('DrawColor', BORDA); doc.setLineWidth(0.3); cor('FillColor', [250, 251, 252]); doc.roundedRect(L, y, W, h, 1.5, 1.5, 'FD');
    cor('FillColor', MPP_TINTA[p.situacao.cor]); doc.rect(L, y, 1.2, h, 'F');
    bloco(p, y, true);
    y += h + 5;
  });
  if (!modelo.pessoas.length) { fonte(11); cor('TextColor', SEC); doc.text('Nenhuma ficha escolhida.', L, y + 4); }

  // ── cabeçalho, rodapé e marca d'água em todas as páginas ──
  const tot = doc.getNumberOfPages();
  for (let i = 1; i <= tot; i++) {
    doc.setPage(i);
    cor('FillColor', QUADRO); doc.rect(0, 0, 210, 14, 'F');
    fonte(10, 'bold'); doc.setTextColor(255, 255, 255); doc.text('CME/IAPEN — Central de Monitoramento Eletrônico', L, 9);
    cor('TextColor', MARCA); doc.text(MPP_MARCA, R, 9, { align: 'right' });
    fonte(8.5); cor('TextColor', SEC);
    doc.text(MPP_MARCA + ' · cruzamento de ' + c.dataCruzamento, L, 290);
    doc.text('página ' + i + ' de ' + tot, R, 290, { align: 'right' });
    if (doc.GState) doc.setGState(new doc.GState({ opacity: 0.1 }));
    fonte(34, 'bold'); cor('TextColor', [185, 28, 39]); doc.text(MPP_MARCA, 105, 160, { align: 'center', angle: 35 });
    if (doc.GState) doc.setGState(new doc.GState({ opacity: 1 }));
  }
  return doc;
}

/* ── Tela: escolha de quem entra + geração (navegador) ── */
function _mppPode() { return typeof usuarioAtual !== 'undefined' && !!usuarioAtual && ['admin', 'gerencia'].includes(usuarioAtual.nivel); }
function _mppEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function mpp_abrirEscolha() {
  if (!_mppPode()) { _mostrarToast('Só gerência e administrador baixam o PDF dos mandados.', 'erro'); return; }
  const d = typeof _mpPastaAtual !== 'undefined' ? _mpPastaAtual : null;
  if (!d) { _mostrarToast('Abra uma pasta de cruzamento primeiro.', 'erro'); return; }
  const it = d.itens || [], sep = mpp_separar(it);
  const linha = (i, marcado, extra) => {
    const x = it[i], f = x.ficha || {};
    return '<label style="display:flex;gap:8px;align-items:flex-start;padding:6px 4px;border-bottom:1px solid var(--idv-linha);cursor:pointer"><input type="checkbox" data-mpp="' + i + '"' + (marcado ? ' checked' : '') + ' style="margin-top:3px">'
      + '<span><span class="idv-nome">' + _mppEsc(f.nome || x.monitorado) + '</span>' + (extra ? '<br><span style="font-size:12px;color:var(--idv-at)">' + _mppEsc(extra) + '</span>' : '') + '</span></label>';
  };
  let ov = document.getElementById('mpp-modal');
  if (!ov) { ov = document.createElement('div'); ov.id = 'mpp-modal'; ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:24px 12px;overflow:auto'; ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); }); document.body.appendChild(ov); }
  ov.innerHTML = '<div role="dialog" aria-modal="true" aria-labelledby="mpp-titulo" style="background:var(--idv-cartao);border:1px solid var(--idv-borda);border-radius:8px;max-width:640px;width:100%;padding:18px 20px">'
    + '<h2 id="mpp-titulo" style="font-size:20px;font-weight:600;margin:0 0 4px">Baixar PDF — pasta de ' + _mppEsc(mpp_dataPasta(d.data).br) + '</h2>'
    + '<div style="font-size:13px;color:var(--idv-sec);margin-bottom:10px">Uma ficha por monitorado, com foto, CPF, telefone, endereço e a situação no AKILES. O arquivo baixa só neste computador e é <b>RESERVADO</b>.</div>'
    + '<div class="idv-secao" style="font-size:15px;margin:8px 0 4px">Entram (nome exato e identidade conferida): ' + sep.padrao.length + '</div>'
    + (sep.padrao.length ? sep.padrao.map(i => linha(i, true)).join('') : '<div class="idv-vazio">Nenhum com identidade conferida.</div>')
    + (sep.opcionais.length ? '<div class="idv-secao" style="font-size:15px;margin:14px 0 4px">Ficam fora, a não ser que você marque: ' + sep.opcionais.length + '</div>'
      + '<div class="idv-faixa at" style="margin-bottom:6px"><span class="idv-faixa-ic" aria-hidden="true">!</span><span>Mandado atribuído à pessoa errada é risco grave. Só marque depois de conferir a identidade.</span></div>'
      + sep.opcionais.map(i => linha(i, false, mpp_motivoFora(it[i]))).join('') : '')
    + (sep.vitimas.length ? '<div style="font-size:12px;color:var(--idv-sec);margin-top:8px">' + sep.vitimas.length + ' vítima(s) com DPP/UPR nesta pasta nunca entram no PDF.</div>' : '')
    + '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px"><button type="button" class="idv-btn" onclick="document.getElementById(\'mpp-modal\').remove()">Cancelar</button>'
    + '<button type="button" class="idv-btn criar" id="mpp-gerar" onclick="mpp_gerar()">Gerar PDF</button></div></div>';
  const bt = document.getElementById('mpp-gerar'); if (bt) bt.focus();
}
async function mpp_gerar() {
  if (!_mppPode()) return;
  const d = _mpPastaAtual, ov = document.getElementById('mpp-modal'); if (!d || !ov) return;
  const it = d.itens || [], sep = mpp_separar(it), opc = new Set(sep.opcionais);
  const escolhidos = [...ov.querySelectorAll('input[data-mpp]:checked')].map(c => +c.getAttribute('data-mpp')).filter(i => it[i]);
  if (!escolhidos.length) { _mostrarToast('Marque ao menos um monitorado.', 'erro'); return; }
  const marcados = escolhidos.filter(i => opc.has(i)).length;
  if (marcados && !confirm('Você marcou ' + marcados + ' pessoa(s) SEM identidade conferida. A ficha sai marcada como "incluído pelo operador". Gerar assim?')) return;
  const bt = document.getElementById('mpp-gerar'); if (bt) { bt.disabled = true; bt.textContent = 'Gerando…'; }
  try {
    await _carregarScriptSE('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'jspdf');
    const quem = usuarioAtual.nome || usuarioAtual.login || '', agora = new Date().toISOString();
    const modelo = mpp_modelo(d, escolhidos, { agora, quem });
    const fotos = {};
    for (const p of modelo.pessoas) {
      if (!p.fotoChave || fotos[p.fotoChave]) continue;
      try {
        const r = await fetch(_mpBase() + '/mandados/foto?data=' + encodeURIComponent(d.data) + '&chave=' + encodeURIComponent(p.fotoChave), { headers: { 'Authorization': 'Bearer ' + _workerToken() } });
        if (r.ok) fotos[p.fotoChave] = await _comImagemNormalizada(await r.blob());
      } catch (e) { /* sem foto: a ficha diz "sem foto no AKILES" */ }
    }
    const doc = mpp_desenhar(window.jspdf.jsPDF, modelo, fotos);
    doc.setProperties({ title: 'RESERVADO — Mandados de prisão × monitorados', subject: MPP_MARCA, creator: 'CME/IAPEN' });
    doc.save(modelo.nomeArquivo);
    // sem nomes no registro: só a pasta, as contagens e quem baixou
    if (typeof addLog === 'function') addLog('Baixou o PDF do cruzamento de mandados — pasta de ' + mpp_dataPasta(d.data).br + ', ' + modelo.pessoas.length + ' ficha(s)' + (marcados ? ' (' + marcados + ' incluída(s) pelo operador sem identidade conferida)' : '') + ' (' + quem + ')',
      { action: 'mandados-pdf', modulo: 'Mandado de Prisão' });
    ov.remove();
    _mostrarToast('\u{1F4E5} PDF baixado: ' + modelo.nomeArquivo + ' (pasta Downloads).', 'sucesso');
  } catch (e) {
    _mostrarToast('Não consegui gerar o PDF: ' + (e.message || e), 'erro');
    if (bt) { bt.disabled = false; bt.textContent = 'Gerar PDF'; }
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { mpp_dataPasta, mpp_nomeArquivo, mpp_ehVitima, mpp_identidadeConferida, mpp_motivoFora, mpp_separar, mpp_pessoa, mpp_modelo, mpp_desenhar };
