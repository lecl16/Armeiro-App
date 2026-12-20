// Código da versão 1.1.0 (esquema 1), só para testar a migração de dados antigos.
module.exports = { open: require('./db-v1-schema').open, Service: require('./service-v1').Service };
