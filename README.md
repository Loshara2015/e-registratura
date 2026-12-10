# Електронна реєстратура (e-registratura)

Вебзастосунок для запису пацієнтів на прийом до лікарів і моніторингу завантаженості лікарень.
Курсова робота з ТРПЗ, Романюк Андрій (ІК-44).

## Стек

- Node.js, Express 5, EJS
- MS SQL Server (`mssql`)
- `express-session`, `bcryptjs`

## Структура

- `app.js` — точка входу, налаштування Express і сесій
- `config/db.js` — підключення до MS SQL Server
- `database/ERegistratura.sql` — схема БД, уявлення, тригери та процедура
- `routes/index.js`, `middleware/auth.js` — маршрути та перевірка ролей
- `controllers/`, `models/`, `views/`, `public/`, `utils/`
- `seed.js` — заповнення тестовими даними

## Запуск

1. Виконати `database/ERegistratura.sql` в SSMS для створення бази `ERegistratura`.
2. Увімкнути SQL Server Authentication та TCP/IP (порт 1433) в SQL Server, при потребі вказати параметри підключення в `config/db.js` або через змінні `DB_USER`, `DB_PASSWORD`, `DB_SERVER`, `DB_NAME`.
3. Встановити залежності, заповнити БД і запустити сервер:

```bash
npm install
npm run seed
npm start
```

Сервер відкривається на `http://localhost:3000`.

## Тестові акаунти

Пароль для всіх користувачів: `12345678`.

- `admin@ereg.ua` — адміністратор системи
- `director1@ereg.ua` — адміністрація лікарні №3
- `reg1@ereg.ua` — працівник реєстратури
- `doc1@ereg.ua` ... `doc7@ereg.ua` — лікарі (`doc1` також має картку пацієнта)
- `patient1@gmail.com`, `patient2@gmail.com` — пацієнти
- `patient3@gmail.com` — пацієнтка з 2 неявками (заблокований онлайн-запис)
