-- Dados iniciais (listas controladas). Idempotente.
INSERT OR IGNORE INTO categorias (nome) VALUES
  ('Infraestrutura'),('Ensino'),('Segurança'),('Atendimento'),('Outro');

INSERT OR IGNORE INTO tipos_manifestacao (nome) VALUES
  ('Reclamação'),('Denúncia'),('Sugestão'),('Elogio');

INSERT OR IGNORE INTO status_manifestacao (nome, ordem, final) VALUES
  ('Em análise',1,0),('Em andamento',2,0),('Concluída',3,1);
