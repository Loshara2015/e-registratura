// Заглушка для сповіщень (SMS/email виводяться в консоль)
function sendNotification(patient, text) {
    const time = new Date().toLocaleString('uk-UA');
    const to = patient.Email ? patient.Email : patient.Phone;
    console.log(`[СПОВІЩЕННЯ ${time}] для ${to}: ${text}`);
}

module.exports = { sendNotification };
