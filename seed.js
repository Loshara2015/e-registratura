// Заповнення БД тестовими даними (пароль за замовчуванням: 12345678)
const bcrypt = require('bcryptjs');
const { sql, getPool } = require('./config/db');
const scheduleModel = require('./models/scheduleModel');

function addDays(n) {
    const d = new Date();
    d.setDate(d.getDate() + n);
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return { str: d.getFullYear() + '-' + m + '-' + day, weekDay: d.getDay() };
}

async function q(pool, text, params) {
    const r = pool.request();
    for (const key in params) {
        r.input(key, params[key]);
    }
    return (await r.query(text)).recordset;
}

async function seed() {
    const pool = await getPool();

    const exists = await q(pool, 'SELECT COUNT(*) AS cnt FROM DcHospital', {});
    if (exists[0].cnt > 0) {
        console.log('В базі вже є дані, seed не потрібен');
        process.exit(0);
    }

    const hash = await bcrypt.hash('12345678', 10);
    const role = {};
    (await q(pool, 'SELECT RoleId, Code FROM DcRole', {})).forEach(r => role[r.Code] = r.RoleId);
    const spec = {};
    (await q(pool, 'SELECT SpecialtyId, Name FROM DcSpecialty', {})).forEach(s => spec[s.Name] = s.SpecialtyId);

    // Лікарні
    const h1 = (await q(pool, `INSERT INTO DcHospital (Name, Edrpou, Address, Phone, Email, WorkStart, WorkEnd)
        OUTPUT INSERTED.HospitalId
        VALUES (N'Міська клінічна лікарня №3', '01994123', N'м. Київ, вул. Ушинського, 12', '+380442110033', 'mkl3@kyiv.ua', '08:00', '19:00')`, {}))[0].HospitalId;
    const h2 = (await q(pool, `INSERT INTO DcHospital (Name, Edrpou, Address, Phone, Email, WorkStart, WorkEnd)
        OUTPUT INSERTED.HospitalId
        VALUES (N'Консультативно-діагностичний центр Дарницького району', '05415210', N'м. Київ, просп. Бажана, 7', '+380445640021', 'kdc.darn@kyiv.ua', '08:00', '18:00')`, {}))[0].HospitalId;

    // Відділення
    async function dept(hospitalId, name, loc) {
        return (await q(pool, `INSERT INTO DcDepartment (HospitalId, Name, Location) OUTPUT INSERTED.DepartmentId
            VALUES (@h, @n, @l)`, { h: hospitalId, n: name, l: loc }))[0].DepartmentId;
    }
    const d1 = await dept(h1, 'Терапевтичне відділення', 'корпус 1, 2 поверх');
    const d2 = await dept(h1, 'Хірургічне відділення', 'корпус 2, 1 поверх');
    const d3 = await dept(h1, 'Неврологічне відділення', 'корпус 1, 3 поверх');
    const d4 = await dept(h2, 'Поліклінічне відділення', '1 поверх');
    const d5 = await dept(h2, 'Педіатричне відділення', '2 поверх');

    // Користувачі та ролі
    async function person(p, withLogin) {
        return (await q(pool, `INSERT INTO DcUser (LastName, FirstName, MiddleName, BirthDate, Gender, Rnokpp, Phone, Email, Address, PasswordHash)
            OUTPUT INSERTED.UserId
            VALUES (@l, @f, @m, @b, @g, @r, @ph, @e, N'м. Київ', @hash)`,
            { l: p.last, f: p.first, m: p.middle, b: p.birth, g: p.gender, r: p.rnokpp, ph: p.phone, e: p.email,
              hash: withLogin ? hash : null }))[0].UserId;
    }
    async function giveRole(userId, roleCode) {
        await q(pool, 'INSERT INTO RtUserRole (UserId, RoleId) VALUES (@u, @r)', { u: userId, r: role[roleCode] });
    }
    async function employee(userId, hospitalId, deptId, position) {
        return (await q(pool, `INSERT INTO DcEmployee (UserId, HospitalId, DepartmentId, Position, HireDate)
            OUTPUT INSERTED.EmployeeId VALUES (@u, @h, @d, @p, '2020-09-01')`,
            { u: userId, h: hospitalId, d: deptId, p: position }))[0].EmployeeId;
    }
    let cardNo = 1;
    async function patientCard(userId) {
        await q(pool, 'INSERT INTO DcPatient (UserId, CardNumber, ConsentAt) VALUES (@u, @c, SYSDATETIME())',
            { u: userId, c: 'EC' + String(cardNo++).padStart(6, '0') });
        await giveRole(userId, 'PATIENT');
    }

    let u = await person({ last: 'Олійник', first: 'Сергій', middle: 'Вікторович', birth: '1988-02-14', gender: 'M', rnokpp: '3215400111', phone: '+380500000001', email: 'admin@ereg.ua' }, true);
    await giveRole(u, 'SYSTEM_ADMIN');

    u = await person({ last: 'Коваленко', first: 'Ірина', middle: 'Петрівна', birth: '1970-06-03', gender: 'F', rnokpp: '2565400222', phone: '+380500000002', email: 'director1@ereg.ua' }, true);
    await giveRole(u, 'HOSPITAL_ADMIN');
    await employee(u, h1, null, 'Заступник головного лікаря');
    u = await person({ last: 'Гнатюк', first: 'Олег', middle: 'Васильович', birth: '1966-10-21', gender: 'M', rnokpp: '2429100333', phone: '+380500000003', email: 'director2@ereg.ua' }, true);
    await giveRole(u, 'HOSPITAL_ADMIN');
    await employee(u, h2, null, 'Головний лікар');

    u = await person({ last: 'Савчук', first: 'Наталія', middle: 'Іванівна', birth: '1992-03-09', gender: 'F', rnokpp: '3373500444', phone: '+380500000004', email: 'reg1@ereg.ua' }, true);
    await giveRole(u, 'REGISTRAR');
    await employee(u, h1, null, 'Медичний реєстратор');
    u = await person({ last: 'Бойко', first: 'Тетяна', middle: 'Миколаївна', birth: '1995-12-30', gender: 'F', rnokpp: null, phone: '+380500000005', email: 'reg2@ereg.ua' }, true);
    await giveRole(u, 'REGISTRAR');
    await employee(u, h2, null, 'Медичний реєстратор');

    const doctorsData = [
        ['doc1@ereg.ua', h1, d1, 'Мельничук', 'Андрій', 'Олегович', 'Терапевт', '205', 20, 'ранок', '1980-05-17'],
        ['doc2@ereg.ua', h1, d1, 'Литвин', 'Оксана', 'Сергіївна', 'Кардіолог', '207', 30, 'обід', '1976-08-02'],
        ['doc3@ereg.ua', h1, d2, 'Ткачук', 'Віктор', 'Іванович', 'Хірург', '112', 20, 'ранок', '1969-01-25'],
        ['doc4@ereg.ua', h1, d3, 'Романенко', 'Світлана', 'Андріївна', 'Невролог', '310', 30, 'обід', '1984-11-11'],
        ['doc5@ereg.ua', h2, d4, 'Поліщук', 'Марина', 'Володимирівна', 'Сімейний лікар', '14', 15, 'ранок', '1990-04-28'],
        ['doc6@ereg.ua', h2, d5, 'Кравець', 'Дмитро', 'Олександрович', 'Педіатр', '21', 20, 'обід', '1987-09-19'],
        ['doc7@ereg.ua', h1, d1, 'Бондар', 'Юрій', 'Петрович', 'Терапевт', '206', 20, 'обід', '1979-07-07']
    ];
    const doctorIds = [];
    const doctorUserIds = [];
    for (let i = 0; i < doctorsData.length; i++) {
        const d = doctorsData[i];
        const userId = await person({ last: d[3], first: d[4], middle: d[5], birth: d[10], gender: null, rnokpp: null,
            phone: '+38050000001' + i, email: d[0] }, true);
        await giveRole(userId, 'DOCTOR');
        const empId = await employee(userId, d[1], d[2], 'Лікар-' + d[6].toLowerCase());
        // На DcDoctor є тригер, тому використовуємо SCOPE_IDENTITY() замість OUTPUT
        const docId = (await q(pool, `INSERT INTO DcDoctor (EmployeeId, SpecialtyId, Cabinet, SlotDurationMin, Category)
            VALUES (@e, @s, @c, @dur, N'Перша');
            SELECT CAST(SCOPE_IDENTITY() AS INT) AS DoctorId`,
            { e: empId, s: spec[d[6]], c: d[7], dur: d[8] }))[0].DoctorId;
        doctorIds.push(docId);
        doctorUserIds.push(userId);
    }

    // Пацієнти
    const patientsData = [
        { email: 'patient1@gmail.com', last: 'Шевчук', first: 'Олена', middle: 'Михайлівна', birth: '1985-04-12', gender: 'F', rnokpp: '3115200555', phone: '+380671234501' },
        { email: 'patient2@gmail.com', last: 'Іваненко', first: 'Петро', middle: 'Сергійович', birth: '1972-11-03', gender: 'M', rnokpp: '2669800666', phone: '+380671234502' },
        { email: 'patient3@gmail.com', last: 'Данилюк', first: 'Марія', middle: 'Олегівна', birth: '1999-07-25', gender: 'F', rnokpp: null, phone: '+380671234503' },
        { email: null, last: 'Остапенко', first: 'Григорій', middle: 'Іванович', birth: '1950-01-30', gender: 'M', rnokpp: '1830000777', phone: '+380671234504' },
        { email: null, last: 'Захарченко', first: 'Ганна', middle: 'Петрівна', birth: '1961-09-14', gender: 'F', rnokpp: null, phone: '+380671234505' }
    ];
    const patientIds = [];
    for (const p of patientsData) {
        const userId = await person(p, p.email !== null);
        await patientCard(userId);
        patientIds.push(userId);
    }

    // Додаткова роль пацієнта для лікаря Мельничука
    await patientCard(doctorUserIds[0]);

    // Розклад: -5..+10 днів без неділі
    for (let n = -5; n <= 10; n++) {
        const day = addDays(n);
        if (day.weekDay === 0) continue;
        for (let i = 0; i < doctorIds.length; i++) {
            if (doctorsData[i][9] === 'ранок') {
                await scheduleModel.createSchedule(doctorIds[i], day.str, '08:00', '12:00', null);
            } else {
                await scheduleModel.createSchedule(doctorIds[i], day.str, '13:00', '17:00', null);
            }
        }
    }

    // Тестові записи для звітів і моніторингу
    const regUser = (await q(pool, "SELECT UserId FROM DcUser WHERE Email = 'reg1@ereg.ua'", {}))[0].UserId;

    async function makeAppointment(doctorId, date, slotIndex, patientId, statuses, channel) {
        const slots = await q(pool, `SELECT ts.SlotId, CONVERT(varchar(5), ts.StartTime, 108) AS StartTime
            FROM TimeSlot ts JOIN DoctorSchedule s ON s.ScheduleId = ts.ScheduleId
            WHERE s.DoctorId = @doc AND s.WorkDate = @d ORDER BY ts.StartTime`, { doc: doctorId, d: date });
        const slot = slots[slotIndex];
        if (!slot) return;
        const a = (await q(pool, `INSERT INTO Appointment (SlotId, PatientUserId, StatusId, Channel, CreatedByUserId)
            OUTPUT INSERTED.AppointmentId VALUES (@s, @p, 1, @ch, @u)`,
            { s: slot.SlotId, p: patientId, ch: channel, u: regUser }))[0].AppointmentId;

        const base = new Date(date + 'T' + slot.StartTime + ':00');
        const times = {
            1: new Date(base.getTime() - 24 * 60 * 60000),
            2: new Date(base.getTime() - 10 * 60000),
            3: new Date(base.getTime() + Math.floor(Math.random() * 15) * 60000),
            4: new Date(base.getTime() + 20 * 60000),
            5: new Date(base.getTime() - 5 * 60 * 60000),
            6: new Date(base.getTime() - 3 * 60 * 60000),
            8: new Date(base.getTime() + 30 * 60000)
        };
        for (const st of statuses) {
            await q(pool, `INSERT INTO AppointmentStatusHistory (AppointmentId, StatusId, ChangedAt, ChangedByUserId)
                VALUES (@a, @st, @t, @u)`, { a: a, st: st, t: times[st], u: regUser });
        }
    }

    for (let n = -5; n <= -1; n++) {
        const day = addDays(n);
        if (day.weekDay === 0) continue;
        for (let i = 0; i < doctorIds.length; i++) {
            await makeAppointment(doctorIds[i], day.str, 0, patientIds[i % 5], [1, 2, 3, 4], 'ONLINE');
            await makeAppointment(doctorIds[i], day.str, 1, patientIds[(i + 1) % 5], [1, 2, 3, 4], 'REGISTRY');
            await makeAppointment(doctorIds[i], day.str, 2, patientIds[(i + 2) % 5], [1, 2, 3, 4], 'ONLINE');
            await makeAppointment(doctorIds[i], day.str, 3, patientIds[(i + 3) % 5], [1, 5], 'ONLINE');
        }
    }

    // 2 неявки для patient3 (блокування онлайн-запису)
    let noShowDays = 0;
    for (let n = -1; n >= -5 && noShowDays < 2; n--) {
        const day = addDays(n);
        if (day.weekDay === 0) continue;
        await makeAppointment(doctorIds[0], day.str, 5, patientIds[2], [1, 8], 'ONLINE');
        noShowDays++;
    }
    await makeAppointment(doctorIds[2], addDays(-3).str, 6, patientIds[1], [1, 8], 'ONLINE');

    const t = addDays(0);
    if (t.weekDay !== 0) {
        for (let i = 0; i < doctorIds.length; i++) {
            await makeAppointment(doctorIds[i], t.str, 0, patientIds[i % 5], [1, 2, 3, 4], 'ONLINE');
            await makeAppointment(doctorIds[i], t.str, 1, patientIds[(i + 1) % 5], [1, 2, 3], 'REGISTRY');
            await makeAppointment(doctorIds[i], t.str, 2, patientIds[(i + 2) % 5], [1, 2], 'ONLINE');
            await makeAppointment(doctorIds[i], t.str, 3, patientIds[(i + 3) % 5], [1], 'ONLINE');
        }
    }

    const tomorrow = addDays(1).weekDay === 0 ? addDays(2) : addDays(1);
    await makeAppointment(doctorIds[0], tomorrow.str, 4, patientIds[0], [1], 'ONLINE');
    await makeAppointment(doctorIds[3], tomorrow.str, 2, patientIds[0], [1], 'ONLINE');
    await makeAppointment(doctorIds[1], tomorrow.str, 1, doctorUserIds[0], [1], 'ONLINE');

    console.log('Тестові дані додано.');
    console.log('Входи (пароль 12345678): admin@ereg.ua, director1@ereg.ua, reg1@ereg.ua, doc1@ereg.ua, patient1@gmail.com');
    console.log('patient3@gmail.com - 2 неявки, онлайн-запис заблоковано');
    console.log('doc1@ereg.ua - лікар і одночасно пацієнт (дві ролі в однієї людини)');
    process.exit(0);
}

seed().catch(err => {
    console.log('Помилка seed:', err);
    process.exit(1);
});
