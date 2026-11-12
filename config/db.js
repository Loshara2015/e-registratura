const sql = require('mssql');

const config = {
    user: process.env.DB_USER || 'sa',
    password: process.env.DB_PASSWORD || '12345678',
    server: process.env.DB_SERVER || 'localhost',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || 'ERegistratura',
    options: {
        encrypt: false,
        trustServerCertificate: true,
        useUTC: false // Локальний час має збігатися з SYSDATETIME()
    },
    pool: {
        max: 10,
        min: 0,
        idleTimeoutMillis: 30000
    }
};

let pool = null;

async function getPool() {
    if (pool) return pool;
    pool = await sql.connect(config);
    console.log('Підключено до БД ' + config.database);
    return pool;
}

module.exports = { sql, getPool };
