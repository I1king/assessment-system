const Database = require('better-sqlite3');

const db = new Database('assessment.db');

// --- Функции для получения данных ---

function getUsers() {
    const stmt = db.prepare('SELECT id, name FROM users');
    return stmt.all();
}

function getUserById(userId) {
    const stmt = db.prepare('SELECT * FROM users WHERE id = ?');
    return stmt.get(userId);
}

// Новые функции для работы с UUID
function getUserByUuid(uuid) {
    const stmt = db.prepare('SELECT * FROM users WHERE public_uuid = ?');
    return stmt.get(uuid);
}

function getUserUuidById(userId) {
    const stmt = db.prepare('SELECT public_uuid FROM users WHERE id = ?');
    const result = stmt.get(userId);
    return result ? result.public_uuid : null;
}

function getUserIdByUuid(uuid) {
    const stmt = db.prepare('SELECT id FROM users WHERE public_uuid = ?');
    const result = stmt.get(uuid);
    return result ? result.id : null;
}

function getSkillScoresByUserId(userId, questionsData) {
    const stmt = db.prepare('SELECT skill_id, grade FROM skill_scores WHERE user_id = ?');
    const scores = stmt.all(userId);
    const scoresByName = {};
    const skillIdToNameMap = {};
    questionsData.forEach(skill => { skillIdToNameMap[skill.id] = skill.name; });
    for (const skill of questionsData) { scoresByName[skill.name] = 0; }
    scores.forEach(row => {
        const skillName = skillIdToNameMap[row.skill_id];
        if (skillName) { scoresByName[skillName] = row.grade; }
    });
    return scoresByName;
}

function getUserAnswersForSkill(userId, skillId) {
    const stmt = db.prepare('SELECT level, answer FROM user_answers WHERE user_id = ? AND skill_id = ?');
    const rows = stmt.all(userId, skillId);
    const answers = {};
    for (const row of rows) { answers[row.level] = row.answer; }
    return answers;
}

function getSingleSkillScore(userId, skillId) {
    const stmt = db.prepare('SELECT grade FROM skill_scores WHERE user_id = ? AND skill_id = ?');
    const result = stmt.get(userId, skillId);
    return result ? result.grade : 0;
}

// --- НОВЫЕ ФУНКЦИИ ДЛЯ РАБОТЫ С ИПР ---
function getUserIdp(userId, skillId, targetLevel) {
    const stmt = db.prepare('SELECT recommendation_text FROM user_idps WHERE user_id = ? AND skill_id = ? AND target_level = ?');
    const result = stmt.get(userId, skillId, targetLevel);
    return result ? result.recommendation_text : null;
}

function getIdpTemplate(skillId, targetLevel) {
    const stmt = db.prepare('SELECT recommendation_text FROM idp_templates WHERE skill_id = ? AND level = ?');
    const result = stmt.get(skillId, targetLevel);
    return result ? result.recommendation_text : null;
}

// --- Функции для сохранения, добавления и удаления данных ---

function addUser(name) {
    const { v4: uuidv4 } = require('uuid');
    const stmt = db.prepare('INSERT INTO users (name, public_uuid) VALUES (?, ?)');
    const uuid = uuidv4();
    const info = stmt.run(name, uuid);
    return { id: info.lastInsertRowid, name, public_uuid: uuid };
}

function deleteUser(userId) {
    const transaction = db.transaction(() => {
        // Сначала удаляем все комментарии к IDP задачам пользователя
        db.prepare('DELETE FROM idp_comments WHERE task_id IN (SELECT id FROM idp_tasks WHERE user_id = ?)').run(userId);
        
        // Затем удаляем все IDP задачи пользователя
        db.prepare('DELETE FROM idp_tasks WHERE user_id = ?').run(userId);
        
        // Удаляем остальные связанные данные
        db.prepare('DELETE FROM user_answers WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM skill_scores WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM user_idps WHERE user_id = ?').run(userId);
        
        // Наконец удаляем самого пользователя
        const info = db.prepare('DELETE FROM users WHERE id = ?').run(userId);
        return info.changes;
    });
    return transaction();
}

// Функция для очистки всех данных пользователей (но оставляем самих пользователей)
function clearAllUserData() {
    const transaction = db.transaction(() => {
        let totalDeleted = 0;
        
        // Удаляем все комментарии к IDP задачам
        const commentsResult = db.prepare('DELETE FROM idp_comments').run();
        totalDeleted += commentsResult.changes;
        
        // Удаляем все IDP задачи
        const tasksResult = db.prepare('DELETE FROM idp_tasks').run();
        totalDeleted += tasksResult.changes;
        
        // Удаляем все ответы пользователей
        const answersResult = db.prepare('DELETE FROM user_answers').run();
        totalDeleted += answersResult.changes;
        
        // Удаляем все оценки навыков
        const scoresResult = db.prepare('DELETE FROM skill_scores').run();
        totalDeleted += scoresResult.changes;
        
        // Удаляем все персональные ИПР
        const userIdpsResult = db.prepare('DELETE FROM user_idps').run();
        totalDeleted += userIdpsResult.changes;
        
        // Удаляем настройки ИПР пользователей
        const settingsResult = db.prepare('DELETE FROM idp_settings').run();
        totalDeleted += settingsResult.changes;
        
        // Сбрасываем грейды пользователей на null
        const resetGradesResult = db.prepare('UPDATE users SET last_grade = NULL, hindrance_text = ?, growth_plan_text = ?').run('', '');
        
        return { 
            totalDeletedRecords: totalDeleted,
            usersReset: resetGradesResult.changes
        };
    });
    return transaction();
}

// НОВАЯ ФУНКЦИЯ ДЛЯ СОХРАНЕНИЯ ПЕРСОНАЛЬНОГО ИПР
function saveUserIdp({ userId, skillId, targetLevel, text }) {
    const stmt = db.prepare(`
        INSERT INTO user_idps (user_id, skill_id, target_level, recommendation_text)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, skill_id, target_level) DO UPDATE SET recommendation_text = excluded.recommendation_text
    `);
    stmt.run(userId, skillId, targetLevel, text);
}

function saveSkillScores(userId, skillScoresById) {
    const stmt = db.prepare(`
        INSERT INTO skill_scores (user_id, skill_id, grade) 
        VALUES (?, ?, ?)
        ON CONFLICT(user_id, skill_id) DO UPDATE SET grade = excluded.grade
    `);
    const transaction = db.transaction(() => {
        for (const [skillId, score] of Object.entries(skillScoresById)) {
            stmt.run(userId, skillId, score);
        }
    });
    transaction();
}

function saveUserAnswersForSkill(userId, skillId, answers) {
    const stmt = db.prepare(`
        INSERT INTO user_answers (user_id, skill_id, level, answer)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, skill_id, level) DO UPDATE SET answer = excluded.answer
    `);
    const saveMany = db.transaction((items) => {
        for (const item of items) {
            stmt.run(item.userId, item.skillId, item.level, item.answer);
        }
    });
    const itemsToSave = Object.entries(answers).map(([level, answer]) => ({
        userId, skillId, level: parseInt(level), answer
    }));
    saveMany(itemsToSave);
}

function saveSingleSkillScore(userId, skillId, score) {
    const stmt = db.prepare(`
        INSERT INTO skill_scores (user_id, skill_id, grade)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id, skill_id) DO UPDATE SET grade = excluded.grade
    `);
    stmt.run(userId, skillId, score);
}

function updateUserGrade(userId, grade) {
    const stmt = db.prepare('UPDATE users SET last_grade = ? WHERE id = ?');
    stmt.run(grade, userId);
}

function updateUserFeedback(userId, hindranceText, growthPlanText) {
    const stmt = db.prepare('UPDATE users SET hindrance_text = ?, growth_plan_text = ? WHERE id = ?');
    stmt.run(hindranceText, growthPlanText, userId);
}


// --- НОВЫЕ ФУНКЦИИ ДЛЯ РАБОТЫ С ИПР И ПРОГРЕССОМ ---

function getIdpTemplates() {
    const stmt = db.prepare('SELECT * FROM idp_templates ORDER BY skill_id, level');
    return stmt.all();
}

function updateIdpTemplate(skillId, level, newText) {
    const stmt = db.prepare('UPDATE idp_templates SET recommendation_text = ? WHERE skill_id = ? AND level = ?');
    const result = stmt.run(newText, skillId, level);
    return result.changes > 0;
}

function createIdpTask({ userId, skillId, targetLevel, taskTitle, taskDescription }) {
    const stmt = db.prepare(`
        INSERT INTO idp_tasks (user_id, skill_id, target_level, task_title, task_description)
        VALUES (?, ?, ?, ?, ?)
    `);
    const info = stmt.run(userId, skillId, targetLevel, taskTitle, taskDescription);
    return { id: info.lastInsertRowid, userId, skillId, targetLevel, taskTitle, taskDescription };
}

function getUserIdpTasks(userId) {
    const stmt = db.prepare(`
        SELECT t.*, s.name as skill_name, c.comment_text as completion_comment
        FROM idp_tasks t
        LEFT JOIN (SELECT DISTINCT id, name FROM questions) s ON t.skill_id = s.id
        LEFT JOIN idp_comments c ON t.id = c.task_id
        WHERE t.user_id = ?
        ORDER BY t.created_at DESC
    `);
    return stmt.all(userId);
}

function updateIdpTaskStatus(taskId, status, completionComment = null) {
    const stmt = db.prepare(`
        UPDATE idp_tasks 
        SET status = ?, completed_at = ?, completion_comment = ?
        WHERE id = ?
    `);
    const completedAt = status === 'completed' ? new Date().toISOString() : null;
    const result = stmt.run(status, completedAt, completionComment, taskId);
    return result.changes > 0;
}

function getTaskById(taskId) {
    const stmt = db.prepare(`
        SELECT * FROM idp_tasks WHERE id = ?
    `);
    return stmt.get(taskId);
}

function addIdpComment(taskId, userId, commentText) {
    // Сначала проверяем, есть ли уже комментарий для этой задачи
    const checkStmt = db.prepare(`
        SELECT id FROM idp_comments WHERE task_id = ? AND user_id = ?
    `);
    const existing = checkStmt.get(taskId, userId);
    
    if (existing) {
        // Если комментарий уже существует, обновляем его
        const updateStmt = db.prepare(`
            UPDATE idp_comments 
            SET comment_text = ?, updated_at = ?
            WHERE task_id = ? AND user_id = ?
        `);
        const now = new Date().toISOString();
        const result = updateStmt.run(commentText, now, taskId, userId);
        return { id: existing.id, taskId, userId, commentText, updated: true };
    } else {
        // Если комментария нет, создаем новый
        const insertStmt = db.prepare(`
            INSERT INTO idp_comments (task_id, user_id, comment_text)
            VALUES (?, ?, ?)
        `);
        const info = insertStmt.run(taskId, userId, commentText);
        return { id: info.lastInsertRowid, taskId, userId, commentText, updated: false };
    }
}

function deleteIdpComment(taskId, userId) {
    try {
        // Проверяем, существует ли комментарий
        const existingStmt = db.prepare(`
            SELECT id FROM idp_comments 
            WHERE task_id = ? AND user_id = ?
        `);
        const existing = existingStmt.get(taskId, userId);
        
        if (existing) {
            // Удаляем комментарий
            const deleteStmt = db.prepare(`
                DELETE FROM idp_comments 
                WHERE task_id = ? AND user_id = ?
            `);
            deleteStmt.run(taskId, userId);
            return { success: true, deleted: true };
        } else {
            return { success: false, deleted: false, message: 'Комментарий не найден' };
        }
    } catch (error) {
        console.error('Ошибка при удалении комментария:', error);
        return { success: false, error: error.message };
    }
}

function getTaskComments(taskId) {
    const stmt = db.prepare(`
        SELECT c.*, u.name as user_name
        FROM idp_comments c
        LEFT JOIN users u ON c.user_id = u.id
        WHERE c.task_id = ?
        ORDER BY c.created_at ASC
    `);
    return stmt.all(taskId);
}

function getIdpSettings(userId) {
    const stmt = db.prepare('SELECT * FROM idp_settings WHERE user_id = ?');
    return stmt.get(userId);
}

function updateIdpSettings({ userId, isActive, startDate, endDate }) {
    const stmt = db.prepare(`
        INSERT INTO idp_settings (user_id, is_active, start_date, end_date)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
            is_active = excluded.is_active,
            start_date = excluded.start_date,
            end_date = excluded.end_date
    `);
    stmt.run(userId, isActive, startDate, endDate);
}

function getUserDashboardData(userId, questionsData) {
    const user = getUserById(userId);
    if (!user) return null;
    
    const skillScores = getSkillScoresByUserId(userId, questionsData);
    const idpTasks = getUserIdpTasks(userId);
    const idpSettings = getIdpSettings(userId);
    
    return {
        user,
        skillScores,
        idpTasks,
        idpSettings
    };
}

// Функция для получения данных дашборда по UUID
function getUserDashboardDataByUuid(uuid, questionsData) {
    const userId = getUserIdByUuid(uuid);
    if (!userId) return null;
    
    return getUserDashboardData(userId, questionsData);
}

// Функция для автоматического создания задач ИПР на основе шаблонов
function createIdpTasksFromTemplates(userId, skillId, targetLevel) {
    const template = getIdpTemplate(skillId, targetLevel);
    if (!template) return null;
    
    // Разбиваем текст шаблона на отдельные задачи
    const tasks = parseTemplateIntoTasks(template);
    
    const createdTasks = [];
    tasks.forEach((task, index) => {
        const taskData = {
            userId,
            skillId,
            targetLevel,
            taskTitle: task.title,
            taskDescription: task.description
        };
        
        const createdTask = createIdpTask(taskData);
        createdTasks.push(createdTask);
    });
    
    return createdTasks;
}

// Парсинг шаблона ИПР на отдельные задачи
function parseTemplateIntoTasks(templateText) {
    // Создаем одну задачу с полным текстом ИПР
    return [{
        title: 'Задача ИПР',
        description: templateText
    }];
}

// Функция для получения статистики прогресса ИПР
function deleteIdpTask(taskId) {
    // Сначала удаляем все комментарии к задаче
    const deleteCommentsStmt = db.prepare('DELETE FROM idp_comments WHERE task_id = ?');
    deleteCommentsStmt.run(taskId);
    
    // Затем удаляем саму задачу
    const stmt = db.prepare('DELETE FROM idp_tasks WHERE id = ?');
    const result = stmt.run(taskId);
    return result.changes > 0;
}

function deleteIdpTasksBySkill(userId, skillId, targetLevel) {
    // Сначала получаем ID всех задач для удаления
    const getTasksStmt = db.prepare('SELECT id FROM idp_tasks WHERE user_id = ? AND skill_id = ? AND target_level = ?');
    const tasks = getTasksStmt.all(userId, skillId, targetLevel);
    
    // Удаляем комментарии для каждой задачи
    const deleteCommentsStmt = db.prepare('DELETE FROM idp_comments WHERE task_id = ?');
    tasks.forEach(task => {
        deleteCommentsStmt.run(task.id);
    });
    
    // Затем удаляем сами задачи
    const stmt = db.prepare('DELETE FROM idp_tasks WHERE user_id = ? AND skill_id = ? AND target_level = ?');
    const result = stmt.run(userId, skillId, targetLevel);
    return result.changes > 0;
}

function deleteAllIdpTasksBySkill(userId, skillId) {
    // Сначала получаем ID всех задач для удаления (независимо от уровня)
    const getTasksStmt = db.prepare('SELECT id FROM idp_tasks WHERE user_id = ? AND skill_id = ?');
    const tasks = getTasksStmt.all(userId, skillId);
    
    // Удаляем комментарии для каждой задачи
    const deleteCommentsStmt = db.prepare('DELETE FROM idp_comments WHERE task_id = ?');
    tasks.forEach(task => {
        deleteCommentsStmt.run(task.id);
    });
    
    // Затем удаляем сами задачи
    const stmt = db.prepare('DELETE FROM idp_tasks WHERE user_id = ? AND skill_id = ?');
    const result = stmt.run(userId, skillId);
    return result.changes > 0;
}

function getIdpProgressStats(userId) {
    const tasks = getUserIdpTasks(userId);
    
    const stats = {
        total: tasks.length,
        pending: 0,
        inProgress: 0,
        completed: 0,
        cancelled: 0
    };
    
    tasks.forEach(task => {
        stats[task.status] = (stats[task.status] || 0) + 1;
    });
    
    stats.completionRate = stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0;
    
    return stats;
}

// Сохранение отредактированного текста ИПР
function saveIdpText(userId, skillId, targetLevel, text) {
    try {
        const stmt = db.prepare(`
            INSERT OR REPLACE INTO idp_texts (user_id, skill_id, target_level, text, created_at)
            VALUES (?, ?, ?, ?, datetime('now'))
        `);
        stmt.run(userId, skillId, targetLevel, text);
        return true;
    } catch (error) {
        console.error('Ошибка сохранения текста ИПР:', error);
        return false;
    }
}

// Создание задач ИПР из отредактированного текста
function createIdpTasksFromText(userId, skillId, targetLevel, text) {
    try {
        console.log('createIdpTasksFromText вызвана с параметрами:');
        console.log('userId:', userId);
        console.log('skillId:', skillId);
        console.log('targetLevel:', targetLevel);
        console.log('text:', text);
        
        // Сначала удаляем существующие задачи для этого навыка
        deleteIdpTasksBySkill(userId, skillId, targetLevel);
        
        // Создаем новую задачу из отредактированного текста
        const stmt = db.prepare(`
            INSERT INTO idp_tasks (user_id, skill_id, target_level, task_title, task_description, status, created_at)
            VALUES (?, ?, ?, ?, ?, 'pending', datetime('now'))
        `);
        const result = stmt.run(userId, skillId, targetLevel, 'ИПР задача', text);
        
        console.log('Задача ИПР создана с ID:', result.lastInsertRowid);
        console.log('Описание задачи:', text);
        
        return true;
    } catch (error) {
        console.error('Ошибка создания задач ИПР из текста:', error);
        return false;
    }
}

function updateSkillName(skillId, skillName) {
    try {
        const stmt = db.prepare('UPDATE questions SET name = ? WHERE id = ?');
        const result = stmt.run(skillName, skillId);
        return result;
    } catch (error) {
        console.error('Ошибка обновления названия навыка:', error);
        throw error;
    }
}

// Функция для синхронизации ИПР шаблонов с Excel данными
function syncIdpTemplates(idpData) {
    try {
        console.log('Синхронизация ИПР шаблонов...');
        
        // Получаем все существующие шаблоны
        const existingTemplates = db.prepare('SELECT skill_id, level FROM idp_templates').all();
        const existingMap = new Set();
        existingTemplates.forEach(t => existingMap.add(`${t.skill_id}-${t.level}`));
        
        let updatedCount = 0;
        let addedCount = 0;
        
        // Подготавливаем запросы
        const insertStmt = db.prepare(`
            INSERT INTO idp_templates (skill_id, level, recommendation_text)
            VALUES (?, ?, ?)
        `);
        
        const updateStmt = db.prepare(`
            UPDATE idp_templates 
            SET recommendation_text = ?
            WHERE skill_id = ? AND level = ?
        `);
        
        // Обрабатываем данные из Excel
        for (const [skillId, levels] of Object.entries(idpData)) {
            for (const [level, recommendation] of Object.entries(levels)) {
                const key = `${skillId}-${level}`;
                
                if (existingMap.has(key)) {
                    // Обновляем существующий шаблон
                    const result = updateStmt.run(recommendation, skillId, level);
                    if (result.changes > 0) {
                        updatedCount++;
                        console.log(`Обновлен ИПР шаблон: навык ${skillId}, уровень ${level}`);
                    }
                } else {
                    // Добавляем новый шаблон
                    insertStmt.run(skillId, level, recommendation);
                    addedCount++;
                    console.log(`Добавлен ИПР шаблон: навык ${skillId}, уровень ${level}`);
                }
            }
        }
        
        console.log(`✅ ИПР синхронизация завершена. Обновлено: ${updatedCount}, добавлено: ${addedCount}`);
        return { updated: updatedCount, added: addedCount };
        
    } catch (error) {
        console.error('Ошибка синхронизации ИПР шаблонов:', error);
        throw error;
    }
}

// Функция для загрузки вопросов из базы данных
function loadQuestionsFromDB() {
    const stmt = db.prepare('SELECT id, name, category, subcategory, questions FROM questions ORDER BY id');
    const skills = stmt.all();
    
    const result = [];
    for (const skill of skills) {
        let questions = [];
        try {
            // Парсим JSON с вопросами
            if (skill.questions) {
                const rawQuestions = JSON.parse(skill.questions);
                
                // Преобразуем простой массив строк в объекты с text и level
                if (Array.isArray(rawQuestions)) {
                    questions = rawQuestions.map((questionText, index) => ({
                        text: questionText,
                        level: index + 1 // Уровни от 1 до 4
                    }));
                }
            }
        } catch (error) {
            console.error('Ошибка парсинга вопросов для навыка', skill.id, ':', error);
            questions = [];
        }
        
        result.push({
            id: skill.id,
            name: skill.name,
            category: skill.category,
            subcategory: skill.subcategory,
            questions: questions
        });
    }
    
    return result;
}

// Функция для загрузки грейдов из базы данных
function loadGradesFromDB() {
    try {
        console.log('Загружаем грейды из базы данных...');
        
        // Загружаем все грейды из базы данных
        const stmt = db.prepare('SELECT skill_id, grade, requirement FROM grades ORDER BY skill_id, grade');
        const gradesData = stmt.all();
        
        console.log(`Загружено ${gradesData.length} грейдов из базы данных`);
        
        const grades = {};
        const skillToMainCategory = {};
        const skillToSubCategory = {};
        
        // Загружаем подкатегории из таблицы questions
        const questionsStmt = db.prepare('SELECT id, category, subcategory FROM questions');
        const questionsData = questionsStmt.all();
        
        questionsData.forEach(q => {
            skillToMainCategory[q.id] = q.category;
            skillToSubCategory[q.id] = q.subcategory;
        });
        
        
        // Используем оригинальные названия грейдов из базы данных (без маппинга)
        const gradeMapping = {};
        
        // Получаем уникальные грейды для порядка
        const uniqueGrades = [...new Set(gradesData.map(g => g.grade))].filter(g => g && 
            g !== 'skill_id' && 
            g !== 'skill_id ' && // Убираем с пробелом
            g !== 'Навык' && 
            g !== 'Категория' && 
            g !== 'Подкатегория' &&
            !g.toString().includes('skill_id')) // Дополнительная проверка
            .map(g => g); // Используем оригинальные названия
        
        // Сортируем грейды в правильном порядке (от младшего к старшему)
        const gradeOrder = uniqueGrades.sort((a, b) => {
            // Определяем порядок грейдов
            const order = ['Junior+', 'Middle', 'Middle+', 'Senior', 'Senior+', 'Expert', 'Expert+', 'Head'];
            const indexA = order.indexOf(a);
            const indexB = order.indexOf(b);
            
            // Если грейд не найден в списке, ставим его в конец
            if (indexA === -1 && indexB === -1) return 0;
            if (indexA === -1) return 1;
            if (indexB === -1) return -1;
            
            return indexA - indexB;
        });
        
        // Группируем грейды по навыкам
        gradesData.forEach(row => {
            const skillId = row.skill_id;
            const grade = row.grade;
            const requirement = row.requirement;
            
            if (!skillId || !grade || 
                grade === 'skill_id' || 
                grade === 'skill_id ' || 
                grade === 'Навык' || 
                grade === 'Категория' || 
                grade === 'Подкатегория' ||
                grade.toString().includes('skill_id')) return;
            
            // Используем оригинальное название грейда
            const mappedGrade = grade;
            
            if (!grades[mappedGrade]) {
                grades[mappedGrade] = {};
            }
            grades[mappedGrade][skillId] = requirement;
        });
        
        // Категории и подкатегории уже загружены выше из таблицы questions
        
        console.log(`Обработано ${Object.keys(grades).length} грейдов с ${Object.keys(grades[Object.keys(grades)[0]] || {}).length} навыками`);
        console.log('Порядок грейдов:', gradeOrder);
        console.log(`Загружено категорий: ${Object.keys(skillToMainCategory).length} основных, ${Object.keys(skillToSubCategory).length} подкатегорий`);
        
        return { 
            grades, 
            gradeOrder, 
            skillToMainCategory, 
            skillToSubCategory 
        };
        
    } catch (error) {
        console.error('Ошибка загрузки грейдов из базы данных:', error);
        return { grades: {}, gradeOrder: [], skillToMainCategory: {}, skillToSubCategory: {} };
    }
}

module.exports = {
    getUsers, getUserById, getSkillScoresByUserId, saveSkillScores,
    updateUserGrade, updateUserFeedback, getUserAnswersForSkill,
    saveUserAnswersForSkill, saveSingleSkillScore, getSingleSkillScore,
    addUser, deleteUser, clearAllUserData,
    getUserIdp, getIdpTemplate, saveUserIdp,
    getIdpTemplates, updateIdpTemplate, createIdpTask, getUserIdpTasks,
    updateIdpTaskStatus, getTaskById, addIdpComment, deleteIdpComment, getTaskComments,
    getIdpSettings, updateIdpSettings, getUserDashboardData,
    createIdpTasksFromTemplates, getIdpProgressStats, deleteIdpTask, deleteIdpTasksBySkill, deleteAllIdpTasksBySkill,
    saveIdpText, createIdpTasksFromText, updateSkillName,
    // UUID функции
    getUserByUuid, getUserUuidById, getUserIdByUuid, getUserDashboardDataByUuid,
    // ИПР синхронизация
    syncIdpTemplates,
    // Загрузка данных из базы
    loadQuestionsFromDB, loadGradesFromDB
};