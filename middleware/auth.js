function isAuth(req, res, next) {
    if (!req.session.user) {
        return res.redirect('/login');
    }
    next();
}

function checkRole(...roles) {
    return function (req, res, next) {
        if (!req.session.user) {
            return res.redirect('/login');
        }
        const userRoles = req.session.user.roles;
        const allowed = roles.some(r => userRoles.includes(r));
        if (!allowed) {
            return res.status(403).render('errors/403', { title: 'Доступ заборонено' });
        }
        next();
    };
}

module.exports = { isAuth, checkRole };
