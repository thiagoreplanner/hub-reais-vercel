# HUB RE.AI.S — Painel Operacional

Painel para gestão e visualização de leads imobiliários, consumindo dados do Google Sheets via API serverless na Vercel.

## 🚀 Funcionalidades

- **Autenticação por senha** — Protege o acesso aos dados sensíveis
- **3 Abas de visualização**:
  - **HUB** — Clientes com cotas ≥ 50, status de leads, dias sem lead, quota de imóveis
  - **Leads por Bairro** — Volume de leads agrupado por bairro
  - **Leads por Corretor** — Performance individual por corretor/bairro
- **Dashboard com KPIs** — Cards de resumo: clientes ativos, inativos (15+ dias), leads hoje, total
- **Gráfico interativo** — Top 10 por volume (Chart.js)
- **Tabela ordenável e filtrável** — Busca textual, filtro por status, ordenação por coluna
- **Exportação CSV** — Download dos dados filtrados
- **Auto-atualização** — Configurável (5/15/30 min); a troca do intervalo vale imediatamente
- **Cache server-side** — 1 minuto para reduzir chamadas ao Google Sheets
- **Acessibilidade (WCAG 2.1 AA)** — Navegação por teclado, ARIA labels (`aria-sort` nas colunas), contraste adequado
- **Design responsivo** — Mobile-first, funciona em qualquer dispositivo

## 📁 Estrutura do Projeto

```
hub-vercel/
├── api/
│   └── hub.js          # Serverless function (Vercel API)
├── public/
│   └── index.html      # Frontend (single-file, sem build) — único arquivo servido publicamente
├── package.json        # Dependências e scripts
├── vercel.json         # Headers de segurança (CSP etc.), região e limites
├── .env.example        # Modelo das variáveis de ambiente
├── .env.local          # Variáveis reais (NUNCA versionar!)
├── .gitignore
└── README.md

> O frontend fica em `public/` de propósito: assim `package.json`, `vercel.json`, `README.md` e demais
> arquivos do projeto **não** ficam acessíveis pela internet.
```

## ⚙️ Configuração

### Variáveis de Ambiente (Vercel Dashboard → Settings → Environment Variables)

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `GOOGLE_CLIENT_EMAIL` | ✅ | Email da Service Account do Google Cloud |
| `GOOGLE_PRIVATE_KEY` | ✅ | Chave privada (com `\n` literais ou quebras de linha reais) |
| `GOOGLE_SHEET_ID` | ✅ | ID da planilha Google Sheets (da URL) |
| `DASHBOARD_PASSWORD` | ⚠️ recomendada | Senha do painel. **Se omitido, qualquer pessoa com o link vê os dados** — defina sempre em produção |

### Google Sheets — Estrutura Esperada

A planilha deve conter 3 abas com os nomes exatos:

1. **HUB** — Dados principais (cabeçalho na linha 1, dados até linha 200, colunas A–Q)
   - Colunas esperadas: `Cliente`, `Cotas`, `Imoveis no Hub`, `Leads Hub`, `Dias sem Lead`, etc.
2. **Leads por Bairro** — Cabeçalho na linha 3, dados em A3:B500
   - Colunas: `Bairro`, `Leads`
3. **Leads por Corretor** — Cabeçalho na linha 3, dados em A3:F2000
   - Colunas: `Corretor`, `Bairro`, `...`, `Leads`

### Service Account — Permissões

1. No Google Cloud Console, crie uma Service Account
2. Ative a **Google Sheets API**
3. Conceda papel **Visualizador (Viewer)** na planilha (compartilhe com o email da SA)
4. Gere a chave JSON e use `client_email` e `private_key`

## 🛠️ Desenvolvimento Local

```bash
# Instalar dependências
npm install

# Rodar localmente com Vercel CLI
npm run dev
# ou
npx vercel dev
```

Acesse `http://localhost:3000`.

## 📦 Deploy na Vercel

```bash
# Deploy de preview
npx vercel

# Deploy de produção
npm run deploy
# ou
npx vercel --prod
```

As variáveis de ambiente devem ser configuradas no dashboard da Vercel (Project → Settings → Environment Variables).

## 🔧 Scripts Disponíveis

```bash
npm run dev       # Inicia servidor de desenvolvimento local
npm run deploy    # Deploy para produção
npm run lint      # Executa ESLint
npm run format    # Formata código com Prettier
```

## 🎨 Personalização

### Cores (CSS Custom Properties em `:root`)

```css
:root {
  --accent: #3b82f6;      /* Cor principal (botões, links, gráficos) */
  --ok-fg: #34d399;       /* Sucesso */
  --warn-fg: #fbbf24;     /* Aviso */
  --err-fg: #f87171;      /* Erro */
  /* ... demais variáveis */
}
```

### Intervalos de Auto-sync

Edite o `<select id="intervalo-sync">` no `index.html` para adicionar/remover opções.

### Ranges da Planilha

Em `api/hub.js`, ajuste o objeto `SHEET_RANGES` (nomes de abas com espaço vão entre aspas simples, o helper `aba()` já faz isso):

```js
const SHEET_RANGES = {
  hub: aba('HUB', 'A1:Q200'),
  porBairro: aba('Leads por Bairro', 'A3:B500'),
  porCorretor: aba('Leads por Corretor', 'A3:F2000'),
};
```

> ⚠️ A aba HUB é lida só até a linha 200. Se passar disso, aumente o range.

## 🔒 Segurança

- **Senha apenas no header** — Não vai em query string/logs (enviada com `encodeURIComponent`, então aceita acentos)
- **Comparação de senha em tempo constante** (`crypto.timingSafeEqual`)
- **Erros internos não vazam** — detalhes técnicos ficam só no log da Vercel
- **CSP e demais headers** configurados no `vercel.json`
- **Exportação CSV protegida** contra injeção de fórmulas (`=`, `+`, `@`)
- **Variáveis sensíveis apenas no servidor** — `GOOGLE_PRIVATE_KEY` nunca exposto no frontend
- **CORS** — A API roda no mesmo domínio (Vercel), sem CORS extra
- **Rate limiting implícito** — Cache de 1 min reduz carga no Google Sheets

## 📱 Acessibilidade

- Skip link para pular direto ao conteúdo
- Navegação completa por teclado (Tab, Enter, Espaço)
- ARIA labels, roles e live regions
- Contraste WCAG AA em todos os elementos
- Suporte a `prefers-reduced-motion`
- `lang="pt-BR"` e landmarks semânticos

## 🐛 Troubleshooting

| Erro | Causa Provável | Solução |
|------|----------------|---------|
| `PERMISSION_DENIED` | SA sem acesso à planilha | Compartilhe a planilha com o `client_email` da SA |
| `NOT_FOUND` / 404 | `GOOGLE_SHEET_ID` errado | Confira o ID na URL da planilha |
| `ENV ... ausentes` | Variáveis não configuradas | Adicione no Vercel Dashboard → Settings → Env Variables |
| Tela de senha não sai | `DASHBOARD_PASSWORD` não bate | Confira se a variável está exata (sem espaços extras) |
| Gráfico não carrega | Chart.js bloqueado | Verifique CSP / bloqueadores de anúncio |
| `Credenciais do Google inválidas` | `GOOGLE_PRIVATE_KEY` mal colada | Cole a chave inteira, com `\n` literais ou quebras reais |
| `Intervalo inválido na planilha` | Aba renomeada/inexistente | Os nomes devem ser exatamente `HUB`, `Leads por Bairro`, `Leads por Corretor` |

## 📄 Licença

Uso interno — RE.AI.S. Todos os direitos reservados.