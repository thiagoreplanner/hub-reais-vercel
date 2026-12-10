const { google } = require('googleapis');

function norm(txt) {
  return String(txt || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function limparCodigo(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/^-\s*/, '').trim();
}

// "00123", "- 123" e "123" são o mesmo imóvel
function chaveCodigo(val) {
  const cod = limparCodigo(val).toUpperCase();
  return cod.replace(/^0+(?=.)/, '');
}

// A Vercel roda em UTC; sem isto, depois das 21h o servidor já está no dia seguinte
function hojeNoBrasil() {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d);
}

function parseNumero(str) {
  const limpo = String(str || '')
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/\./g, '')
    .replace(',', '.');
  if (limpo === '' || isNaN(Number(limpo))) return null;
  return Number(limpo);
}

function converterData(valor) {
  if (!valor) return null;
  const txt = String(valor).trim();
  const br = txt.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (br) return new Date(Number(br[3]), Number(br[2]) - 1, Number(br[1]));
  const iso = txt.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const dt = new Date(txt);
  return isNaN(dt.getTime()) ? null : dt;
}

function avaliarPrecoEFinalidade(valor, contextoTexto) {
  if (valor === null || valor === undefined || valor === '') {
    return { finalidade: '', precoNumerico: null, precoFormatado: '' };
  }
  const texto = String(valor).trim();
  if (texto === '' || texto.toLowerCase() === 'null') {
    return { finalidade: '', precoNumerico: null, precoFormatado: '' };
  }

  if (texto.includes('/') || texto.toLowerCase().includes(' ou ')) {
    const partes = texto.includes('/')
      ? texto.split('/').map(p => p.trim())
      : texto.toLowerCase().split(' ou ').map(p => p.replace(/r\$/gi, '').trim());
    if (partes.length === 2) {
      const n1 = parseNumero(partes[0]);
      const n2 = parseNumero(partes[1]);
      if (n1 !== null && n2 !== null) {
        const minV = Math.min(n1, n2);
        const maxV = Math.max(n1, n2);
        return {
          finalidade: 'Venda e Aluguel',
          precoNumerico: maxV,
          precoFormatado: 'R$ ' + Math.round(minV).toLocaleString('pt-BR') + ' ou R$ ' + Math.round(maxV).toLocaleString('pt-BR')
        };
      }
    }
  }

  const num = parseNumero(texto);
  if (num === null) return { finalidade: '', precoNumerico: null, precoFormatado: texto };
  if (num <= 0.1) return { finalidade: '', precoNumerico: null, precoFormatado: '' };

  const ctx = String(contextoTexto || '').toLowerCase();
  const indicaAluguel = /\b(aluguel|locacao|locação|loc-)\b/i.test(ctx);
  const finalidade = (indicaAluguel || num <= 30000) ? 'Aluguel' : 'Venda';
  return {
    finalidade: finalidade,
    precoNumerico: num,
    precoFormatado: 'R$ ' + Math.round(num).toLocaleString('pt-BR')
  };
}

function classificarFaixaLeads(leads) {
  if (leads === 0) return '0 leads';
  if (leads === 1) return '1 lead';
  if (leads <= 3) return '2 a 3 leads';
  if (leads <= 5) return '4 a 5 leads';
  if (leads <= 10) return '6 a 10 leads';
  return 'Acima de 10 leads';
}

function classificarFaixaValor(precoNum, finalidade) {
  if (finalidade === 'Aluguel') return null;
  if (!precoNum || precoNum <= 0) return 'Sem valor';
  if (precoNum <= 200000) return 'Até R$ 200 mil';
  if (precoNum <= 350000) return 'R$ 200 mil a R$ 350 mil';
  if (precoNum <= 500000) return 'R$ 350 mil a R$ 500 mil';
  if (precoNum <= 1000000) return 'R$ 500 mil a R$ 1 milhão';
  if (precoNum <= 5000000) return 'R$ 1 milhão a R$ 5 milhões';
  return 'Acima de R$ 5 milhões';
}

function formatarNomeCorretor(nome) {
  const limpo = String(nome || '').trim().replace(/\s+/g, ' ');
  if (!limpo) return '';
  const siglas = ['LTDA', 'ME', 'EPP', 'EIRELI', 'S/A', 'SA', 'CIA', 'II', 'III', 'IV'];
  const preposicoes = ['da', 'das', 'de', 'do', 'dos', 'e', 'em', 'na', 'nas', 'no', 'nos', 'para', 'por', 'com'];
  const idxHifen = limpo.indexOf('-');
  let prefixo = '';
  let resto = limpo;
  if (idxHifen > 0) {
    prefixo = limpo.slice(0, idxHifen).trim().toUpperCase();
    resto = limpo.slice(idxHifen + 1).trim();
  }
  const formatarParte = (txt, aposHifen) =>
    txt.split(' ').map((p, idx) => {
      if (p === '&') return '&';
      const semPont = p.replace(/^[^\wÀ-ÿ]+|[^\wÀ-ÿ]+$/g, '').toUpperCase();
      if (siglas.includes(semPont)) return p.toUpperCase();
      const low = p.toLowerCase();
      if ((idx > 0 || aposHifen) && preposicoes.includes(low)) return low;
      if (p === p.toUpperCase() && p.length > 1) return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
      return p.charAt(0).toUpperCase() + p.slice(1);
    }).join(' ');
  return idxHifen > 0 ? prefixo + ' - ' + formatarParte(resto, true) : formatarParte(limpo, false);
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  const senhaEsperada = process.env.DASHBOARD_PASSWORD;
  const senhaRecebida = req.headers['x-dashboard-password'] || (req.body && req.body.password) || '';

  if (!senhaEsperada) {
    return res.status(500).json({ error: 'DASHBOARD_PASSWORD não configurada no servidor.' });
  }
  if (senhaRecebida !== senhaEsperada) {
    return res.status(401).json({ error: 'Senha inválida.' });
  }

  try {
    const auth = new google.auth.GoogleAuth({
      credentials: {
        client_email: process.env.GOOGLE_CLIENT_EMAIL,
        private_key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n')
      },
      scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly']
    });

    const sheets = google.sheets({ version: 'v4', auth });
    const spreadsheetId = process.env.GOOGLE_SHEET_ID;

    if (req.query && req.query.mode === 'relatorio') {
      const corretorSel = String(req.query.corretor || '').trim();
      const dataIniStr = String(req.query.dataIni || '').trim();
      const dataFimStr = String(req.query.dataFim || '').trim();

      const meta = await sheets.spreadsheets.get({
        spreadsheetId,
        fields: 'sheets.properties.title'
      });
      const titulosAbas = (meta.data.sheets || []).map(s => s.properties.title);

      const alvoNorm = norm(corretorSel);
      // Nunca usa uma aba de sistema como carteira; entre nomes parecidos, vence o mais longo
      const abasSistema = ['dashboard', 'hub', 'leads', 'dados', 'graficos', 'logo', 'origem', 'leads por corretor', 'leads por bairro'];
      const abasCorretores = titulosAbas.filter(t => !abasSistema.includes(norm(t)));
      const abaCorretorNome = !alvoNorm ? undefined : (
        abasCorretores.find(t => norm(t) === alvoNorm)
        || abasCorretores
          .filter(t => alvoNorm.startsWith(norm(t)) || norm(t).startsWith(alvoNorm.slice(0, 28)))
          .sort((a, b) => b.length - a.length)[0]
      );

      const ranges = [
        'HUB!A1:Q',
        'Dados!A1:Z',
        'Logo!A1:C',
        'Leads por Corretor!A4:F'
      ];
      if (abaCorretorNome) {
        const abaEscapada = abaCorretorNome.split("'").join("''");
        ranges.push("'" + abaEscapada + "'!A5:J");
      }

      const batch = await sheets.spreadsheets.values.batchGet({ spreadsheetId, ranges });
      const vr = batch.data.valueRanges || [];
      const hubRows = (vr[0] && vr[0].values) || [];
      const dadosRows = (vr[1] && vr[1].values) || [];
      const logoRows = (vr[2] && vr[2].values) || [];
      const leadsCorrRows = (vr[3] && vr[3].values) || [];
      const abaCorrRows = (vr[4] && vr[4].values) || [];

      let dadosHub = null;
      for (let i = 1; i < hubRows.length; i++) {
        const r = hubRows[i];
        if (norm(r[0]) === alvoNorm) {
          dadosHub = {
            imoveisHub: r[3] || '—',
            leadsDesde: r[5] || '—',
            leadsPorDia: r[7] || '—',
            ultimoLead: r[16] || '—'
          };
          break;
        }
      }

      let logoUrl = '';
      for (let i = 0; i < logoRows.length; i++) {
        if (norm(logoRows[i][0]) === alvoNorm) {
          const cand = String(logoRows[i][2] || '').trim();
          if (/^https?:\/\//i.test(cand)) logoUrl = cand;
          break;
        }
      }

      const mapaImoveis = new Map();
      for (let i = 1; i < abaCorrRows.length; i++) {
        const r = abaCorrRows[i];
        const cod = limparCodigo(r[0]);
        const nome = String(r[1] || '').trim();
        if (!cod && !nome) continue;
        const aval = avaliarPrecoEFinalidade(r[7], cod + ' ' + nome);
        const item = {
          codigo: cod,
          nome: nome || cod,
          tipo: String(r[2] || '').trim(),
          bairro: String(r[3] || '').trim(),
          endereco: String(r[4] || '').trim(),
          numero: String(r[5] || '').trim(),
          complemento: String(r[6] || '').trim(),
          preco: aval.precoFormatado,
          precoNumerico: aval.precoNumerico,
          finalidade: aval.finalidade || 'Venda',
          quartos: String(r[8] || '').trim(),
          areaUtil: String(r[9] || '').trim(),
          leads: 0
        };
        mapaImoveis.set(chaveCodigo(cod) || 'sem-codigo-' + i, item);
      }

      const dtIni = converterData(dataIniStr);
      const dtFim = converterData(dataFimStr);
      if (dtIni) dtIni.setHours(0, 0, 0, 0);
      if (dtFim) dtFim.setHours(23, 59, 59, 999);

      const mapaLeadsPorCod = new Map();
      const mapa30Dias = new Map();
      const hoje = hojeNoBrasil();
      for (let d = 29; d >= 0; d--) {
        const dt = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - d);
        const chaveDia = String(dt.getDate()).padStart(2, '0') + '/' + String(dt.getMonth() + 1).padStart(2, '0');
        mapa30Dias.set(chaveDia, 0);
      }

      let usouDados = false;
      if (dadosRows.length >= 2) {
        const cab = dadosRows[0].map(c => norm(c));
        const idxData = cab.indexOf('data');
        const idxCorr = cab.indexOf('corretor');
        const idxCod = cab.findIndex(c => c === 'codigo' || c === 'codigo imovel');

        if (idxData !== -1 && idxCorr !== -1 && idxCod !== -1) {
          usouDados = true;
          for (let i = 1; i < dadosRows.length; i++) {
            const r = dadosRows[i];
            if (norm(r[idxCorr]) !== alvoNorm) continue;
            const dt = converterData(r[idxData]);
            if (!dt) continue;

            const diffDias = Math.floor(
              (new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()) - new Date(dt.getFullYear(), dt.getMonth(), dt.getDate())) / 86400000
            );
            if (diffDias >= 0 && diffDias < 30) {
              const chaveDia = String(dt.getDate()).padStart(2, '0') + '/' + String(dt.getMonth() + 1).padStart(2, '0');
              if (mapa30Dias.has(chaveDia)) {
                mapa30Dias.set(chaveDia, mapa30Dias.get(chaveDia) + 1);
              }
            }

            if (dtIni && dt < dtIni) continue;
            if (dtFim && dt > dtFim) continue;

            const cod = limparCodigo(r[idxCod]);
            if (!cod) continue;
            mapaLeadsPorCod.set(cod, (mapaLeadsPorCod.get(cod) || 0) + 1);
          }
        }
      }

      if (!usouDados || (!dtIni && !dtFim && mapaLeadsPorCod.size === 0)) {
        mapaLeadsPorCod.clear();
        for (let i = 1; i < leadsCorrRows.length; i++) {
          const r = leadsCorrRows[i];
          if (norm(r[0]) === alvoNorm) {
            const cod = limparCodigo(r[1]);
            const qtd = parseNumero(r[5]) || 0;
            if (cod) mapaLeadsPorCod.set(cod, (mapaLeadsPorCod.get(cod) || 0) + qtd);
          }
        }
      }

      mapaLeadsPorCod.forEach((qtd, cod) => {
        const im = mapaImoveis.get(chaveCodigo(cod));
        if (im) {
          im.leads += qtd;
        } else {
          mapaImoveis.set(chaveCodigo(cod), {
            codigo: cod,
            nome: 'Imóvel ' + cod,
            tipo: '',
            bairro: 'Não informado',
            endereco: '',
            numero: '',
            complemento: '',
            preco: '',
            precoNumerico: null,
            finalidade: 'Venda',
            quartos: '',
            areaUtil: '',
            leads: qtd
          });
        }
      });

      const todosImoveis = Array.from(mapaImoveis.values());
      const totalImoveis = todosImoveis.length;
      const totalLeads = todosImoveis.reduce((acc, it) => acc + it.leads, 0);

      const mapBairros = new Map();
      const mapFinalidade = new Map();
      const mapFaixaLeads = new Map();
      const mapFaixaValor = new Map();

      todosImoveis.forEach(im => {
        if (im.leads > 0 && im.bairro && im.bairro !== 'Não informado') {
          mapBairros.set(im.bairro, (mapBairros.get(im.bairro) || 0) + im.leads);
        }
        const fin = im.finalidade || 'Venda';
        if (!mapFinalidade.has(fin)) mapFinalidade.set(fin, { label: fin, imoveis: 0, leads: 0 });
        mapFinalidade.get(fin).imoveis += 1;
        mapFinalidade.get(fin).leads += im.leads;

        const fLeads = classificarFaixaLeads(im.leads);
        if (!mapFaixaLeads.has(fLeads)) mapFaixaLeads.set(fLeads, { label: fLeads, imoveis: 0, leads: 0 });
        mapFaixaLeads.get(fLeads).imoveis += 1;
        mapFaixaLeads.get(fLeads).leads += im.leads;

        const fValor = classificarFaixaValor(im.precoNumerico, fin);
        if (fValor) {
          if (!mapFaixaValor.has(fValor)) mapFaixaValor.set(fValor, { label: fValor, imoveis: 0, leads: 0 });
          mapFaixaValor.get(fValor).imoveis += 1;
          mapFaixaValor.get(fValor).leads += im.leads;
        }
      });

      const bairros = Array.from(mapBairros.entries())
        .map(([label, leads]) => ({ label, leads }))
        .sort((a, b) => b.leads - a.leads)
        .slice(0, 10);

      const finalidade = Array.from(mapFinalidade.values()).filter(r => r.imoveis > 0 || r.leads > 0);

      const ordemFaixaLeads = ['0 leads', '1 lead', '2 a 3 leads', '4 a 5 leads', '6 a 10 leads', 'Acima de 10 leads'];
      const faixaLeads = ordemFaixaLeads.map(k => mapFaixaLeads.get(k)).filter(Boolean);

      const ordemFaixaValor = [
        'Até R$ 200 mil',
        'R$ 200 mil a R$ 350 mil',
        'R$ 350 mil a R$ 500 mil',
        'R$ 500 mil a R$ 1 milhão',
        'R$ 1 milhão a R$ 5 milhões',
        'Acima de R$ 5 milhões',
        'Sem valor'
      ];
      const faixaValor = ordemFaixaValor.map(k => mapFaixaValor.get(k)).filter(Boolean);

      const leads30Dias = Array.from(mapa30Dias.entries()).map(([data, leads]) => ({ data, leads }));
      const vals30 = leads30Dias.map(d => d.leads);
      const somaUlt = n => vals30.slice(-n).reduce((a, b) => a + b, 0);
      const funilRitmo = somaUlt(30) + ' leads em 30 dias | ' + somaUlt(15) + ' leads em 15 dias | ' + somaUlt(7) + ' leads em 7 dias';

      const top20Imoveis = todosImoveis
        .filter(it => it.leads > 0)
        .sort((a, b) => b.leads - a.leads)
        .slice(0, 20);

      const dataBr = d => d.toLocaleDateString('pt-BR');
      let periodo = 'Todo o período';
      if (dtIni || dtFim) {
        if (!usouDados) periodo = 'Todo o período (filtro de datas não aplicado)';
        else if (dtIni && dtFim) periodo = dataBr(dtIni) + ' a ' + dataBr(dtFim);
        else if (dtIni) periodo = 'A partir de ' + dataBr(dtIni);
        else periodo = 'Até ' + dataBr(dtFim);
      }

      return res.status(200).json({
        periodo,
        corretorFormatado: formatarNomeCorretor(corretorSel),
        corretorOriginal: corretorSel,
        logoUrl,
        dadosHub,
        funilRitmo,
        totalImoveis,
        totalLeads,
        mediaLeads: totalImoveis > 0 ? (totalLeads / totalImoveis).toFixed(1).replace('.', ',') : '0,0',
        bairroDestaque: bairros.length > 0 ? bairros[0].label + ' (' + bairros[0].leads + ' leads)' : '—',
        bairros,
        finalidade,
        faixaLeads,
        faixaValor,
        leads30Dias,
        top20Imoveis
      });
    }

    const batch = await sheets.spreadsheets.values.batchGet({
      spreadsheetId,
      ranges: [
        'HUB!A1:Q',
        'Leads por Bairro!A4:Z',
        'Leads por Corretor!A4:Z'
      ]
    });

    const valueRanges = batch.data.valueRanges || [];
    const hubRaw = (valueRanges[0] && valueRanges[0].values) || [];
    const bairroRaw = (valueRanges[1] && valueRanges[1].values) || [];
    const corretorRaw = (valueRanges[2] && valueRanges[2].values) || [];

    const hubHeaders = (hubRaw[0] || []).slice(0, 17);
    const idxCotas = hubHeaders.findIndex(h => norm(h).includes('cota'));
    const colCotas = idxCotas >= 0 ? idxCotas : 2;

    const hubRows = hubRaw.slice(1)
      .map(r => r.slice(0, 17))
      .filter(r => {
        if (!r[0] || !String(r[0]).trim()) return false;
        const cotaNum = parseNumero(r[colCotas]);
        return cotaNum !== null && cotaNum >= 50;
      });

    const setCorretores = new Set();
    hubRows.forEach(r => { if (r[0]) setCorretores.add(String(r[0]).trim()); });
    corretorRaw.slice(1).forEach(r => { if (r[0] && norm(r[0]) !== 'total') setCorretores.add(String(r[0]).trim()); });
    const corretores = Array.from(setCorretores).sort((a, b) => a.localeCompare(b, 'pt-BR'));

    return res.status(200).json({
      hub: { headers: hubHeaders, rows: hubRows },
      bairro: {
        headers: bairroRaw[0] || [],
        rows: bairroRaw.slice(1).filter(r => r.some(c => String(c || '').trim() !== ''))
      },
      corretor: {
        headers: corretorRaw[0] || [],
        rows: corretorRaw.slice(1).filter(r => r.some(c => String(c || '').trim() !== ''))
      },
      corretores
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao consultar Google Sheets: ' + err.message });
  }
};