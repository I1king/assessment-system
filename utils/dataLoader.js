const xlsx = require('xlsx');

function loadQuestions(filePath) {
    const workbook = xlsx.readFile(filePath);
    const sheetName = 'Вопросы'; 
    if (!workbook.Sheets[sheetName]) throw new Error(`Лист "Вопросы" не найден в файле ${filePath}`);
    const worksheet = workbook.Sheets[sheetName];
    const jsonData = xlsx.utils.sheet_to_json(worksheet);
    const skillsMap = new Map();
    jsonData.forEach(row => {
        const skillId = row['skill_id'];
        const skillName = row['Навык'];
        const level = row['Уровень'];
        const questionText = row['Вопрос'];
        if (!skillId || !skillName || level === undefined || !questionText) return;
        if (!skillsMap.has(skillId)) {
            skillsMap.set(skillId, { id: skillId, name: skillName, questions: [] });
        }
        skillsMap.get(skillId).questions.push({ level: level, text: questionText });
    });
    return Array.from(skillsMap.values());
}

function loadGrades(filePath) {
    const workbook = xlsx.readFile(filePath);
    const sheetName = 'Грейды'; 
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) throw new Error(`Лист "Грейды" не найден в файле ${filePath}`);
    
    const jsonDataRaw = xlsx.utils.sheet_to_json(worksheet, { header: 1 });
    const headerRow = jsonDataRaw[0] || [];
    
    // --- ИСПРАВЛЕНИЕ: Мы будем использовать очищенные заголовки ---
    const jsonData = xlsx.utils.sheet_to_json(worksheet);
    
    // Новая функция для очистки данных от пробелов в ключах
    const cleanJsonData = jsonData.map(row => {
        const cleanRow = {};
        for (const key in row) {
            const cleanKey = typeof key === 'string' ? key.trim() : key;
            cleanRow[cleanKey] = row[key];
        }
        return cleanRow;
    });

    const grades = {};
    const skillToMainCategory = {};
    const skillToSubCategory = {};
    
    // Используем оригинальные названия грейдов из Excel (без маппинга)
    const gradeMapping = {};
    
        // Используем оригинальный порядок грейдов из Excel файла
        const correctGradeOrder = [];
    
    const rawGradeOrder = headerRow.map(h => typeof h === 'string' ? h.trim() : h)
        .filter(key => key && 
            key !== 'skill_id' && 
            key !== 'skill_id ' && 
            key !== 'Навык' && 
            key !== 'Категория' && 
            key !== 'Подкатегория' &&
            !key.toString().includes('skill_id'));
    
    // Используем оригинальный порядок грейдов
    const gradeOrder = rawGradeOrder;
    
    // Используем все грейды как есть (без фильтрации)
    const finalGradeOrder = gradeOrder;
    
    // Наследование требований (используем оригинальные названия грейдов из Excel)
    for (let i = 1; i < rawGradeOrder.length; i++) {
        const currentGrade = rawGradeOrder[i];
        const prevGrade = rawGradeOrder[i-1];
        cleanJsonData.forEach(row => {
            if ((row[currentGrade] === undefined || row[currentGrade] === null) && row[prevGrade] !== undefined) {
                row[currentGrade] = row[prevGrade];
            }
        });
    }

    // Работаем с очищенными данными
    cleanJsonData.forEach(row => {
        const skillId = row['skill_id'];
        const skillName = row['Навык'];
        if (!skillId || !skillName) return;

        skillToMainCategory[skillId] = row['Категория'];
        skillToSubCategory[skillId] = row['Подкатегория'];

        // Обрабатываем грейды с оригинальными названиями
        rawGradeOrder.forEach(rawGrade => {
            if (!grades[rawGrade]) {
                grades[rawGrade] = {};
            }
            if (row[rawGrade] !== undefined && row[rawGrade] !== null) {
                grades[rawGrade][skillId] = row[rawGrade];
            }
        });
    });

    return { grades, gradeOrder: finalGradeOrder, skillToMainCategory, skillToSubCategory };
}

function loadIdpData(filePath) {
    const workbook = xlsx.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) throw new Error(`Лист "ИПР" не найден в файле ${filePath}`);
    
    // Очищаем данные от лишних пробелов в заголовках
    const jsonData = xlsx.utils.sheet_to_json(worksheet);
    const cleanJsonData = jsonData.map(row => {
        const cleanRow = {};
        for (const key in row) {
            const cleanKey = typeof key === 'string' ? key.trim() : key;
            cleanRow[cleanKey] = row[key];
        }
        return cleanRow;
    });
    
    const idpMap = {};
    for (const row of cleanJsonData) {
        const skillId = row['skill_id'];
        const level = row['Уровень'];
        const recommendation = row['Рекомендация'];
        if (!skillId || level === undefined || !recommendation) continue;
        if (!idpMap[skillId]) {
            idpMap[skillId] = {};
        }
        idpMap[skillId][level] = recommendation;
    }
    return idpMap;
}

// Импортируем функции из database.js
const db = require('../database.js');

// Функция для загрузки вопросов из базы данных
function loadQuestionsFromDB() {
    return db.loadQuestionsFromDB();
}

// Функция для загрузки грейдов из базы данных
function loadGradesFromDB() {
    return db.loadGradesFromDB();
}

module.exports = {
    loadQuestions,
    loadGrades,
    loadIdpData,
    loadQuestionsFromDB,
    loadGradesFromDB
};
