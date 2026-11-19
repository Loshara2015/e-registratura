const { sql, getPool } = require('../config/db');

async function findFreeSlots(filter) {
    const pool = await getPool();
    const request = pool.request();
    let where = 'WHERE 1 = 1';

    if (filter.hospitalId) {
        request.input('h', sql.Int, filter.hospitalId);
        where += ' AND HospitalId = @h';
    }
    if (filter.specialty) {
        request.input('s', sql.NVarChar(150), filter.specialty);
        where += ' AND SpecialtyName = @s';
    }
    if (filter.doctorId) {
        request.input('doc', sql.Int, filter.doctorId);
        where += ' AND DoctorId = @doc';
    }
    if (filter.date) {
        request.input('d', sql.VarChar(10), filter.date);
        where += ' AND WorkDate = @d';
    }

    const result = await request.query(`
        SELECT TOP 100 SlotId, HospitalName, DepartmentName, DoctorId, DoctorFullName, SpecialtyName, Cabinet,
               CONVERT(varchar(10), WorkDate, 23) AS WorkDate,
               CONVERT(varchar(5), StartTime, 108) AS StartTime,
               CONVERT(varchar(5), EndTime, 108) AS EndTime
        FROM vFreeSlots
        ${where}
        ORDER BY WorkDate, StartTime, DoctorFullName`);
    return result.recordset;
}

async function getSlot(slotId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('id', sql.Int, slotId)
        .query(`SELECT * ,
                    CONVERT(varchar(10), WorkDate, 23) AS WorkDateStr,
                    CONVERT(varchar(5), StartTime, 108) AS StartStr,
                    CONVERT(varchar(5), EndTime, 108) AS EndStr
                FROM vFreeSlots WHERE SlotId = @id`);
    return result.recordset[0];
}

async function createSchedule(doctorId, workDate, startTime, endTime, note) {
    const pool = await getPool();

    const r = await pool.request()
        .input('doc', sql.Int, doctorId)
        .query('SELECT SlotDurationMin FROM DcDoctor WHERE DoctorId = @doc');
    const duration = r.recordset[0].SlotDurationMin;

    const check = await pool.request()
        .input('doc', sql.Int, doctorId)
        .input('d', sql.VarChar(10), workDate)
        .input('st', sql.VarChar(5), startTime)
        .input('en', sql.VarChar(5), endTime)
        .query(`SELECT COUNT(*) AS cnt FROM DoctorSchedule
                WHERE DoctorId = @doc AND WorkDate = @d AND IsCancelled = 0
                  AND StartTime < @en AND EndTime > @st`);
    if (check.recordset[0].cnt > 0) {
        throw new Error('У лікаря вже є зміна в цей час');
    }

    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const ins = await new sql.Request(transaction)
            .input('doc', sql.Int, doctorId)
            .input('d', sql.VarChar(10), workDate)
            .input('st', sql.VarChar(5), startTime)
            .input('en', sql.VarChar(5), endTime)
            .input('note', sql.NVarChar(300), note || null)
            .query(`INSERT INTO DoctorSchedule (DoctorId, WorkDate, StartTime, EndTime, Note)
                    OUTPUT INSERTED.ScheduleId
                    VALUES (@doc, @d, @st, @en, @note)`);
        const scheduleId = ins.recordset[0].ScheduleId;

        let start = toMinutes(startTime);
        const end = toMinutes(endTime);
        let count = 0;
        while (start + duration <= end) {
            await new sql.Request(transaction)
                .input('sch', sql.Int, scheduleId)
                .input('st', sql.VarChar(5), toTime(start))
                .input('en', sql.VarChar(5), toTime(start + duration))
                .query('INSERT INTO TimeSlot (ScheduleId, StartTime, EndTime) VALUES (@sch, @st, @en)');
            start += duration;
            count++;
        }

        await transaction.commit();
        return count;
    } catch (err) {
        try { await transaction.rollback(); } catch (e) { }
        throw err;
    }
}

function toMinutes(t) {
    const p = t.split(':');
    return parseInt(p[0]) * 60 + parseInt(p[1]);
}

function toTime(min) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

async function getSchedules(hospitalId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('h', sql.Int, hospitalId)
        .query(`SELECT s.ScheduleId, s.IsCancelled, s.Note, s.DoctorId, doc.SpecialtyId,
                       CONVERT(varchar(10), s.WorkDate, 23) AS WorkDate,
                       CONVERT(varchar(5), s.StartTime, 108) AS StartTime,
                       CONVERT(varchar(5), s.EndTime, 108) AS EndTime,
                       u.LastName + ' ' + u.FirstName AS DoctorName,
                       (SELECT COUNT(*) FROM TimeSlot t WHERE t.ScheduleId = s.ScheduleId) AS SlotsCount,
                       (SELECT COUNT(*) FROM TimeSlot t
                          JOIN Appointment a ON a.SlotId = t.SlotId AND a.StatusId IN (1,2,3,4)
                         WHERE t.ScheduleId = s.ScheduleId) AS BookedCount
                FROM DoctorSchedule s
                JOIN DcDoctor doc ON doc.DoctorId = s.DoctorId
                JOIN DcEmployee e ON e.EmployeeId = doc.EmployeeId
                JOIN DcUser u ON u.UserId = e.UserId
                WHERE e.HospitalId = @h AND s.WorkDate >= CAST(GETDATE() AS DATE)
                ORDER BY s.WorkDate, s.StartTime`);
    return result.recordset;
}

async function getScheduleHospital(scheduleId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('id', sql.Int, scheduleId)
        .query(`SELECT e.HospitalId, s.DoctorId, doc.SpecialtyId,
                       CONVERT(varchar(10), s.WorkDate, 23) AS WorkDate,
                       CONVERT(varchar(5), s.StartTime, 108) AS StartTime,
                       CONVERT(varchar(5), s.EndTime, 108) AS EndTime,
                   (SELECT COUNT(*) FROM TimeSlot t
                      JOIN Appointment a ON a.SlotId = t.SlotId AND a.StatusId IN (1,2,3,4)
                     WHERE t.ScheduleId = s.ScheduleId) AS BookedCount
                FROM DoctorSchedule s
                JOIN DcDoctor doc ON doc.DoctorId = s.DoctorId
                JOIN DcEmployee e ON e.EmployeeId = doc.EmployeeId
                WHERE s.ScheduleId = @id`);
    return result.recordset[0];
}

async function cancelSchedule(scheduleId) {
    const pool = await getPool();
    await pool.request()
        .input('id', sql.Int, scheduleId)
        .query('UPDATE DoctorSchedule SET IsCancelled = 1, SysUpdatedAt = SYSDATETIME() WHERE ScheduleId = @id');
}

async function replaceDoctor(scheduleId, newDoctorId) {
    const pool = await getPool();
    const info = await getScheduleHospital(scheduleId);

    const check = await pool.request()
        .input('doc', sql.Int, newDoctorId)
        .input('d', sql.VarChar(10), info.WorkDate)
        .input('st', sql.VarChar(5), info.StartTime)
        .input('en', sql.VarChar(5), info.EndTime)
        .query(`SELECT COUNT(*) AS cnt FROM DoctorSchedule
                WHERE DoctorId = @doc AND WorkDate = @d AND IsCancelled = 0
                  AND StartTime < @en AND EndTime > @st`);
    if (check.recordset[0].cnt > 0) {
        throw new Error('У цього лікаря вже є своя зміна в цей час');
    }

    await pool.request()
        .input('id', sql.Int, scheduleId)
        .input('doc', sql.Int, newDoctorId)
        .query('UPDATE DoctorSchedule SET DoctorId = @doc, SysUpdatedAt = SYSDATETIME() WHERE ScheduleId = @id');
}

async function getSchedulePatients(scheduleId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('id', sql.Int, scheduleId)
        .query(`SELECT u.Phone, u.Email, CONVERT(varchar(5), ts.StartTime, 108) AS StartTime
                FROM TimeSlot ts
                JOIN Appointment a ON a.SlotId = ts.SlotId AND a.StatusId = 1
                JOIN DcUser u ON u.UserId = a.PatientUserId
                WHERE ts.ScheduleId = @id`);
    return result.recordset;
}

module.exports = {
    replaceDoctor, getSchedulePatients,
    findFreeSlots, getSlot, createSchedule, getSchedules, getScheduleHospital, cancelSchedule
};
