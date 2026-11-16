const express = require('express');
const router = express.Router();

const { isAuth } = require('../middleware/auth');
const auth = require('../controllers/authController');

router.get('/login', auth.showLogin);
router.post('/login', auth.login);
router.get('/register', auth.showRegister);
router.post('/register', auth.register);
router.post('/logout', isAuth, auth.logout);

module.exports = router;
