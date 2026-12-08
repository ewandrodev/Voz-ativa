-- ============================================================
-- Voz Ativa · Ouvidoria Escolar — esquema do banco (SQLite 3.35+)
-- Datas em UTC, formato ISO-8601. Booleanos como 0/1.
-- Idempotente: pode ser executado várias vezes.
-- ============================================================
PRAGMA foreign_keys = ON;

-- ---------- Tabelas de domínio (listas controladas) ----------
CREATE TABLE IF NOT EXISTS categorias (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  nome  TEXT NOT NULL UNIQUE CHECK (length(nome) BETWEEN 2 AND 60),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0,1))
);

CREATE TABLE IF NOT EXISTS tipos_manifestacao (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  nome  TEXT NOT NULL UNIQUE CHECK (length(nome) BETWEEN 2 AND 60),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0,1))
);

CREATE TABLE IF NOT EXISTS status_manifestacao (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  nome  TEXT NOT NULL UNIQUE CHECK (length(nome) BETWEEN 2 AND 60),
  ordem INTEGER NOT NULL UNIQUE,            -- 1 = status inicial
  final INTEGER NOT NULL DEFAULT 0 CHECK (final IN (0,1))  -- 1 = encerra a manifestação
);

-- ---------- Usuários e sessões ----------
CREATE TABLE IF NOT EXISTS usuarios (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  nome              TEXT NOT NULL CHECK (length(nome) BETWEEN 3 AND 120),
  email             TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(email) <= 254),
  telefone          TEXT CHECK (telefone IS NULL OR length(telefone) <= 20),
  senha_hash        TEXT NOT NULL,           -- scrypt$N$r$p$salt$hash (nunca a senha)
  papel             TEXT NOT NULL DEFAULT 'usuario' CHECK (papel IN ('usuario','gestao')),
  cargo             TEXT CHECK (cargo IS NULL OR length(cargo) <= 60),
  setor             TEXT CHECK (setor IS NULL OR length(setor) <= 100),
  ativo             INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0,1)),
  tentativas_falhas INTEGER NOT NULL DEFAULT 0,
  bloqueado_ate     TEXT,                    -- bloqueio temporário após falhas de login
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (papel = 'usuario' OR cargo IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS sessoes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash  TEXT NOT NULL UNIQUE,          -- SHA-256 do token; o token em si só existe no cookie
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  criada_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expira_em   TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessoes_usuario ON sessoes(usuario_id);
CREATE INDEX IF NOT EXISTS idx_sessoes_expira  ON sessoes(expira_em);

-- ---------- Manifestações ----------
CREATE TABLE IF NOT EXISTS protocolo_seq (
  ano    INTEGER PRIMARY KEY,
  ultimo INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS manifestacoes (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  protocolo      TEXT NOT NULL UNIQUE
                 CHECK (protocolo GLOB 'OUV-[0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9]'),
  usuario_id     INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  titulo         TEXT NOT NULL CHECK (length(titulo) BETWEEN 3 AND 100),
  tipo_id        INTEGER NOT NULL REFERENCES tipos_manifestacao(id),
  categoria_id   INTEGER NOT NULL REFERENCES categorias(id),
  status_id      INTEGER NOT NULL REFERENCES status_manifestacao(id),
  data_ocorrido  TEXT NOT NULL
                 CHECK (data_ocorrido GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  local          TEXT CHECK (local IS NULL OR length(local) <= 100),
  descricao      TEXT NOT NULL CHECK (length(descricao) BETWEEN 10 AND 5000),
  anonimo        INTEGER NOT NULL DEFAULT 1 CHECK (anonimo IN (0,1)),
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_manif_usuario   ON manifestacoes(usuario_id);
CREATE INDEX IF NOT EXISTS idx_manif_status    ON manifestacoes(status_id);
CREATE INDEX IF NOT EXISTS idx_manif_categoria ON manifestacoes(categoria_id);
CREATE INDEX IF NOT EXISTS idx_manif_data      ON manifestacoes(data_ocorrido);

CREATE TABLE IF NOT EXISTS anexos (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  manifestacao_id  INTEGER NOT NULL REFERENCES manifestacoes(id) ON DELETE CASCADE,
  nome_original    TEXT NOT NULL CHECK (length(nome_original) <= 120),
  arquivo          TEXT NOT NULL UNIQUE,      -- nome aleatório no disco (nunca o nome enviado)
  mime             TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp','application/pdf')),
  tamanho          INTEGER NOT NULL CHECK (tamanho BETWEEN 1 AND 5242880),
  criado_em        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_anexos_manif ON anexos(manifestacao_id);

CREATE TABLE IF NOT EXISTS historico_status (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  manifestacao_id    INTEGER NOT NULL REFERENCES manifestacoes(id) ON DELETE CASCADE,
  status_anterior_id INTEGER REFERENCES status_manifestacao(id),
  status_novo_id     INTEGER NOT NULL REFERENCES status_manifestacao(id),
  alterado_por       INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_hist_manif ON historico_status(manifestacao_id);

-- ---------- Auditoria (sem dados sensíveis) ----------
CREATE TABLE IF NOT EXISTS auditoria (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  acao       TEXT NOT NULL,                  -- ex.: login_ok, login_falha, cadastro, status_alterado
  detalhe    TEXT,
  ip         TEXT,
  criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_acao ON auditoria(acao, criado_em);

-- ---------- Visão que já respeita o anonimato ----------
-- autor_visivel é NULL quando a manifestação é anônima: use SEMPRE esta visão
-- (e nunca a tabela) para telas da gestão.
CREATE VIEW IF NOT EXISTS vw_manifestacoes AS
SELECT m.id, m.protocolo, m.usuario_id, m.titulo,
       t.nome AS tipo, c.nome AS categoria, s.nome AS status,
       m.data_ocorrido, m.local, m.descricao, m.anonimo,
       CASE WHEN m.anonimo = 1 THEN NULL ELSE u.nome END AS autor_visivel,
       m.criado_em, m.atualizado_em
FROM manifestacoes m
JOIN tipos_manifestacao t  ON t.id = m.tipo_id
JOIN categorias c          ON c.id = m.categoria_id
JOIN status_manifestacao s ON s.id = m.status_id
JOIN usuarios u            ON u.id = m.usuario_id;
