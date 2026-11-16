const { sql, getPool } = require('../config/db');

async function writeLog(req, action, entityName, entityId, newValue) {
    try {
        const pool = await getPool();
        const userId = req.session.user ? req.session.user.id : null;
        await pool.request()
            .input('userId', sql.Int, userId)
            .input('action', sql.VarChar(30), action)
            .input('entity', sql.VarChar(50), entityName || null)
            .input('entityId', sql.BigInt, entityId || null)
            .input('newValue', sql.NVarChar(sql.MAX), newValue || null)
            .input('ip', sql.VarChar(45), req.ip)
            .query(`INSERT INTO AuditLog (UserId, Action, EntityName, EntityId, NewValue, IpAddress)
                    VALUES (@userId, @action, @entity, @entityId, @newValue, @ip)`);
    } catch (err) {
        console.log('Помилка запису в AuditLog:', err.message);
    }
}

module.exports = { writeLog };
