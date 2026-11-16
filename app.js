const express = require('express');
const session = require('express-session');
const path = require('path');

const routes = require('./routes/index');
const helpers = require('./utils/helpers');
const { getPool } = require('./config/db');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false }));

app.use(session({
    secret: process.env.SESSION_SECRET || 'ereg-secret-key-2026',
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        maxAge: 1000 * 60 * 60
    }
}));

app.use((req, res, next) => {
    res.locals.user = req.session.user || null;
    res.locals.currentPath = req.path;
    res.locals.formatDate = helpers.formatDate;
    res.locals.statusClass = helpers.statusClass;
    next();
});

app.use('/', routes);

app.use((req, res) => {
    res.status(404).render('errors/404', { title: 'Сторінку не знайдено' });
});

app.use((err, req, res, next) => {
    console.log('ПОМИЛКА:', err);
    res.status(500).render('errors/500', { title: 'Помилка сервера' });
});

getPool()
    .then(() => {
        app.listen(PORT, () => {
            console.log(`Сервер запущено: http://localhost:${PORT}`);
        });
    })
    .catch(err => {
        console.log('Не вдалося підключитися до БД! Перевірте config/db.js');
        console.log(err.message);
    });
