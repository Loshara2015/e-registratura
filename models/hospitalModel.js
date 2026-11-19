const { sql, getPool } = require('../config/db');

async function getHospitals() {
    const pool = await getPool();
    const result = await pool.request().query(`
        SELECT h.HospitalId, h.Name, h.Edrpou, h.Address, h.Phone, h.Email,
               CONVERT(varchar(5), h.WorkStart, 108) AS WorkStart,
               CONVERT(varchar(5), h.WorkEnd, 108) AS WorkEnd,
               (SELECT COUNT(*) FROM DcDepartment d WHERE d.HospitalId = h.HospitalId) AS DeptCount
        FROM DcHospital h
        WHERE h.IsActive = 1
        ORDER BY h.Name`);
    return result.recordset;
}

async function addHospital(data) {
    const pool = await getPool();
    await pool.request()
        .input('name', sql.NVarChar(200), data.name)
        .input('edrpou', sql.Char(8), data.edrpou)
        .input('address', sql.NVarChar(300), data.address)
        .input('phone', sql.VarChar(20), data.phone || null)
        .input('ws', sql.VarChar(5), data.workStart)
        .input('we', sql.VarChar(5), data.workEnd)
        .query(`INSERT INTO DcHospital (Name, Edrpou, Address, Phone, WorkStart, WorkEnd)
                VALUES (@name, @edrpou, @address, @phone, @ws, @we)`);
}

async function getDepartments(hospitalId) {
    const pool = await getPool();
    const request = pool.request();
    let where = '';
    if (hospitalId) {
        request.input('h', sql.Int, hospitalId);
        where = 'WHERE d.HospitalId = @h';
    }
    const result = await request.query(`
        SELECT d.DepartmentId, d.HospitalId, d.Name, d.Location, d.Phone, h.Name AS HospitalName
        FROM DcDepartment d
        JOIN DcHospital h ON h.HospitalId = d.HospitalId
        ${where}
        ORDER BY h.Name, d.Name`);
    return result.recordset;
}

async function addDepartment(data) {
    const pool = await getPool();
    await pool.request()
        .input('h', sql.Int, data.hospitalId)
        .input('name', sql.NVarChar(150), data.name)
        .input('loc', sql.NVarChar(100), data.location || null)
        .input('phone', sql.VarChar(20), data.phone || null)
        .query(`INSERT INTO DcDepartment (HospitalId, Name, Location, Phone) VALUES (@h, @name, @loc, @phone)`);
}

async function getSpecialties() {
    const pool = await getPool();
    const result = await pool.request().query('SELECT SpecialtyId, Name FROM DcSpecialty ORDER BY Name');
    return result.recordset;
}

async function getDoctors(hospitalId) {
    const pool = await getPool();
    const request = pool.request();
    let where = 'WHERE e.IsActive = 1';
    if (hospitalId) {
        request.input('h', sql.Int, hospitalId);
        where += ' AND e.HospitalId = @h';
    }
    const result = await request.query(`
        SELECT doc.DoctorId, doc.Cabinet, doc.SlotDurationMin, doc.SpecialtyId,
               u.LastName + ' ' + u.FirstName + ISNULL(' ' + u.MiddleName, '') AS FullName,
               s.Name AS Specialty, d.Name AS Department, e.HospitalId
        FROM DcDoctor doc
        JOIN DcEmployee e ON e.EmployeeId = doc.EmployeeId
        JOIN DcUser u ON u.UserId = e.UserId
        JOIN DcSpecialty s ON s.SpecialtyId = doc.SpecialtyId
        LEFT JOIN DcDepartment d ON d.DepartmentId = e.DepartmentId
        ${where}
        ORDER BY u.LastName`);
    return result.recordset;
}

module.exports = { getHospitals, addHospital, getDepartments, addDepartment, getSpecialties, getDoctors };
