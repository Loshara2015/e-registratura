const patientModel = require('../models/patientModel');
const appointmentModel = require('../models/appointmentModel');
const scheduleModel = require('../models/scheduleModel');
const hospitalModel = require('../models/hospitalModel');
const { sendNotification } = require('../utils/notify');
const { writeLog } = require('../utils/audit');
const { today, formatDate } = require('../utils/helpers');

async function index(req, res) {
    const q = (req.query.q || '').trim();
    let patients = [];
    if (q.length > 0) {
        patients = await patientModel.search(q);
    }
    res.render('registry/index', { title: 'Картотека пацієнтів', q, patients });
}

function showNewPatient(req, res) {
    res.render('registry/newPatient', { title: 'Новий пацієнт', error: null, data: {} });
}

async function newPatient(req, res) {
    const data = req.body;
    if (!data.lastName || !data.firstName || !data.birthDate || !data.phone) {
        return res.render('registry/newPatient', { title: 'Новий пацієнт', error: 'Заповніть обовʼязкові поля', data });
    }
    if (data.rnokpp && !/^[0-9]{10}$/.test(data.rnokpp)) {
        return res.render('registry/newPatient', { title: 'Новий пацієнт', error: 'РНОКПП - це 10 цифр', data });
    }
    if (!data.consent) {
        return res.render('registry/newPatient', { title: 'Новий пацієнт', error: 'Пацієнт має дати згоду на обробку персональних даних', data });
    }
    try {
        const result = await patientModel.create(data);
        await writeLog(req, result.linked ? 'PATIENT_CARD_OPEN' : 'PATIENT_CREATE', 'DcPatient', result.userId, data.lastName + ' ' + data.firstName);
        res.redirect('/registry/patients/' + result.userId);
    } catch (err) {
        console.log(err);
        res.render('registry/newPatient', { title: 'Новий пацієнт', error: 'Помилка збереження: ' + err.message, data });
    }
}

async function patientCard(req, res) {
    const patient = await patientModel.getById(req.params.id);
    if (!patient) {
        return res.render('message', { title: 'Пацієнт', text: 'Пацієнта не знайдено', link: '/registry' });
    }
    const history = await patientModel.getVisitHistory(patient.UserId);
    const specialties = await hospitalModel.getSpecialties();

    const filter = {
        hospitalId: req.session.user.hospitalId,
        specialty: req.query.specialty || '',
        date: req.query.date || ''
    };
    const slots = await scheduleModel.findFreeSlots(filter);

    res.render('registry/patient', { title: 'Картка пацієнта', patient, history, specialties, slots, filter });
}

async function bookForPatient(req, res) {
    const patient = await patientModel.getById(req.params.id);
    const slot = await scheduleModel.getSlot(req.body.slotId);
    if (!patient || !slot) {
        return res.render('message', { title: 'Запис', text: 'Час вже зайнятий або пацієнта не знайдено', link: '/registry/patients/' + req.params.id });
    }
    if (slot.HospitalId !== req.session.user.hospitalId) {
        return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
    }
    try {
        const id = await appointmentModel.create(slot.SlotId, patient.UserId, 'REGISTRY', req.body.reason, req.session.user.id);
        await writeLog(req, 'APPOINTMENT_CREATE', 'Appointment', id, 'registry');
        sendNotification(patient, `Вас записано до лікаря ${slot.DoctorFullName} на ${formatDate(slot.WorkDateStr)} о ${slot.StartStr}`);
        res.redirect('/registry/day?date=' + slot.WorkDateStr);
    } catch (err) {
        if (err.number === 2601 || err.number === 2627) {
            return res.render('message', { title: 'Запис', text: 'Цей час вже зайнятий', link: '/registry/patients/' + patient.UserId });
        }
        throw err;
    }
}

async function day(req, res) {
    const date = req.query.date || today();
    const list = await appointmentModel.getByHospitalDate(req.session.user.hospitalId, date);
    res.render('registry/day', { title: 'Записи на день', date, list });
}

async function changeStatus(req, res) {
    const a = await appointmentModel.getById(req.params.id);
    if (!a || a.HospitalId !== req.session.user.hospitalId) {
        return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
    }
    const status = parseInt(req.body.status);
    const allowed = [2, 6, 8]; // Прибув, скасовано закладом, не з'явився
    if (!allowed.includes(status) || a.StatusId !== 1) {
        return res.render('message', { title: 'Статус', text: 'Таку зміну статусу зробити не можна', link: '/registry/day?date=' + a.WorkDate });
    }
    await appointmentModel.changeStatus(a.AppointmentId, status, req.session.user.id, req.body.comment);
    await writeLog(req, 'STATUS_CHANGE', 'Appointment', a.AppointmentId, 'status ' + status);
    if (status === 6) {
        sendNotification(a, `Ваш запис на ${formatDate(a.WorkDate)} о ${a.StartTime} скасовано закладом. Просимо записатися на інший час.`);
    }
    res.redirect('/registry/day?date=' + a.WorkDate);
}

async function schedule(req, res) {
    const doctors = await hospitalModel.getDoctors(req.session.user.hospitalId);
    const schedules = await scheduleModel.getSchedules(req.session.user.hospitalId);
    res.render('registry/schedule', {
        title: 'Розклад лікарів', doctors, schedules,
        error: req.query.error || null, message: req.query.msg || null
    });
}

async function createSchedule(req, res) {
    const { doctorId, workDate, startTime, endTime, note } = req.body;

    const doctors = await hospitalModel.getDoctors(req.session.user.hospitalId);
    const doctor = doctors.find(d => d.DoctorId === parseInt(doctorId));
    if (!doctor) {
        return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
    }
    if (!workDate || workDate < today()) {
        return res.redirect('/registry/schedule?error=' + encodeURIComponent('Дата не може бути в минулому'));
    }
    if (!startTime || !endTime || startTime >= endTime) {
        return res.redirect('/registry/schedule?error=' + encodeURIComponent('Неправильний час зміни'));
    }

    try {
        const count = await scheduleModel.createSchedule(doctor.DoctorId, workDate, startTime, endTime, note);
        await writeLog(req, 'SCHEDULE_CREATE', 'DoctorSchedule', null, doctor.FullName + ' ' + workDate);
        res.redirect('/registry/schedule?msg=' + encodeURIComponent('Зміну створено, слотів: ' + count));
    } catch (err) {
        console.log(err.message);
        res.redirect('/registry/schedule?error=' + encodeURIComponent(err.message));
    }
}

async function cancelSchedule(req, res) {
    const info = await scheduleModel.getScheduleHospital(req.params.id);
    if (!info || info.HospitalId !== req.session.user.hospitalId) {
        return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
    }
    if (info.BookedCount > 0) {
        return res.redirect('/registry/schedule?error=' + encodeURIComponent('На цю зміну вже є записи. Спочатку скасуйте їх.'));
    }
    await scheduleModel.cancelSchedule(req.params.id);
    await writeLog(req, 'SCHEDULE_CANCEL', 'DoctorSchedule', req.params.id, null);
    res.redirect('/registry/schedule?msg=' + encodeURIComponent('Зміну скасовано'));
}

async function replaceDoctor(req, res) {
    const info = await scheduleModel.getScheduleHospital(req.params.id);
    if (!info || info.HospitalId !== req.session.user.hospitalId) {
        return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
    }
    const doctors = await hospitalModel.getDoctors(req.session.user.hospitalId);
    const newDoctor = doctors.find(d => d.DoctorId === parseInt(req.body.newDoctorId));
    if (!newDoctor) {
        return res.redirect('/registry/schedule?error=' + encodeURIComponent('Оберіть лікаря'));
    }
    if (newDoctor.SpecialtyId !== info.SpecialtyId) {
        return res.redirect('/registry/schedule?error=' + encodeURIComponent('Потрібен лікар тієї ж спеціальності'));
    }
    try {
        await scheduleModel.replaceDoctor(req.params.id, newDoctor.DoctorId);
        await writeLog(req, 'SCHEDULE_REPLACE', 'DoctorSchedule', req.params.id, 'new doctor ' + newDoctor.DoctorId);

        const patients = await scheduleModel.getSchedulePatients(req.params.id);
        patients.forEach(p => {
            sendNotification(p, `Ваш прийом ${formatDate(info.WorkDate)} о ${p.StartTime} проведе лікар ${newDoctor.FullName}, каб. ${newDoctor.Cabinet || '-'}`);
        });
        res.redirect('/registry/schedule?msg=' + encodeURIComponent('Лікаря замінено, пацієнтів повідомлено: ' + patients.length));
    } catch (err) {
        res.redirect('/registry/schedule?error=' + encodeURIComponent(err.message));
    }
}

async function showEditPatient(req, res) {
    const patient = await patientModel.getById(req.params.id);
    if (!patient) {
        return res.render('message', { title: 'Пацієнт', text: 'Пацієнта не знайдено', link: '/registry' });
    }
    res.render('registry/editPatient', { title: 'Редагування', error: null, data: patient });
}

async function editPatient(req, res) {
    const data = req.body;
    data.UserId = req.params.id;
    if (!data.lastName || !data.firstName || !data.birthDate || !data.phone) {
        return res.render('registry/editPatient', { title: 'Редагування', error: 'Заповніть обовʼязкові поля', data: toForm(data) });
    }
    if (data.rnokpp && !/^[0-9]{10}$/.test(data.rnokpp)) {
        return res.render('registry/editPatient', { title: 'Редагування', error: 'РНОКПП - це 10 цифр', data: toForm(data) });
    }
    try {
        await patientModel.update(req.params.id, data);
    } catch (err) {
        if (err.number === 2601 || err.number === 2627) {
            return res.render('registry/editPatient', { title: 'Редагування', error: 'Такий РНОКПП або паспорт вже є в іншої людини', data: toForm(data) });
        }
        throw err;
    }
    await writeLog(req, 'PATIENT_UPDATE', 'DcUser', req.params.id, null);
    res.redirect('/registry/patients/' + req.params.id);
}

function toForm(d) {
    return {
        UserId: d.UserId, LastName: d.lastName, FirstName: d.firstName, MiddleName: d.middleName,
        BirthDate: d.birthDate, Rnokpp: d.rnokpp, PassportNo: d.passportNo, Phone: d.phone, Address: d.address
    };
}

module.exports = {
    replaceDoctor, showEditPatient, editPatient,
    index, showNewPatient, newPatient, patientCard, bookForPatient,
    day, changeStatus, schedule, createSchedule, cancelSchedule
};
