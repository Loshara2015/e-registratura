const express = require('express');
const router = express.Router();

const { isAuth, checkRole } = require('../middleware/auth');
const auth = require('../controllers/authController');
const booking = require('../controllers/bookingController');

router.get('/', booking.home);
router.get('/slots', booking.searchSlots);

router.get('/login', auth.showLogin);
router.post('/login', auth.login);
router.get('/register', auth.showRegister);
router.post('/register', auth.register);
router.post('/logout', isAuth, auth.logout);

const patientOnly = checkRole('PATIENT');
router.get('/book/:slotId', patientOnly, booking.showBook);
router.post('/book/:slotId', patientOnly, booking.book);
router.get('/my', patientOnly, booking.myAppointments);
router.get('/my/:id', patientOnly, booking.details);
router.post('/my/:id/cancel', patientOnly, booking.cancel);
router.get('/my/:id/move', patientOnly, booking.showMove);
router.post('/my/:id/move', patientOnly, booking.move);

module.exports = router;
