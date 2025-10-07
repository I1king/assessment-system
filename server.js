const express = require('express');
const bodyParser = require('body-parser');
const path = require('path'); // ИСПРАВЛЕНО
const fs = require('fs');
const session = require('express-session');
const { loadQuestions, loadGrades, loadQuestionsFromDB, loadGradesFromDB, loadIdpData } = require('./utils/dataLoader');
const db = require('./database.js');
const { getSkillGrade, determineOverallGrade } = require('./utils/assessmentLogic');

const app = express();
const port = 3000;

// Конфигурация пароля для админки
const ADMIN_PASSWORD = 'ZWOn5_J3T9'; // В продакшене лучше использовать переменные окружения

const PATHS = {
    QUESTIONS: 'Вопросы.xlsx',
    GRADES: 'Грейды.xlsx',
    IDP: 'ИПР.xlsx'
};

app.use(express.static('public'));
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Конфигурация сессий
app.use(session({
    secret: 'assessment-system-secret-key-2024',
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: false, // В продакшене с HTTPS должно быть true
        maxAge: 24 * 60 * 60 * 1000 // 24 часа
    }
}));

let questionsData = [];
let gradeData = {};

function initializeData() {
    try {
        // Сначала синхронизируем базу данных с Excel файлами
        syncDatabaseWithExcel();
        
        // Затем загружаем данные из базы данных
        questionsData = loadQuestionsFromDB();
        gradeData = loadGradesFromDB();
        
        console.log('Статические данные (вопросы, грейды) успешно загружены из Excel файлов.');
    } catch (error) {
        console.error('Критическая ошибка при загрузке статических данных:', error);
        process.exit(1);
    }
}

function syncDatabaseWithExcel() {
    try {
        console.log('Синхронизация базы данных с Excel файлами...');
        
        // 1. Синхронизация навыков
        const skillsMap = {};
        questionsData.forEach(skill => {
            if (skill.id && skill.name) {
                skillsMap[skill.id] = skill.name;
            }
        });
        
        let skillsUpdatedCount = 0;
        Object.entries(skillsMap).forEach(([skillId, skillName]) => {
            const result = db.updateSkillName(skillId, skillName);
            if (result.changes > 0) {
                skillsUpdatedCount++;
                console.log(`Обновлен навык ID ${skillId}: "${skillName}"`);
            }
        });
        
    // 2. Синхронизация вопросов с базой данных
    try {
        console.log('Синхронизация вопросов с базой данных...');
        const { exec } = require('child_process');
        
        exec('node import-questions.js', { cwd: __dirname }, (error, stdout, stderr) => {
            if (error) {
                console.warn('Предупреждение: Не удалось синхронизировать вопросы:', error.message);
            } else {
                console.log('✅ Вопросы успешно синхронизированы с базой данных');
            }
        });
    } catch (questionsError) {
        console.warn('Предупреждение: Не удалось синхронизировать вопросы:', questionsError.message);
    }
    
    // 3. Синхронизация грейдов
    try {
        console.log('Синхронизация грейдов с базой данных...');
        const { exec } = require('child_process');
        
        exec('node import-grades.js', { cwd: __dirname }, (error, stdout, stderr) => {
            if (error) {
                console.warn('Предупреждение: Не удалось синхронизировать грейды:', error.message);
            } else {
                console.log('✅ Грейды успешно синхронизированы с базой данных');
            }
        });
    } catch (gradesError) {
        console.warn('Предупреждение: Не удалось синхронизировать грейды:', gradesError.message);
    }
    
    // 4. Синхронизация ИПР шаблонов
    try {
        console.log('Синхронизация ИПР шаблонов с базой данных...');
        const { exec } = require('child_process');
        
        exec('node import-idp-templates.js', { cwd: __dirname }, (error, stdout, stderr) => {
            if (error) {
                console.warn('Предупреждение: Не удалось синхронизировать ИПР шаблоны:', error.message);
            } else {
                console.log('✅ ИПР шаблоны успешно синхронизированы с базой данных');
            }
        });
    } catch (idpError) {
        console.warn('Предупреждение: Не удалось синхронизировать ИПР шаблоны:', idpError.message);
    }
        
        // Итоговый отчет
        if (skillsUpdatedCount > 0) {
            console.log(`✅ Синхронизация завершена:`);
            console.log(`   - Навыков обновлено: ${skillsUpdatedCount}`);
            console.log(`   - Данные из Excel файлов импортированы в базу данных`);
        } else {
            console.log('✅ База данных синхронизирована с Excel файлами.');
        }
        
    } catch (error) {
        console.error('Ошибка синхронизации базы данных:', error);
        // Не останавливаем сервер, если синхронизация не удалась
    }
}
initializeData();

function getNextGrade(currentGrade, gradeOrder) {
    const currentIndex = gradeOrder.indexOf(currentGrade);
    if (currentIndex === -1) return null;
    
    // Ищем следующий достижимый грейд
    for (let i = currentIndex + 1; i < gradeOrder.length; i++) {
        const nextGrade = gradeOrder[i];
        // Для простоты возвращаем следующий грейд в порядке
        // Логика проверки достижимости должна быть в findBlockingSkills
        return nextGrade;
    }
    
    return null;
}

function findBlockingSkills(skillGradesByName, nextGrade, gradeData) {
    if (!nextGrade || !gradeData.grades[nextGrade]) return [];
    
    const requirements = gradeData.grades[nextGrade];
    const blockingSkills = [];
    
    for (const [skillId, requiredGrade] of Object.entries(requirements)) {
        const skillInfo = questionsData.find(s => s.id == skillId);
        if(!skillInfo) continue;

        const skillName = skillInfo.name;
        const userGrade = skillGradesByName[skillName] || 0;

        if (userGrade < requiredGrade) {
            blockingSkills.push({ skill: skillName, userGrade: userGrade, requiredGrade: requiredGrade });
        }
    }
    return blockingSkills;
}

function getSkillGradeFromAnswers(answers) {
    let grade = 0;
    for (let level = 4; level >= 1; level--) {
        if (answers[level] === 'yes') {
            grade = level;
            break;
        }
    }
    return grade;
}

// Middleware для проверки авторизации админки
function requireAdminAuth(req, res, next) {
    if (req.path === '/admin-login.html' || req.path === '/api/admin/login') {
        return next();
    }
    
    if (req.path.startsWith('/admin') || req.path.startsWith('/api/admin')) {
        if (req.session && req.session.isAdmin) {
            return next();
        } else {
            return res.status(401).json({ error: 'Требуется авторизация' });
        }
    }
    
    next();
}

// Применяем middleware аутентификации только к защищенным роутам
app.use('/api/admin', requireAdminAuth);

// API для перезагрузки данных
app.post('/api/admin/reload-data', (req, res) => {
    try {
        console.log('Перезагрузка данных...');
        
        // Перезагружаем данные из базы данных
        questionsData = loadQuestionsFromDB();
        gradeData = loadGradesFromDB();
        
        console.log('Данные успешно перезагружены');
        console.log('questionsData length:', questionsData.length);
        console.log('gradeData keys:', Object.keys(gradeData));
        
        res.json({ 
            message: 'Данные успешно перезагружены',
            questionsCount: questionsData.length,
            gradesCount: Object.keys(gradeData.grades || {}).length
        });
    } catch (error) {
        console.error('Ошибка при перезагрузке данных:', error);
        res.status(500).json({ error: 'Ошибка при перезагрузке данных: ' + error.message });
    }
});

// Упрощенная система без блокировок

// API для импорта конкретного типа данных в базу
app.post('/api/admin/import-to-db', async (req, res) => {
    try {
        const { type } = req.body;
        
        if (!type) {
            return res.status(400).json({ error: 'Тип данных не указан' });
        }
        
        console.log(`Запуск импорта ${type} в базу данных...`);
        
        const { exec } = require('child_process');
        const util = require('util');
        const execPromise = util.promisify(exec);
        
        let scriptName = '';
        let dataName = '';
        
        switch (type) {
            case 'questions':
                scriptName = 'import-questions.js';
                dataName = 'вопросов';
                break;
            case 'grades':
                scriptName = 'import-grades.js';
                dataName = 'грейдов';
                break;
            case 'idp':
                scriptName = 'import-idp-templates.js';
                dataName = 'ИПР шаблонов';
                break;
            default:
                return res.status(400).json({ error: 'Неверный тип данных' });
        }
        
        try {
            console.log(`Импорт ${dataName}...`);
            const { stdout, stderr } = await execPromise(`node ${scriptName}`, { cwd: __dirname });
            
            if (stderr) {
                console.warn(`Предупреждения при импорте ${dataName}:`, stderr);
            }
            
            console.log(`✅ ${dataName} успешно импортированы`);
            
            // Перезагружаем данные из базы
            if (type === 'questions') {
                questionsData = loadQuestionsFromDB();
            } else if (type === 'grades') {
                gradeData = loadGradesFromDB();
            }
            
            res.json({ 
                success: true,
                message: `${dataName} успешно импортированы в базу данных`,
                type: type
            });
            
        } catch (importError) {
            console.error(`Ошибка импорта ${dataName}:`, importError);
            res.status(500).json({ 
                error: `Ошибка при импорте ${dataName}: ${importError.message}` 
            });
        }
        
    } catch (error) {
        console.error('Ошибка импорта:', error);
        res.status(500).json({ error: 'Ошибка импорта: ' + error.message });
    }
});



function getNextGrade(currentGrade, gradeOrder) {
    const currentIndex = gradeOrder.indexOf(currentGrade);
    if (currentIndex === -1) return null;
    
    // Ищем следующий достижимый грейд
    for (let i = currentIndex + 1; i < gradeOrder.length; i++) {
        const nextGrade = gradeOrder[i];
        // Для простоты возвращаем следующий грейд в порядке
        // Логика проверки достижимости должна быть в findBlockingSkills
        return nextGrade;
    }
    
    return null;
}

function findBlockingSkills(skillGradesByName, nextGrade, gradeData) {
    if (!nextGrade || !gradeData.grades[nextGrade]) return [];
    
    const requirements = gradeData.grades[nextGrade];
    const blockingSkills = [];
    
    for (const [skillId, requiredGrade] of Object.entries(requirements)) {
        const skillInfo = questionsData.find(s => s.id == skillId);
        if(!skillInfo) continue;

        const skillName = skillInfo.name;
        const userGrade = skillGradesByName[skillName] || 0;

        if (userGrade < requiredGrade) {
            blockingSkills.push({ skill: skillName, userGrade: userGrade, requiredGrade: requiredGrade });
        }
    }
    return blockingSkills;
}

function getSkillGradeFromAnswers(answers) {
    let grade = 0;
    for (let level = 4; level >= 1; level--) {
        if (answers[level] === 'yes') {
            grade = level;
            break;
        }
    }
    return grade;
}

// API для входа в админку
app.post('/api/admin/login', (req, res) => {
    try {
        const { password } = req.body;
        
        if (!password) {
            return res.status(400).json({ error: 'Пароль не указан' });
        }
        
        if (password === ADMIN_PASSWORD) {
            req.session.isAdmin = true;
            req.session.adminLoginTime = new Date();
            res.json({ message: 'Успешный вход в админку' });
        } else {
            res.status(401).json({ error: 'Неверный пароль' });
        }
    } catch (error) {
        console.error('Ошибка входа в админку:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// API для выхода из админки
app.post('/api/admin/logout', (req, res) => {
    try {
        req.session.destroy((err) => {
            if (err) {
                console.error('Ошибка при выходе:', err);
                return res.status(500).json({ error: 'Ошибка при выходе' });
            }
            res.json({ message: 'Успешный выход' });
        });
    } catch (error) {
        console.error('Ошибка выхода из админки:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// API для проверки авторизации
app.get('/api/admin/check-auth', (req, res) => {
    try {
        if (req.session && req.session.isAdmin) {
            res.json({ authenticated: true });
        } else {
            res.status(401).json({ authenticated: false });
        }
    } catch (error) {
        console.error('Ошибка проверки авторизации:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

app.get('/api/users', (req, res) => {
    try {
        const users = db.getUsers();
        // Получаем UUID для каждого пользователя
        const usersWithUuid = users.map(u => {
            const uuid = db.getUserUuidById(u.id);
            return { ID: u.id, Имя: u.name, UUID: uuid };
        });
        res.json(usersWithUuid);
    } catch (error) {
        res.status(500).json({ error: 'Не удалось загрузить список пользователей' });
    }
});

app.post('/api/users/add', (req, res) => {
    try {
        const { name } = req.body;
        if (!name || name.trim() === '') {
            return res.status(400).json({ error: 'Имя пользователя не может быть пустым.' });
        }
        const newUser = db.addUser(name.trim());
        res.status(201).json(newUser);
    } catch (error) {
        console.error('Ошибка при добавлении пользователя:', error);
        res.status(500).json({ error: 'Не удалось добавить пользователя.' });
    }
});

app.delete('/api/users/:id', (req, res) => {
    try {
        const userId = req.params.id;
        const changes = db.deleteUser(userId);
        if (changes > 0) {
            res.json({ message: 'Пользователь успешно удален.' });
        } else {
            res.status(404).json({ error: 'Пользователь не найден.' });
        }
    } catch (error) {
        console.error('Ошибка при удалении пользователя:', error);
        res.status(500).json({ error: 'Не удалось удалить пользователя.' });
    }
});

// API для очистки всех данных пользователей
app.delete('/api/admin/clear-all-user-data', (req, res) => {
    try {
        const result = db.clearAllUserData();
        res.json({ 
            message: `Все данные пользователей очищены! Удалено записей: ${result.totalDeletedRecords}, пользователей сброшено: ${result.usersReset}`,
            deletedRecords: result.totalDeletedRecords,
            usersReset: result.usersReset
        });
    } catch (error) {
        console.error('Ошибка при очистке всех данных пользователей:', error);
        res.status(500).json({ error: 'Не удалось очистить данные пользователей.' });
    }
});

// API для перезагрузки сервера
app.post('/api/admin/restart-server', (req, res) => {
    try {
        console.log('=== ЗАПРОС НА ПЕРЕЗАГРУЗКУ СЕРВЕРА ===');
        console.log('Инициатор:', req.ip);
        
        // Отправляем ответ клиенту до перезагрузки
        res.json({ 
            message: 'Сервер будет перезагружен через 2 секунды...',
            timestamp: new Date().toISOString()
        });
        
        // Запускаем перезагрузку через небольшую задержку
        setTimeout(() => {
            console.log('=== ПЕРЕЗАГРУЗКА СЕРВЕРА ===');
            
            // Перезапускаем сервер через child_process
            const { exec } = require('child_process');
            const path = require('path');
            
            // Запускаем новый процесс сервера в новом окне (Windows)
            exec('start cmd /k "cd /d ' + __dirname + ' && node server.js"', (error) => {
                if (error) {
                    console.error('Ошибка запуска нового сервера:', error);
                } else {
                    console.log('Новый сервер запущен');
                }
            });
            
            // Завершаем текущий процесс
            process.exit(0);
        }, 2000);
        
    } catch (error) {
        console.error('Ошибка при перезагрузке сервера:', error);
        res.status(500).json({ error: 'Не удалось перезагрузить сервер.' });
    }
});

app.get('/api/questions', (req, res) => { 
    res.json({ skills: questionsData }); 
});


app.post('/submit', (req, res) => {
    try {
        const { userId, hindranceText, growthPlanText } = req.body;
        if (!userId) return res.status(400).send('Не указан ID пользователя');
        
        const skillGradesById = {};
        questionsData.forEach(skill => {
            const skillId = skill.id;
            let grade = 0;
            for (let level = 4; level >= 1; level--) {
                if (req.body[`q_${skillId}_${level}`] === 'yes') {
                    grade = level;
                    break;
                }
            }
            skillGradesById[skillId] = grade;
        });
        
        db.saveSkillScores(userId, skillGradesById);

        const skillGradesByName = db.getSkillScoresByUserId(userId, questionsData);
        const overallGrade = determineOverallGrade(skillGradesByName, gradeData, questionsData);
        db.updateUserGrade(userId, overallGrade);
        db.updateUserFeedback(userId, hindranceText, growthPlanText);
        
        const nextGrade = getNextGrade(overallGrade, gradeData.gradeOrder);
        const growthAreas = findBlockingSkills(skillGradesByName, nextGrade, gradeData);

        res.json({ message: "Оценка завершена", growthAreas });
    } catch (error) {
        console.error('КРИТИЧЕСКАЯ ОШИБКА при обработке /submit:', error);
        res.status(500).send('На сервере произошла ошибка.');
    }
});

// Публичный endpoint для получения пользователя (для упрощенной версии)
app.get('/api/user/:id', (req, res) => {
    try {
        const userId = req.params.id;
        const user = db.getUserById(userId);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
        
        // Возвращаем базовую информацию о пользователе
        res.json({
            user: {
                ID: user.id,
                Имя: user.name,
                Последний_Грейд: user.last_grade
            }
        });
    } catch (error) {
        console.error('Ошибка получения пользователя:', error);
        res.status(500).json({ error: 'Внутренняя ошибка сервера' });
    }
});

// НОВЫЕ ENDPOINTS ДЛЯ РАБОТЫ С UUID

// Публичный endpoint для получения пользователя по UUID
app.get('/api/user-uuid/:uuid', (req, res) => {
    try {
        const uuid = req.params.uuid;
        const user = db.getUserByUuid(uuid);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
        
        // Возвращаем базовую информацию о пользователе
        res.json({
            user: {
                ID: user.id,
                Имя: user.name,
                Последний_Грейд: user.last_grade,
                UUID: user.public_uuid
            }
        });
    } catch (error) {
        console.error('Ошибка получения пользователя по UUID:', error);
        res.status(500).json({ error: 'Внутренняя ошибка сервера' });
    }
});

// Получение данных для панели пользователя по UUID
app.get('/api/user-dashboard-uuid/:uuid', (req, res) => {
    console.log('=== API /api/user-dashboard-uuid вызван ===');
    console.log('uuid:', req.params.uuid);
    try {
        const uuid = req.params.uuid;
        const dashboardData = db.getUserDashboardDataByUuid(uuid, questionsData);
        
        if (!dashboardData) {
            return res.status(404).json({ error: 'Пользователь не найден' });
        }
        
        // Добавляем detailedCategoryData как в админке
        const skillGradesByName = dashboardData.skillScores;
        const groupedSkills = {};
        const skillToMainCategoryMap = {};
        const skillNameToIdMap = {};
        
        questionsData.forEach(skill => skillNameToIdMap[skill.name] = skill.id);

        for (const [skillName, grade] of Object.entries(skillGradesByName)) {
            const skillId = skillNameToIdMap[skillName];
            const mainCategory = gradeData.skillToMainCategory?.[skillId] || 'Другое';
            const subCategory = gradeData.skillToSubCategory?.[skillId] || 'Общие';
            
            skillToMainCategoryMap[skillName] = mainCategory;
            
            let chartMainCategory = mainCategory;
            if (chartMainCategory === 'Leadership' || chartMainCategory === 'Soft') {
                chartMainCategory = 'Soft & Leadership';
            }

            if (chartMainCategory && subCategory) {
                if (!groupedSkills[chartMainCategory]) { groupedSkills[chartMainCategory] = {}; }
                if (!groupedSkills[chartMainCategory][subCategory]) { groupedSkills[chartMainCategory][subCategory] = { total: 0, count: 0 }; }
                groupedSkills[chartMainCategory][subCategory].total += grade;
                groupedSkills[chartMainCategory][subCategory].count++;
            }
        }
        
        // Вычисляем точки роста
        const currentGrade = dashboardData.user.last_grade;
        const gradeOrder = Array.isArray(gradeData.gradeOrder) ? gradeData.gradeOrder : [];
        const nextGrade = findAchievableNextGrade(currentGrade, gradeOrder, skillGradesByName, gradeData);
        const growthAreas = findBlockingSkills(skillGradesByName, nextGrade, gradeData);
        
        console.log('=== ОТЛАДКА ТОЧЕК РОСТА ===');
        console.log('currentGrade:', currentGrade);
        console.log('nextGrade:', nextGrade);
        console.log('growthAreas:', growthAreas);
        
        dashboardData.detailedCategoryData = groupedSkills;
        dashboardData.skillToMainCategoryMap = skillToMainCategoryMap;
        dashboardData.growthAreas = growthAreas;
        dashboardData.currentGrade = currentGrade;
        dashboardData.nextGrade = nextGrade;
        
        res.json(dashboardData);
    } catch (error) {
        console.error('Ошибка в /api/user-dashboard-uuid:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

app.get('/api/admin/user/:id', (req, res) => {
    try {
        const userId = req.params.id;
        const user = db.getUserById(userId);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

        const skillGradesByName = db.getSkillScoresByUserId(userId, questionsData);
        // Используем грейд из базы данных, а не пересчитываем
        const currentGrade = user.last_grade || determineOverallGrade(skillGradesByName, gradeData, questionsData);
        
        const gradeOrder = Array.isArray(gradeData.gradeOrder) ? gradeData.gradeOrder : [];
        const nextGrade = findAchievableNextGrade(currentGrade, gradeOrder, skillGradesByName, gradeData);
        const growthAreas = findBlockingSkills(skillGradesByName, nextGrade, gradeData);
        
        let progressPercentage = 100;
        if (nextGrade && gradeData.grades[nextGrade]) {
            const nextGradeRequirements = gradeData.grades[nextGrade];
            const totalSkillsForNextGrade = Object.keys(nextGradeRequirements).length;
            
            if (totalSkillsForNextGrade > 0) {
                const completedSkills = totalSkillsForNextGrade - growthAreas.length;
                progressPercentage = Math.round((completedSkills / totalSkillsForNextGrade) * 100);
            }
        }
        
        const groupedSkills = {};
        const skillToMainCategoryMap = {};
        const skillNameToIdMap = {};
        questionsData.forEach(skill => skillNameToIdMap[skill.name] = skill.id);

        for (const [skillName, grade] of Object.entries(skillGradesByName)) {
            const skillId = skillNameToIdMap[skillName];
            const mainCategory = gradeData.skillToMainCategory?.[skillId] || 'Другое';
            const subCategory = gradeData.skillToSubCategory?.[skillId] || 'Общие';
            
            skillToMainCategoryMap[skillName] = mainCategory;
            
            let chartMainCategory = mainCategory;
            if (chartMainCategory === 'Leadership' || chartMainCategory === 'Soft') {
                chartMainCategory = 'Soft & Leadership';
            }

            if (chartMainCategory && subCategory) {
                if (!groupedSkills[chartMainCategory]) { groupedSkills[chartMainCategory] = {}; }
                if (!groupedSkills[chartMainCategory][subCategory]) { groupedSkills[chartMainCategory][subCategory] = { total: 0, count: 0 }; }
                groupedSkills[chartMainCategory][subCategory].total += grade;
                groupedSkills[chartMainCategory][subCategory].count++;
            }
        }

        res.json({
            user: { ID: user.id, Имя: user.name, 'Последний_Грейд': user.last_grade, hindranceText: user.hindrance_text, growthPlanText: user.growth_plan_text }, 
            skills: skillGradesByName, 
            growthAreas, currentGrade, nextGrade,
            progress: progressPercentage, 
            detailedCategoryData: groupedSkills,
            skillToMainCategoryMap
        });

    } catch (error) {
        console.error(`Ошибка в /api/admin/user/${req.params.id}:`, error);
        res.status(500).json({ error: 'Не удалось загрузить данные пользователя.' });
    }
});

app.post('/api/admin/user/:id/skills', (req, res) => {
    try {
        const userId = req.params.id;
        const { updatedSkills } = req.body;


        if (!updatedSkills) return res.status(400).json({ error: 'Нет данных для сохранения.' });

        const updatedSkillsById = {};
        const skillNameToIdMap = {};
        questionsData.forEach(s => skillNameToIdMap[s.name] = s.id);

        for(const [name, grade] of Object.entries(updatedSkills)) {
            const skillId = skillNameToIdMap[name];
            if(skillId) updatedSkillsById[skillId] = grade;
        }

        db.saveSkillScores(userId, updatedSkillsById);
        
        const allUserSkillsByName = db.getSkillScoresByUserId(userId, questionsData);
        const newOverallGrade = determineOverallGrade(allUserSkillsByName, gradeData, questionsData);
        db.updateUserGrade(userId, newOverallGrade);
        res.json({ message: 'Оценки успешно сохранены.', newGrade: newOverallGrade });
    } catch (error) {
        console.error(`Ошибка в /api/admin/user/${req.params.id}/skills:`, error);
        res.status(500).json({ error: 'Ошибка сервера при сохранении оценок' });
    }
});

app.get('/api/idp/:skillName/:currentGrade/:userId', (req, res) => {
    try {
        const { skillName, currentGrade, userId } = req.params;
        const targetLevel = parseInt(currentGrade, 10) + 1;
        const skillData = questionsData.find(s => s.name === skillName);
        if (!skillData) return res.status(404).json({ recommendation: 'Навык не найден' });
        
        const skillId = skillData.id;
        
        let recommendation = db.getUserIdp(userId, skillId, targetLevel);
        
        if (!recommendation) {
            recommendation = db.getIdpTemplate(skillId, targetLevel);
        }

        res.json({ recommendation: recommendation || 'Рекомендации для этого уровня не найдены.' });

    } catch (error) {
        console.error(`Ошибка в /api/idp:`, error);
        res.status(500).json({ error: 'Ошибка сервера при получении ИПР' });
    }
});

app.post('/api/idp/save', (req, res) => {
    try {
        const { skillName, targetLevel, newText, userId } = req.body;
        if (!skillName || !targetLevel || newText === undefined || !userId) {
            return res.status(400).json({ error: 'Не все данные предоставлены' });
        }

        const skillData = questionsData.find(s => s.name === skillName);
        if (!skillData) return res.status(404).json({ error: 'Навык не найден' });
        
        db.saveUserIdp({ userId, skillId: skillData.id, targetLevel, text: newText });
        
        res.json({ message: 'ИПР успешно сохранен в базе данных.' });

    } catch (error) {
        console.error('Ошибка в /api/idp/save:', error);
        res.status(500).json({ error: 'Ошибка сервера при сохранении ИПР' });
    }
});


app.get('/api/skill-details/:skillName/:userId', (req, res) => {
    try {
        const { skillName, userId } = req.params;
        const skillInfo = questionsData.find(s => s.name === skillName);
        if (!skillInfo) return res.status(404).json({ error: 'Вопросы не найдены' });

        let userAnswers = db.getUserAnswersForSkill(userId, skillInfo.id);
        
        // Получаем актуальную оценку из базы данных
        const officialGrade = db.getSingleSkillScore(userId, skillInfo.id);
        
        // Если нет сохраненных ответов, создаем их на основе официальной оценки
        if (Object.keys(userAnswers).length === 0) {
            if (officialGrade > 0) {
                for (let i = 1; i <= 4; i++) {
                    userAnswers[i] = (i <= officialGrade) ? 'yes' : 'no';
                }
            }
        }
        
        const questionsWithAnswers = skillInfo.questions.map(q => {
            // Если есть сохраненный ответ, используем его, иначе создаем на основе officialGrade
            let answer = userAnswers[q.level];
            if (!answer && officialGrade > 0) {
                answer = (q.level <= officialGrade) ? 'yes' : 'no';
            } else if (!answer) {
                answer = 'not_answered';
            }
            
            return {
                ...q,
                answer: answer
            };
        }).sort((a, b) => b.level - a.level);

        // Используем официальную оценку из базы данных, а не вычисляем из ответов
        const currentGrade = officialGrade;


        res.json({
            skillName: skillName,
            currentGrade: currentGrade,
            questions: questionsWithAnswers
        });

    } catch (error) {
        console.error(`Ошибка в /api/skill-details:`, error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

app.post('/api/admin/user/:userId/answers', (req, res) => {
    try {
        const { userId } = req.params;
        const { skillName, answers } = req.body;

        const skillInfo = questionsData.find(s => s.name === skillName);
        if (!skillInfo) return res.status(404).json({ error: 'Навык не найден' });
        
        db.saveUserAnswersForSkill(userId, skillInfo.id, answers);
        
        const newGradeForSkill = getSkillGradeFromAnswers(answers);
        db.saveSingleSkillScore(userId, skillInfo.id, newGradeForSkill);

        const allUserSkillsByName = db.getSkillScoresByUserId(userId, questionsData);
        const newOverallGrade = determineOverallGrade(allUserSkillsByName, gradeData, questionsData);
        db.updateUserGrade(userId, newOverallGrade);

        res.json({ message: 'Ответы сохранены', newOverallGrade });

    } catch (error) {
        console.error(`Ошибка в /api/admin/user/.../answers:`, error);
        res.status(500).json({ error: 'Ошибка сервера при сохранении ответов' });
    }
});

// --- НОВЫЕ API ENDPOINTS ДЛЯ ИПР И ПРОГРЕССА ---

// API для получения имени пользователя
app.get('/api/user-name/:userId', (req, res) => {
    try {
        const userId = parseInt(req.params.userId);
        console.log('Запрос имени пользователя для ID:', userId);
        
        const user = db.getUserById(userId);
        console.log('Найденный пользователь:', user);
        
        if (!user) {
            return res.status(404).json({ error: 'Пользователь не найден' });
        }
        
        res.json({ name: user.name });
    } catch (error) {
        console.error('Ошибка получения имени пользователя:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// API для получения всех дизайнеров с их данными
app.get('/api/all-designers', (req, res) => {
    try {
        console.log('questionsData length:', questionsData.length);
        console.log('gradeData keys:', Object.keys(gradeData));
        
        if (!questionsData || questionsData.length === 0) {
            console.error('questionsData не загружен!');
            return res.status(500).json({ error: 'Данные вопросов не загружены' });
        }
        
        const users = db.getUsers();
        const designersData = users.map(user => {
            const skillScores = db.getSkillScoresByUserId(user.id, questionsData);
            const hasAnswers = Object.keys(skillScores).length > 0;
            
            // Получаем актуальный грейд из базы данных
            const actualGrade = hasAnswers ? determineOverallGrade(skillScores, gradeData, questionsData) : 'Не определен';
            
            return {
                id: user.id,
                name: user.name,
                lastGrade: actualGrade
            };
        });
        
        res.json({ designers: designersData });
    } catch (error) {
        console.error('Ошибка получения списка дизайнеров:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Получение данных для панели пользователя
app.get('/api/user-dashboard/:userId', (req, res) => {
    console.log('=== API /api/user-dashboard вызван ===');
    console.log('userId:', req.params.userId);
    try {
        const userId = req.params.userId;
        const dashboardData = db.getUserDashboardData(userId, questionsData);
        
        if (!dashboardData) {
            return res.status(404).json({ error: 'Пользователь не найден' });
        }
        
        // Добавляем detailedCategoryData как в админке
        const skillGradesByName = dashboardData.skillScores;
        const groupedSkills = {};
        const skillToMainCategoryMap = {};
        const skillNameToIdMap = {};
        
        questionsData.forEach(skill => skillNameToIdMap[skill.name] = skill.id);

        for (const [skillName, grade] of Object.entries(skillGradesByName)) {
            const skillId = skillNameToIdMap[skillName];
            const mainCategory = gradeData.skillToMainCategory?.[skillId] || 'Другое';
            const subCategory = gradeData.skillToSubCategory?.[skillId] || 'Общие';
            
            skillToMainCategoryMap[skillName] = mainCategory;
            
            let chartMainCategory = mainCategory;
            if (chartMainCategory === 'Leadership' || chartMainCategory === 'Soft') {
                chartMainCategory = 'Soft & Leadership';
            }

            if (chartMainCategory && subCategory) {
                if (!groupedSkills[chartMainCategory]) { groupedSkills[chartMainCategory] = {}; }
                if (!groupedSkills[chartMainCategory][subCategory]) { groupedSkills[chartMainCategory][subCategory] = { total: 0, count: 0 }; }
                groupedSkills[chartMainCategory][subCategory].total += grade;
                groupedSkills[chartMainCategory][subCategory].count++;
            }
        }
        
        // Вычисляем точки роста
        const currentGrade = dashboardData.user.last_grade;
        const gradeOrder = Array.isArray(gradeData.gradeOrder) ? gradeData.gradeOrder : [];
        const nextGrade = findAchievableNextGrade(currentGrade, gradeOrder, skillGradesByName, gradeData);
        const growthAreas = findBlockingSkills(skillGradesByName, nextGrade, gradeData);
        
        console.log('=== ОТЛАДКА ТОЧЕК РОСТА ===');
        console.log('currentGrade:', currentGrade);
        console.log('nextGrade:', nextGrade);
        console.log('growthAreas:', growthAreas);
        
        dashboardData.detailedCategoryData = groupedSkills;
        dashboardData.skillToMainCategoryMap = skillToMainCategoryMap;
        dashboardData.growthAreas = growthAreas;
        dashboardData.currentGrade = currentGrade;
        dashboardData.nextGrade = nextGrade;
        
        res.json(dashboardData);
    } catch (error) {
        console.error('Ошибка в /api/user-dashboard:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// API для управления данными (только для админов)
const multer = require('multer');

// Настройка multer для загрузки файлов
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, './') // Сохраняем в корень проекта
    },
    filename: function (req, file, cb) {
        const type = req.body.type;
        const names = {
            'questions': 'Вопросы.xlsx',
            'grades': 'Грейды.xlsx',
            'idp': 'ИПР.xlsx'
        };
        cb(null, names[type] || file.originalname);
    }
});

const upload = multer({ 
    storage: storage,
    fileFilter: function (req, file, cb) {
        if (file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
            cb(null, true);
        } else {
            cb(new Error('Только Excel файлы (.xlsx) разрешены'), false);
        }
    }
});

// Скачивание текущих файлов
app.get('/api/admin/download/:type', (req, res) => {
    try {
        const type = req.params.type;
        const fileNames = {
            'questions': 'Вопросы.xlsx',
            'grades': 'Грейды.xlsx',
            'idp': 'ИПР.xlsx'
        };
        
        const fileName = fileNames[type];
        if (!fileName) {
            return res.status(400).json({ error: 'Неверный тип файла' });
        }
        
        const filePath = path.join(__dirname, fileName);
        
        if (!fs.existsSync(filePath)) {
            return res.status(404).json({ error: 'Файл не найден' });
        }
        
        // Создаем удобное имя для скачивания
        const downloadNames = {
            'questions': 'questions.xlsx',
            'grades': 'grades.xlsx',
            'idp': 'idp.xlsx'
        };
        
        res.download(filePath, downloadNames[type]);
    } catch (error) {
        console.error('Ошибка скачивания файла:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Загрузка и обновление файлов
app.post('/api/admin/upload', upload.single('file'), async (req, res) => {
    try {
        const type = req.body.type;
        
        if (!req.file) {
            return res.status(400).json({ error: 'Файл не выбран' });
        }
        
        console.log(`Загружен файл для типа: ${type}`);
        
        // Заменяем оригинальный файл загруженным
        const fs = require('fs');
        const path = require('path');
        
        try {
            // Определяем путь к оригинальному файлу в зависимости от типа
            let targetFile = '';
            switch (type) {
                case 'questions':
                    targetFile = 'Вопросы.xlsx';
                    break;
                case 'grades':
                    targetFile = 'Грейды.xlsx';
                    break;
                case 'idp':
                    targetFile = 'ИПР.xlsx';
                    break;
                default:
                    return res.status(400).json({ error: 'Неверный тип файла' });
            }
            
            // Копируем загруженный файл поверх оригинального
            const sourcePath = req.file.path;
            const targetPath = path.join(__dirname, targetFile);
            
            console.log(`Копируем ${sourcePath} в ${targetPath}`);
            fs.copyFileSync(sourcePath, targetPath);
            
            // Удаляем временный файл
            fs.unlinkSync(sourcePath);
            
            console.log(`Файл ${targetFile} успешно заменен!`);
            
        // Перезагружаем данные из нового файла (только для вопросов и грейдов)
        console.log('Перезагружаем данные из нового файла...');
        if (type === 'questions') {
            questionsData = loadQuestions(targetFile);
            console.log('questionsData length:', questionsData.length);
        } else if (type === 'grades') {
            gradeData = loadGrades(targetFile);
            console.log('gradeData keys:', Object.keys(gradeData));
        }
        console.log('Данные успешно перезагружены из файла');
            
        } catch (replaceError) {
            console.error('Ошибка при замене файла:', replaceError);
            return res.status(500).json({ error: 'Ошибка при замене файла: ' + replaceError.message });
        }
        
        res.json({ 
            success: true, 
            message: `Файл успешно заменен!` 
        });
        
    } catch (error) {
        console.error('Ошибка загрузки файла:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Получение всех шаблонов ИПР
app.get('/api/idp-templates', (req, res) => {
    try {
        const templates = db.getIdpTemplates();
        res.json(templates);
    } catch (error) {
        console.error('Ошибка в /api/idp-templates:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Обновление шаблона ИПР
app.post('/api/idp-templates/update', (req, res) => {
    try {
        const { skillId, level, newText } = req.body;
        
        if (!skillId || !level || newText === undefined) {
            return res.status(400).json({ error: 'Не все данные предоставлены' });
        }
        
        const success = db.updateIdpTemplate(skillId, level, newText);
        
        if (success) {
            res.json({ message: 'Шаблон обновлен' });
        } else {
            res.status(404).json({ error: 'Шаблон не найден' });
        }
    } catch (error) {
        console.error('Ошибка в /api/idp-templates/update:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Создание задачи ИПР
app.post('/api/create-idp-task', (req, res) => {
    try {
        const { userId, skillId, targetLevel, taskTitle, taskDescription } = req.body;
        
        if (!userId || !skillId || !targetLevel || !taskTitle) {
            return res.status(400).json({ error: 'Не все данные предоставлены' });
        }
        
        const task = db.createIdpTask({ userId, skillId, targetLevel, taskTitle, taskDescription });
        res.json(task);
    } catch (error) {
        console.error('Ошибка в /api/create-idp-task:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Обновление статуса задачи
app.post('/api/update-task-status', (req, res) => {
    try {
        const { taskId, status, comment } = req.body;
        
        if (!taskId || !status) {
            return res.status(400).json({ error: 'Не все данные предоставлены' });
        }
        
        const success = db.updateIdpTaskStatus(taskId, status, comment);
        
        if (success) {
            res.json({ message: 'Статус обновлен' });
        } else {
            res.status(404).json({ error: 'Задача не найдена' });
        }
    } catch (error) {
        console.error('Ошибка в /api/update-task-status:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Добавление комментария к задаче
app.post('/api/add-task-comment', (req, res) => {
    try {
        const { taskId, commentText } = req.body;
        
        if (!taskId || !commentText) {
            return res.status(400).json({ error: 'Не все данные предоставлены' });
        }
        
        const comment = db.addIdpComment(taskId, currentUserData?.user?.ID || 1, commentText);
        res.json(comment);
    } catch (error) {
        console.error('Ошибка в /api/add-task-comment:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Получение комментариев задачи
app.get('/api/task-comments/:taskId', (req, res) => {
    try {
        const taskId = req.params.taskId;
        const comments = db.getTaskComments(taskId);
        res.json(comments);
    } catch (error) {
        console.error('Ошибка в /api/task-comments:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Обновление настроек ИПР пользователя
app.post('/api/idp-settings', (req, res) => {
    try {
        const { userId, isActive, startDate, endDate } = req.body;
        
        if (!userId) {
            return res.status(400).json({ error: 'ID пользователя обязателен' });
        }
        
        db.updateIdpSettings({ userId, isActive, startDate, endDate });
        res.json({ message: 'Настройки ИПР обновлены' });
    } catch (error) {
        console.error('Ошибка в /api/idp-settings:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Создание задач ИПР из шаблонов
app.post('/api/create-idp-tasks-from-template', (req, res) => {
    try {
        const { skillId, targetLevel, userId } = req.body;
        
        if (!userId || !skillId || !targetLevel) {
            return res.status(400).json({ error: 'Не все данные предоставлены' });
        }
        
        const tasks = db.createIdpTasksFromTemplates(userId, skillId, targetLevel);
        
        if (tasks && tasks.length > 0) {
            res.json({ message: `Создано ${tasks.length} задач ИПР`, tasks });
        } else {
            res.status(404).json({ error: 'Шаблон для данного навыка и уровня не найден' });
        }
    } catch (error) {
        console.error('Ошибка в /api/create-idp-tasks-from-template:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Получение статистики прогресса ИПР
app.get('/api/idp-progress-stats/:userId', (req, res) => {
    try {
        const userId = req.params.userId;
        const stats = db.getIdpProgressStats(userId);
        res.json(stats);
    } catch (error) {
        console.error('Ошибка в /api/idp-progress-stats:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Удаление задачи ИПР
app.delete('/api/idp-task/:taskId', (req, res) => {
    try {
        const taskId = req.params.taskId;
        
        if (!taskId) {
            return res.status(400).json({ error: 'ID задачи обязателен' });
        }
        
        const success = db.deleteIdpTask(taskId);
        
        if (success) {
            res.json({ message: 'Задача удалена' });
        } else {
            res.status(404).json({ error: 'Задача не найдена' });
        }
    } catch (error) {
        console.error('Ошибка в /api/idp-task/delete:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Удаление задач ИПР по навыку
app.delete('/api/idp-tasks-by-skill', (req, res) => {
    try {
        const { userId, skillId, targetLevel } = req.body;
        
        if (!userId || !skillId || !targetLevel) {
            return res.status(400).json({ error: 'Не все данные предоставлены' });
        }
        
        const success = db.deleteIdpTasksBySkill(userId, skillId, targetLevel);
        
        if (success) {
            res.json({ message: 'Задачи ИПР удалены' });
        } else {
            res.status(404).json({ error: 'Задачи не найдены' });
        }
    } catch (error) {
        console.error('Ошибка в /api/idp-tasks-by-skill:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Удаление всех задач ИПР по навыку (независимо от уровня)
app.delete('/api/idp-tasks-by-skill-all', (req, res) => {
    try {
        const { userId, skillId } = req.body;
        
        if (!userId || !skillId) {
            return res.status(400).json({ error: 'Не все данные предоставлены' });
        }
        
        const success = db.deleteAllIdpTasksBySkill(userId, skillId);
        
        if (success) {
            res.json({ message: 'Все задачи ИПР по навыку удалены' });
        } else {
            res.status(404).json({ error: 'Задачи не найдены' });
        }
    } catch (error) {
        console.error('Ошибка в /api/idp-tasks-by-skill-all:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Получение всех сохраненных ИПР пользователей
app.get('/api/user-idps', (req, res) => {
    try {
        // Используем прямое подключение к базе данных
        const Database = require('better-sqlite3');
        const directDb = new Database('assessment.db');
        
        const stmt = directDb.prepare(`
            SELECT ui.*, u.name as user_name
            FROM user_idps ui
            LEFT JOIN users u ON ui.user_id = u.id
            ORDER BY u.name, ui.skill_id, ui.target_level
        `);
        const userIdps = stmt.all();
        directDb.close();
        
        console.log('Загружено ИПР:', userIdps.length);
        res.json(userIdps);
    } catch (error) {
        console.error('Ошибка в /api/user-idps:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Обновление статуса задачи ИПР (новый endpoint)
app.put('/api/idp-task/:taskId/status', (req, res) => {
    try {
        const taskId = req.params.taskId;
        const { status } = req.body;
        
        if (!taskId || !status) {
            return res.status(400).json({ error: 'Не все данные предоставлены' });
        }
        
        const success = db.updateIdpTaskStatus(taskId, status);
        
        if (success) {
            res.json({ message: 'Статус обновлен' });
        } else {
            res.status(404).json({ error: 'Задача не найдена' });
        }
    } catch (error) {
        console.error('Ошибка в /api/idp-task/:taskId/status:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Обновление комментария к задаче ИПР
app.put('/api/idp-task/:taskId/comment', (req, res) => {
    try {
        const taskId = req.params.taskId;
        const { comment, userId } = req.body;
        
        console.log('=== ОТЛАДКА КОММЕНТАРИЯ ===');
        console.log('taskId:', taskId);
        console.log('userId:', userId);
        console.log('comment:', comment);
        console.log('comment type:', typeof comment);
        console.log('comment length:', comment ? comment.length : 'undefined');
        
        if (!taskId) {
            return res.status(400).json({ error: 'ID задачи обязателен' });
        }
        
        if (!userId) {
            return res.status(400).json({ error: 'ID пользователя обязателен' });
        }
        
        // Если комментарий пустой, удаляем его
        if (!comment || comment.trim() === '') {
            console.log('Комментарий пустой - удаляем');
            const result = db.deleteIdpComment(taskId, userId);
            if (result && result.success) {
                console.log('Комментарий успешно удален');
                res.json({ success: true, message: 'Комментарий удален' });
            } else {
                console.log('Комментарий не найден для удаления');
                res.json({ success: true, message: 'Комментарий не найден' });
            }
            return;
        }
        
        const result = db.addIdpComment(taskId, userId, comment);
        
        if (result) {
            const action = result.updated ? 'обновлен' : 'создан';
            console.log(`Комментарий успешно ${action}`);
            res.json({ message: `Комментарий ${action}` });
        } else {
            res.status(404).json({ error: 'Задача не найдена' });
        }
    } catch (error) {
        console.error('Ошибка в /api/idp-task/:taskId/comment:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Завершение задачи ИПР (новый endpoint)
app.put('/api/idp-task/:taskId/complete', (req, res) => {
    try {
        const taskId = req.params.taskId;
        const { comment, userId } = req.body;
        
        if (!taskId) {
            return res.status(400).json({ error: 'ID задачи обязателен' });
        }
        
        // Обновляем статус на 'completed' и комментарий
        const success = db.updateIdpTaskStatus(taskId, 'completed');
        if (success && comment && comment.trim() !== '' && userId) {
            db.addIdpComment(taskId, userId, comment);
        }
        
        if (success) {
            res.json({ message: 'Задача завершена' });
        } else {
            res.status(404).json({ error: 'Задача не найдена' });
        }
    } catch (error) {
        console.error('Ошибка в /api/idp-task/:taskId/complete:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Повторное открытие задачи ИПР (новый endpoint)
app.put('/api/idp-task/:taskId/reopen', (req, res) => {
    try {
        const taskId = req.params.taskId;
        
        if (!taskId) {
            return res.status(400).json({ error: 'ID задачи обязателен' });
        }
        
        // Обновляем статус на 'in_progress'
        const success = db.updateIdpTaskStatus(taskId, 'in_progress');
        
        if (success) {
            res.json({ message: 'Задача открыта заново' });
        } else {
            res.status(404).json({ error: 'Задача не найдена' });
        }
    } catch (error) {
        console.error('Ошибка в /api/idp-task/:taskId/reopen:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Сохранение отредактированного текста ИПР
app.post('/api/save-idp-text', (req, res) => {
    try {
        const { userId, skillId, targetLevel, text } = req.body;

        if (!userId || !skillId || !targetLevel || !text) {
            return res.status(400).json({ error: 'Не все обязательные поля заполнены' });
        }

        // Сохраняем отредактированный текст в отдельной таблице
        const success = db.saveIdpText(userId, skillId, targetLevel, text);
        if (success) {
            res.json({ success: true });
        } else {
            res.status(500).json({ error: 'Ошибка сохранения текста ИПР' });
        }
    } catch (error) {
        console.error('Ошибка сохранения текста ИПР:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// Создание задач ИПР из отредактированного текста
app.post('/api/create-idp-tasks-from-text', (req, res) => {
    try {
        const { userId, skillId, targetLevel, text } = req.body;

        console.log('Получен запрос на создание задач ИПР из текста:');
        console.log('userId:', userId);
        console.log('skillId:', skillId);
        console.log('targetLevel:', targetLevel);
        console.log('text:', text);

        if (!userId || !skillId || !targetLevel || !text) {
            return res.status(400).json({ error: 'Не все обязательные поля заполнены' });
        }

        // Создаем задачи из отредактированного текста
        const success = db.createIdpTasksFromText(userId, skillId, targetLevel, text);
        if (success) {
            console.log('Задачи ИПР успешно созданы из текста');
            res.json({ success: true });
        } else {
            console.log('Ошибка создания задач ИПР');
            res.status(500).json({ error: 'Ошибка создания задач ИПР' });
        }
    } catch (error) {
        console.error('Ошибка создания задач ИПР:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});


function findAchievableNextGrade(currentGrade, gradeOrder, skillGradesByName, gradeData) {
    const currentIndex = gradeOrder.indexOf(currentGrade);
    if (currentIndex === -1) return null;
    
    // Просто возвращаем следующий грейд в порядке (не проверяем достижимость)
    if (currentIndex + 1 < gradeOrder.length) {
        return gradeOrder[currentIndex + 1];
    }
    
    return null;
}

// Экспортируем функции для использования в других модулях
module.exports = {
    getNextGrade,
    findBlockingSkills
};

const PORT = process.env.PORT || port;

app.listen(PORT, () => {
    console.log(`Сервер запущен на http://localhost:${PORT}`);
    console.log('=== СЕРВЕР ПЕРЕЗАПУЩЕН С НОВЫМ КОДОМ ===');
});
