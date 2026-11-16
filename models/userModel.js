const { sql, getPool } = require('../config/db');

async function findByEmail(email) {
    const pool = await getPool();
    const result = await pool.request()
        .input('email', sql.NVarChar(255), email)
        .query(`SELECT UserId, Email, PasswordHash, IsActive, FailedLoginCount,
                       LastName, FirstName,
                       CASE WHEN LockedUntil > SYSDATETIME() THEN 1 ELSE 0 END AS IsLocked
                FROM DcUser
                WHERE Email = @email AND PasswordHash IS NOT NULL`);
    return result.recordset[0];
}

async function getRoles(userId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('id', sql.Int, userId)
        .query(`SELECT r.Code, r.Name FROM RtUserRole ur
                JOIN DcRole r ON r.RoleId = ur.RoleId
                WHERE ur.UserId = @id
                ORDER BY r.RoleId`);
    return result.recordset;
}

// Блокування на 15 хв після 5 невдалих спроб входу
async function loginFailed(userId) {
    const pool = await getPool();
    await pool.request()
        .input('id', sql.Int, userId)
        .query(`UPDATE DcUser
                SET FailedLoginCount = FailedLoginCount + 1,
                    LockedUntil = CASE WHEN FailedLoginCount + 1 >= 5
                                       THEN DATEADD(MINUTE, 15, SYSDATETIME()) ELSE LockedUntil END,
                    SysUpdatedAt = SYSDATETIME()
                WHERE UserId = @id`);
}

async function loginSuccess(userId) {
    const pool = await getPool();
    await pool.request()
        .input('id', sql.Int, userId)
        .query(`UPDATE DcUser
                SET FailedLoginCount = 0, LockedUntil = NULL, LastLoginAt = SYSDATETIME()
                WHERE UserId = @id`);
}

async function getEmployeeInfo(userId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('userId', sql.Int, userId)
        .query(`SELECT e.EmployeeId, e.HospitalId, e.DepartmentId, e.Position,
                       h.Name AS HospitalName, d.DoctorId
                FROM DcEmployee e
                JOIN DcHospital h ON h.HospitalId = e.HospitalId
                LEFT JOIN DcDoctor d ON d.EmployeeId = e.EmployeeId
                WHERE e.UserId = @userId AND e.IsActive = 1`);
    return result.recordset[0];
}

// Пошук існуючої особи за РНОКПП, паспортом або ПІБ + дата народження + телефон
async function findPerson(data) {
    const pool = await getPool();
    if (data.rnokpp) {
        const r = await pool.request()
            .input('v', sql.Char(10), data.rnokpp)
            .query('SELECT UserId, Email, PasswordHash FROM DcUser WHERE Rnokpp = @v');
        if (r.recordset[0]) return r.recordset[0];
    }
    if (data.passportNo) {
        const r = await pool.request()
            .input('v', sql.NVarChar(20), data.passportNo)
            .query('SELECT UserId, Email, PasswordHash FROM DcUser WHERE PassportNo = @v');
        if (r.recordset[0]) return r.recordset[0];
    }
    const r = await pool.request()
        .input('last', sql.NVarChar(100), data.lastName)
        .input('first', sql.NVarChar(100), data.firstName)
        .input('birth', sql.VarChar(10), data.birthDate)
        .input('phone', sql.VarChar(20), data.phone || '')
        .query(`SELECT UserId, Email, PasswordHash FROM DcUser
                WHERE LastName = @last AND FirstName = @first AND BirthDate = @birth AND Phone = @phone`);
    return r.recordset[0];
}

async function insertUser(transaction, data, passwordHash) {
    const r = await new sql.Request(transaction)
        .input('last', sql.NVarChar(100), data.lastName)
        .input('first', sql.NVarChar(100), data.firstName)
        .input('middle', sql.NVarChar(100), data.middleName || null)
        .input('birth', sql.VarChar(10), data.birthDate)
        .input('gender', sql.Char(1), data.gender || null)
        .input('rnokpp', sql.Char(10), data.rnokpp || null)
        .input('passport', sql.NVarChar(20), data.passportNo || null)
        .input('phone', sql.VarChar(20), data.phone || null)
        .input('email', sql.NVarChar(255), data.email || null)
        .input('address', sql.NVarChar(300), data.address || null)
        .input('hash', sql.VarChar(255), passwordHash)
        .query(`INSERT INTO DcUser (LastName, FirstName, MiddleName, BirthDate, Gender, Rnokpp, PassportNo,
                    Phone, Email, Address, PasswordHash)
                OUTPUT INSERTED.UserId
                VALUES (@last, @first, @middle, @birth, @gender, @rnokpp, @passport, @phone, @email, @address, @hash)`);
    return r.recordset[0].UserId;
}

async function addRole(transaction, userId, roleCode) {
    await new sql.Request(transaction)
        .input('id', sql.Int, userId)
        .input('code', sql.VarChar(30), roleCode)
        .query(`INSERT INTO RtUserRole (UserId, RoleId)
                SELECT @id, RoleId FROM DcRole r
                WHERE r.Code = @code
                  AND NOT EXISTS (SELECT 1 FROM RtUserRole ur WHERE ur.UserId = @id AND ur.RoleId = r.RoleId)`);
}

async function addPatientCard(transaction, userId) {
    const cardNumber = 'EC' + Date.now().toString().slice(-10);
    await new sql.Request(transaction)
        .input('id', sql.Int, userId)
        .input('card', sql.VarChar(20), cardNumber)
        .query(`IF NOT EXISTS (SELECT 1 FROM DcPatient WHERE UserId = @id)
                    INSERT INTO DcPatient (UserId, CardNumber, ConsentAt) VALUES (@id, @card, SYSDATETIME())`);
}

// Якщо картку раніше завела реєстратура, прив'язуємо до неї обліковий запис
async function registerPatient(data, passwordHash) {
    const existing = await findPerson(data);
    if (existing && existing.PasswordHash) {
        return { error: 'Ви вже зареєстровані в системі. Увійдіть під своїм email: ' + existing.Email };
    }

    const pool = await getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        let userId;
        if (existing) {
            userId = existing.UserId;
            await new sql.Request(transaction)
                .input('id', sql.Int, userId)
                .input('email', sql.NVarChar(255), data.email)
                .input('hash', sql.VarChar(255), passwordHash)
                .input('address', sql.NVarChar(300), data.address || null)
                .query(`UPDATE DcUser SET Email = @email, PasswordHash = @hash,
                            Address = ISNULL(@address, Address), SysUpdatedAt = SYSDATETIME()
                        WHERE UserId = @id`);
        } else {
            userId = await insertUser(transaction, data, passwordHash);
        }
        await addRole(transaction, userId, 'PATIENT');
        await addPatientCard(transaction, userId);

        await transaction.commit();
        return { userId, linked: !!existing };
    } catch (err) {
        try { await transaction.rollback(); } catch (e) { }
        throw err;
    }
}

module.exports = {
    findByEmail, getRoles, loginFailed, loginSuccess, getEmployeeInfo, findPerson,
    insertUser, addRole, addPatientCard, registerPatient
};
