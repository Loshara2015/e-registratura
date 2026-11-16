const bcrypt = require('bcryptjs');
const userModel = require('../models/userModel');
const { writeLog } = require('../utils/audit');

function showLogin(req, res) {
    res.render('auth/login', { title: 'Вхід', error: null, email: '' });
}

async function login(req, res) {
    const email = (req.body.email || '').trim();
    const password = req.body.password || '';

    const user = await userModel.findByEmail(email);
    const wrong = 'Неправильний email або пароль';

    if (!user) {
        return res.render('auth/login', { title: 'Вхід', error: wrong, email });
    }
    if (!user.IsActive) {
        return res.render('auth/login', { title: 'Вхід', error: 'Обліковий запис заблоковано адміністратором', email });
    }
    if (user.IsLocked === 1) {
        return res.render('auth/login', { title: 'Вхід', error: 'Забагато невдалих спроб. Спробуйте пізніше (15 хв)', email });
    }

    const ok = await bcrypt.compare(password, user.PasswordHash);
    if (!ok) {
        await userModel.loginFailed(user.UserId);
        req.session.user = null;
        await writeLog(req, 'LOGIN_FAILED', 'DcUser', user.UserId, email);
        return res.render('auth/login', { title: 'Вхід', error: wrong, email });
    }

    await userModel.loginSuccess(user.UserId);
    const roles = await userModel.getRoles(user.UserId);

    const sessionUser = {
        id: user.UserId,
        email: user.Email,
        name: user.LastName + ' ' + user.FirstName,
        roles: roles.map(r => r.Code),
        roleName: roles.map(r => r.Name).join(', ')
    };

    const emp = await userModel.getEmployeeInfo(user.UserId);
    if (emp) {
        sessionUser.employeeId = emp.EmployeeId;
        sessionUser.hospitalId = emp.HospitalId;
        sessionUser.hospitalName = emp.HospitalName;
        sessionUser.doctorId = emp.DoctorId;
    }

    req.session.user = sessionUser;
    await writeLog(req, 'LOGIN', 'DcUser', user.UserId, null);

    const r = sessionUser.roles;
    if (r.includes('SYSTEM_ADMIN')) return res.redirect('/admin/users');
    if (r.includes('HOSPITAL_ADMIN')) return res.redirect('/monitor');
    if (r.includes('REGISTRAR')) return res.redirect('/registry');
    if (r.includes('DOCTOR')) return res.redirect('/doctor');
    if (r.includes('PATIENT')) return res.redirect('/my');
    res.redirect('/');
}

function showRegister(req, res) {
    res.render('auth/register', { title: 'Реєстрація', error: null, data: {} });
}

async function register(req, res) {
    const data = req.body;
    let error = null;

    if (!data.lastName || !data.firstName || !data.birthDate || !data.phone || !data.email) {
        error = 'Заповніть усі обовʼязкові поля';
    } else if (!/^\+?[0-9]{10,12}$/.test(data.phone)) {
        error = 'Телефон у форматі +380XXXXXXXXX';
    } else if (data.rnokpp && !/^[0-9]{10}$/.test(data.rnokpp)) {
        error = 'РНОКПП - це 10 цифр';
    } else if (new Date(data.birthDate) > new Date()) {
        error = 'Дата народження не може бути в майбутньому';
    } else if (!data.password || data.password.length < 8) {
        error = 'Пароль має містити мінімум 8 символів';
    } else if (data.password !== data.password2) {
        error = 'Паролі не співпадають';
    } else if (!data.consent) {
        error = 'Потрібна згода на обробку персональних даних';
    }

    if (error) {
        return res.render('auth/register', { title: 'Реєстрація', error, data });
    }

    try {
        const hash = await bcrypt.hash(data.password, 10);
        const result = await userModel.registerPatient(data, hash);
        if (result.error) {
            return res.render('auth/register', { title: 'Реєстрація', error: result.error, data });
        }
        await writeLog(req, 'REGISTER', 'DcUser', result.userId, data.email);
        const msg = result.linked
            ? 'Ваша картка вже була в реєстратурі - ми додали до неї онлайн-доступ. Тепер увійдіть'
            : 'Реєстрація успішна, тепер увійдіть';
        res.render('auth/login', { title: 'Вхід', error: null, email: data.email, message: msg });
    } catch (err) {
        // Конфлікт унікального індексу (email або РНОКПП вже існує)
        if (err.number === 2627 || err.number === 2601) {
            return res.render('auth/register', { title: 'Реєстрація', error: 'Такий email або РНОКПП вже зареєстровано', data });
        }
        console.log(err);
        res.render('auth/register', { title: 'Реєстрація', error: 'Помилка сервера, спробуйте ще раз', data });
    }
}

async function logout(req, res) {
    await writeLog(req, 'LOGOUT', null, null, null);
    req.session.destroy(() => {
        res.redirect('/');
    });
}

module.exports = { showLogin, login, showRegister, register, logout };
