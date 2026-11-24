var roleSelect = document.getElementById('roleSelect');
var doctorFields = document.getElementById('doctorFields');

function updateDoctorFields() {
    var option = roleSelect.options[roleSelect.selectedIndex];
    if (option.getAttribute('data-code') === 'DOCTOR') {
        doctorFields.style.display = 'block';
    } else {
        doctorFields.style.display = 'none';
    }
}

if (roleSelect && doctorFields) {
    roleSelect.addEventListener('change', updateDoctorFields);
    updateDoctorFields();
}

var hospitalSelect = document.getElementById('hospitalSelect');
var departmentSelect = document.getElementById('departmentSelect');

function filterDepartments() {
    var h = hospitalSelect.value;
    for (var i = 0; i < departmentSelect.options.length; i++) {
        var opt = departmentSelect.options[i];
        var optHospital = opt.getAttribute('data-hospital');
        if (optHospital) {
            opt.hidden = optHospital !== h;
            if (opt.hidden && opt.selected) {
                departmentSelect.value = '';
            }
        }
    }
}

if (hospitalSelect && departmentSelect) {
    hospitalSelect.addEventListener('change', filterDepartments);
    filterDepartments();
}

var refreshInfo = document.getElementById('refresh-info');
if (refreshInfo) {
    var seconds = parseInt(refreshInfo.getAttribute('data-refresh'));
    setTimeout(function () {
        location.reload();
    }, seconds * 1000);
}
