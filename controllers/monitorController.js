const reportModel = require('../models/reportModel');
const { writeLog } = require('../utils/audit');
const { today } = require('../utils/helpers');

async function monitor(req, res) {
    const hospitalId = req.session.user.hospitalId;
    const doctors = await reportModel.getDoctorLoad(hospitalId);
    const departments = await reportModel.getDepartmentLoad(hospitalId);
    const snapshots = await reportModel.getSnapshots(hospitalId);
    res.render('monitor/index', { title: 'Моніторинг завантаженості', doctors, departments, snapshots });
}

async function snapshot(req, res) {
    try {
        await reportModel.captureSnapshot();
        await writeLog(req, 'LOAD_SNAPSHOT', 'DepartmentLoadSnapshot', null, null);
    } catch (err) {
        // Повторний виклик у межах однієї секунди викликає конфлікт PK
        console.log(err.message);
    }
    res.redirect('/monitor');
}

async function reports(req, res) {
    const hospitalId = req.session.user.hospitalId;

    const d = new Date();
    const firstDay = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
    const from = req.query.from || firstDay;
    const to = req.query.to || today();

    const byStatus = await reportModel.reportByStatus(hospitalId, from, to);
    const byDoctor = await reportModel.reportByDoctor(hospitalId, from, to);
    const avgWait = await reportModel.avgWait(hospitalId, from, to);

    let total = 0;
    byStatus.forEach(s => total += s.Cnt);

    res.render('monitor/reports', { title: 'Звіти', from, to, byStatus, byDoctor, avgWait, total });
}

module.exports = { monitor, snapshot, reports };
