'use strict';

const crypto = require('crypto');
const { google } = require('googleapis');

/**
 * Cache em memória (por instância serverless)
 */
const CACHE_TTL_MS = 60 * 1000; // 1 minuto
let cache = { data: null, expiresAt: 0 };
let requisicaoEmAndamento = null; // evita várias leituras simultâneas à planilha
let clienteSheets = null;
let clienteSheetsChave = null;

/**
 * Ranges de leitura da planilha.
 * Nomes de abas com espaço precisam estar entre aspas simples.
 */
const aba = (nome, intervalo) => `'${nome}'!${intervalo}`;

const SHEET_RANGES = {
  hub: aba('HUB', 'A1:Q200'),
  porBairro: aba('Leads por Bairro', 'A3:B500'),
  porCorretor: aba('Leads por Corretor', 'A3:F2000'),
};

/**
 * Erro com status HTTP e mensagem segura para o cliente
 */
class ErroApi extends Error {
  constructor(status, mensagem, detalhe = null) {
    super(mensagem);
    this.status = status;
    this.detalhe = detalhe;
  }
}

/**
 * Valida variáveis de ambiente obrigatórias
 */
function validarEnv() {
  const required = ['GOOGLE_CLIENT_EMAIL', 'GOOGLE_PRIVATE_KEY', 'GOOGLE_SHEET_ID'];
  const missing = required.filter((key) => !process.env[key]);

  if (missing.length > 0) {
    throw new ErroApi(500, 'Configuração incompleta', `Variáveis de ambiente ausentes: ${missing.join(', ')}`);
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
 * Retorna cliente autenticado do Google Sheets (reutilizado entre requisições)
 */
function obterClienteSheets() {
  const email = process.env.GOOGLE_CLIENT_EMAIL.trim();
  const privateKey = normalizarChavePrivada(process.env.GOOGLE_PRIVATE_KEY);
  const chave = `${email}|${privateKey}`;

  if (!clienteSheets || clienteSheetsChave !== chave) {
    const auth = new google.auth.GoogleAuth({
      credentials: { client_email: email, private_key: privateKey },
      scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
    });
    clienteSheets = google.sheets({ version: 'v4', auth });
    clienteSheetsChave = chave;
  }

  return clienteSheets;
}

/**
 * Extrai o status HTTP de um erro do googleapis/gaxios (ou null)
 */
function statusDoErro(err) {
  const status = Number((err && err.response && err.response.status) ?? (err && err.status) ?? (err && err.code));
  return Number.isInteger(status) ? status : null;
}

/**
 * Só vale a pena repetir em erros temporários (429, 5xx, rede)
 */
function ehErroTransitorio(err) {
  const status = statusDoErro(err);
  if (status !== null) return status === 429 || status >= 500;
  return ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED'].includes(err && err.code);
}

/**
 * Busca dados do Google Sheets com retry apenas para erros temporários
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
      if (i === tentativas - 1 || !ehErroTransitorio(err)) throw err;
      // Backoff exponencial: 200ms, 400ms...
      await new Promise((resolve) => setTimeout(resolve, 200 * Math.pow(2, i)));
    }
  }
  return [];
}

/**
 * Converte qualquer erro em um ErroApi com mensagem segura
 * (detalhes internos ficam apenas no log do servidor)
 */
function traduzirErro(err) {
  if (err instanceof ErroApi) return err;

  const status = statusDoErro(err);
  const mensagem = String((err && err.message) || '');

  // 401 vindo do Google NÃO pode virar 401 para o frontend (ele interpretaria como "senha inválida")
  if (status === 401 || /invalid_grant|DECODER|PEM|private key|invalid_client/i.test(mensagem)) {
    return new ErroApi(500, 'Credenciais do Google inválidas', 'Verifique GOOGLE_CLIENT_EMAIL e GOOGLE_PRIVATE_KEY');
  }
  if (status === 403) {
    return new ErroApi(
      403,
      'Sem permissão no Google Sheets',
      'Compartilhe a planilha com o e-mail da service account e ative a Sheets API'
    );
  }
  if (status === 404) {
    return new ErroApi(404, 'Planilha não encontrada', 'Verifique o GOOGLE_SHEET_ID');
  }
  if (status === 400) {
    return new ErroApi(
      500,
      'Intervalo inválido na planilha',
      'Confira se as abas HUB, Leads por Bairro e Leads por Corretor existem com esses nomes exatos'
    );
  }
  if (status === 429) {
    return new ErroApi(503, 'Limite da API do Google atingido', 'Tente novamente em instantes');
  }
  return new ErroApi(502, 'Erro ao ler o Google Sheets', 'Tente novamente em instantes');
}

/**
 * Compara senhas em tempo constante
 */
function senhasIguais(a, b) {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Valida senha do dashboard.
 * O frontend envia a senha com encodeURIComponent (headers HTTP só aceitam ASCII/Latin-1).
 */
function validarSenha(req) {
  const senhaConfigurada = (process.env.DASHBOARD_PASSWORD || '').trim();
  if (!senhaConfigurada) return true; // Sem senha configurada = acesso livre

  const bruta = String(req.headers['x-dashboard-password'] || '').trim();
  let senhaRecebida = bruta;
  try {
    senhaRecebida = decodeURIComponent(bruta);
  } catch (_e) {
    // header não estava codificado: usa o valor bruto
  }

  return senhasIguais(senhaRecebida, senhaConfigurada);
}

/**
 * Lê a planilha e atualiza o cache
 */
async function carregarDaPlanilha() {
  validarEnv();

  const sheets = obterClienteSheets();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID.trim();
  const ranges = await buscarDadosSheets(sheets, spreadsheetId);

  const valores = (indice) => (ranges[indice] && ranges[indice].values) || [];
  const data = {
    hub: valores(0),
    porBairro: valores(1),
    porCorretor: valores(2),
    sincronizadoEm: new Date().toISOString(),
  };

  cache = { data, expiresAt: Date.now() + CACHE_TTL_MS };
  return data;
}

/**
 * Retorna dados do cache ou da planilha (requisições simultâneas compartilham a mesma leitura)
 */
async function obterDados() {
  const agora = Date.now();
  if (cache.data && cache.expiresAt > agora) {
    return { data: cache.data, cached: true, cacheExpiresIn: Math.round((cache.expiresAt - agora) / 1000) };
  }

  if (!requisicaoEmAndamento) {
    requisicaoEmAndamento = carregarDaPlanilha().finally(() => {
      requisicaoEmAndamento = null;
    });
  }

  const data = await requisicaoEmAndamento;
  return { data, cached: false };
}

/**
 * Envia erro padronizado: { success: false, error, detalhe? }
 */
function enviarErro(res, status, error, detalhe = null) {
  const body = { success: false, error };
  if (detalhe) body.detalhe = detalhe;
  return res.status(status).json(body);
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  // Apenas GET permitido
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return enviarErro(res, 405, 'Método não permitido', 'Use GET para acessar este endpoint');
  }

  // Validação de senha
  if (!validarSenha(req)) {
    return enviarErro(res, 401, 'Acesso não autorizado', 'Senha inválida ou não informada');
  }

  try {
    const { data, cached, cacheExpiresIn } = await obterDados();
    const body = { success: true, data, cached, timestamp: new Date().toISOString() };
    if (cached) body.cacheExpiresIn = cacheExpiresIn;
    return res.status(200).json(body);
  } catch (err) {
    console.error('[HUB API] Erro:', err && err.message);
    const erro = traduzirErro(err);
    return enviarErro(res, erro.status, erro.message, erro.detalhe);
  }
};

// Exposto apenas para testes
module.exports._interno = { traduzirErro, validarSenha, SHEET_RANGES };
