const { google } = require('googleapis');

/**
 * Configurações do cache em memória
 */
const CACHE_TTL_MS = 60 * 1000; // 1 minuto
let cache = {
  data: null,
  expiresAt: 0,
};

/**
 * Ranges de leitura da planilha
 */
const SHEET_RANGES = {
  hub: 'HUB!A1:Q200',
  porBairro: 'Leads por Bairro!A3:B500',
  porCorretor: 'Leads por Corretor!A3:F2000',
};

/**
 * Valida variáveis de ambiente obrigatórias
 */
function validarEnv() {
  const required = ['GOOGLE_CLIENT_EMAIL', 'GOOGLE_PRIVATE_KEY', 'GOOGLE_SHEET_ID'];
  const missing = required.filter((key) => !process.env[key]);

  if (missing.length > 0) {
    throw new Error(`Variáveis de ambiente ausentes: ${missing.join(', ')}`);
  }
}

/**
 * Normaliza a chave privada removendo aspas e corrigindo quebras de linha
 */
function normalizarChavePrivada(rawKey) {
  return rawKey
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\n/g, '\n');
}

/**
 * Cria cliente autenticado do Google Sheets
 */
function criarClienteSheets() {
  const rawKey = normalizarChavePrivada(process.env.GOOGLE_PRIVATE_KEY);

  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: process.env.GOOGLE_CLIENT_EMAIL.trim(),
      private_key: rawKey,
    },
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  });

  return google.sheets({ version: 'v4', auth });
}

/**
 * Busca dados do Google Sheets com retry
 */
async function buscarDadosSheets(sheets, spreadsheetId, tentativas = 3) {
  for (let i = 0; i < tentativas; i++) {
    try {
      const response = await sheets.spreadsheets.values.batchGet({
        spreadsheetId,
        ranges: Object.values(SHEET_RANGES),
      });
      return response.data.valueRanges || [];
    } catch (err) {
      if (i === tentativas - 1) throw err;
      // Backoff exponencial: 200ms, 400ms, 800ms...
      await new Promise((resolve) => setTimeout(resolve, 200 * Math.pow(2, i)));
    }
  }
}

/**
 * Valida senha do dashboard
 */
function validarSenha(req) {
  const senhaConfigurada = (process.env.DASHBOARD_PASSWORD || '').trim();
  if (!senhaConfigurada) return true; // Sem senha configurada = acesso livre

  const senhaRecebida = String(req.headers['x-dashboard-password'] || '').trim();
  return senhaRecebida === senhaConfigurada;
}

/**
 * Formata resposta de sucesso padronizada
 */
function respostaSucesso(data) {
  return {
    success: true,
    data,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Formata resposta de erro padronizada
 */
function respostaErro(status, error, detalhe = null) {
  const body = { success: false, error };
  if (detalhe) body.detalhe = detalhe;
  return { status, body };
}

module.exports = async function handler(req, res) {
  // Apenas GET permitido
  if (req.method !== 'GET') {
    return res.status(405).json(respostaErro(405, 'Método não permitido', 'Use GET para acessar este endpoint'));
  }

  // Validação de senha
  if (!validarSenha(req)) {
    return res.status(401).json(respostaErro(401, 'Acesso não autorizado', 'Senha inválida ou não informada'));
  }

  // Verifica cache
  const agora = Date.now();
  if (cache.data && cache.expiresAt > agora) {
    return res.status(200).json({
      ...respostaSucesso(cache.data),
      cached: true,
      cacheExpiresIn: Math.round((cache.expiresAt - agora) / 1000),
    });
  }

  try {
    // Valida variáveis de ambiente
    validarEnv();

    // Cria cliente e busca dados
    const sheets = criarClienteSheets();
    const spreadsheetId = process.env.GOOGLE_SHEET_ID.trim();
    const ranges = await buscarDadosSheets(sheets, spreadsheetId);

    // Estrutura os dados
    const data = {
      hub: (ranges[0] && ranges[0].values) || [],
      porBairro: (ranges[1] && ranges[1].values) || [],
      porCorretor: (ranges[2] && ranges[2].values) || [],
      sincronizadoEm: new Date().toISOString(),
    };

    // Atualiza cache
    cache = {
      data,
      expiresAt: agora + CACHE_TTL_MS,
    };

    return res.status(200).json({
      ...respostaSucesso(data),
      cached: false,
    });
  } catch (err) {
    console.error('[HUB API] Erro:', err.message);

    // Erros específicos
    if (err.message.includes('PERMISSION_DENIED') || err.message.includes('403')) {
      return res.status(403).json(respostaErro(403, 'Sem permissão no Google Sheets', 'Verifique as credenciais da service account'));
    }
    if (err.message.includes('NOT_FOUND') || err.message.includes('404')) {
      return res.status(404).json(respostaErro(404, 'Planilha não encontrada', 'Verifique o GOOGLE_SHEET_ID'));
    }
    if (err.message.includes('ENV') || err.message.includes('ausentes')) {
      return res.status(500).json(respostaErro(500, 'Configuração incompleta', err.message));
    }

    return res.status(500).json(respostaErro(500, 'Erro ao ler o Google Sheets', err.message));
  }
};