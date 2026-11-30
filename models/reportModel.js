const { sql, getPool } = require('../config/db');

async function getDoctorLoad(hospitalId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('h', sql.Int, hospitalId)
        .query(`SELECT v.DoctorName, v.SlotsTotal, v.SlotsBooked, v.PatientsWaiting,
                       v.PatientsInProgress, v.PatientsServed, v.LoadPercent, d.Name AS Department
                FROM vDoctorLoadToday v
                LEFT JOIN DcDepartment d ON d.DepartmentId = v.DepartmentId
                WHERE v.HospitalId = @h
                ORDER BY v.LoadPercent DESC`);
    return result.recordset;
}

async function getDepartmentLoad(hospitalId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('h', sql.Int, hospitalId)
        .query(`SELECT d.Name AS Department, COUNT(*) AS Doctors,
                       SUM(v.SlotsTotal) AS SlotsTotal, SUM(v.SlotsBooked) AS SlotsBooked,
                       SUM(v.PatientsWaiting) AS PatientsWaiting, SUM(v.PatientsServed) AS PatientsServed,
                       CAST(100.0 * SUM(v.SlotsBooked) / NULLIF(SUM(v.SlotsTotal), 0) AS DECIMAL(5,1)) AS LoadPercent
                FROM vDoctorLoadToday v
                JOIN DcDepartment d ON d.DepartmentId = v.DepartmentId
                WHERE v.HospitalId = @h
                GROUP BY d.Name
                ORDER BY d.Name`);
    return result.recordset;
}

async function captureSnapshot() {
    const pool = await getPool();
    await pool.request().execute('usp_CaptureDepartmentLoad');
}

async function getSnapshots(hospitalId) {
    const pool = await getPool();
    const result = await pool.request()
        .input('h', sql.Int, hospitalId)
        .query(`SELECT TOP 30 FORMAT(s.CapturedAt, 'dd.MM.yyyy HH:mm') AS CapturedAt, d.Name AS Department,
                       s.DoctorsOnDuty, s.SlotsTotal, s.SlotsBooked, s.PatientsWaiting, s.PatientsServed,
                       s.CancelledCount, s.NoShowCount, s.AvgWaitMin
                FROM DepartmentLoadSnapshot s
                JOIN DcDepartment d ON d.DepartmentId = s.DepartmentId
                WHERE d.HospitalId = @h
                ORDER BY s.CapturedAt DESC, d.Name`);
    return result.recordset;
}

async function reportByStatus(hospitalId, from, to) {
    const pool = await getPool();
    const result = await pool.request()
        .input('h', sql.Int, hospitalId)
        .input('from', sql.VarChar(10), from)
        .input('to', sql.VarChar(10), to)
        .query(`SELECT st.Name AS StatusName, COUNT(a.AppointmentId) AS Cnt
                FROM DcAppointmentStatus st
                LEFT JOIN (
                    SELECT a.AppointmentId, a.StatusId
                    FROM Appointment a
                    JOIN TimeSlot ts ON ts.SlotId = a.SlotId
                    JOIN DoctorSchedule s ON s.ScheduleId = ts.ScheduleId
                    JOIN DcDoctor doc ON doc.DoctorId = s.DoctorId
                    JOIN DcEmployee e ON e.EmployeeId = doc.EmployeeId
                    WHERE e.HospitalId = @h AND s.WorkDate BETWEEN @from AND @to
                ) a ON a.StatusId = st.StatusId
                GROUP BY st.StatusId, st.Name
                ORDER BY st.StatusId`);
    return result.recordset;
}

async function reportByDoctor(hospitalId, from, to) {
    const pool = await getPool();
    const result = await pool.request()
        .input('h', sql.Int, hospitalId)
        .input('from', sql.VarChar(10), from)
        .input('to', sql.VarChar(10), to)
        .query(`SELECT u.LastName + ' ' + u.FirstName AS DoctorName, sp.Name AS Specialty,
                       COUNT(a.AppointmentId) AS Total,
                       SUM(CASE WHEN a.StatusId = 4 THEN 1 ELSE 0 END) AS Served,
                       SUM(CASE WHEN a.StatusId IN (5, 6) THEN 1 ELSE 0 END) AS Cancelled,
                       SUM(CASE WHEN a.StatusId = 8 THEN 1 ELSE 0 END) AS NoShow,
                       SUM(CASE WHEN a.Channel = 'ONLINE' THEN 1 ELSE 0 END) AS Online
                FROM Appointment a
                JOIN TimeSlot ts ON ts.SlotId = a.SlotId
                JOIN DoctorSchedule s ON s.ScheduleId = ts.ScheduleId
                JOIN DcDoctor doc ON doc.DoctorId = s.DoctorId
                JOIN DcEmployee e ON e.EmployeeId = doc.EmployeeId
                JOIN DcUser u ON u.UserId = e.UserId
                JOIN DcSpecialty sp ON sp.SpecialtyId = doc.SpecialtyId
                WHERE e.HospitalId = @h AND s.WorkDate BETWEEN @from AND @to AND a.StatusId <> 7
                GROUP BY u.UserId, u.LastName, u.FirstName, sp.Name
                ORDER BY Total DESC`);
    return result.recordset;
}

async function avgWait(hospitalId, from, to) {
    const pool = await getPool();
    const result = await pool.request()
        .input('h', sql.Int, hospitalId)
        .input('from', sql.VarChar(10), from)
        .input('to', sql.VarChar(10), to)
        .query(`SELECT CAST(AVG(CAST(w.WaitMin AS DECIMAL(9,1))) AS DECIMAL(6,1)) AS AvgWait
                FROM Appointment a
                JOIN TimeSlot ts ON ts.SlotId = a.SlotId
                JOIN DoctorSchedule s ON s.ScheduleId = ts.ScheduleId
                JOIN DcDoctor doc ON doc.DoctorId = s.DoctorId
                JOIN DcEmployee e ON e.EmployeeId = doc.EmployeeId
                CROSS APPLY (SELECT DATEDIFF(MINUTE,
                                    MAX(CASE WHEN h.StatusId = 2 THEN h.ChangedAt END),
                                    MAX(CASE WHEN h.StatusId = 3 THEN h.ChangedAt END)) AS WaitMin
                             FROM AppointmentStatusHistory h
                             WHERE h.AppointmentId = a.AppointmentId) w
                WHERE e.HospitalId = @h AND s.WorkDate BETWEEN @from AND @to AND w.WaitMin IS NOT NULL`);
    return result.recordset[0].AvgWait;
}

async function getAuditLog() {
    const pool = await getPool();
    const result = await pool.request().query(`
        SELECT TOP 100 FORMAT(l.EventTime, 'dd.MM.yyyy HH:mm:ss') AS EventTime, l.Action, l.EntityName,
               l.EntityId, l.NewValue, l.IpAddress, u.LastName + ' ' + u.FirstName AS UserName
        FROM AuditLog l
        LEFT JOIN DcUser u ON u.UserId = l.UserId
        ORDER BY l.LogId DESC`);
    return result.recordset;
}

module.exports = {
    getDoctorLoad, getDepartmentLoad, captureSnapshot, getSnapshots,
    reportByStatus, reportByDoctor, avgWait, getAuditLog
};
