const { sql, getPool } = require('../config/db');

const STATUS = {
    SCHEDULED: 1,
    ARRIVED: 2,
    IN_PROGRESS: 3,
    COMPLETED: 4,
    CANCELLED_PATIENT: 5,
    CANCELLED_CLINIC: 6,
    RESCHEDULED: 7,
    NO_SHOW: 8
};

async function create(slotId, patientUserId, channel, reason, userId) {
    const pool = await getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const id = await insertAppointment(transaction, slotId, patientUserId, channel, reason, userId, null);
        await transaction.commit();
        return id;
    } catch (err) {
        try { await transaction.rollback(); } catch (e) { }
        throw err;
    }
}

async function insertAppointment(transaction, slotId, patientUserId, channel, reason, userId, fromId) {
    const r = await new sql.Request(transaction)
        .input('slot', sql.Int, slotId)
        .input('patient', sql.Int, patientUserId)
        .input('channel', sql.VarChar(10), channel)
        .input('reason', sql.NVarChar(500), reason || null)
        .input('user', sql.Int, userId)
        .input('from', sql.Int, fromId)
        .query(`INSERT INTO Appointment (SlotId, PatientUserId, StatusId, Channel, Reason, CreatedByUserId, RescheduledFromId)
                OUTPUT INSERTED.AppointmentId
                VALUES (@slot, @patient, 1, @channel, @reason, @user, @from)`);
    const appointmentId = r.recordset[0].AppointmentId;

    await new sql.Request(transaction)
        .input('id', sql.Int, appointmentId)
        .input('user', sql.Int, userId)
        .query(`INSERT INTO AppointmentStatusHistory (AppointmentId, StatusId, ChangedByUserId, Comment)
                VALUES (@id, 1, @user, N'Запис створено')`);
    return appointmentId;
}

// Тригер trg_StatusHistory_SyncAppointment автоматично оновлює StatusId в Appointment
async function changeStatus(appointmentId, statusId, userId, comment) {
    const pool = await getPool();
    await pool.request()
        .input('id', sql.Int, appointmentId)
        .input('st', sql.TinyInt, statusId)
        .input('user', sql.Int, userId)
        .input('comment', sql.NVarChar(300), comment || null)
        .query(`INSERT INTO AppointmentStatusHistory (AppointmentId, StatusId, ChangedByUserId, Comment)
                VALUES (@id, @st, @user, @comment)`);
}

async function reschedule(oldId, newSlotId, userId) {
    const pool = await getPool();
    const old = await getById(oldId);

    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        await new sql.Request(transaction)
            .input('id', sql.Int, oldId)
            .input('user', sql.Int, userId)
            .query(`INSERT INTO AppointmentStatusHistory (AppointmentId, StatusId, ChangedByUserId, Comment)
                    VALUES (@id, 7, @user, N'Запис перенесено на інший час')`);

        const newId = await insertAppointment(transaction, newSlotId, old.PatientUserId, old.Channel, old.Reason, userId, oldId);
        await transaction.commit();
        return newId;
    } catch (err) {
        try { await transaction.rollback(); } catch (e) { }
        throw err;
    }
}

async function getById(id) {
    const pool = await getPool();
    const result = await pool.request()
        .input('id', sql.Int, id)
        .query(`SELECT a.AppointmentId, a.PatientUserId, a.StatusId, a.Channel, a.Reason, a.SlotId,
                       st.Name AS StatusName,
                       CONVERT(varchar(10), s.WorkDate, 23) AS WorkDate,
                       CONVERT(varchar(5), ts.StartTime, 108) AS StartTime,
                       s.DoctorId, e.HospitalId,
                       du.LastName + ' ' + du.FirstName AS DoctorName, sp.Name AS Specialty,
                       h.Name AS HospitalName, doc.Cabinet,
                       pu.LastName + ' ' + pu.FirstName AS PatientName, pu.Phone, pu.Email
                FROM Appointment a
                JOIN DcAppointmentStatus st ON st.StatusId = a.StatusId
                JOIN TimeSlot ts ON ts.SlotId = a.SlotId
                JOIN DoctorSchedule s ON s.ScheduleId = ts.ScheduleId
                JOIN DcDoctor doc ON doc.DoctorId = s.DoctorId
                JOIN DcEmployee e ON e.EmployeeId = doc.EmployeeId
                JOIN DcSpecialty sp ON sp.SpecialtyId = doc.SpecialtyId
                JOIN DcUser du ON du.UserId = e.UserId
                JOIN DcHospital h ON h.HospitalId = e.HospitalId
                JOIN DcUser pu ON pu.UserId = a.PatientUserId
                WHERE a.AppointmentId = @id`);
    return result.recordset[0];
}

async function getHistory(id) {
    const pool = await getPool();
    const result = await pool.request()
        .input('id', sql.Int, id)
        .query(`SELECT st.Name AS StatusName, h.Comment,
                       FORMAT(h.ChangedAt, 'dd.MM.yyyy HH:mm') AS ChangedAt, u.LastName + ' ' + u.FirstName AS ChangedBy
                FROM AppointmentStatusHistory h
                JOIN DcAppointmentStatus st ON st.StatusId = h.StatusId
                LEFT JOIN DcUser u ON u.UserId = h.ChangedByUserId
                WHERE h.AppointmentId = @id
                ORDER BY h.ChangedAt, h.HistoryId`);
    return result.recordset;
}

async function getByPatient(patientUserId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('p', sql.Int, patientUserId)
        .query(`SELECT a.AppointmentId, a.StatusId, st.Name AS StatusName, a.Channel,
                       CONVERT(varchar(10), s.WorkDate, 23) AS WorkDate,
                       CONVERT(varchar(5), ts.StartTime, 108) AS StartTime,
                       du.LastName + ' ' + du.FirstName AS DoctorName, sp.Name AS Specialty,
                       h.Name AS HospitalName, doc.Cabinet,
                       CASE WHEN s.WorkDate > CAST(GETDATE() AS DATE)
                              OR (s.WorkDate = CAST(GETDATE() AS DATE) AND ts.StartTime > CAST(GETDATE() AS TIME))
                            THEN 1 ELSE 0 END AS IsFuture,
                       CONVERT(varchar(10), ps.WorkDate, 23) AS MovedFromDate,
                       CONVERT(varchar(5), pts.StartTime, 108) AS MovedFromTime
                FROM Appointment a
                JOIN DcAppointmentStatus st ON st.StatusId = a.StatusId
                JOIN TimeSlot ts ON ts.SlotId = a.SlotId
                JOIN DoctorSchedule s ON s.ScheduleId = ts.ScheduleId
                JOIN DcDoctor doc ON doc.DoctorId = s.DoctorId
                JOIN DcEmployee e ON e.EmployeeId = doc.EmployeeId
                JOIN DcSpecialty sp ON sp.SpecialtyId = doc.SpecialtyId
                JOIN DcUser du ON du.UserId = e.UserId
                JOIN DcHospital h ON h.HospitalId = e.HospitalId
                LEFT JOIN Appointment pa ON pa.AppointmentId = a.RescheduledFromId
                LEFT JOIN TimeSlot pts ON pts.SlotId = pa.SlotId
                LEFT JOIN DoctorSchedule ps ON ps.ScheduleId = pts.ScheduleId
                WHERE a.PatientUserId = @p AND a.StatusId <> 7
                ORDER BY s.WorkDate DESC, ts.StartTime DESC`);
    return result.recordset;
}

async function getByHospitalDate(hospitalId, date) {
    const pool = await getPool();
    const result = await pool.request()
        .input('h', sql.Int, hospitalId)
        .input('d', sql.VarChar(10), date)
        .query(`SELECT a.AppointmentId, a.StatusId, st.Name AS StatusName, a.Channel,
                       CONVERT(varchar(5), ts.StartTime, 108) AS StartTime,
                       du.LastName + ' ' + du.FirstName AS DoctorName, doc.Cabinet,
                       pu.UserId AS PatientUserId, pu.LastName + ' ' + pu.FirstName AS PatientName, p.CardNumber, pu.Phone
                FROM Appointment a
                JOIN DcAppointmentStatus st ON st.StatusId = a.StatusId
                JOIN TimeSlot ts ON ts.SlotId = a.SlotId
                JOIN DoctorSchedule s ON s.ScheduleId = ts.ScheduleId
                JOIN DcDoctor doc ON doc.DoctorId = s.DoctorId
                JOIN DcEmployee e ON e.EmployeeId = doc.EmployeeId
                JOIN DcUser du ON du.UserId = e.UserId
                JOIN DcPatient p ON p.UserId = a.PatientUserId
                JOIN DcUser pu ON pu.UserId = p.UserId
                WHERE e.HospitalId = @h AND s.WorkDate = @d AND a.StatusId <> 7
                ORDER BY ts.StartTime, du.LastName`);
    return result.recordset;
}

async function getDoctorDay(doctorId, date) {
    const pool = await getPool();
    const result = await pool.request()
        .input('doc', sql.Int, doctorId)
        .input('d', sql.VarChar(10), date)
        .query(`SELECT ts.SlotId, ts.IsBlocked,
                       CONVERT(varchar(5), ts.StartTime, 108) AS StartTime,
                       CONVERT(varchar(5), ts.EndTime, 108) AS EndTime,
                       a.AppointmentId, a.StatusId, st.Name AS StatusName, a.Reason,
                       pu.UserId AS PatientUserId, pu.LastName + ' ' + pu.FirstName + ISNULL(' ' + pu.MiddleName, '') AS PatientName,
                       p.CardNumber, CONVERT(varchar(10), pu.BirthDate, 104) AS BirthDate
                FROM DoctorSchedule s
                JOIN TimeSlot ts ON ts.ScheduleId = s.ScheduleId
                LEFT JOIN Appointment a ON a.SlotId = ts.SlotId AND a.StatusId IN (1, 2, 3, 4)
                LEFT JOIN DcAppointmentStatus st ON st.StatusId = a.StatusId
                LEFT JOIN DcPatient p ON p.UserId = a.PatientUserId
                LEFT JOIN DcUser pu ON pu.UserId = p.UserId
                WHERE s.DoctorId = @doc AND s.WorkDate = @d AND s.IsCancelled = 0
                ORDER BY ts.StartTime`);
    return result.recordset;
}

async function countNoShows(patientUserId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('p', sql.Int, patientUserId)
        .query(`SELECT COUNT(*) AS cnt
                FROM Appointment a
                JOIN TimeSlot ts ON ts.SlotId = a.SlotId
                JOIN DoctorSchedule s ON s.ScheduleId = ts.ScheduleId
                WHERE a.PatientUserId = @p AND a.StatusId = 8
                  AND s.WorkDate >= DATEADD(DAY, -90, CAST(GETDATE() AS DATE))`);
    return result.recordset[0].cnt;
}

module.exports = {
    STATUS, countNoShows, create, changeStatus, reschedule, getById, getHistory,
    getByPatient, getByHospitalDate, getDoctorDay
};
