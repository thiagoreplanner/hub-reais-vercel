const { google } = require("googleapis");

module.exports = async function handler(req, res) {
  try {
    const senhaConfigurada = (process.env.DASHBOARD_PASSWORD || "").trim();
    const senhaRecebida = String(req.headers["x-dashboard-password"] || "").trim();

    if (senhaConfigurada && senhaRecebida !== senhaConfigurada) {
      return res.status(401).json({
        error: "Acesso não autorizado",
        detalhe: "Senha inválida ou não informada.",
      });
    }

    const rawKey = (process.env.GOOGLE_PRIVATE_KEY || "")
      .trim()
      .replace(/^["']|["']$/g, "")
      .replace(/\\n/g, "\n");

    const auth = new google.auth.GoogleAuth({
      credentials: {
        client_email: (process.env.GOOGLE_CLIENT_EMAIL || "").trim(),
        private_key: rawKey,
      },
      scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
    });

    const sheets = google.sheets({ version: "v4", auth });
    const spreadsheetId = (process.env.GOOGLE_SHEET_ID || "").trim();

    const response = await sheets.spreadsheets.values.batchGet({
      spreadsheetId,
      ranges: [
        "HUB!A1:Q200",
        "Leads por Bairro!A3:B500",
        "Leads por Corretor!A3:F2000",
      ],
    });

    const ranges = response.data.valueRanges || [];

    return res.status(200).json({
      hub: (ranges[0] && ranges[0].values) || [],
      porBairro: (ranges[1] && ranges[1].values) || [],
      porCorretor: (ranges[2] && ranges[2].values) || [],
      sincronizadoEm: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(500).json({
      error: "Erro ao ler o Google Sheets",
      detalhe: err.message,
    });
  }
};