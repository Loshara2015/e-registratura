const hospitalModel = require('../models/hospitalModel');
const scheduleModel = require('../models/scheduleModel');
const appointmentModel = require('../models/appointmentModel');
const patientModel = require('../models/patientModel');
const { sendNotification } = require('../utils/notify');
const { writeLog } = require('../utils/audit');
const { formatDate } = require('../utils/helpers');

async function home(req, res) {
    const hospitals = await hospitalModel.getHospitals();
    const doctors = await hospitalModel.getDoctors();
    res.render('index', { title: 'Головна', hospitals, doctorsCount: doctors.length });
}

async function searchSlots(req, res) {
    const filter = {
        hospitalId: req.query.hospitalId || '',
        specialty: req.query.specialty || '',
        date: req.query.date || ''
    };
    const hospitals = await hospitalModel.getHospitals();
    const specialties = await hospitalModel.getSpecialties();
    const slots = await scheduleModel.findFreeSlots(filter);

    res.render('slots', { title: 'Вільний час', hospitals, specialties, slots, filter });
}

// Обмеження онлайн-запису при 2+ неявках за 90 днів
const MAX_NO_SHOWS = 2;

async function noShowLimit(req, res) {
    const cnt = await appointmentModel.countNoShows(req.session.user.id);
    if (cnt >= MAX_NO_SHOWS) {
        res.render('message', {
            title: 'Онлайн-запис недоступний',
            text: `За останні 90 днів ви ${cnt} рази не зʼявились на прийом без скасування запису. Записатися можна тільки через реєстратуру лікарні.`,
            link: '/my'
        });
        return true;
    }
    return false;
}

async function showBook(req, res) {
    if (await noShowLimit(req, res)) return;
    const slot = await scheduleModel.getSlot(req.params.slotId);
    if (!slot) {
        return res.render('message', { title: 'Запис', text: 'Цей час вже зайнятий або недоступний. Оберіть інший.', link: '/slots' });
    }
    res.render('patient/book', { title: 'Підтвердження запису', slot, error: null });
}

async function book(req, res) {
    const slotId = parseInt(req.params.slotId);
    const user = req.session.user;
    if (await noShowLimit(req, res)) return;
    try {
        const id = await appointmentModel.create(slotId, user.id, 'ONLINE', req.body.reason, user.id);
        await writeLog(req, 'APPOINTMENT_CREATE', 'Appointment', id, 'slot ' + slotId);

        const a = await appointmentModel.getById(id);
        sendNotification(a, `Ви записані до лікаря ${a.DoctorName} (${a.Specialty}) на ${formatDate(a.WorkDate)} о ${a.StartTime}, ${a.HospitalName}, каб. ${a.Cabinet || '-'}`);

        res.redirect('/my');
    } catch (err) {
        // Унікальний індекс UX_Appointment_ActiveSlot не дозволяє подвійний запис
        if (err.number === 2601 || err.number === 2627) {
            return res.render('message', { title: 'Запис', text: 'На жаль, цей час щойно зайняли. Оберіть інший.', link: '/slots' });
        }
        console.log(err);
        res.render('message', { title: 'Помилка', text: 'Не вдалося створити запис', link: '/slots' });
    }
}

async function myAppointments(req, res) {
    const list = await appointmentModel.getByPatient(req.session.user.id);
    res.render('patient/my', { title: 'Мої записи', list });
}

async function getOwnAppointment(req) {
    const a = await appointmentModel.getById(req.params.id);
    if (!a || a.PatientUserId !== req.session.user.id) {
        return null;
    }
    return a;
}

async function cancel(req, res) {
    const a = await getOwnAppointment(req);
    if (!a) {
        return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
    }
    if (a.StatusId !== appointmentModel.STATUS.SCHEDULED) {
        return res.render('message', { title: 'Скасування', text: 'Цей запис вже не можна скасувати', link: '/my' });
    }
    await appointmentModel.changeStatus(a.AppointmentId, appointmentModel.STATUS.CANCELLED_PATIENT, req.session.user.id, 'Скасовано пацієнтом онлайн');
    await writeLog(req, 'APPOINTMENT_CANCEL', 'Appointment', a.AppointmentId, null);
    sendNotification(a, `Ваш запис на ${formatDate(a.WorkDate)} о ${a.StartTime} скасовано`);
    res.redirect('/my');
}

async function showMove(req, res) {
    const a = await getOwnAppointment(req);
    if (!a) {
        return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
    }
    const slots = await scheduleModel.findFreeSlots({ doctorId: a.DoctorId });
    res.render('patient/move', { title: 'Перенесення запису', a, slots });
}

async function move(req, res) {
    const a = await getOwnAppointment(req);
    if (!a) {
        return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
    }
    if (a.StatusId !== appointmentModel.STATUS.SCHEDULED) {
        return res.render('message', { title: 'Перенесення', text: 'Цей запис вже не можна перенести', link: '/my' });
    }
    const slot = await scheduleModel.getSlot(req.body.slotId);
    if (!slot || slot.DoctorId !== a.DoctorId) {
        return res.render('message', { title: 'Перенесення', text: 'Обраний час вже зайнятий', link: '/my/' + a.AppointmentId + '/move' });
    }
    try {
        const newId = await appointmentModel.reschedule(a.AppointmentId, slot.SlotId, req.session.user.id);
        await writeLog(req, 'APPOINTMENT_MOVE', 'Appointment', newId, 'from ' + a.AppointmentId);
        sendNotification(a, `Ваш запис перенесено на ${formatDate(slot.WorkDateStr)} о ${slot.StartStr}`);
        res.redirect('/my');
    } catch (err) {
        console.log(err);
        res.render('message', { title: 'Перенесення', text: 'Не вдалося перенести запис (можливо час вже зайняли)', link: '/my' });
    }
}

async function details(req, res) {
    const a = await getOwnAppointment(req);
    if (!a) {
        return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
    }
    const history = await appointmentModel.getHistory(a.AppointmentId);
    res.render('patient/details', { title: 'Запис №' + a.AppointmentId, a, history });
}

module.exports = { home, searchSlots, showBook, book, myAppointments, cancel, showMove, move, details };
