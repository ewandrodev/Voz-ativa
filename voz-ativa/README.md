# Voz Ativa · Ouvidoria Escolar

Sistema de ouvidoria escolar com **front-end e back-end separados**, banco SQLite e **zero dependências externas** (só o Node.js).

## Como rodar

Requisitos: **Node.js 22.13 ou superior**.

```bash
cp .env.example .env        # edite VOZ_CODIGO_GESTAO (código que a direção entrega aos funcionários)
npm run db:init             # cria o banco (já vem pronto em database/voz_ativa.db)
npm start                   # http://127.0.0.1:3000
npm test                    # 13 testes automatizados de segurança e regras de negócio
```

## Estrutura

```
database/            schema.sql · seed.sql · voz_ativa.db (gerado)
server/              BACK-END (API REST em JSON)
  config.js            configuração via .env
  db.js                SQLite, transações
  security.js          hash de senha (scrypt), tokens, comparação em tempo constante
  sessions.js          sessões no servidor + cookie
  http.js              roteador, limite de requisições, CSRF, cabeçalhos de segurança
  validate.js          validação de entrada
  routes/              auth · manifestacoes · estatisticas · meta
public/              FRONT-END (só HTML/CSS/JS; nunca vê senha, código de gestão ou regras)
  index.html · css/styles.css · img/ (logo)
  js/api.js            única camada que chama o servidor
  js/dom.js            monta a tela sem innerHTML (anti-XSS)
  js/views/            telas
scripts/init-db.js   cria/recria o banco
test/api.test.js     testes
```

## O que mudou na segurança

| Antes | Agora |
|---|---|
| Tudo no `localStorage` (qualquer um editava os dados) | Dados no banco; o navegador só guarda um cookie de sessão |
| Senha em texto puro | **scrypt** com sal individual; senha nunca é guardada |
| Código de gestão visível no JavaScript | Código só no servidor (`.env`), comparado em tempo constante |
| Papel de gestão decidido no navegador | Servidor valida o papel em **toda** rota; o cadastro comum ignora qualquer `papel` enviado |
| Sessão = e-mail salvo no navegador | Token aleatório de 256 bits; no banco fica só o hash; cookie `HttpOnly`, `SameSite=Strict` (`Secure` + `__Host-` em produção); expira em 8 h; novo token a cada login |
| Sem proteção contra tentativas | Limite de requisições por IP, bloqueio da conta por 15 min após 5 erros, mensagem de erro igual para "e-mail inexistente" e "senha errada" |
| `innerHTML` com dados do usuário | DOM montado com `textContent` + **CSP estrita** (sem scripts/estilos inline, sem terceiros) |
| Anônimo era só um rótulo | A API da gestão **nunca** envia nome/e-mail de manifestação anônima (a visão `vw_manifestacoes` já faz isso no banco) |
| Anexo só guardava o nome | Upload real: confere o conteúdo (JPG/PNG/WEBP/PDF), máx. 5 MB, 3 por manifestação, nome aleatório no disco, fora da pasta pública, download só do dono ou da gestão |
| Protocolo = tamanho da lista + 1 | Sequência por ano gerada em transação (sem duplicar) |
| Senha mínima de 6 | Mínimo de 8, com letras e números |
| Fonte do Google | Fontes do sistema (sem rastreio de terceiros — importante com menores de idade) |

Outras proteções: CSRF (Origin/Sec-Fetch-Site + JSON obrigatório + SameSite), anti-injeção de SQL (consultas parametrizadas e `CHECK` no banco), proteção contra *path traversal*, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, HSTS em produção, corpo de requisição limitado, auditoria de login/cadastro/status e histórico de cada mudança de status.

## Banco de dados

`database/schema.sql` (tabelas, índices, restrições e a visão) + `database/seed.sql` (categorias, tipos, status). Tabelas: `usuarios`, `sessoes`, `categorias`, `tipos_manifestacao`, `status_manifestacao`, `manifestacoes`, `anexos`, `historico_status`, `protocolo_seq`, `auditoria`.

Para integrar com outro back-end: use o `.db` pronto ou rode os dois `.sql` no SQLite. O SQL é simples e portável para PostgreSQL/MySQL com ajustes mínimos (`AUTOINCREMENT`, `strftime`, `GLOB`).

## API

| Método e rota | Acesso | O que faz |
|---|---|---|
| `GET /api/meta` | público | categorias, tipos, status, cargos |
| `POST /api/auth/cadastro` | público | cria usuário comum |
| `POST /api/auth/cadastro-gestao` | público + código | cria conta de gestão |
| `POST /api/auth/login` · `logout` · `GET /api/auth/me` | — | sessão |
| `POST /api/manifestacoes` | usuário | registra manifestação |
| `GET /api/manifestacoes/minhas` | logado | lista as próprias |
| `GET /api/manifestacoes?q=&pagina=` | gestão | busca com paginação |
| `PATCH /api/manifestacoes/:protocolo/status` | gestão | muda status (gera histórico) |
| `POST /api/manifestacoes/:protocolo/anexo` | dono | envia arquivo (corpo binário + `X-Filename`) |
| `GET /api/anexos/:id` | dono ou gestão | baixa arquivo |
| `GET /api/estatisticas` · `GET /api/painel` | logado · gestão | números agregados |

Erros seguem `{ "erro": "mensagem", "campos": { "campo": "mensagem" } }`.

## Para colocar no ar (checklist)

1. `NODE_ENV=production` e um `VOZ_CODIGO_GESTAO` longo (o servidor se recusa a subir com menos de 12 caracteres).
2. Coloque **HTTPS** na frente (Caddy ou Nginx com Let's Encrypt) e use `TRUST_PROXY=true` só se houver esse proxy.
3. Faça **backup** diário de `database/voz_ativa.db` e da pasta `uploads/`.
4. Mantenha `.env`, `uploads/` e o `.db` fora do Git (já no `.gitignore`).
5. Há dados de menores de idade: informe a base legal e a política de retenção (LGPD).

## Limitações conhecidas

- **Anonimato:** a manifestação anônima fica ligada à conta *internamente* (necessário para o aluno acompanhar). A gestão não vê quem é, mas quem administra o banco tecnicamente poderia ver. Se isso for um risco, o próximo passo é emitir um código de acompanhamento sem vínculo com a conta.
- **Fotos** podem trazer metadados (EXIF/localização). Hoje há só um aviso na tela; remover metadados no servidor seria o próximo passo.
- O limitador de requisições fica na memória (serve para um servidor; com vários, use Redis).
- Não há recuperação de senha por e-mail nem tela para a gestão criar/desativar categorias.
- `node:sqlite` ainda é marcado como experimental pelo Node (funciona e é testado, mas aparece um aviso no terminal).
