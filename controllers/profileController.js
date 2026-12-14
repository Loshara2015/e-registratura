const bcrypt = require('bcryptjs');
const userModel = require('../models/userModel');
const { writeLog } = require('../utils/audit');

async function render(req, res, error, message) {
    const profile = await userModel.getProfile(req.session.user.id);
    res.render('profile', { title: 'Мій профіль', profile, error, message });
}

async function show(req, res) {
    await render(req, res, null, null);
}

async function update(req, res) {
    const phone = (req.body.phone || '').trim();
    const address = (req.body.address || '').trim();

    if (!/^\+?[0-9]{10,12}$/.test(phone)) {
        return render(req, res, 'Телефон у форматі +380XXXXXXXXX', null);
    }

    await userModel.updateContacts(req.session.user.id, phone, address);
    await writeLog(req, 'PROFILE_UPDATE', 'DcUser', req.session.user.id, phone + '; ' + address);
    await render(req, res, null, 'Контактні дані збережено');
}

async function changePassword(req, res) {
    const { oldPassword, newPassword, newPassword2 } = req.body;

    const hash = await userModel.getPasswordHash(req.session.user.id);
    const ok = hash && await bcrypt.compare(oldPassword || '', hash);
    if (!ok) {
        return render(req, res, 'Поточний пароль введено неправильно', null);
    }
    if (!newPassword || newPassword.length < 8) {
        return render(req, res, 'Новий пароль має містити мінімум 8 символів', null);
    }
    if (newPassword !== newPassword2) {
        return render(req, res, 'Нові паролі не співпадають', null);
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await userModel.setPassword(req.session.user.id, newHash);
    await writeLog(req, 'PASSWORD_CHANGE', 'DcUser', req.session.user.id, null);
    await render(req, res, null, 'Пароль змінено');
}

module.exports = { show, update, changePassword };
