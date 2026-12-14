const express = require('express');
const router = express.Router();

const { isAuth, checkRole } = require('../middleware/auth');
const auth = require('../controllers/authController');
const booking = require('../controllers/bookingController');
const registry = require('../controllers/registryController');
const doctor = require('../controllers/doctorController');
const monitor = require('../controllers/monitorController');
const admin = require('../controllers/adminController');
const profile = require('../controllers/profileController');

// Публічні сторінки та авторизація
router.get('/', booking.home);
router.get('/slots', booking.searchSlots);

router.get('/login', auth.showLogin);
router.post('/login', auth.login);
router.get('/register', auth.showRegister);
router.post('/register', auth.register);
router.post('/logout', isAuth, auth.logout);

// Профіль користувача
router.get('/profile', isAuth, profile.show);
router.post('/profile', isAuth, profile.update);
router.post('/profile/password', isAuth, profile.changePassword);

// Пацієнт
const patientOnly = checkRole('PATIENT');
router.get('/book/:slotId', patientOnly, booking.showBook);
router.post('/book/:slotId', patientOnly, booking.book);
router.get('/my', patientOnly, booking.myAppointments);
router.get('/my/:id', patientOnly, booking.details);
router.post('/my/:id/cancel', patientOnly, booking.cancel);
router.get('/my/:id/move', patientOnly, booking.showMove);
router.post('/my/:id/move', patientOnly, booking.move);

// Реєстратура
const registrarOnly = checkRole('REGISTRAR');
router.get('/registry', registrarOnly, registry.index);
router.get('/registry/patients/new', registrarOnly, registry.showNewPatient);
router.post('/registry/patients/new', registrarOnly, registry.newPatient);
router.get('/registry/patients/:id', registrarOnly, registry.patientCard);
router.post('/registry/patients/:id/book', registrarOnly, registry.bookForPatient);
router.get('/registry/patients/:id/edit', registrarOnly, registry.showEditPatient);
router.post('/registry/patients/:id/edit', registrarOnly, registry.editPatient);
router.get('/registry/day', registrarOnly, registry.day);
router.post('/registry/appointments/:id/status', registrarOnly, registry.changeStatus);
router.get('/registry/schedule', registrarOnly, registry.schedule);
router.post('/registry/schedule', registrarOnly, registry.createSchedule);
router.post('/registry/schedule/:id/cancel', registrarOnly, registry.cancelSchedule);
router.post('/registry/schedule/:id/replace', registrarOnly, registry.replaceDoctor);

// Лікар
const doctorOnly = checkRole('DOCTOR');
router.get('/doctor', doctorOnly, doctor.day);
router.post('/doctor/appointments/:id', doctorOnly, doctor.changeStatus);
router.get('/doctor/patients/:id', doctorOnly, doctor.patient);

// Адміністрація лікарні
const hospitalAdminOnly = checkRole('HOSPITAL_ADMIN');
router.get('/monitor', hospitalAdminOnly, monitor.monitor);
router.post('/monitor/snapshot', hospitalAdminOnly, monitor.snapshot);
router.get('/reports', hospitalAdminOnly, monitor.reports);

// Адміністратор системи
const sysAdminOnly = checkRole('SYSTEM_ADMIN');
router.get('/admin/users', sysAdminOnly, admin.users);
router.post('/admin/users/:id/active', sysAdminOnly, admin.toggleActive);
router.get('/admin/users/new', sysAdminOnly, admin.showNewUser);
router.post('/admin/users/new', sysAdminOnly, admin.newUser);
router.get('/admin/hospitals', sysAdminOnly, admin.hospitals);
router.post('/admin/hospitals', sysAdminOnly, admin.addHospital);
router.post('/admin/departments', sysAdminOnly, admin.addDepartment);
router.get('/admin/audit', sysAdminOnly, admin.audit);

module.exports = router;
