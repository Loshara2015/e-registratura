/* =====================================================================
   ІС «Електронна реєстратура» та моніторингу завантаженості
   муніципальних лікарень
   Фізичний рівень БД: скрипт створення бази даних для MS SQL Server

   Іменування: Dc - довідники, Rt - таблиці зв'язку (rule table), без префікса - дані.

   Версія 2:
   - людина зберігається в системі ОДИН раз - таблиця DcUser
     (ПІБ, дата народження, РНОКПП / паспорт, контакти, дані для входу);
   - пацієнт і працівник - це ролі тієї самої людини (RtUserRole, зв'язок M:N),
     а таблиці DcPatient і DcEmployee містять тільки специфічні для ролі поля
     і посилаються на DcUser.UserId (персональні дані НЕ дублюються);
   - у записі на прийом (Appointment) пацієнт ідентифікується через UserId.
   ===================================================================== */

-- ---------------------------------------------------------------------
-- 1. Створення бази даних
-- ---------------------------------------------------------------------
-- потрібно для фільтрованих індексів (в SSMS увімкнено за замовчуванням)
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
USE master;
GO
IF DB_ID(N'ERegistratura') IS NULL
    CREATE DATABASE ERegistratura COLLATE Cyrillic_General_CI_AS;
GO
USE ERegistratura;
GO

-- Повторний запуск: видаляємо об'єкти у зворотному порядку залежностей
DROP VIEW IF EXISTS dbo.vPatientVisitHistory, dbo.vDoctorLoadToday, dbo.vFreeSlots, dbo.vUserStatistics;
DROP PROCEDURE IF EXISTS dbo.usp_CaptureDepartmentLoad;
GO
DROP TABLE IF EXISTS dbo.[AuditLog];
DROP TABLE IF EXISTS dbo.[DepartmentLoadSnapshot];
DROP TABLE IF EXISTS dbo.[AppointmentStatusHistory];
DROP TABLE IF EXISTS dbo.[Appointment];
DROP TABLE IF EXISTS dbo.[TimeSlot];
DROP TABLE IF EXISTS dbo.[DoctorSchedule];
DROP TABLE IF EXISTS dbo.[DcPatient];
DROP TABLE IF EXISTS dbo.[DcDoctor];
DROP TABLE IF EXISTS dbo.[DcEmployee];
DROP TABLE IF EXISTS dbo.[DcDepartment];
DROP TABLE IF EXISTS dbo.[DcHospital];
DROP TABLE IF EXISTS dbo.[RtUserRole];
DROP TABLE IF EXISTS dbo.[DcUserAccount];   -- таблиця з попередньої версії
DROP TABLE IF EXISTS dbo.[DcUser];
DROP TABLE IF EXISTS dbo.[DcAppointmentStatus];
DROP TABLE IF EXISTS dbo.[DcSpecialty];
DROP TABLE IF EXISTS dbo.[DcRole];
GO

-- ---------------------------------------------------------------------
-- 2. Таблиці (первинні ключі, UNIQUE, CHECK, DEFAULT)
-- ---------------------------------------------------------------------

-- Роль користувача (довідник)
CREATE TABLE dbo.[DcRole]
(
    [RoleId]             TINYINT IDENTITY(1,1) NOT NULL,
    [Code]               VARCHAR(30) NOT NULL,
    [Name]               NVARCHAR(100) NOT NULL,
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_DcRole_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_DcRole PRIMARY KEY CLUSTERED ([RoleId]),
    CONSTRAINT UQ_DcRole_Code UNIQUE ([Code])
);
GO

-- Спеціальність (довідник)
CREATE TABLE dbo.[DcSpecialty]
(
    [SpecialtyId]        SMALLINT IDENTITY(1,1) NOT NULL,
    [Name]               NVARCHAR(150) NOT NULL,
    [Description]        NVARCHAR(500) NULL,
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_DcSpecialty_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_DcSpecialty PRIMARY KEY CLUSTERED ([SpecialtyId]),
    CONSTRAINT UQ_DcSpecialty_Name UNIQUE ([Name])
);
GO

-- Статус запису (довідник)
CREATE TABLE dbo.[DcAppointmentStatus]
(
    [StatusId]           TINYINT NOT NULL,
    [Code]               VARCHAR(20) NOT NULL,
    [Name]               NVARCHAR(50) NOT NULL,
    [OccupiesSlot]       BIT NOT NULL,
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_DcAppointmentStatus_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_DcAppointmentStatus PRIMARY KEY CLUSTERED ([StatusId]),
    CONSTRAINT UQ_DcAppointmentStatus_Code UNIQUE ([Code])
);
GO

-- Користувач (довідник) - ОДНА людина = ОДИН запис.
-- Тут зберігаються всі персональні дані людини і дані для входу в систему.
-- ПІБ людину не ідентифікує однозначно, тому є дата народження,
-- РНОКПП (ідентифікаційний код), а для тих, хто від нього відмовився, - номер паспорта.
-- EsozPersonId - ідентифікатор особи в ЕСОЗ (eHealth) для майбутньої інтеграції.
-- Людина без пароля (PasswordHash = NULL) - пацієнт, якого внесла реєстратура,
-- він ще не має онлайн-доступу до системи.
CREATE TABLE dbo.[DcUser]
(
    [UserId]             INT IDENTITY(1,1) NOT NULL,
    [LastName]           NVARCHAR(100) NOT NULL,
    [FirstName]          NVARCHAR(100) NOT NULL,
    [MiddleName]         NVARCHAR(100) NULL,
    [BirthDate]          DATE NOT NULL,
    [Gender]             CHAR(1) NULL,
    [Rnokpp]             CHAR(10) NULL,
    [PassportNo]         NVARCHAR(20) NULL,
    [EsozPersonId]       VARCHAR(36) NULL,
    [Phone]              VARCHAR(20) NULL,
    [Email]              NVARCHAR(255) NULL,
    [Address]            NVARCHAR(300) NULL,
    [PasswordHash]       VARCHAR(255) NULL,
    [IsActive]           BIT NOT NULL CONSTRAINT DF_DcUser_IsActive DEFAULT (1),
    [FailedLoginCount]   TINYINT NOT NULL CONSTRAINT DF_DcUser_FailedLoginCount DEFAULT (0),
    [LockedUntil]        DATETIME2(0) NULL,
    [LastLoginAt]        DATETIME2(0) NULL,
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_DcUser_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_DcUser PRIMARY KEY CLUSTERED ([UserId]),
    CONSTRAINT CK_DcUser_BirthDate CHECK (BirthDate <= CAST(GETDATE() AS DATE)),
    CONSTRAINT CK_DcUser_Gender CHECK (Gender IN ('M','F')),
    CONSTRAINT CK_DcUser_Rnokpp CHECK (Rnokpp NOT LIKE '%[^0-9]%' AND LEN(Rnokpp) = 10),
    -- щоб входити в систему, потрібен email (логін)
    CONSTRAINT CK_DcUser_LoginNeedsEmail CHECK (PasswordHash IS NULL OR Email IS NOT NULL)
);
GO

-- Ролі користувача (таблиця зв'язку M:N між DcUser і DcRole, префікс Rt - rule table)
-- одна людина може мати кілька ролей: наприклад лікар, який сам записується на прийом як пацієнт
CREATE TABLE dbo.[RtUserRole]
(
    [UserId]             INT NOT NULL,
    [RoleId]             TINYINT NOT NULL,
    [AssignedAt]         DATETIME2(0) NOT NULL CONSTRAINT DF_RtUserRole_AssignedAt DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_RtUserRole PRIMARY KEY CLUSTERED ([UserId], [RoleId])
);
GO

-- Лікарня (довідник)
CREATE TABLE dbo.[DcHospital]
(
    [HospitalId]         INT IDENTITY(1,1) NOT NULL,
    [Name]               NVARCHAR(200) NOT NULL,
    [Edrpou]             CHAR(8) NOT NULL,
    [Address]            NVARCHAR(300) NOT NULL,
    [Phone]              VARCHAR(20) NULL,
    [Email]              NVARCHAR(255) NULL,
    [WorkStart]          TIME(0) NOT NULL,
    [WorkEnd]            TIME(0) NOT NULL,
    [IsActive]           BIT NOT NULL CONSTRAINT DF_DcHospital_IsActive DEFAULT (1),
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_DcHospital_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_DcHospital PRIMARY KEY CLUSTERED ([HospitalId]),
    CONSTRAINT UQ_DcHospital_Edrpou UNIQUE ([Edrpou]),
    CONSTRAINT CK_DcHospital_Edrpou CHECK (Edrpou NOT LIKE '%[^0-9]%'),
    CONSTRAINT CK_DcHospital_WorkHours CHECK (WorkEnd > WorkStart)
);
GO

-- Відділення (довідник)
CREATE TABLE dbo.[DcDepartment]
(
    [DepartmentId]       INT IDENTITY(1,1) NOT NULL,
    [HospitalId]         INT NOT NULL,
    [Name]               NVARCHAR(150) NOT NULL,
    [Location]           NVARCHAR(100) NULL,
    [Phone]              VARCHAR(20) NULL,
    [IsActive]           BIT NOT NULL CONSTRAINT DF_DcDepartment_IsActive DEFAULT (1),
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_DcDepartment_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_DcDepartment PRIMARY KEY CLUSTERED ([DepartmentId]),
    CONSTRAINT UQ_DcDepartment_DcHospital_Name UNIQUE ([HospitalId], [Name]),
    CONSTRAINT UQ_DcDepartment_Id_DcHospital UNIQUE ([DepartmentId], [HospitalId])
);
GO

-- Працівник (довідник) - тільки дані про роботу, ПІБ і контакти беруться з DcUser
CREATE TABLE dbo.[DcEmployee]
(
    [EmployeeId]         INT IDENTITY(1,1) NOT NULL,
    [UserId]             INT NOT NULL,
    [HospitalId]         INT NOT NULL,
    [DepartmentId]       INT NULL,
    [Position]           NVARCHAR(100) NOT NULL,
    [HireDate]           DATE NULL,
    [IsActive]           BIT NOT NULL CONSTRAINT DF_DcEmployee_IsActive DEFAULT (1),
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_DcEmployee_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_DcEmployee PRIMARY KEY CLUSTERED ([EmployeeId]),
    CONSTRAINT UQ_DcEmployee_UserId UNIQUE ([UserId])
);
GO

-- Лікар (довідник) - працівник, який веде прийом (підтип сутності «Працівник»)
CREATE TABLE dbo.[DcDoctor]
(
    [DoctorId]           INT IDENTITY(1,1) NOT NULL,
    [EmployeeId]         INT NOT NULL,
    [SpecialtyId]        SMALLINT NOT NULL,
    [Cabinet]            NVARCHAR(20) NULL,
    [SlotDurationMin]    TINYINT NOT NULL CONSTRAINT DF_DcDoctor_SlotDurationMin DEFAULT (15),
    [Category]           NVARCHAR(50) NULL,
    [AcceptsOnline]      BIT NOT NULL CONSTRAINT DF_DcDoctor_AcceptsOnline DEFAULT (1),
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_DcDoctor_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_DcDoctor PRIMARY KEY CLUSTERED ([DoctorId]),
    CONSTRAINT UQ_DcDoctor_EmployeeId UNIQUE ([EmployeeId]),
    CONSTRAINT CK_DcDoctor_SlotDurationMin CHECK (SlotDurationMin BETWEEN 5 AND 120)
);
GO

-- Пацієнт (довідник) - медична картка людини (підтип сутності «Користувач»).
-- Первинний ключ = UserId: у людини одна картка, персональні дані - в DcUser.
CREATE TABLE dbo.[DcPatient]
(
    [UserId]             INT NOT NULL,
    [CardNumber]         VARCHAR(20) NOT NULL,
    [ConsentAt]          DATETIME2(0) NOT NULL,
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_DcPatient_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_DcPatient PRIMARY KEY CLUSTERED ([UserId]),
    CONSTRAINT UQ_DcPatient_CardNumber UNIQUE ([CardNumber])
);
GO

-- Графік роботи (дані)
CREATE TABLE dbo.[DoctorSchedule]
(
    [ScheduleId]         INT IDENTITY(1,1) NOT NULL,
    [DoctorId]           INT NOT NULL,
    [WorkDate]           DATE NOT NULL,
    [StartTime]          TIME(0) NOT NULL,
    [EndTime]            TIME(0) NOT NULL,
    [IsCancelled]        BIT NOT NULL CONSTRAINT DF_DoctorSchedule_IsCancelled DEFAULT (0),
    [Note]               NVARCHAR(300) NULL,
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_DoctorSchedule_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_DoctorSchedule PRIMARY KEY CLUSTERED ([ScheduleId]),
    CONSTRAINT UQ_DoctorSchedule_DcDoctor_Date_Start UNIQUE ([DoctorId], [WorkDate], [StartTime]),
    CONSTRAINT CK_DoctorSchedule_Time CHECK (EndTime > StartTime)
);
GO

-- Слот прийому (дані)
CREATE TABLE dbo.[TimeSlot]
(
    [SlotId]             INT IDENTITY(1,1) NOT NULL,
    [ScheduleId]         INT NOT NULL,
    [StartTime]          TIME(0) NOT NULL,
    [EndTime]            TIME(0) NOT NULL,
    [IsBlocked]          BIT NOT NULL CONSTRAINT DF_TimeSlot_IsBlocked DEFAULT (0),
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_TimeSlot_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_TimeSlot PRIMARY KEY CLUSTERED ([SlotId]),
    CONSTRAINT UQ_TimeSlot_Schedule_Start UNIQUE ([ScheduleId], [StartTime]),
    CONSTRAINT CK_TimeSlot_Time CHECK (EndTime > StartTime)
);
GO

-- Запис на прийом (дані)
-- PatientUserId - ідентифікатор людини-пацієнта, CreatedByUserId - хто створив запис
-- (сам пацієнт онлайн або працівник реєстратури). Обидва - UserId з DcUser,
-- тому статистику по людині можна рахувати по одному ідентифікатору.
CREATE TABLE dbo.[Appointment]
(
    [AppointmentId]      INT IDENTITY(1,1) NOT NULL,
    [SlotId]             INT NOT NULL,
    [PatientUserId]      INT NOT NULL,
    [StatusId]           TINYINT NOT NULL CONSTRAINT DF_Appointment_StatusId DEFAULT (1),
    [Channel]            VARCHAR(10) NOT NULL,
    [Reason]             NVARCHAR(500) NULL,
    [CreatedByUserId]    INT NOT NULL,
    [RescheduledFromId]  INT NULL,
    [SysCreatedAt]       DATETIME2(0) NOT NULL CONSTRAINT DF_Appointment_SysCreatedAt DEFAULT (SYSDATETIME()),
    [SysUpdatedAt]       DATETIME2(0) NULL,
    CONSTRAINT PK_Appointment PRIMARY KEY CLUSTERED ([AppointmentId]),
    CONSTRAINT CK_Appointment_Channel CHECK (Channel IN ('ONLINE','REGISTRY'))
);
GO

-- Стан візиту (історія статусів запису) (дані)
CREATE TABLE dbo.[AppointmentStatusHistory]
(
    [HistoryId]          BIGINT IDENTITY(1,1) NOT NULL,
    [AppointmentId]      INT NOT NULL,
    [StatusId]           TINYINT NOT NULL,
    [ChangedAt]          DATETIME2(0) NOT NULL CONSTRAINT DF_AppointmentStatusHistory_ChangedAt DEFAULT (SYSDATETIME()),
    [ChangedByUserId]    INT NULL,
    [Comment]            NVARCHAR(300) NULL,
    CONSTRAINT PK_AppointmentStatusHistory PRIMARY KEY CLUSTERED ([HistoryId])
);
GO

-- Знімок завантаженості (дані (агреговані))
CREATE TABLE dbo.[DepartmentLoadSnapshot]
(
    [SnapshotId]         BIGINT IDENTITY(1,1) NOT NULL,
    [DepartmentId]       INT NOT NULL,
    [CapturedAt]         DATETIME2(0) NOT NULL,
    [DoctorsOnDuty]      SMALLINT NOT NULL,
    [SlotsTotal]         INT NOT NULL,
    [SlotsBooked]        INT NOT NULL,
    [PatientsWaiting]    INT NOT NULL,
    [PatientsServed]     INT NOT NULL,
    [CancelledCount]     INT NOT NULL,
    [NoShowCount]        INT NOT NULL,
    [AvgWaitMin]         DECIMAL(6,1) NULL,
    CONSTRAINT PK_DepartmentLoadSnapshot PRIMARY KEY CLUSTERED ([SnapshotId]),
    CONSTRAINT UQ_LoadSnapshot_Dept_Time UNIQUE ([DepartmentId], [CapturedAt]),
    CONSTRAINT CK_LoadSnapshot_Slots CHECK (SlotsBooked BETWEEN 0 AND SlotsTotal)
);
GO

-- Журнал аудиту (службова)
CREATE TABLE dbo.[AuditLog]
(
    [LogId]              BIGINT IDENTITY(1,1) NOT NULL,
    [UserId]             INT NULL,
    [EventTime]          DATETIME2(3) NOT NULL CONSTRAINT DF_AuditLog_EventTime DEFAULT (SYSDATETIME()),
    [Action]             VARCHAR(30) NOT NULL,
    [EntityName]         VARCHAR(50) NULL,
    [EntityId]           BIGINT NULL,
    [OldValue]           NVARCHAR(MAX) NULL,
    [NewValue]           NVARCHAR(MAX) NULL,
    [IpAddress]          VARCHAR(45) NULL,
    CONSTRAINT PK_AuditLog PRIMARY KEY CLUSTERED ([LogId])
);
GO

-- ---------------------------------------------------------------------
-- 3. Зовнішні ключі (відношення між таблицями)
-- ---------------------------------------------------------------------

ALTER TABLE dbo.[RtUserRole] ADD CONSTRAINT FK_RtUserRole_DcUser
    FOREIGN KEY ([UserId]) REFERENCES dbo.[DcUser] ([UserId]);
ALTER TABLE dbo.[RtUserRole] ADD CONSTRAINT FK_RtUserRole_DcRole
    FOREIGN KEY ([RoleId]) REFERENCES dbo.[DcRole] ([RoleId]);
ALTER TABLE dbo.[DcDepartment] ADD CONSTRAINT FK_DcDepartment_DcHospital
    FOREIGN KEY ([HospitalId]) REFERENCES dbo.[DcHospital] ([HospitalId]);
ALTER TABLE dbo.[DcEmployee] ADD CONSTRAINT FK_DcEmployee_DcUser
    FOREIGN KEY ([UserId]) REFERENCES dbo.[DcUser] ([UserId]);
ALTER TABLE dbo.[DcEmployee] ADD CONSTRAINT FK_DcEmployee_DcHospital
    FOREIGN KEY ([HospitalId]) REFERENCES dbo.[DcHospital] ([HospitalId]);
ALTER TABLE dbo.[DcEmployee] ADD CONSTRAINT FK_DcEmployee_DcDepartment
    FOREIGN KEY ([DepartmentId], [HospitalId]) REFERENCES dbo.[DcDepartment] ([DepartmentId], [HospitalId]);
ALTER TABLE dbo.[DcDoctor] ADD CONSTRAINT FK_DcDoctor_DcEmployee
    FOREIGN KEY ([EmployeeId]) REFERENCES dbo.[DcEmployee] ([EmployeeId]);
ALTER TABLE dbo.[DcDoctor] ADD CONSTRAINT FK_DcDoctor_DcSpecialty
    FOREIGN KEY ([SpecialtyId]) REFERENCES dbo.[DcSpecialty] ([SpecialtyId]);
ALTER TABLE dbo.[DcPatient] ADD CONSTRAINT FK_DcPatient_DcUser
    FOREIGN KEY ([UserId]) REFERENCES dbo.[DcUser] ([UserId]);
ALTER TABLE dbo.[DoctorSchedule] ADD CONSTRAINT FK_DoctorSchedule_DcDoctor
    FOREIGN KEY ([DoctorId]) REFERENCES dbo.[DcDoctor] ([DoctorId]);
ALTER TABLE dbo.[TimeSlot] ADD CONSTRAINT FK_TimeSlot_DoctorSchedule
    FOREIGN KEY ([ScheduleId]) REFERENCES dbo.[DoctorSchedule] ([ScheduleId])
    ON DELETE CASCADE;
ALTER TABLE dbo.[Appointment] ADD CONSTRAINT FK_Appointment_TimeSlot
    FOREIGN KEY ([SlotId]) REFERENCES dbo.[TimeSlot] ([SlotId]);
ALTER TABLE dbo.[Appointment] ADD CONSTRAINT FK_Appointment_DcPatient
    FOREIGN KEY ([PatientUserId]) REFERENCES dbo.[DcPatient] ([UserId]);
ALTER TABLE dbo.[Appointment] ADD CONSTRAINT FK_Appointment_DcAppointmentStatus
    FOREIGN KEY ([StatusId]) REFERENCES dbo.[DcAppointmentStatus] ([StatusId]);
ALTER TABLE dbo.[Appointment] ADD CONSTRAINT FK_Appointment_DcUser_CreatedBy
    FOREIGN KEY ([CreatedByUserId]) REFERENCES dbo.[DcUser] ([UserId]);
ALTER TABLE dbo.[Appointment] ADD CONSTRAINT FK_Appointment_Appointment
    FOREIGN KEY ([RescheduledFromId]) REFERENCES dbo.[Appointment] ([AppointmentId]);
ALTER TABLE dbo.[AppointmentStatusHistory] ADD CONSTRAINT FK_AppointmentStatusHistory_Appointment
    FOREIGN KEY ([AppointmentId]) REFERENCES dbo.[Appointment] ([AppointmentId]);
ALTER TABLE dbo.[AppointmentStatusHistory] ADD CONSTRAINT FK_AppointmentStatusHistory_DcAppointmentStatus
    FOREIGN KEY ([StatusId]) REFERENCES dbo.[DcAppointmentStatus] ([StatusId]);
ALTER TABLE dbo.[AppointmentStatusHistory] ADD CONSTRAINT FK_AppointmentStatusHistory_DcUser
    FOREIGN KEY ([ChangedByUserId]) REFERENCES dbo.[DcUser] ([UserId]);
ALTER TABLE dbo.[DepartmentLoadSnapshot] ADD CONSTRAINT FK_DepartmentLoadSnapshot_DcDepartment
    FOREIGN KEY ([DepartmentId]) REFERENCES dbo.[DcDepartment] ([DepartmentId]);
ALTER TABLE dbo.[AuditLog] ADD CONSTRAINT FK_AuditLog_DcUser
    FOREIGN KEY ([UserId]) REFERENCES dbo.[DcUser] ([UserId]);
GO

-- ---------------------------------------------------------------------
-- 4. Індекси
-- ---------------------------------------------------------------------

-- унікальні ідентифікатори людини (NULL допускається, але повторів бути не може)
CREATE UNIQUE NONCLUSTERED INDEX UX_DcUser_Email
    ON dbo.[DcUser] ([Email])
    WHERE Email IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX UX_DcUser_Rnokpp
    ON dbo.[DcUser] ([Rnokpp])
    WHERE Rnokpp IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX UX_DcUser_PassportNo
    ON dbo.[DcUser] ([PassportNo])
    WHERE PassportNo IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX UX_DcUser_EsozPersonId
    ON dbo.[DcUser] ([EsozPersonId])
    WHERE EsozPersonId IS NOT NULL;
-- на один слот може бути лише один активний запис (заплановано / прибув / прийом розпочато / завершено)
CREATE UNIQUE NONCLUSTERED INDEX UX_Appointment_ActiveSlot
    ON dbo.[Appointment] ([SlotId])
    WHERE StatusId IN (1, 2, 3, 4);
-- запис може бути перенесено лише в один новий запис
CREATE UNIQUE NONCLUSTERED INDEX UX_Appointment_RescheduledFrom
    ON dbo.[Appointment] ([RescheduledFromId])
    WHERE RescheduledFromId IS NOT NULL;

-- пошук людини: ПІБ + дата народження (як в картотеці)
CREATE NONCLUSTERED INDEX IX_DcUser_FullName ON dbo.[DcUser] ([LastName], [FirstName], [BirthDate]);
CREATE NONCLUSTERED INDEX IX_DcUser_Phone ON dbo.[DcUser] ([Phone]);
CREATE NONCLUSTERED INDEX IX_RtUserRole_RoleId ON dbo.[RtUserRole] ([RoleId]);
CREATE NONCLUSTERED INDEX IX_DcEmployee_HospitalId ON dbo.[DcEmployee] ([HospitalId]);
CREATE NONCLUSTERED INDEX IX_DcEmployee_DepartmentId ON dbo.[DcEmployee] ([DepartmentId]);
CREATE NONCLUSTERED INDEX IX_DcDoctor_SpecialtyId ON dbo.[DcDoctor] ([SpecialtyId]);
CREATE NONCLUSTERED INDEX IX_DoctorSchedule_WorkDate ON dbo.[DoctorSchedule] ([WorkDate])
    INCLUDE ([DoctorId], [StartTime], [EndTime], [IsCancelled]);
CREATE NONCLUSTERED INDEX IX_Appointment_PatientUserId ON dbo.[Appointment] ([PatientUserId])
    INCLUDE ([StatusId], [SlotId]);
CREATE NONCLUSTERED INDEX IX_Appointment_StatusId ON dbo.[Appointment] ([StatusId]);
CREATE NONCLUSTERED INDEX IX_Appointment_CreatedByUserId ON dbo.[Appointment] ([CreatedByUserId]);
CREATE NONCLUSTERED INDEX IX_StatusHistory_Appointment ON dbo.[AppointmentStatusHistory] ([AppointmentId], [ChangedAt])
    INCLUDE ([StatusId]);
CREATE NONCLUSTERED INDEX IX_StatusHistory_ChangedAt ON dbo.[AppointmentStatusHistory] ([ChangedAt])
    INCLUDE ([StatusId]);
CREATE NONCLUSTERED INDEX IX_LoadSnapshot_CapturedAt ON dbo.[DepartmentLoadSnapshot] ([CapturedAt]);
CREATE NONCLUSTERED INDEX IX_AuditLog_EventTime ON dbo.[AuditLog] ([EventTime]);
CREATE NONCLUSTERED INDEX IX_AuditLog_UserId ON dbo.[AuditLog] ([UserId]);
GO

-- ---------------------------------------------------------------------
-- 5. Уявлення (VIEW)
-- ---------------------------------------------------------------------

-- 5.1 Вільні слоти для онлайн-запису (публічна інформація)
CREATE VIEW dbo.vFreeSlots
AS
SELECT  ts.SlotId,
        h.HospitalId, h.Name                       AS HospitalName,
        d.DepartmentId, d.Name                     AS DepartmentName,
        doc.DoctorId,
        u.LastName + N' ' + u.FirstName
            + ISNULL(N' ' + u.MiddleName, N'')     AS DoctorFullName,
        sp.Name                                    AS SpecialtyName,
        doc.Cabinet,
        s.WorkDate,
        ts.StartTime,
        ts.EndTime
FROM    dbo.TimeSlot               ts
JOIN    dbo.DoctorSchedule         s   ON s.ScheduleId  = ts.ScheduleId
JOIN    dbo.DcDoctor               doc ON doc.DoctorId  = s.DoctorId
JOIN    dbo.DcEmployee             e   ON e.EmployeeId  = doc.EmployeeId
JOIN    dbo.DcUser                 u   ON u.UserId      = e.UserId
JOIN    dbo.DcSpecialty            sp  ON sp.SpecialtyId = doc.SpecialtyId
JOIN    dbo.DcDepartment           d   ON d.DepartmentId = e.DepartmentId
JOIN    dbo.DcHospital             h   ON h.HospitalId  = e.HospitalId
WHERE   ts.IsBlocked = 0
  AND   s.IsCancelled = 0
  AND   e.IsActive = 1
  AND   doc.AcceptsOnline = 1
  AND   (s.WorkDate > CAST(GETDATE() AS DATE)
         OR (s.WorkDate = CAST(GETDATE() AS DATE) AND ts.StartTime > CAST(GETDATE() AS TIME(0))))
  AND   NOT EXISTS (SELECT 1
                    FROM   dbo.Appointment a
                    JOIN   dbo.DcAppointmentStatus st ON st.StatusId = a.StatusId
                    WHERE  a.SlotId = ts.SlotId
                      AND  st.OccupiesSlot = 1);
GO

-- 5.2 Поточна завантаженість лікарів (на сьогодні)
CREATE VIEW dbo.vDoctorLoadToday
AS
SELECT  doc.DoctorId,
        e.HospitalId,
        e.DepartmentId,
        u.LastName + N' ' + u.FirstName                          AS DoctorName,
        COUNT(ts.SlotId)                                         AS SlotsTotal,
        SUM(CASE WHEN st.OccupiesSlot = 1 THEN 1 ELSE 0 END)     AS SlotsBooked,
        SUM(CASE WHEN a.StatusId = 2 THEN 1 ELSE 0 END)          AS PatientsWaiting,
        SUM(CASE WHEN a.StatusId = 3 THEN 1 ELSE 0 END)          AS PatientsInProgress,
        SUM(CASE WHEN a.StatusId = 4 THEN 1 ELSE 0 END)          AS PatientsServed,
        CAST(100.0 * SUM(CASE WHEN st.OccupiesSlot = 1 THEN 1 ELSE 0 END)
             / NULLIF(COUNT(ts.SlotId), 0) AS DECIMAL(5,1))      AS LoadPercent
FROM    dbo.DcDoctor               doc
JOIN    dbo.DcEmployee             e  ON e.EmployeeId = doc.EmployeeId
JOIN    dbo.DcUser                 u  ON u.UserId     = e.UserId
JOIN    dbo.DoctorSchedule         s  ON s.DoctorId   = doc.DoctorId
                             AND s.WorkDate   = CAST(GETDATE() AS DATE)
                             AND s.IsCancelled = 0
JOIN    dbo.TimeSlot               ts ON ts.ScheduleId = s.ScheduleId
LEFT JOIN dbo.Appointment            a  ON a.SlotId = ts.SlotId
                             AND a.StatusId IN (1, 2, 3, 4)
LEFT JOIN dbo.DcAppointmentStatus    st ON st.StatusId = a.StatusId
GROUP BY doc.DoctorId, e.HospitalId, e.DepartmentId, u.LastName, u.FirstName;
GO

-- 5.3 Історія звернень пацієнта (електронна картотека)
CREATE VIEW dbo.vPatientVisitHistory
AS
SELECT  a.AppointmentId,
        pu.UserId                       AS PatientUserId,
        p.CardNumber,
        pu.LastName + N' ' + pu.FirstName AS PatientName,
        s.WorkDate                      AS VisitDate,
        ts.StartTime,
        h.HospitalId,
        h.Name                          AS HospitalName,
        sp.Name                         AS SpecialtyName,
        du.LastName + N' ' + du.FirstName AS DoctorName,
        st.Name                         AS StatusName,
        t.ArrivedAt,
        t.StartedAt,
        t.FinishedAt,
        DATEDIFF(MINUTE, t.ArrivedAt, t.StartedAt) AS WaitMinutes
FROM    dbo.Appointment            a
JOIN    dbo.DcPatient              p   ON p.UserId      = a.PatientUserId
JOIN    dbo.DcUser                 pu  ON pu.UserId     = p.UserId
JOIN    dbo.DcAppointmentStatus    st  ON st.StatusId   = a.StatusId
JOIN    dbo.TimeSlot               ts  ON ts.SlotId     = a.SlotId
JOIN    dbo.DoctorSchedule         s   ON s.ScheduleId  = ts.ScheduleId
JOIN    dbo.DcDoctor               doc ON doc.DoctorId  = s.DoctorId
JOIN    dbo.DcEmployee             e   ON e.EmployeeId  = doc.EmployeeId
JOIN    dbo.DcUser                 du  ON du.UserId     = e.UserId
JOIN    dbo.DcSpecialty            sp  ON sp.SpecialtyId = doc.SpecialtyId
JOIN    dbo.DcHospital             h   ON h.HospitalId  = e.HospitalId
OUTER APPLY (SELECT MAX(CASE WHEN sh.StatusId = 2 THEN sh.ChangedAt END) AS ArrivedAt,
                    MAX(CASE WHEN sh.StatusId = 3 THEN sh.ChangedAt END) AS StartedAt,
                    MAX(CASE WHEN sh.StatusId = 4 THEN sh.ChangedAt END) AS FinishedAt
             FROM   dbo.AppointmentStatusHistory sh
             WHERE  sh.AppointmentId = a.AppointmentId) t;
GO

-- 5.4 Статистика по людині: скільки записів у неї як у пацієнта
--     і скільки записів вона створила (наприклад як працівник реєстратури).
--     Рахується по одному ідентифікатору UserId, без дублювання людей.
CREATE VIEW dbo.vUserStatistics
AS
SELECT  u.UserId,
        u.LastName + N' ' + u.FirstName + ISNULL(N' ' + u.MiddleName, N'') AS FullName,
        u.BirthDate,
        (SELECT COUNT(*) FROM dbo.Appointment a WHERE a.PatientUserId = u.UserId)   AS AppointmentsAsPatient,
        (SELECT COUNT(*) FROM dbo.Appointment a WHERE a.PatientUserId = u.UserId
                                                 AND a.StatusId = 8)                AS NoShowCount,
        (SELECT COUNT(*) FROM dbo.Appointment a WHERE a.CreatedByUserId = u.UserId) AS AppointmentsCreated,
        (SELECT COUNT(*) FROM dbo.AppointmentStatusHistory h
          WHERE h.ChangedByUserId = u.UserId)                                       AS StatusChanges
FROM    dbo.DcUser u;
GO

-- ---------------------------------------------------------------------
-- 6. Тригер: лікар обов'язково має бути закріплений за відділенням
-- ---------------------------------------------------------------------
CREATE TRIGGER dbo.trg_DcDoctor_RequireDepartment
ON dbo.DcDoctor
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1
               FROM   inserted i
               JOIN   dbo.DcEmployee e ON e.EmployeeId = i.EmployeeId
               WHERE  e.DepartmentId IS NULL)
    BEGIN
        RAISERROR(N'Працівник, який веде прийом, має бути закріплений за відділенням (DcEmployee.DepartmentId).', 16, 1);
        ROLLBACK TRANSACTION;
    END
END;
GO

-- ---------------------------------------------------------------------
-- 7. Тригер: поточний статус запису = останній запис в історії статусів
-- ---------------------------------------------------------------------
CREATE TRIGGER dbo.trg_StatusHistory_SyncAppointment
ON dbo.AppointmentStatusHistory
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE a
    SET    a.StatusId     = last.StatusId,
           a.SysUpdatedAt = SYSDATETIME()
    FROM   dbo.Appointment a
    JOIN  (SELECT i.AppointmentId,
                  i.StatusId,
                  ROW_NUMBER() OVER (PARTITION BY i.AppointmentId
                                     ORDER BY i.ChangedAt DESC, i.HistoryId DESC) AS rn
           FROM   inserted i) last
           ON last.AppointmentId = a.AppointmentId
          AND last.rn = 1;
END;
GO

-- ---------------------------------------------------------------------
-- 8. Процедура моніторингу: знімок завантаженості відділень на поточний момент.
--    Запускається кожні 15 хвилин завданням SQL Server Agent
--    (або планувальником серверної частини) протягом робочого дня.
-- ---------------------------------------------------------------------
CREATE PROCEDURE dbo.usp_CaptureDepartmentLoad
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @now   DATETIME2(0) = SYSDATETIME();
    DECLARE @today DATE         = CAST(@now AS DATE);

    INSERT INTO dbo.DepartmentLoadSnapshot
           (DepartmentId, CapturedAt, DoctorsOnDuty, SlotsTotal, SlotsBooked,
            PatientsWaiting, PatientsServed, CancelledCount, NoShowCount, AvgWaitMin)
    SELECT  e.DepartmentId,
            @now,
            COUNT(DISTINCT s.DoctorId),
            COUNT(DISTINCT ts.SlotId),
            COUNT(DISTINCT CASE WHEN a.StatusId IN (1, 2, 3, 4) THEN ts.SlotId END),
            SUM(CASE WHEN a.StatusId = 2 THEN 1 ELSE 0 END),
            SUM(CASE WHEN a.StatusId = 4 THEN 1 ELSE 0 END),
            SUM(CASE WHEN a.StatusId IN (5, 6) THEN 1 ELSE 0 END),
            SUM(CASE WHEN a.StatusId = 8 THEN 1 ELSE 0 END),
            CAST(AVG(CAST(w.WaitMin AS DECIMAL(9,1))) AS DECIMAL(6,1))
    FROM    dbo.DcEmployee       e
    JOIN    dbo.DcDoctor         doc ON doc.EmployeeId = e.EmployeeId
    JOIN    dbo.DoctorSchedule s   ON s.DoctorId     = doc.DoctorId
                                  AND s.WorkDate     = @today
                                  AND s.IsCancelled  = 0
    JOIN    dbo.TimeSlot       ts  ON ts.ScheduleId  = s.ScheduleId
    LEFT JOIN dbo.Appointment  a   ON a.SlotId       = ts.SlotId
    OUTER APPLY (SELECT DATEDIFF(MINUTE,
                            MAX(CASE WHEN h.StatusId = 2 THEN h.ChangedAt END),
                            MAX(CASE WHEN h.StatusId = 3 THEN h.ChangedAt END)) AS WaitMin
                 FROM   dbo.AppointmentStatusHistory h
                 WHERE  h.AppointmentId = a.AppointmentId) w
    WHERE   e.DepartmentId IS NOT NULL
    GROUP BY e.DepartmentId;
END;
GO

-- ---------------------------------------------------------------------
-- 9. Початкове заповнення довідників
-- ---------------------------------------------------------------------

INSERT INTO dbo.[DcRole] ([Code], [Name])
VALUES (N'PATIENT', N'Пацієнт'),
       (N'DOCTOR', N'Медичний працівник'),
       (N'REGISTRAR', N'Працівник реєстратури'),
       (N'HOSPITAL_ADMIN', N'Адміністрація лікарні'),
       (N'SYSTEM_ADMIN', N'Адміністратор системи');

INSERT INTO dbo.[DcAppointmentStatus] ([StatusId], [Code], [Name], [OccupiesSlot])
VALUES (1, N'SCHEDULED', N'Заплановано', 1),
       (2, N'ARRIVED', N'Пацієнт прибув', 1),
       (3, N'IN_PROGRESS', N'Прийом розпочато', 1),
       (4, N'COMPLETED', N'Прийом завершено', 1),
       (5, N'CANCELLED_PATIENT', N'Скасовано пацієнтом', 0),
       (6, N'CANCELLED_CLINIC', N'Скасовано закладом', 0),
       (7, N'RESCHEDULED', N'Перенесено', 0),
       (8, N'NO_SHOW', N'Пацієнт не з''явився', 0);

INSERT INTO dbo.[DcSpecialty] ([Name])
VALUES (N'Сімейний лікар'),
       (N'Терапевт'),
       (N'Педіатр'),
       (N'Хірург'),
       (N'Кардіолог'),
       (N'Невролог'),
       (N'Офтальмолог'),
       (N'Отоларинголог'),
       (N'Ендокринолог'),
       (N'Травматолог');

GO

PRINT N'База даних ERegistratura успішно створена.';
GO
