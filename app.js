const express = require('express');
const path = require('path');
const { getPool } = require('./config/db');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false }));

app.get('/', (req, res) => {
    res.send('E-Registratura server is running');
});

getPool()
    .then(() => {
        app.listen(PORT, () => {
            console.log(`Сервер запущено: http://localhost:${PORT}`);
        });
    })
    .catch(err => {
        console.log('Помилка підключення до БД:', err.message);
    });
