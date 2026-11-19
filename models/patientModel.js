const { sql, getPool } = require('../config/db');
const userModel = require('./userModel');

async function getById(userId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('id', sql.Int, userId)
        .query(`SELECT u.UserId, p.CardNumber, u.LastName, u.FirstName, u.MiddleName, u.Gender,
                       u.Phone, u.Email, u.Address, u.Rnokpp, u.PassportNo,
                       CONVERT(varchar(10), u.BirthDate, 23) AS BirthDate,
                       CASE WHEN u.PasswordHash IS NULL THEN 0 ELSE 1 END AS HasLogin
                FROM DcPatient p
                JOIN DcUser u ON u.UserId = p.UserId
                WHERE p.UserId = @id`);
    return result.recordset[0];
}

async function search(text) {
    const pool = await getPool();
    const result = await pool.request()
        .input('t', sql.NVarChar(100), text + '%')
        .query(`SELECT TOP 50 u.UserId, p.CardNumber, u.LastName, u.FirstName, u.MiddleName, u.Phone,
                       CONVERT(varchar(10), u.BirthDate, 104) AS BirthDate,
                       CASE WHEN u.PasswordHash IS NULL THEN 0 ELSE 1 END AS HasLogin
                FROM DcPatient p
                JOIN DcUser u ON u.UserId = p.UserId
                WHERE u.LastName LIKE @t OR p.CardNumber LIKE @t OR u.Phone LIKE @t OR u.Rnokpp LIKE @t
                ORDER BY u.LastName, u.FirstName`);
    return result.recordset;
}

async function create(data) {
    const existing = await userModel.findPerson(data);
    const pool = await getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        let userId;
        if (existing) {
            userId = existing.UserId;
        } else {
            userId = await userModel.insertUser(transaction, data, null);
        }
        await userModel.addRole(transaction, userId, 'PATIENT');
        await userModel.addPatientCard(transaction, userId);
        await transaction.commit();
        return { userId, linked: !!existing };
    } catch (err) {
        try { await transaction.rollback(); } catch (e) { }
        throw err;
    }
}

async function update(userId, data) {
    const pool = await getPool();
    await pool.request()
        .input('id', sql.Int, userId)
        .input('last', sql.NVarChar(100), data.lastName)
        .input('first', sql.NVarChar(100), data.firstName)
        .input('middle', sql.NVarChar(100), data.middleName || null)
        .input('birth', sql.VarChar(10), data.birthDate)
        .input('rnokpp', sql.Char(10), data.rnokpp || null)
        .input('passport', sql.NVarChar(20), data.passportNo || null)
        .input('phone', sql.VarChar(20), data.phone)
        .input('address', sql.NVarChar(300), data.address || null)
        .query(`UPDATE DcUser
                SET LastName = @last, FirstName = @first, MiddleName = @middle, BirthDate = @birth,
                    Rnokpp = @rnokpp, PassportNo = @passport, Phone = @phone, Address = @address,
                    SysUpdatedAt = SYSDATETIME()
                WHERE UserId = @id`);
}

async function getVisitHistory(userId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('p', sql.Int, userId)
        .query(`SELECT CONVERT(varchar(10), VisitDate, 23) AS VisitDate,
                       CONVERT(varchar(5), StartTime, 108) AS StartTime,
                       HospitalName, SpecialtyName, DoctorName, StatusName, WaitMinutes
                FROM vPatientVisitHistory
                WHERE PatientUserId = @p
                ORDER BY VisitDate DESC, StartTime DESC`);
    return result.recordset;
}

async function isPatientOfDoctor(userId, doctorId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('p', sql.Int, userId)
        .input('doc', sql.Int, doctorId)
        .query(`SELECT COUNT(*) AS cnt
                FROM Appointment a
                JOIN TimeSlot ts ON ts.SlotId = a.SlotId
                JOIN DoctorSchedule s ON s.ScheduleId = ts.ScheduleId
                WHERE a.PatientUserId = @p AND s.DoctorId = @doc`);
    return result.recordset[0].cnt > 0;
}

module.exports = { getById, search, create, update, getVisitHistory, isPatientOfDoctor };
