const bcrypt = require('bcryptjs');
const userModel = require('../models/userModel');
const hospitalModel = require('../models/hospitalModel');
const reportModel = require('../models/reportModel');
const { writeLog } = require('../utils/audit');

async function users(req, res) {
    const list = await userModel.getAllUsers();
    res.render('admin/users', { title: 'Користувачі', list });
}

async function toggleActive(req, res) {
    const id = parseInt(req.params.id);
    if (id === req.session.user.id) {
        return res.redirect('/admin/users');
    }
    const active = req.body.active === '1';
    await userModel.setActive(id, active);
    await writeLog(req, active ? 'USER_UNLOCK' : 'USER_LOCK', 'DcUser', id, null);
    res.redirect('/admin/users');
}

async function renderNewUser(res, error, data) {
    const roles = await userModel.getStaffRoles();
    const hospitals = await hospitalModel.getHospitals();
    const departments = await hospitalModel.getDepartments();
    const specialties = await hospitalModel.getSpecialties();
    res.render('admin/newUser', { title: 'Новий працівник', roles, hospitals, departments, specialties, error, data });
}

async function showNewUser(req, res) {
    await renderNewUser(res, null, {});
}

async function newUser(req, res) {
    const data = req.body;
    const roles = await userModel.getStaffRoles();
    const role = roles.find(r => r.RoleId === parseInt(data.roleId));

    if (!role || !data.email || !data.lastName || !data.firstName || !data.birthDate) {
        return renderNewUser(res, 'Заповніть обовʼязкові поля', data);
    }
    if (role.Code !== 'SYSTEM_ADMIN' && (!data.hospitalId || !data.position)) {
        return renderNewUser(res, 'Вкажіть лікарню і посаду', data);
    }
    if (data.rnokpp && !/^[0-9]{10}$/.test(data.rnokpp)) {
        return renderNewUser(res, 'РНОКПП - це 10 цифр', data);
    }
    if (!data.password || data.password.length < 8) {
        return renderNewUser(res, 'Пароль має містити мінімум 8 символів', data);
    }
    if (role.Code === 'DOCTOR' && (!data.departmentId || !data.specialtyId)) {
        return renderNewUser(res, 'Для лікаря обовʼязково вкажіть відділення і спеціальність', data);
    }

    if (data.departmentId) {
        const deps = await hospitalModel.getDepartments(data.hospitalId);
        if (!deps.find(d => d.DepartmentId === parseInt(data.departmentId))) {
            return renderNewUser(res, 'Обране відділення не належить цій лікарні', data);
        }
    }

    try {
        const hash = await bcrypt.hash(data.password, 10);
        const result = await userModel.createEmployee(data, hash, role.Code);
        await writeLog(req, 'USER_CREATE', 'DcUser', result.userId, data.email + ' / ' + role.Code + (result.linked ? ' (існуюча людина)' : ''));
        res.redirect('/admin/users');
    } catch (err) {
        if (err.number === 2627 || err.number === 2601) {
            if (err.message.includes('UQ_DcEmployee_UserId')) {
                return renderNewUser(res, 'Ця людина вже є працівником лікарні', data);
            }
            return renderNewUser(res, 'Такий email або РНОКПП вже зареєстровано в іншої людини', data);
        }
        console.log(err);
        renderNewUser(res, 'Помилка: ' + err.message, data);
    }
}

async function hospitals(req, res) {
    const hospitals = await hospitalModel.getHospitals();
    const departments = await hospitalModel.getDepartments();
    res.render('admin/hospitals', { title: 'Лікарні та відділення', hospitals, departments, error: req.query.error || null });
}

async function addHospital(req, res) {
    const d = req.body;
    if (!d.name || !/^[0-9]{8}$/.test(d.edrpou || '') || !d.address || !d.workStart || !d.workEnd) {
        return res.redirect('/admin/hospitals?error=' + encodeURIComponent('Перевірте дані лікарні (ЄДРПОУ - 8 цифр)'));
    }
    try {
        await hospitalModel.addHospital(d);
        await writeLog(req, 'HOSPITAL_CREATE', 'DcHospital', null, d.name);
        res.redirect('/admin/hospitals');
    } catch (err) {
        res.redirect('/admin/hospitals?error=' + encodeURIComponent(err.message));
    }
}

async function addDepartment(req, res) {
    const d = req.body;
    if (!d.hospitalId || !d.name) {
        return res.redirect('/admin/hospitals?error=' + encodeURIComponent('Вкажіть лікарню і назву відділення'));
    }
    try {
        await hospitalModel.addDepartment(d);
        await writeLog(req, 'DEPARTMENT_CREATE', 'DcDepartment', null, d.name);
        res.redirect('/admin/hospitals');
    } catch (err) {
        res.redirect('/admin/hospitals?error=' + encodeURIComponent(err.message));
    }
}

async function audit(req, res) {
    const log = await reportModel.getAuditLog();
    res.render('admin/audit', { title: 'Журнал аудиту', log });
}

module.exports = { users, toggleActive, showNewUser, newUser, hospitals, addHospital, addDepartment, audit };
