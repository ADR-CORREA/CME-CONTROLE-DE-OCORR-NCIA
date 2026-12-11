/* ════════════════════════════════════════════════════════════════
   GERADOR DE VIOLAÇÕES — busca no Metabase sem armadilha de nome (11/12/2026)

   Caso que originou: id 7141. O nome no Metabase tinha um espaço duplo; o site
   junta os espaços e o Metabase cruza nome E CPF — a busca voltou zero e o zero
   virou, sozinho, um relatório "NÃO HOUVE VIOLAÇÃO" com 19 ocorrências no período.

   Regras daqui:
   a) com CPF de 11 dígitos a busca vai SÓ pelo CPF (o nome não pode zerar a busca);
      sem CPF, se o nome voltar zero, tenta de novo pela palavra mais longa e fica só
      com as linhas cujo nome bate sem acento, caixa e espaço extra;
   b) zero NUNCA vira "sem violação" sem refazer a busca pelo CPF da ficha do AKILES;
      se o CPF tiver ocorrência, se a ficha não trouxer CPF ou se a busca falhar: trava;
   c) nome e CPF de pessoas diferentes: trava;
   d) todo "sem violação" liberado ou travado vai para a auditoria (só id e período).
   ════════════════════════════════════════════════════════════════ */

function rvb_norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}
function rvb_cpf(s) { return String(s || '').replace(/\D/g, ''); }
function rvb_mesmoNome(a, b) { const x = rvb_norm(a); return !!x && x === rvb_norm(b); }

// palavra para a 2ª tentativa: a mais longa sem acento (o Metabase compara letra por letra)
function rvb_palavraChave(nome) {
  const ws = String(nome || '').replace(/\s+/g, ' ').trim().split(' ').filter(w => w.length >= 3);
  const semAcento = ws.filter(w => !/[^\x00-\x7F]/.test(w));
  return (semAcento.length ? semAcento : ws).sort((a, b) => b.length - a.length)[0] || '';
}

// a) busca de UMA pessoa. buscarFn(filtros) chama o Worker e devolve as linhas.
// Devolve { rows } ou { rows: [], trava: 'texto' } quando nome e CPF não são da mesma pessoa.
async function rvb_buscar(filtros, buscarFn) {
  const cpf = rvb_cpf(filtros.cpf);
  if (cpf.length === 11) {
    const f = Object.assign({}, filtros, { cpf });
    delete f.monitorado; delete f.monitorados; delete f.mae; delete f.pai;
    const rows = await buscarFn(f);
    if (filtros.monitorado && rows.length && !rows.some(r => rvb_mesmoNome(r.monitorado, filtros.monitorado))) {
      return { rows: [], id: String(rows[0].id_dispositivo_usuario || '').replace(/\D/g, ''), trava: 'O CPF digitado não é de "' + filtros.monitorado + '": no Metabase ele é de "' + String(rows[0].monitorado || '').replace(/\s+/g, ' ').trim() + '". Confira o nome e o CPF antes de buscar de novo.' };
    }
    return { rows };
  }
  let rows = await buscarFn(filtros);
  if (!rows.length && filtros.monitorado) {
    const w = rvb_palavraChave(filtros.monitorado);
    if (w && rvb_norm(w) !== rvb_norm(filtros.monitorado)) {
      rows = (await buscarFn(Object.assign({}, filtros, { monitorado: w }))).filter(r => rvb_mesmoNome(r.monitorado, filtros.monitorado));
    }
  }
  return { rows };
}

// b) e c) antes de um "sem violação": a ficha do AKILES tem de trazer o CPF, o CPF digitado
// (se houver) tem de ser o da ficha e a busca SÓ pelo CPF da ficha tem de voltar zero.
// buscarCpfFn(cpf) chama o Worker com o mesmo período. Devolve { ok:true } ou { ok:false, trava }.
async function rvb_confirmarSemViolacao(ficha, filtros, buscarCpfFn) {
  const nome = String((ficha && ficha.nome) || '').replace(/\s+/g, ' ').trim() || 'o monitorado';
  const cpfFicha = rvb_cpf(ficha && ficha.qualificacao && ficha.qualificacao.cpf);
  const cpfDig = rvb_cpf(filtros && filtros.cpf);
  if (cpfFicha.length !== 11) return { ok: false, motivo: 'ficha-sem-cpf', trava: 'A ficha do AKILES de ' + nome + ' não trouxe o CPF: não dá para confirmar o "sem violação" pelo CPF. Relatório SEM VIOLAÇÃO bloqueado — busque pelo CPF.' };
  if (cpfDig.length === 11 && cpfDig !== cpfFicha) return { ok: false, motivo: 'cpf-de-outra-pessoa', trava: 'O CPF digitado não é o da ficha do AKILES de ' + nome + '. Relatório SEM VIOLAÇÃO bloqueado — confira o nome e o CPF.' };
  let rows;
  try { rows = await buscarCpfFn(cpfFicha); }
  catch (e) { return { ok: false, motivo: 'busca-cpf-falhou', trava: 'Não consegui refazer a busca pelo CPF de ' + nome + ' (' + ((e && e.message) || e) + '). Relatório SEM VIOLAÇÃO bloqueado — tente de novo.' }; }
  if (rows.length) return { ok: false, motivo: 'cpf-tem-ocorrencia', n: rows.length, trava: 'O nome não bateu no Metabase, mas o CPF de ' + nome + ' tem ' + rows.length + ' ocorrência(s) no período. Relatório SEM VIOLAÇÃO bloqueado — busque pelo CPF.' };
  return { ok: true };
}

// faixa vermelha fixa no Gerador (o toast some). [] esconde.
function rvb_trava(msgs) {
  const el = document.getElementById('rv-trava-semviol'), tx = document.getElementById('rv-trava-semviol-txt');
  if (!el || !tx) return;
  tx.textContent = (msgs || []).join(' · ');
  el.style.display = (msgs || []).length ? '' : 'none';
}

if (typeof module !== 'undefined') module.exports = { rvb_norm, rvb_cpf, rvb_mesmoNome, rvb_palavraChave, rvb_buscar, rvb_confirmarSemViolacao };
