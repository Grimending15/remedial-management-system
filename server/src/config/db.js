require('dotenv').config();
const { Sequelize } = require('sequelize');

const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  database: process.env.DB_NAME || 'remedial_management',
  username: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
};

const sequelize = new Sequelize(dbConfig.database, dbConfig.username, dbConfig.password, {
  host: dbConfig.host,
  port: dbConfig.port,
  dialect: 'mysql',
  logging: process.env.NODE_ENV === 'development' && process.env.SQL_LOG === 'true' ? console.log : false,
  pool: {
    max: 100,
    min: 5,
    acquire: 5000,
    idle: 30000,
  },
  define: {
    underscored: true,
    timestamps: true,
    freezeTableName: true,
  },
  timezone: '+03:00',
});

async function testConnection() {
  await sequelize.authenticate();
}

module.exports = {
  sequelize,
  Sequelize,
  testConnection,
};
