const appointmentModel = require('../models/appointmentModel');
const patientModel = require('../models/patientModel');
const { writeLog } = require('../utils/audit');
const { today } = require('../utils/helpers');

async function day(req, res) {
    const date = req.query.date || today();
    const slots = await appointmentModel.getDoctorDay(req.session.user.doctorId, date);
    res.render('doctor/day', { title: 'Мій розклад', date, slots });
}

async function changeStatus(req, res) {
    const a = await appointmentModel.getById(req.params.id);
    if (!a || a.DoctorId !== req.session.user.doctorId) {
        return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
    }
    const action = req.body.action;
    let newStatus = null;

    if (action === 'start' && (a.StatusId === 1 || a.StatusId === 2)) {
        newStatus = appointmentModel.STATUS.IN_PROGRESS;
    } else if (action === 'finish' && a.StatusId === 3) {
        newStatus = appointmentModel.STATUS.COMPLETED;
    }

    if (newStatus) {
        await appointmentModel.changeStatus(a.AppointmentId, newStatus, req.session.user.id, null);
        await writeLog(req, 'STATUS_CHANGE', 'Appointment', a.AppointmentId, 'status ' + newStatus);
    }
    res.redirect('/doctor?date=' + a.WorkDate);
}

async function patient(req, res) {
    const p = await patientModel.getById(req.params.id);
    if (!p) {
        return res.render('message', { title: 'Пацієнт', text: 'Пацієнта не знайдено', link: '/doctor' });
    }
    const allowed = await patientModel.isPatientOfDoctor(p.UserId, req.session.user.doctorId);
    if (!allowed) {
        return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
    }
    const history = await patientModel.getVisitHistory(p.UserId);
    res.render('doctor/patient', { title: 'Пацієнт', p, history });
}

module.exports = { day, changeStatus, patient };
